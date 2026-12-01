import * as asn1js from 'asn1js'

/**
 * 证书与密钥编码转换工具
 * 支持 PEM、BASE64、HEX、DER 格式之间的相互转换
 */

export type FormatType = 'PEM' | 'BASE64' | 'HEX' | 'DER' | null

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function extractPemLabel(pemText: string): string | null {
  const match = pemText.trim().match(/^-----BEGIN ([A-Z0-9]+(?:[ -][A-Z0-9]+)*)-----/)
  return match ? match[1] : null
}

/**
 * 检查是否为完整有效的 Base64 文本
 */
export function isValidBase64Text(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false

  const cleaned = trimmed.replace(/\s+/g, '')
  if (cleaned.length < 16 || cleaned.length % 4 !== 0) {
    return false
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(cleaned)) {
    return false
  }
  try {
    const decoded = atob(cleaned)
    return btoa(decoded).replace(/=+$/, '') === cleaned.replace(/=+$/, '')
  } catch {
    return false
  }
}

/**
 * 检测编码格式
 */
export function detectFormat(content: string): FormatType {
  const trimmed = content.trim()
  if (!trimmed) {
    return null
  }

  // 1. 检测完整且匹配的 PEM 格式
  if (trimmed.includes('-----BEGIN ') && trimmed.includes('-----END ')) {
    const pemMatch = trimmed.match(/^-----BEGIN ([A-Z0-9]+(?:[ -][A-Z0-9]+)*)-----\s*([\s\S]+?)\s*-----END \1-----$/)
    if (pemMatch && isValidBase64Text(pemMatch[2])) {
      return 'PEM'
    }
    return null
  }

  // 2. 检测 HEX 格式（支持纯 hex 或空格/冒号分隔）
  const hexCleaned = trimmed.replace(/[\s:]+/g, '')
  if (/^[0-9A-Fa-f]+$/.test(hexCleaned) && hexCleaned.length >= 20 && hexCleaned.length % 2 === 0) {
    // 若无冒号且符合 Base64 长度但并非以常见 ASN.1 SEQUENCE (0x30) 开头时仍做判断，证书/密钥 DER 均以 0x30 开头
    return 'HEX'
  }

  // 3. 检测完整 Base64 格式（无 PEM 头尾）
  if (isValidBase64Text(trimmed)) {
    return 'BASE64'
  }

  return null
}

/**
 * 检查字节数据是否为二进制 DER (非纯打印文本)
 */
export function isBinaryDerBytes(bytes: Uint8Array): boolean {
  if (!bytes.length) return false
  if (bytes[0] === 0x30) {
    try {
      const parsed = asn1js.fromBER(toBuffer(bytes))
      if (parsed.offset === bytes.byteLength && !parsed.result.error) {
        return true
      }
    } catch {
      // Fall through to UTF-8 text check
    }
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
        return true
      }
    }
    return false
  } catch {
    return true
  }
}

/**
 * ArrayBuffer 转 Base64（分块处理避免大缓冲区调用栈溢出）
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

/**
 * Base64 转 ArrayBuffer（完整校验）
 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const cleaned = base64.replace(/\s+/g, '')
  if (!isValidBase64Text(cleaned)) {
    throw new Error('无效的 Base64 格式')
  }
  const binaryString = atob(cleaned)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes.buffer
}

/**
 * 基于真实 ASN.1 DER 结构识别 PEM 标签类型
 * 支持 Certificate, CSR, CRL, SPKI, PKCS#8, Encrypted PKCS#8, PKCS#1, SEC1, PKCS#7
 */
