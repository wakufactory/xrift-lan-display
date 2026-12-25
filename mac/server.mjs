import { randomBytes, randomInt, X509Certificate } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { networkInterfaces } from 'node:os'
import { parseArgs } from 'node:util'
import { isPrivateIPv4, openText, pairingKey, PERSONAL_LINK_CONTEXT, sealText } from '../shared/signaling.mjs'
import { listenForBindings } from './lan-stun.mjs'
import { getLanTls } from './lan-tls.mjs'

const { values } = parseArgs({
  options: {
    'lan-ip': { type: 'string' },
    port: { type: 'string', default: '8787' },
    origin: { type: 'string', multiple: true },
    'tls-cert': { type: 'string' },
    'tls-key': { type: 'string' },
    http: { type: 'boolean' },
    personal: { type: 'boolean' },
    'pin-only': { type: 'boolean' },
    help: { type: 'boolean' },
  },
})
if (values.help) {
  console.log([
    'npm run sender -- [--lan-ip 192.168.1.10] [--port 8787] [--origin https://viewer.example]',
    'LAN HTTPS and personal links are enabled by default.',
    '--tls-cert cert.pem --tls-key key.pem  Supply your own LAN certificate.',
    '--http  Serve LAN requests over HTTP.',
    '--pin-only  Disable fixed personal links and use a new pairing code for each share.',
  ].join('\n'))
  process.exit(0)
}

const addresses = Object.values(networkInterfaces()).flat()
  .filter((entry) => entry.family === 'IPv4' && !entry.internal && isPrivateIPv4(entry.address))
  .map((entry) => entry.address)
const ip = values['lan-ip'] ?? (addresses.length === 1 ? addresses[0] : undefined)
if (!ip || !addresses.includes(ip)) {
  throw new Error('Select a Mac LAN interface with --lan-ip. Available: ' + addresses.join(', '))
}
const port = Number(values.port)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port')

const originAllowlist = new Set([
  'https://app.xrift.net',
  'https://xrift.net',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(values.origin ?? []).map((origin) => new URL(origin).origin),
])
const certPath = values['tls-cert']
const keyPath = values['tls-key']
if (Boolean(certPath) !== Boolean(keyPath)) throw new Error('Specify both --tls-cert and --tls-key')
if (values.http && (certPath || keyPath)) throw new Error('--http cannot be used with TLS certificate options')
if (values.personal && values['pin-only']) throw new Error('--personal cannot be used with --pin-only')
const generatedTls = !values.http && !certPath ? await getLanTls(ip) : null
const tls = generatedTls?.tls ?? (certPath && keyPath ? { cert: await readFile(certPath), key: await readFile(keyPath) } : null)
const senderHost = '127.0.0.1:' + port
const senderOrigin = 'http://' + senderHost
const lanHost = ip + ':' + port
const lanOrigin = (tls ? 'https://' : 'http://') + lanHost
const certificateFingerprint = generatedTls?.fingerprint ?? (tls ? new X509Certificate(tls.cert).fingerprint256 : undefined)

async function readPersonalSecret() {
  const file = new URL('../.lan-display-personal-key', import.meta.url)
  try {
    const secret = await readFile(file, 'utf8')
    if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('Invalid .lan-display-personal-key')
    return secret
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const secret = randomBytes(32).toString('base64url')
    await writeFile(file, secret, { flag: 'wx', mode: 0o600 })
    return secret
  }
}

const personalSecret = values['pin-only'] ? null : await readPersonalSecret()
const personalUrl = personalSecret ? lanOrigin + '/personal#' + personalSecret : undefined
const personalKey = personalSecret ? await pairingKey(personalSecret) : null
const viewerCookie = '__Host-xrift-lan-viewer'
const viewerCookieMaxAge = 365 * 24 * 60 * 60
const viewerCookieContext = 'xrift-lan-display/viewer-cookie/v1/' + lanOrigin

async function loadFiles(files) {
  return new Map(await Promise.all(files.map(async ([route, file, contentType]) => [
    route, { contentType, body: await readFile(new URL(file, import.meta.url)) },
  ])))
}

const commonFiles = [
  ['/sender.css', './sender.css', 'text/css'],
  ['/clipboard.mjs', './clipboard.mjs', 'text/javascript'],
]
const senderFiles = await loadFiles([
  ['/', './sender.html', 'text/html; charset=utf-8'],
  ['/sender.mjs', './sender.mjs', 'text/javascript'],
  ['/signaling.mjs', '../shared/signaling.mjs', 'text/javascript'],
  ...commonFiles,
])
const viewerFiles = await loadFiles([
  ['/', './viewer.html', 'text/html; charset=utf-8'],
  ['/viewer.mjs', './viewer.mjs', 'text/javascript'],
  ...commonFiles,
])

const MAX_SIGNAL_SIZE = 48 * 1024
const REQUEST_ID = /^[a-f0-9]{32}$/
const MAX_CODE_ATTEMPTS = 10
const CODE_WINDOW_MS = 60_000
let session

