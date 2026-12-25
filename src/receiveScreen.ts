import { candidateCounts, errorDetails, isPrivateIPv4, openDescription, openText, pairingKey, PERSONAL_LINK_CONTEXT, sealDescription } from '../shared/signaling.mjs'

const macRequest: RequestInit & { targetAddressSpace: 'local' } = {
  credentials: 'omit',
  redirect: 'error',
  targetAddressSpace: 'local',
}

const sessionPath = /^\/pair\/[0-9a-f]{32}$/

function parsePairingURL(value: string) {
  try {
    const url = new URL(value.trim())
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      isPrivateIPv4(url.hostname) &&
      !url.username && !url.password && !url.search &&
      (sessionPath.test(url.pathname) || url.pathname === '/personal') &&
      /^#[A-Za-z0-9_-]{43}$/.test(url.hash)
    ) return url
  } catch {
    // The text field accepts arbitrary input.
  }
  throw new Error('Invalid pairing URL')
}

export function isPersonalLink(value: string) {
  try {
    return parsePairingURL(value).pathname === '/personal'
  } catch {
    return false
  }
}

async function watchPairing(url: URL, signal: AbortSignal, onFailure: (message: string) => void) {
  while (!signal.aborted) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    if (signal.aborted) return
    const response = await fetch(url.origin + url.pathname, {
      ...macRequest,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    }).catch(() => null)
    if (response?.status === 404 && !signal.aborted) {
      onFailure('Mac stopped sharing')
      return
    }
  }
}