export function detectCertificateType(base64: string): string {
  try {
    const buffer = base64ToArrayBuffer(base64)
    const bytes = new Uint8Array(buffer)
    const parsed = asn1js.fromBER(buffer)
    if (parsed.offset !== bytes.byteLength || !(parsed.result instanceof asn1js.Sequence)) {
      return 'CERTIFICATE'
    }
    const items = parsed.result.valueBlock.value

    // PKCS#1 RSAPrivateKey: SEQUENCE of 9+ INTEGERs
    if (items.length >= 9 && items.every((item) => item instanceof asn1js.Integer)) {
      return 'RSA PRIVATE KEY'
    }

    // PKCS#1 RSAPublicKey: SEQUENCE { modulus INTEGER, publicExponent INTEGER }
    if (items.length === 2 && items[0] instanceof asn1js.Integer && items[1] instanceof asn1js.Integer) {
      return 'RSA PUBLIC KEY'
    }

    // SEC1 ECPrivateKey: SEQUENCE { version INTEGER(1), privateKey OCTET STRING, ... }
    if (
      items.length >= 2 &&
      items[0] instanceof asn1js.Integer &&
      items[0].valueBlock.valueDec === 1 &&
      items[1] instanceof asn1js.OctetString
    ) {
      return 'EC PRIVATE KEY'
    }

    // EncryptedPrivateKeyInfo: SEQUENCE { encryptionAlgorithm SEQUENCE, encryptedData OCTET STRING }
    if (items.length === 2 && items[0] instanceof asn1js.Sequence && items[1] instanceof asn1js.OctetString) {
      return 'ENCRYPTED PRIVATE KEY'
    }

    // PKCS#8 PrivateKeyInfo: SEQUENCE { version INTEGER(0), algorithm SEQUENCE, privateKey OCTET STRING, ... }
    if (
      items.length >= 3 &&
      items[0] instanceof asn1js.Integer &&
      items[0].valueBlock.valueDec === 0 &&
      items[1] instanceof asn1js.Sequence &&
      items[2] instanceof asn1js.OctetString
    ) {
      return 'PRIVATE KEY'
    }

    // SubjectPublicKeyInfo (SPKI): SEQUENCE { algorithm SEQUENCE, subjectPublicKey BIT STRING }
    if (items.length === 2 && items[0] instanceof asn1js.Sequence && items[1] instanceof asn1js.BitString) {
      return 'PUBLIC KEY'
    }

    // CMS / PKCS#7 ContentInfo
    if (items.length === 2 && items[0] instanceof asn1js.ObjectIdentifier) {
      const oid = items[0].valueBlock.toString()
      if (oid.startsWith('1.2.840.113549.1.7.') || oid.startsWith('1.2.156.10197.6.1.4.2.')) {
        return 'PKCS7'
      }
    }

    // Signed 3-tuple: Certificate, CSR (CertificationRequest), or CRL (CertificateList)
    if (
      items.length === 3 &&
      items[0] instanceof asn1js.Sequence &&
      items[1] instanceof asn1js.Sequence &&
      items[2] instanceof asn1js.BitString
    ) {
      const tbs = items[0].valueBlock.value
      // Certificate v2/v3 starts with [0] EXPLICIT version
      if (tbs[0]?.idBlock.tagClass === 3 && tbs[0]?.idBlock.tagNumber === 0) {
        return 'CERTIFICATE'
      }
      // Certificate v1: serialNumber INTEGER, signature SEQUENCE, issuer SEQUENCE, validity SEQUENCE, subject SEQUENCE, spki SEQUENCE
      if (
        tbs.length >= 6 &&
        tbs[0] instanceof asn1js.Integer &&
        tbs[1] instanceof asn1js.Sequence &&
        tbs[2] instanceof asn1js.Sequence &&
        tbs[3] instanceof asn1js.Sequence
      ) {
        return 'CERTIFICATE'
      }
      // X.509 CRL: [version INTEGER], signature SEQUENCE, issuer SEQUENCE, thisUpdate Time
      const timeCandidate = tbs[0] instanceof asn1js.Integer ? tbs[3] : tbs[2]
      if (timeCandidate instanceof asn1js.UTCTime || timeCandidate instanceof asn1js.GeneralizedTime) {
        return 'X509 CRL'
      }
      // PKCS#10 CSR: version INTEGER(0), subject Name, subjectPKInfo SEQUENCE, [0] Attributes
      if (
        tbs.length >= 3 &&
        tbs[0] instanceof asn1js.Integer &&
        tbs[0].valueBlock.valueDec === 0 &&
        tbs[1] instanceof asn1js.Sequence &&
        tbs[2] instanceof asn1js.Sequence
      ) {
        return 'CERTIFICATE REQUEST'
      }
    }
  } catch {
    // Fallback to CERTIFICATE
  }
  return 'CERTIFICATE'
}

