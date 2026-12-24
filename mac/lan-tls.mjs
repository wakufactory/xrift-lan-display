import { execFile } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const certificateDirectory = fileURLToPath(new URL('../.lan-display-tls/', import.meta.url))

async function readPair(directory) {
  const certPath = join(directory, 'cert.pem')
  const [cert, key] = await Promise.all([readFile(certPath), readFile(join(directory, 'key.pem'))])
  return { tls: { cert, key }, certPath }
}

async function createPair(address, directory) {
  await mkdir(certificateDirectory, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(certificateDirectory, '.generate-'))
  const config = join(staging, 'openssl.cnf')
  const key = join(staging, 'key.pem')
  try {
    await writeFile(config, `[req]
prompt = no
distinguished_name = subject
x509_extensions = extensions

[subject]
CN = XRift LAN Display ${address}

[extensions]
subjectAltName = IP:${address}
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
`, { mode: 0o600 })
    try {
      await run('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365',
        '-config', config, '-keyout', key, '-out', join(staging, 'cert.pem'),
      ])
    } catch (error) {
      throw new Error('Could not generate the LAN certificate. Check openssl or specify --tls-cert and --tls-key.', { cause: error })
    }
    await chmod(key, 0o600)
    await rm(config)
    try {
      await rename(staging, directory)
    } catch (error) {
      // A second server startup may have published the certificate first.
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error
    }
    return await readPair(directory)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

export async function getLanTls(address) {
  const directory = join(certificateDirectory, address)
  let pair
  try {
    pair = await readPair(directory)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    pair = await createPair(address, directory)
  }

  const certificate = new X509Certificate(pair.tls.cert)
  if (!certificate.checkIP(address) || new Date(certificate.validTo) <= new Date()) {
    throw new Error('LAN certificate expired or has the wrong IP. Move ' + directory + ' aside and restart to generate a new one.')
  }
  return { ...pair, fingerprint: certificate.fingerprint256 }
}