function log(level, event, details = {}) {
  console[level](`${new Date().toISOString()} [XRift LAN] ${event} ${JSON.stringify(details)}`)
}

function originForLog(value) {
  if (!value) return '(none)'
  try {
    return new URL(value).origin
  } catch {
    return '(invalid)'
  }
}

function json(res, body) {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function finish(res, status) {
  res.writeHead(status).end()
}

async function readText(req, limit) {
  if (req.headers['content-type'] !== 'text/plain;charset=UTF-8') return null
  let text = ''
  for await (const chunk of req) {
    text += chunk.toString()
    if (text.length > limit) return null
  }
  return text
}

function viewerCookieHeader(value, maxAge) {
  return viewerCookie + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + maxAge
}

async function rememberedViewer(req) {
  if (!req.socket.encrypted || !personalKey) return false
  const prefix = viewerCookie + '='
  const cookie = req.headers.cookie?.split(/;\s*/).find((entry) => entry.startsWith(prefix))?.slice(prefix.length)
  if (!cookie || cookie.length > 128) return false
  try {
    const expires = Number(await openText(personalKey, viewerCookieContext, cookie))
    return Number.isSafeInteger(expires) && expires > Date.now()
  } catch {
    return false
  }
}

async function redeemCode(req, res, audit, reject) {
  const code = await readText(req, 8)
  if (!code || !/^\d{8}$/.test(code)) return reject(400, 'invalid code format')
  if (!session) return reject(404, 'screen sharing has not started')
  const now = Date.now()
  if (now >= session.codeWindowEnd) {
    session.codeWindowEnd = now + CODE_WINDOW_MS
    session.wrongCodes = 0
  }
  if (session.wrongCodes >= MAX_CODE_ATTEMPTS) return reject(429, 'too many incorrect codes')
  if (code !== session.code) {
    session.wrongCodes++
    return reject(403, 'incorrect code')
  }
  audit('Pairing URL issued', 200)
  if (req.socket.encrypted && personalKey) {
    const expiration = Date.now() + viewerCookieMaxAge * 1000
    const token = await sealText(personalKey, viewerCookieContext, String(expiration))
    res.setHeader('Set-Cookie', viewerCookieHeader(token, viewerCookieMaxAge))
    return json(res, { url: personalUrl, personal: true })
  }
  return json(res, { url: session.url })
}

async function route(req, res, sender) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const origin = req.headers.origin
  const method = req.method
  const path = req.url
  const match = /^\/pair\/([a-f0-9]{32})(?:\/(offer|answer)(?:\/([a-f0-9]{32}))?)?$/.exec(path ?? '')
  const [, sessionId, kind, requestId] = match ?? []
  const audit = (event, status, attempt = requestId) => log(status < 400 ? 'info' : 'warn', event, {
    side: sender ? 'sender' : 'LAN', method, status, route: match ? kind ?? 'pair' : 'page/API',
    from: req.socket.remoteAddress, origin: originForLog(origin), attempt: attempt?.slice(0, 8),
  })
  const reject = (status, reason) => {
    audit(reason, status)
    return finish(res, status)
  }
  if (req.headers.host !== (sender ? senderHost : lanHost)) return reject(403, 'unexpected Host header')
  if (path === '/favicon.ico') return finish(res, 404)
  if (sender && (req.headers['sec-fetch-site'] === 'cross-site' || (method !== 'GET' && origin !== senderOrigin))) {
    return reject(403, 'sender origin denied')
  }

  const file = (sender ? senderFiles : viewerFiles).get(path)
  if (file && method === 'GET') {
    if (path === '/') audit(sender ? 'Sender page opened' : 'Viewer page opened', 200)
    res.setHeader('Content-Type', file.contentType)
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'")
    return res.end(file.body)
  }

  if (sender) {
    if (path === '/sender-error' && method === 'POST') {
      const body = await readText(req, 256)
      const details = /^([a-z-]{1,40}) ([A-Za-z0-9]{1,40})(?: ([a-f0-9]{8}))?$/.exec(body ?? '')
      if (!details) return reject(400, 'invalid sender diagnostic')
      const [, stage, error, attempt] = details
      log('warn', 'Mac sender error', { stage, error, attempt })
      return finish(res, 204)
    }
    if (path === '/session' && method === 'POST') {
      const id = randomBytes(16).toString('hex')
      const key = randomBytes(32).toString('base64url')
      const url = lanOrigin + '/pair/' + id + '#' + key
      const code = String(randomInt(100_000_000)).padStart(8, '0')
      const personalEnvelope = personalKey ? await sealText(personalKey, PERSONAL_LINK_CONTEXT, url) : null
      session = { id, url, code, personalEnvelope, wrongCodes: 0, codeWindowEnd: 0, offer: null, answer: null }
      audit('Screen sharing started', 200)
      return json(res, { url, code, viewerUrl: lanOrigin + '/', personalUrl })
    }
  } else {
    if (path === '/viewer/pairing' && method === 'POST') {
      if (origin !== lanOrigin) return reject(403, 'viewer page origin denied')
      return redeemCode(req, res, audit, reject)
    }
    if (path === '/viewer/remembered' && (method === 'POST' || method === 'DELETE')) {
      if (origin !== lanOrigin) return reject(403, 'viewer page origin denied')
      if (method === 'DELETE') {
        res.setHeader('Set-Cookie', viewerCookieHeader('', 0))
        return finish(res, 204)
      }
      res.setHeader('X-XRift-Pairing-Mode', req.socket.encrypted && personalKey ? 'personal' : 'temporary')
      if (!(await rememberedViewer(req))) return finish(res, 204)
      return json(res, { url: personalUrl, personal: true })
    }
    if (!originAllowlist.has(origin)) return reject(403, 'XRift origin denied')
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    if (method === 'OPTIONS') {
      audit('XRift preflight allowed', 204)
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      return finish(res, 204)
    }
  }

  if (!sender && path === '/personal' && method === 'GET') {
    if (!personalKey) return reject(404, 'personal mode is disabled')
    if (!session) {
      audit('XRift reached Mac but screen sharing is stopped', 204)
      return finish(res, 204)
    }
    audit('Encrypted personal pairing issued', 200)
    return json(res, { encrypted: session.personalEnvelope })
  }

  if (!match) return reject(404, 'unknown route')
  if (!session || session.id !== sessionId) return reject(404, session ? 'pairing expired' : 'no active screen share')
  const current = session

  if (sender && !kind && method === 'DELETE') {
    session = null
    audit('Screen sharing stopped', 204)
    return finish(res, 204)
  }
  if (!sender && !kind && method === 'GET') {
    if (!current.reachabilityLogged) {
      current.reachabilityLogged = true
      audit('XRift session check reached Mac', 204)
    }
    return finish(res, 204)
  }
  if (sender && kind === 'offer' && !requestId && method === 'GET') {
    if (!current.offer) return finish(res, 204)
    if (!current.offerDelivered) {
      current.offerDelivered = true
      audit('Offer handed to Mac sender', 200, current.offer.id)
    }
    return json(res, current.offer)
  }
  if (!REQUEST_ID.test(requestId ?? '')) return reject(404, 'missing pairing attempt ID')
  if (!sender && kind === 'answer' && method === 'GET') {
    if (current.answer?.id !== requestId) return finish(res, 204)
    audit('Answer handed to XRift', 200)
    return json(res, current.answer)
  }
  if (method === 'POST' && kind === (sender ? 'answer' : 'offer')) {
    const encrypted = await readText(req, MAX_SIGNAL_SIZE)
    if (!encrypted || !/^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]+=*$/.test(encrypted)) return reject(400, 'invalid signaling body')
    if (session !== current) return reject(404, 'screen share changed during request')
    if (sender) {
      if (current.offer?.id !== requestId) return reject(409, 'offer superseded by another pairing attempt')
      current.answer = { id: requestId, encrypted }
      audit('Answer received from Mac sender', 204)
    } else {
      current.offer = { id: requestId, encrypted }
      current.answer = null
      current.offerDelivered = false
      audit('Offer received from XRift', 204)
    }
    return finish(res, 204)
  }
  reject(405, 'method not allowed')
}

