import { candidateCounts, errorDetails, localDescription, openDescription, pairingKey, sealDescription } from './signaling.mjs'
import { copyInput } from './clipboard.mjs'

const startButton = document.querySelector('#start')
const stopButton = document.querySelector('#stop')
const copyButton = document.querySelector('#copy')
const qualityInput = document.querySelector('#quality')
const pairing = document.querySelector('#pairing')
const manualLinks = document.querySelector('#manual-links')
const pairingUrl = document.querySelector('#pairing-url')
const personal = document.querySelector('#personal')
const personalUrl = document.querySelector('#personal-url')
const copyPersonalButton = document.querySelector('#copy-personal')
const viewerUrl = document.querySelector('#viewer-url')
const viewerCode = document.querySelector('#viewer-code')
const viewerCodeLabel = document.querySelector('#viewer-code-label')
const viewerCodeHelp = document.querySelector('#viewer-code-help')
const status = document.querySelector('#status')

const profiles = {
  '4k': { width: 3840, height: 2160, bitrate: 32_000_000 },
  '1440p': { width: 2560, height: 1440, bitrate: 18_000_000 },
  '1080p': { width: 1920, height: 1080, bitrate: 10_000_000 },
}
let sharing

function report(message) {
  status.textContent = message
}

function senderError(stage, error, requestId) {
  const details = errorDetails(error)
  const attempt = requestId?.slice(0, 8)
  console.warn('[XRift LAN sender] Failed', { stage, attempt, ...details })
  fetch('/sender-error', {
    method: 'POST',
    body: [stage, details.name, attempt].filter(Boolean).join(' '),
    keepalive: true,
  }).catch(() => {})
}

function deleteSession(path) {
  fetch(path, { method: 'DELETE', keepalive: true }).catch(() => {})
}

function closeShare(message) {
  if (!sharing) return
  const { stream, controller, peer, path } = sharing
  sharing = undefined
  controller.abort()
  peer?.close()
  stream.getTracks().forEach((track) => track.stop())
  if (path) deleteSession(path)
  pairingUrl.value = ''
  personalUrl.value = ''
  personal.hidden = true
  viewerCode.value = ''
  manualLinks.open = false
  pairing.hidden = true
  qualityInput.disabled = false
  startButton.disabled = false
  report(message)
}

async function answerOffer(share, key, request, description) {
  const { signal } = share.controller
  const attempt = request.id.slice(0, 8)
  let peer
  let stage = 'create-peer'
  try {
    share.peer?.close()
    peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:' + share.lanHost }] })
    share.peer = peer
    peer.addEventListener('iceconnectionstatechange', () => {
      if (!signal.aborted && share.peer === peer) console.info('[XRift LAN sender] ICE state', { attempt, state: peer.iceConnectionState })
    })
    peer.addEventListener('icecandidateerror', (event) => {
      if (!signal.aborted) console.warn('[XRift LAN sender] ICE candidate error', { attempt, code: event.errorCode })
    })
    peer.onconnectionstatechange = () => {
      if (share.peer !== peer || signal.aborted) return
      if (peer.connectionState === 'connected') report('XRiftに画面を送信中')
      if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
        report('接続が切れました。XRift側で再接続できます。')
        if (peer.connectionState === 'failed') {
          senderError('ice-connection', new DOMException('ICE failed', 'NetworkError'), request.id)
          peer.close()
        }
      }
    }
    stage = 'apply-offer'
    await peer.setRemoteDescription(description)
    stage = 'prepare-answer'
    const [video] = peer.getTransceivers()
    if (!video || video.receiver.track.kind !== 'video' || peer.getTransceivers().length !== 1) {
      throw new Error('Invalid video offer')
    }
    video.direction = 'sendonly'
    await video.sender.replaceTrack(share.track)
    await peer.setLocalDescription(await peer.createAnswer())
    const parameters = video.sender.getParameters()
    if (parameters.encodings.length) {
      parameters.encodings[0].maxBitrate = share.profile.bitrate
      parameters.encodings[0].maxFramerate = 24
      parameters.encodings[0].scaleResolutionDownBy = 1
      parameters.degradationPreference = 'maintain-resolution'
      await video.sender.setParameters(parameters)
    }
    stage = 'gather-ice'
    const answer = await localDescription(peer, signal)
    console.info('[XRift LAN sender] ICE candidates', { attempt, candidates: candidateCounts(answer) })
    stage = 'send-answer'
    const encrypted = await sealDescription(key, share.path + '/answer/' + request.id, answer)
    const response = await fetch(share.path + '/answer/' + request.id, {
      method: 'POST',
      body: encrypted,
      signal,
    })
    if (!response.ok) {
      console.warn('[XRift LAN sender] Answer rejected', { attempt, status: response.status })
      throw new Error('Could not publish answer')
    }
  } catch (error) {
    peer?.close()
    if (!signal.aborted) {
      senderError(stage, error, request.id)
      report('接続に失敗しました。サーバーログを確認してください。')
    }
  }
}

