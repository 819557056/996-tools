import * as asn1js from 'asn1js'

export type InputEncoding = 'auto' | 'hex' | 'base64' | 'pem'
export type MaterialKind = 'sm2-public' | 'sm2-private' | 'sm4-key' | 'certificate' | 'signature' | 'pkcs7' | 'envelope' | 'ciphertext' | 'iv' | 'binary' | 'public-key' | 'private-key' | 'rsa-private-key' | 'csr' | 'ocsp-request' | 'ocsp-response' | 'crl'
export type KeyStructure = 'raw' | 'der'

const HEX_TABLE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
const NIBBLE = new Int8Array(128).fill(-1)
for (let i = 0; i <= 9; i++) NIBBLE[48 + i] = i
for (let i = 0; i < 6; i++) {
  NIBBLE[65 + i] = 10 + i
  NIBBLE[97 + i] = 10 + i
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += HEX_TABLE[bytes[i]]
  }
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}

function isPureHex(compact: string): boolean {
  if (!compact.length) return false
  for (let i = 0; i < compact.length; i++) {
    const code = compact.charCodeAt(i)
    if (code >= 128 || NIBBLE[code] < 0) return false
  }
  return true
}

function decodeHexFast(compact: string): Uint8Array {
  if (!compact.length || (compact.length & 1) !== 0) {
    throw new Error('Hex requires complete byte pairs (0-9, A-F)')
  }
  const len = compact.length >>> 1
  const out = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    const c1 = compact.charCodeAt(i * 2)
    const c2 = compact.charCodeAt(i * 2 + 1)
    const hi = c1 < 128 ? NIBBLE[c1] : -1
    const lo = c2 < 128 ? NIBBLE[c2] : -1
    if (hi < 0 || lo < 0) {
      throw new Error('Hex requires complete byte pairs (0-9, A-F)')
    }
    out[i] = (hi << 4) | lo
  }
  return out
}

function decodeBase64Fast(compact: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new Error('Invalid Base64 data')
  }
  // Small inputs: exact round-trip padding-bit check
  if (compact.length <= 65536) {
    let binary: string
    try {
      binary = atob(compact)
    } catch {
      throw new Error('Invalid Base64 data')
    }
    if (btoa(binary).replace(/=+$/, '') !== compact.replace(/=+$/, '')) {
      throw new Error('Invalid Base64 padding bits')
    }
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  }

  // Large inputs: pad to 4-char boundary, validate tail padding bits, decode in 64 KB chunks
  const rem = compact.length % 4
  const padded = rem === 2 ? `${compact}==` : rem === 3 ? `${compact}=` : compact
  const tailSlice = padded.slice(-4)
  let tailBin: string
  try {
    tailBin = atob(tailSlice)
  } catch {
    throw new Error('Invalid Base64 data')
  }
  if (btoa(tailBin).replace(/=+$/, '') !== tailSlice.replace(/=+$/, '')) {
    throw new Error('Invalid Base64 padding bits')
  }

  const padChars = padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0
  const totalBytes = (padded.length / 4) * 3 - padChars
  const out = new Uint8Array(totalBytes)
  const chunkChars = 65536 // divisible by 4
  let writePos = 0
  for (let offset = 0; offset < padded.length; offset += chunkChars) {
    let bin: string
    try {
      bin = atob(padded.slice(offset, offset + chunkChars))
    } catch {
      throw new Error('Invalid Base64 data')
    }
    for (let i = 0; i < bin.length; i++) {
      out[writePos++] = bin.charCodeAt(i)
    }
  }
  return out
}

function extractSinglePemBody(trimmed: string): string {
  if (!trimmed.startsWith('-----BEGIN ')) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  const firstEndDashes = trimmed.indexOf('-----', 11)
  if (firstEndDashes < 0) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  const label = trimmed.slice(11, firstEndDashes)
  if (!/^[A-Z0-9]+(?:[ -][A-Z0-9]+)*$/.test(label)) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  const expectedFooter = `-----END ${label}-----`
  if (!trimmed.endsWith(expectedFooter)) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  const body = trimmed.slice(firstEndDashes + 5, trimmed.length - expectedFooter.length)
  if (!body.trim() || body.includes('-----')) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  const compact = body.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) {
    throw new Error('Invalid or mismatched BEGIN/END headers')
  }
  return compact
}

