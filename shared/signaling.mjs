// The Mac and viewer share a key in the URL fragment. Only encrypted SDP goes
// through the LAN HTTP endpoint. Session ID and message direction are bound to it.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
export const PERSONAL_LINK_CONTEXT = 'xrift-lan-display/personal-link/v1'

/** @param {Uint8Array} bytes */
function encode(bytes) {
  return btoa(String.fromCharCode(...bytes))
}

/** @param {string} value */
function decode(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
}

/** @param {string} secret Base64url-encoded 256-bit key */
export function pairingKey(secret) {
  return crypto.subtle.importKey(
    'raw', decode(secret.replace(/-/g, '+').replace(/_/g, '/')),
    'AES-GCM', false, ['encrypt', 'decrypt'],
  )
}

/**
 * @param {CryptoKey} key
 * @param {string} context
 * @param {string} value
 */
export async function sealText(key, context, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context) },
    key, encoder.encode(value),
  )
  return encode(iv) + '.' + encode(new Uint8Array(ciphertext))
}

/**
 * @param {CryptoKey} key
 * @param {string} context
 * @param {RTCSessionDescriptionInit} description
 */
export function sealDescription(key, context, description) {
  return sealText(key, context, JSON.stringify(description))
}

/**
 * @param {CryptoKey} key
 * @param {string} context
 * @param {string} message
 */
export async function openText(key, context, message) {
  const [nonce, ciphertext] = message.split('.')
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(nonce), additionalData: encoder.encode(context) },
    key, decode(ciphertext),
  )
  return decoder.decode(plaintext)
}

/**
 * @param {CryptoKey} key
 * @param {string} context
 * @param {string} message
 * @param {'offer'|'answer'} type
 * @returns {Promise<RTCSessionDescriptionInit>}
 */
export async function openDescription(key, context, message, type) {
  const description = JSON.parse(await openText(key, context, message))
  if (description?.type !== type || typeof description.sdp !== 'string') {
    throw new Error('Invalid WebRTC description')
  }
  return description
}

/**
 * @param {RTCPeerConnection} peer
 * @param {AbortSignal} signal
 */
export async function localDescription(peer, signal) {
  // Wait for host candidates so a single message per side suffices.
  const timeout = AbortSignal.timeout(8000)
  const stop = AbortSignal.any([timeout, signal])
  while (peer.iceGatheringState !== 'complete') {
    stop.throwIfAborted()
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  signal.throwIfAborted()
  if (!peer.localDescription) throw new Error('Missing WebRTC description')
  return peer.localDescription.toJSON()
}

/** @param {RTCSessionDescriptionInit} description */
export function candidateCounts(description) {
  const counts = { host: 0, srflx: 0, prflx: 0, relay: 0 }
  for (const line of (description.sdp ?? '').split('\n')) {
    if (!line.startsWith('a=candidate:')) continue
    const kind = line.trim().split(/\s+/)[7]
    if (kind === 'host' || kind === 'srflx' || kind === 'prflx' || kind === 'relay') counts[kind]++
  }
  return counts
}

/** @param {unknown} error */
export function errorDetails(error) {
  return {
    name: error instanceof Error ? error.name : 'UnknownError',
    ...(typeof RTCError !== 'undefined' && error instanceof RTCError && {
      detail: error.errorDetail, sdpLine: error.sdpLineNumber,
    }),
  }
}

/** @param {string} address */
export function isPrivateIPv4(address) {
  const octets = address.split('.')
  if (octets.length !== 4 || octets.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false
  const [a, b] = octets.map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}