/**
 * PEM 转 Base64
 */
export function pemToBase64(pemText: string): string {
  const trimmed = pemText.trim()
  const match = trimmed.match(/^-----BEGIN ([A-Z0-9]+(?:[ -][A-Z0-9]+)*)-----\s*([\s\S]+?)\s*-----END \1-----$/)
  if (!match) {
    throw new Error('无效的 PEM 格式（请检查 BEGIN / END 头尾标签是否完整且匹配）')
  }
  const base64 = match[2].replace(/\s+/g, '')
  if (!isValidBase64Text(base64)) {
    throw new Error('PEM 内部的 Base64 内容无效')
  }
  return base64
}

/**
 * Base64 转 PEM（优先使用保留标签，否则按 ASN.1 结构自动识别）
 */
export function base64ToPem(base64Text: string, preferredLabel?: string | null): string {
  const base64 = base64Text.replace(/\s+/g, '')
  if (!isValidBase64Text(base64)) {
    throw new Error('无效的 Base64 格式')
  }
  const type = preferredLabel && /^[A-Z0-9]+(?:[ -][A-Z0-9]+)*$/.test(preferredLabel)
    ? preferredLabel
    : detectCertificateType(base64)
  const formattedBase64 = base64.match(/.{1,64}/g)?.join('\n') || base64
  return `-----BEGIN ${type}-----\n${formattedBase64}\n-----END ${type}-----`
}

/**
 * Base64 转 HEX
 */
export function base64ToHex(base64Text: string): string {
  const buffer = base64ToArrayBuffer(base64Text)
  const bytes = new Uint8Array(buffer)
  let hex = ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0').toUpperCase()
  }
  return formatHex(hex)
}

/**
 * HEX 转 Base64
 */
export function hexToBase64(hexText: string): string {
  const hex = hexText.replace(/[\s:]+/g, '')
  if (!hex || hex.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(hex)) {
    throw new Error('无效的 HEX 格式')
  }
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return arrayBufferToBase64(bytes.buffer)
}

/**
 * PEM 转 HEX
 */
export function pemToHex(pemText: string): string {
  const base64 = pemToBase64(pemText)
  return base64ToHex(base64)
}

/**
 * HEX 转 PEM
 */
export function hexToPem(hexText: string, preferredLabel?: string | null): string {
  const base64 = hexToBase64(hexText)
  return base64ToPem(base64, preferredLabel)
}

/**
 * 格式化 HEX 字符串（每行64个字符）
 */
export function formatHex(hex: string): string {
  const lines: string[] = []
  for (let i = 0; i < hex.length; i += 64) {
    lines.push(hex.slice(i, i + 64))
  }
  return lines.join('\n')
}

/**
 * 执行格式转换
 */
export function performConversion(
  inputValue: string,
  sourceFormat: FormatType,
  targetFormat: FormatType,
  preferredPemLabel?: string | null,
): string {
  const conversionMap: Record<string, () => string> = {
    'PEM-BASE64': () => pemToBase64(inputValue),
    'PEM-HEX': () => pemToHex(inputValue),
    'BASE64-PEM': () => base64ToPem(inputValue, preferredPemLabel),
    'BASE64-HEX': () => base64ToHex(inputValue),
    'HEX-PEM': () => hexToPem(inputValue, preferredPemLabel),
    'HEX-BASE64': () => hexToBase64(inputValue),
    'DER-PEM': () => base64ToPem(inputValue, preferredPemLabel),
    'DER-BASE64': () => {
      const cleaned = inputValue.replace(/\s+/g, '')
      if (!isValidBase64Text(cleaned)) throw new Error('无效的 DER / Base64 数据')
      return cleaned
    },
    'DER-HEX': () => base64ToHex(inputValue),
  }

  const key = `${sourceFormat}-${targetFormat}`
  const converter = conversionMap[key]

  if (!converter) {
    throw new Error('不支持的转换类型')
  }

  return converter()
}