async function waitForViewer(share, key) {
  const { signal } = share.controller
  let lastRequest
  while (!signal.aborted) {
    const response = await fetch(share.path + '/offer', { signal })
    if (!response.ok) {
      console.warn('[XRift LAN sender] Offer polling rejected', { status: response.status })
      throw new Error('Could not poll for offers')
    }
    if (response.status === 200) {
      const request = await response.json()
      if (request.id !== lastRequest) {
        lastRequest = request.id
        // Authenticate the offer before replacing an established connection.
        const description = await openDescription(
          key, share.path + '/offer/' + request.id, request.encrypted, 'offer',
        ).catch((error) => {
          if (!signal.aborted) senderError('decode-offer', error, request.id)
          return null
        })
        if (description && !signal.aborted) {
          report('XRiftに接続中…')
          await answerOffer(share, key, request, description)
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
}

startButton.onclick = async () => {
  const profile = profiles[qualityInput.value]
  startButton.disabled = true
  qualityInput.disabled = true
  let share
  let stage = 'capture'
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: {
        width: { max: profile.width },
        height: { max: profile.height },
        frameRate: { ideal: 24, max: 24 },
      },
    })
    const [track] = stream.getVideoTracks()
    share = { stream, track, profile, controller: new AbortController() }
    sharing = share
    track.contentHint = 'detail'
    track.addEventListener('ended', () => {
      if (sharing === share) closeShare('画面共有が終了しました。')
    })
    const { signal } = share.controller
    stage = 'start-session'
    // Keep the response available so we can revoke a session created while capture was stopping.
    const response = await fetch('/session', { method: 'POST' })
    if (!response.ok) throw new Error('Could not create session')
    const { url, code, viewerUrl: page, personalUrl: personalLink } = await response.json()
    const parsed = new URL(url)
    if (signal.aborted) {
      deleteSession(parsed.pathname)
      return
    }
    share.path = parsed.pathname
    share.lanHost = parsed.host
    const key = await pairingKey(parsed.hash.slice(1))
    signal.throwIfAborted()
    pairingUrl.value = url
    if (personalLink) {
      personalUrl.value = personalLink
      personal.hidden = false
    }
    viewerUrl.href = page
    viewerUrl.textContent = page
    viewerCode.value = code.slice(0, 4) + ' ' + code.slice(4)
    const canRegister = Boolean(personalLink && parsed.protocol === 'https:')
    viewerCodeLabel.textContent = canRegister ? '初回登録コード' : '一時リンク用コード'
    viewerCodeHelp.textContent = canRegister
      ? '初回だけ、視聴ページにこのコードを入力します。登録済みのブラウザではペアリングリンクがすぐに表示されます。'
      : '視聴ページにこのコードを入力すると、今回の共有に使うリンクが表示されます。'
    pairing.hidden = false
    report('共有中。XRiftからの接続を待っています。')
    stage = 'poll-offer'
    await waitForViewer(share, key)
  } catch (error) {
    if (share?.controller.signal.aborted) return
    senderError(stage, error)
    if (share) closeShare('共有を続けられませんでした。画面を選び直してください。')
    else {
      report('画面を共有できませんでした。Chromeの画面収録権限を確認してください。')
      qualityInput.disabled = false
      startButton.disabled = false
    }
  }
}

stopButton.onclick = () => closeShare('共有を停止しました。')
window.addEventListener('pagehide', () => closeShare('共有を停止しました。'))
copyButton.onclick = async () => {
  report(await copyInput(pairingUrl)
    ? '一時リンクをコピーしました。'
    : 'リンクを選択しました。端末のコピー操作でコピーしてください。')
}
copyPersonalButton.onclick = async () => {
  report(await copyInput(personalUrl)
    ? 'ペアリングリンクをコピーしました。'
    : 'リンクを選択しました。端末のコピー操作でコピーしてください。')
}