export async function receiveScreen(
  value: string,
  video: HTMLVideoElement,
  signal: AbortSignal,
  onFailure: (message: string) => void,
) {
  let stage = 'validate URL'
  let failureMessage = 'Invalid pairing URL'
  let attempt: string | undefined
  let mac: string | undefined

  const enter = (next: string, message: string) => {
    stage = next
    failureMessage = message
    console.info('[XRift LAN viewer] ' + next, { attempt, mac })
  }
  const fail = (message: string, details: Record<string, unknown> = {}) => {
    if (signal.aborted) return
    console.warn('[XRift LAN viewer] ' + message, { stage, attempt, mac, ...details })
    onFailure(message)
  }

  try {
    let url = parsePairingURL(value)
    mac = url.origin
    if (!globalThis.isSecureContext) return fail('Open XRift over HTTPS')
    const cannotReachMac = `Cannot reach Mac. Open in this browser:\n${mac}/`

    if (url.pathname === '/personal') {
      enter('resolve personal link', cannotReachMac)
      const response = await fetch(mac + url.pathname, {
        ...macRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      })
      if (response.status === 204) return fail('Start screen sharing on Mac')
      if (response.status === 404) return fail('Mac personal mode is unavailable')
      if (!response.ok) return fail('Mac refused pairing (HTTP ' + response.status + ')', { status: response.status })

      enter('open personal link', 'Personal link is no longer valid')
      const key = await pairingKey(url.hash.slice(1))
      const { encrypted } = await response.json()
      const resolved = parsePairingURL(await openText(key, PERSONAL_LINK_CONTEXT, encrypted))
      if (resolved.origin !== mac || !sessionPath.test(resolved.pathname)) return fail('Invalid personal pairing response')
      url = resolved
    }

    // Check HTTP and prompt for LAN access before beginning ICE gathering.
    enter('check Mac LAN access', cannotReachMac)
    const probe = await fetch(mac + url.pathname, {
      ...macRequest,
      signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
    })
    console.info('[XRift LAN viewer] Mac LAN check response', { mac, status: probe.status })
    if (!probe.ok) return fail(
      probe.status === 404 ? 'Pairing expired' : 'Mac refused pairing (HTTP ' + probe.status + ')',
      { status: probe.status },
    )

    enter('prepare pairing', 'Could not start WebRTC')
    const key = await pairingKey(url.hash.slice(1))
    signal.throwIfAborted()
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
    attempt = id.slice(0, 8)
    // The sender supplies LAN candidates. XRift needs no separate STUN endpoint.
    const peer = new RTCPeerConnection({ iceServers: [] })
    signal.addEventListener('abort', () => peer.close(), { once: true })

    const pending = AbortSignal.any([signal, AbortSignal.timeout(25_000)])
    const request = async (kind: 'offer' | 'answer', body?: string) => {
      const endpoint = url.origin + url.pathname + '/' + kind + '/' + id
      const response = await fetch(endpoint, {
        ...macRequest,
        method: body ? 'POST' : 'GET',
        body,
        signal: pending,
      })
      if (kind === 'offer' || response.status !== 204) {
        console.info('[XRift LAN viewer] Signaling response', { attempt, kind, status: response.status })
      }
      return response
    }

    let disconnectTimer: ReturnType<typeof setTimeout> | undefined
    let firstFrameTimer: ReturnType<typeof setTimeout> | undefined
    signal.addEventListener('abort', () => {
      clearTimeout(disconnectTimer)
      clearTimeout(firstFrameTimer)
    }, { once: true })
    video.addEventListener('playing', () => {
      clearTimeout(firstFrameTimer)
      console.info('[XRift LAN viewer] Video playing', { attempt, width: video.videoWidth, height: video.videoHeight })
    }, { signal })
    peer.addEventListener('iceconnectionstatechange', () => {
      if (!signal.aborted) console.info('[XRift LAN viewer] ICE state', { attempt, state: peer.iceConnectionState })
    })
    peer.addEventListener('icecandidateerror', (event) => {
      if (!signal.aborted) console.warn('[XRift LAN viewer] ICE candidate error', { attempt, code: event.errorCode })
    })
    peer.ontrack = ({ track }) => {
      if (track.kind !== 'video' || signal.aborted) return
      track.addEventListener('ended', () => fail('Mac stopped sharing'), { signal })
      video.srcObject = new MediaStream([track])
      void video.play().catch((error) => fail('Video playback failed', errorDetails(error)))
    }
    peer.onconnectionstatechange = () => {
      if (signal.aborted) return
      clearTimeout(disconnectTimer)
      if (peer.connectionState === 'disconnected') {
        disconnectTimer = setTimeout(() => fail('LAN connection lost'), 5000)
      }
      if (peer.connectionState === 'failed') fail('LAN connection failed', { ice: peer.iceConnectionState })
    }

    enter('create WebRTC offer', 'Could not create WebRTC offer')
    peer.addTransceiver('video', { direction: 'recvonly' })
    const initialOffer = await peer.createOffer()
    await peer.setLocalDescription(initialOffer)
    pending.throwIfAborted()
    // The viewer can start ICE checks against the Mac's LAN candidates from the answer.
    // Send the offer even if the browser is still collecting its own candidates.
    const offer = peer.localDescription?.toJSON() ?? initialOffer
    console.info('[XRift LAN viewer] Offer ICE candidates', {
      attempt, gathering: peer.iceGatheringState, candidates: candidateCounts(offer),
    })
    const offerBody = await sealDescription(key, url.pathname + '/offer/' + id, offer)

    enter('send offer', cannotReachMac)
    const sent = await request('offer', offerBody)
    if (!sent.ok) {
      const message = sent.status === 404 ? 'Pairing expired' : 'Mac refused pairing (HTTP ' + sent.status + ')'
      return fail(message, { status: sent.status })
    }

    enter('wait for Mac answer', 'No answer from Mac sender')
    while (!pending.aborted) {
      const response = await request('answer')
      if (!response.ok) {
        const message = response.status === 404 ? 'Mac stopped sharing' : 'Answer request failed (HTTP ' + response.status + ')'
        return fail(message, { status: response.status })
      }
      if (response.status === 200) {
        enter('apply Mac answer', 'Could not use Mac answer')
        const { encrypted } = await response.json()
        const answer = await openDescription(key, url.pathname + '/answer/' + id, encrypted, 'answer')
        pending.throwIfAborted()
        console.info('[XRift LAN viewer] Mac ICE candidates', { attempt, candidates: candidateCounts(answer) })
        enter('establish media connection', 'Could not start media connection')
        firstFrameTimer = setTimeout(() => fail(
          peer.connectionState === 'connected' ? 'Connected but no video received' : 'LAN ICE connection timed out',
          { connection: peer.connectionState, ice: peer.iceConnectionState, gathering: peer.iceGatheringState },
        ), 15_000)
        await peer.setRemoteDescription(answer)
        void watchPairing(url, signal, (message) => fail(message, { status: 404 }))
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 350))
    }
    pending.throwIfAborted()
  } catch (error) {
    fail(failureMessage, errorDetails(error))
  }
}