/** Decode bytes, never Base64-encode the textual hexadecimal representation. */
export function decodeMaterial(value: string, encoding: InputEncoding = 'auto'): Uint8Array {
  const trimmed = value.trim()
  if (!trimmed) return new Uint8Array()
  if (encoding === 'pem' || (encoding === 'auto' && trimmed.startsWith('-----BEGIN '))) {
    const compact = extractSinglePemBody(trimmed)
    return decodeBase64Fast(compact)
  }
  const compact = trimmed.replace(/\s+/g, '')
  if (encoding === 'hex' || (encoding === 'auto' && isPureHex(compact))) {
    return decodeHexFast(compact)
  }
  return decodeBase64Fast(compact)
}

export function materialToHex(value: string, encoding: InputEncoding = 'auto'): string {
  return bytesToHex(decodeMaterial(value, encoding))
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer
}

/** SPKI and PKCS#8 are real ASN.1 containers, not labels on raw key bytes. */
export function encodeSm2KeyDer(bytes: Uint8Array, kind: 'sm2-public' | 'sm2-private'): Uint8Array {
  const algorithm = new asn1js.Sequence({ value: [
    new asn1js.ObjectIdentifier({ value: '1.2.840.10045.2.1' }),
    new asn1js.ObjectIdentifier({ value: '1.2.156.10197.1.301' }),
  ] })
  if (kind === 'sm2-public') {
    if (bytes.length !== 65 || bytes[0] !== 4) throw new Error('SM2 public key must be 65 bytes, starting with 04')
    return new Uint8Array(new asn1js.Sequence({ value: [
      algorithm, new asn1js.BitString({ valueHex: buffer(bytes) }),
    ] }).toBER(false))
  }
  const curveOrder = 'fffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123'
  if (bytes.length !== 32 || bytes.every(byte => byte === 0) || bytesToHex(bytes) >= curveOrder) {
    throw new Error('SM2 private key must be a 32-byte scalar in the curve range')
  }
  const ecPrivateKey = new asn1js.Sequence({ value: [
    new asn1js.Integer({ value: 1 }),
    new asn1js.OctetString({ valueHex: buffer(bytes) }),
  ] })
  return new Uint8Array(new asn1js.Sequence({ value: [
    new asn1js.Integer({ value: 0 }), algorithm,
    new asn1js.OctetString({ valueHex: ecPrivateKey.toBER(false) }),
  ] }).toBER(false))
}

const RAW_LABELS: Record<MaterialKind, string> = {
  'sm2-public': 'SM2 RAW PUBLIC KEY', 'sm2-private': 'SM2 RAW PRIVATE KEY',
  'sm4-key': 'SM4 KEY', certificate: 'CERTIFICATE', signature: 'SM2 SIGNATURE',
  pkcs7: 'PKCS7', envelope: 'GM ENVELOPED DATA', ciphertext: 'ENCRYPTED DATA',
  'public-key': 'PUBLIC KEY', 'private-key': 'PRIVATE KEY', 'rsa-private-key': 'RSA PRIVATE KEY', csr: 'CERTIFICATE REQUEST',
  iv: 'INITIALIZATION VECTOR', binary: 'BINARY DATA',
  'ocsp-request': 'OCSP REQUEST', 'ocsp-response': 'OCSP RESPONSE', crl: 'X509 CRL',
}

export function materialLabel(kind: MaterialKind, structure: KeyStructure = 'raw'): string {
  if (structure === 'der' && kind === 'sm2-public') return 'PUBLIC KEY'
  if (structure === 'der' && kind === 'sm2-private') return 'PRIVATE KEY'
  return RAW_LABELS[kind]
}

export function formatMaterial(bytes: Uint8Array, options: {
  encoding: 'hex' | 'base64'
  header?: string
  lineLength?: number
  lineEnding?: 'LF' | 'CRLF'
  uppercase?: boolean
}): string {
  if (!bytes.length) return ''
  const lineLength = options.lineLength ?? 0
  if (!Number.isInteger(lineLength) || lineLength < 0 || lineLength > 256) throw new Error('Invalid line length')
  const eol = options.lineEnding === 'CRLF' ? '\r\n' : '\n'
  let text = options.encoding === 'hex' ? bytesToHex(bytes) : bytesToBase64(bytes)
  if (options.encoding === 'hex' && options.uppercase) text = text.toUpperCase()
  if (lineLength > 0) {
    const lines: string[] = []
    for (let offset = 0; offset < text.length; offset += lineLength) lines.push(text.slice(offset, offset + lineLength))
    text = lines.join(eol)
  }
  if (options.encoding === 'base64' && options.header) {
    if (!/^[A-Z0-9]+(?:[ -][A-Z0-9]+)*$/.test(options.header)) throw new Error('Invalid header label')
    text = `-----BEGIN ${options.header}-----${eol}${text}${eol}-----END ${options.header}-----`
  }
  return text
}