function handler(sender) {
  return (req, res) => {
    route(req, res, sender).catch((error) => {
      log('error', 'Request failed', { side: sender ? 'sender' : 'LAN', from: req.socket.remoteAddress, name: error.name, code: error.code })
      if (!res.headersSent && !res.destroyed) finish(res, 500)
    })
  }
}

const local = createServer(handler(true))
const lan = tls ? createSecureServer(tls, handler(false)) : createServer(handler(false))
if (tls) lan.on('tlsClientError', (error, socket) => {
  const hint = /CERTIFICATE_UNKNOWN|UNKNOWN_CA/.test(error.code ?? '')
    ? 'Open the LAN HTTPS page in the viewing browser and check certificate trust.'
    : undefined
  log('warn', 'TLS handshake failed', { from: socket.remoteAddress, code: error.code, lanOrigin, hint })
})
await Promise.all([
  new Promise((resolve, reject) => local.once('error', reject).listen(port, '127.0.0.1', resolve)),
  new Promise((resolve, reject) => lan.once('error', reject).listen(port, ip, resolve)),
  listenForBindings(ip, port, (error) => {
    if (error) {
      log('warn', 'STUN UDP error', { code: error.code })
    } else if (session && !session.stunSeen) {
      session.stunSeen = true
      log('info', 'STUN reply sent')
    }
  }),
])
console.log('Open on the Mac in Chrome: ' + senderOrigin)
console.log('Open on the viewing device: ' + lanOrigin + '/')
if (generatedTls) {
  console.log('Trust this public certificate on the viewing device: ' + generatedTls.certPath)
}
if (certificateFingerprint) console.log('Certificate SHA-256: ' + certificateFingerprint)
log('info', 'Ready for XRift pairing', { lanOrigin, certificateFingerprint, stun: 'UDP ' + lanHost, allowedOrigins: [...originAllowlist] })
