import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import CryptoJS from 'crypto-js'
import { sm2, sm3 } from 'sm-crypto'
import { bytesToBase64, bytesToHex, decodeMaterial, formatMaterial } from './crypto/material-format'
import { DN_OID_SHORT_NAMES } from './certificateOids'

export type P7bContainerStandard = 'pkcs7' | 'gmt0010'
export type P7bCertRole = 'root-ca' | 'sub-ca' | 'user' | 'self-signed'
export type P7bOutputFormat = 'PEM' | 'BASE64' | 'HEX' | 'DER'

export const P7B_CONTAINER_OIDS: Record<
  P7bContainerStandard,
  { signedData: string; data: string; label: string; description: string }
> = {
  pkcs7: {
    signedData: '1.2.840.113549.1.7.2',
    data: '1.2.840.113549.1.7.1',
    label: 'PKCS#7 / CMS 标准 (RFC 5652)',
    description: '通用标准 OID (1.2.840.113549.1.7.2)，兼容 Windows、OpenSSL、Java、Nginx、IIS 及国密/国际证书',
  },
  gmt0010: {
    signedData: '1.2.156.10197.6.1.4.2.2',
    data: '1.2.156.10197.6.1.4.2.1',
    label: 'GM/T 0010 国密消息语法',
    description: '国密标准 OID (1.2.156.10197.6.1.4.2.2)，适用于要求严格国密 SignedData 容器标识的网关或密码设备',
  },
}

export const MAX_P7B_CERTIFICATES = 64
export const MAX_P7B_FILE_BYTES = 10 * 1024 * 1024

export interface P7bCertificateItem {
  id: string
  fingerprintSha256: string
  rawDer: Uint8Array
  pem: string
  sourceLabel?: string
  version: number
  serialNumberHex: string
  subjectCn: string
  subjectDn: string
  issuerCn: string
  issuerDn: string
  subjectRawHex: string
  issuerRawHex: string
  algorithm: string
  signatureAlgorithmOid: string
  signatureAlgorithmName: string
  validFrom: string
  validTo: string
  withinValidity: boolean
  isCa: boolean
  pathLenConstraint?: number
  isSelfIssued: boolean
  keyUsages: string[]
  skiHex?: string
  akiKeyIdHex?: string
  role: P7bCertRole
}

export interface P7bChainLinkInfo {
  certId: string
  role: P7bCertRole
  issuerItemId?: string
  issuerSubjectCn?: string
  issuerMissing: boolean
  akiMismatch: boolean
  signatureVerified?: boolean
}

export interface P7bBundleAnalysis {
  totalCount: number
  rootCaCount: number
  subCaCount: number
  endEntityCount: number
  selfSignedLeafCount: number
  links: Record<string, P7bChainLinkInfo>
  missingIssuers: string[]
  warnings: string[]
  detectedOrder: 'root-to-leaf' | 'leaf-to-root' | 'single' | 'custom'
  summaryText: string
}

export interface P7bBuildOptions {
  standard?: P7bContainerStandard
  lineLength?: number
  lineEnding?: 'LF' | 'CRLF'
  pemHeader?: 'PKCS7' | 'CMS'
}

export interface P7bBuildResult {
  der: Uint8Array
  pem: string
  base64: string
  hex: string
  byteLength: number
  certificateCount: number
  standard: P7bContainerStandard
  contentTypeOid: string
  eContentTypeOid: string
}

export type P7bSamplePresetKey =
  | 'ca-user'
  | 'ca-subca-user'
  | 'ca-subca-dual'
  | 'multi-subca-user'
  | 'rsa-ca-subca-user'

export interface P7bSamplePresetMeta {
  key: P7bSamplePresetKey
  label: string
  enLabel: string
  badge: string
  description: string
  enDescription: string
}

export const P7B_SAMPLE_PRESETS: P7bSamplePresetMeta[] = [
  {
    key: 'ca-user',
    label: 'CA + 用户证书',
    enLabel: 'CA + User',
    badge: '2 张 · SM2',
    description: '二级证书链：根 CA 直接签发终端用户证书',
    enDescription: '2-tier chain: Root CA directly issuing an end-entity user certificate',
  },
  {
    key: 'ca-subca-user',
    label: '根 CA + 子 CA + 用户',
    enLabel: 'Root CA + Sub CA + User',
    badge: '3 张 · SM2',
    description: '标准三级证书链：根 CA → 下级签发 CA → 终端用户证书',
    enDescription: '3-tier chain: Root CA → Issuing Sub CA → End-entity User certificate',
  },
  {
    key: 'ca-subca-dual',
    label: '根 CA + 子 CA + 签名/加密双证',
    enLabel: 'Root + Sub CA + Dual SM2',
    badge: '4 张 · 国密双证',
    description: '国密典型交付包：根 CA + 子 CA + 用户签名证书 + 用户加密证书',
    enDescription: 'GM dual-cert bundle: Root CA + Sub CA + SM2 Sign & Encrypt user certificates',
  },
  {
    key: 'multi-subca-user',
    label: '根 CA + 二级 CA + 三级 CA + 用户',
    enLabel: 'Root + 2 Sub CAs + User',
    badge: '4 张 · 四级链',
    description: '多级层次 PKI：根 CA → 策略二级 CA → 签发三级 CA → 用户证书',
    enDescription: '4-tier hierarchy: Root CA → Policy Sub CA → Issuing Sub CA → User certificate',
  },
  {
    key: 'rsa-ca-subca-user',
    label: 'RSA 根 CA + 子 CA + 用户',
    enLabel: 'RSA Root + Sub CA + User',
    badge: '3 张 · RSA 2048',
    description: '国际算法三级链：RSA-2048 根 CA → 子 CA → 用户证书',
    enDescription: 'RSA-2048 3-tier chain: Root CA → Issuing Sub CA → User certificate',
  },
]

const SIGNATURE_OID_NAMES: Record<string, string> = {
  '1.2.156.10197.1.501': 'SM3withSM2',
  '1.2.840.113549.1.1.5': 'SHA1withRSA',
  '1.2.840.113549.1.1.11': 'SHA256withRSA',
  '1.2.840.113549.1.1.12': 'SHA384withRSA',
  '1.2.840.113549.1.1.13': 'SHA512withRSA',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.10045.4.1': 'SHA1withECDSA',
  '1.2.840.10045.4.3.2': 'SHA256withECDSA',
  '1.2.840.10045.4.3.3': 'SHA384withECDSA',
  '1.2.840.10045.4.3.4': 'SHA512withECDSA',
  '1.3.101.112': 'Ed25519',
}

const EC_CURVE_NAMES: Record<string, string> = {
  '1.2.156.10197.1.301': 'SM2',
  '1.2.840.10045.3.1.7': 'ECDSA P-256',
  '1.3.132.0.34': 'ECDSA P-384',
  '1.3.132.0.35': 'ECDSA P-521',
  '1.3.132.0.10': 'ECDSA secp256k1',
}

const KEY_USAGE_LABELS = [
  '数字签名',
  '不可否认',
  '密钥加密',
  '数据加密',
  '密钥协商',
  '证书签发',
  'CRL 签发',
  '仅加密',
  '仅解密',
]

let nextItemSeq = 1

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function sha256Hex(bytes: Uint8Array): string {
  const words: number[] = []
  for (let i = 0; i < bytes.length; i++) {
    words[i >>> 2] = (words[i >>> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8))
  }
  return CryptoJS.SHA256(CryptoJS.lib.WordArray.create(words, bytes.length)).toString(CryptoJS.enc.Hex)
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const arr of arrays) {
    out.set(arr, offset)
    offset += arr.length
  }
  return out
}

function encodeDerLength(length: number): Uint8Array {
  if (length < 0x80) {
    return Uint8Array.of(length)
  }
  const octets: number[] = []
  let remaining = length
  while (remaining > 0) {
    octets.unshift(remaining & 0xff)
    remaining = Math.floor(remaining / 256)
  }
  return Uint8Array.of(0x80 | octets.length, ...octets)
}

function encodeDerTlv(tagByte: number, content: Uint8Array): Uint8Array {
  return concatBytes(Uint8Array.of(tagByte), encodeDerLength(content.length), content)
}

function readOuterSequenceLength(bytes: Uint8Array, offset = 0): number {
  if (offset + 2 > bytes.length || bytes[offset] !== 0x30) return -1
  const lenByte = bytes[offset + 1]
  if (lenByte < 0x80) {
    const total = 2 + lenByte
    return offset + total <= bytes.length ? total : -1
  }
  const numOctets = lenByte & 0x7f
  if (numOctets === 0 || numOctets > 4 || offset + 2 + numOctets > bytes.length || bytes[offset + 2] === 0) {
    return -1
  }
  let contentLen = 0
  for (let i = 0; i < numOctets; i++) {
    contentLen = contentLen * 256 + bytes[offset + 2 + i]
  }
  if (contentLen < 128) return -1
  const total = 2 + numOctets + contentLen
  return offset + total <= bytes.length ? total : -1
}

function formatDn(dn: pkijs.RelativeDistinguishedNames): { full: string; cn: string } {
  const parts: string[] = []
  let cn = ''
  for (const rdn of dn.typesAndValues) {
    const short = DN_OID_SHORT_NAMES[rdn.type] ?? rdn.type
    const rawVal = rdn.value?.valueBlock?.value
    const val = typeof rawVal === 'string' ? rawVal : '#' + bytesToHex(rdn.value.valueBeforeDecodeView)
    if (rdn.type === '2.5.4.3' && !cn) {
      cn = val
    }
    parts.push(`${short}=${val}`)
  }
  const full = parts.join(', ')
  return { full, cn: cn || full || '未命名证书' }
}

function describePublicKey(spki: pkijs.PublicKeyInfo): string {
  const algOid = spki.algorithm.algorithmId
  if (algOid === '1.2.840.113549.1.1.1') {
    try {
      const rsaParsed = asn1js.fromBER(toArrayBuffer(spki.subjectPublicKey.valueBlock.valueHexView))
      if (rsaParsed.offset !== -1 && rsaParsed.result instanceof asn1js.Sequence) {
        const modNode = rsaParsed.result.valueBlock.value[0]
        if (modNode instanceof asn1js.Integer) {
          let modBytes = modNode.valueBlock.valueHexView
          while (modBytes.length > 1 && modBytes[0] === 0) {
            modBytes = modBytes.subarray(1)
          }
          return `RSA ${modBytes.length * 8}`
        }
      }
    } catch {
      // Fallback
    }
    return 'RSA'
  }
  if (algOid === '1.2.840.10045.2.1') {
    const params = spki.algorithm.algorithmParams
    if (params instanceof asn1js.ObjectIdentifier) {
      const curveOid = params.valueBlock.toString()
      return EC_CURVE_NAMES[curveOid] ?? `EC (${curveOid})`
    }
    return 'EC'
  }
  if (algOid === '1.3.101.112') return 'Ed25519'
  return algOid
}

function parseExtensionsInfo(extensions?: pkijs.Extension[]): {
  isCa: boolean
  pathLenConstraint?: number
  keyUsages: string[]
  skiHex?: string
  akiKeyIdHex?: string
} {
  let isCa = false
  let pathLenConstraint: number | undefined
  const keyUsages: string[] = []
  let skiHex: string | undefined
  let akiKeyIdHex: string | undefined

  for (const ext of extensions ?? []) {
    const raw = ext.extnValue.valueBlock.valueHexView
    try {
      if (ext.extnID === '2.5.29.19') {
        const parsed = asn1js.fromBER(toArrayBuffer(raw))
        if (parsed.offset !== -1) {
          const bc = new pkijs.BasicConstraints({ schema: parsed.result })
          isCa = Boolean(bc.cA)
          if (typeof bc.pathLenConstraint === 'number') {
            pathLenConstraint = bc.pathLenConstraint
          } else if (bc.pathLenConstraint && typeof (bc.pathLenConstraint as any).valueBlock?.valueDec === 'number') {
            pathLenConstraint = (bc.pathLenConstraint as any).valueBlock.valueDec
          }
        }
      } else if (ext.extnID === '2.5.29.15') {
        const parsed = asn1js.fromBER(toArrayBuffer(raw))
        if (parsed.offset !== -1 && parsed.result instanceof asn1js.BitString) {
          const bits = parsed.result.valueBlock.valueHexView
          for (let bit = 0; bit < KEY_USAGE_LABELS.length; bit++) {
            const byte = bits[Math.floor(bit / 8)] ?? 0
            if (byte & (0x80 >> (bit % 8))) {
              keyUsages.push(KEY_USAGE_LABELS[bit])
            }
          }
        }
      } else if (ext.extnID === '2.5.29.14') {
        const parsed = asn1js.fromBER(toArrayBuffer(raw))
        if (parsed.offset !== -1 && parsed.result instanceof asn1js.OctetString) {
          skiHex = bytesToHex(parsed.result.valueBlock.valueHexView)
        }
      } else if (ext.extnID === '2.5.29.35') {
        const parsed = asn1js.fromBER(toArrayBuffer(raw))
        if (parsed.offset !== -1 && parsed.result instanceof asn1js.Sequence) {
          for (const child of parsed.result.valueBlock.value) {
            if (child instanceof asn1js.Primitive && child.idBlock.tagClass === 3 && child.idBlock.tagNumber === 0) {
              akiKeyIdHex = bytesToHex(child.valueBlock.valueHexView)
              break
            }
          }
        }
      }
    } catch {
      // Non-fatal extension parsing failure
    }
  }

  return { isCa, pathLenConstraint, keyUsages, skiHex, akiKeyIdHex }
}

function classifyNonCertAsn1(root: asn1js.Sequence): string | null {
  const items = root.valueBlock.value
  // PKCS#12 / PFX: SEQUENCE { version INTEGER(3), authSafe ContentInfo, ... }
  if (
    items.length >= 2 &&
    items[0] instanceof asn1js.Integer &&
    items[0].valueBlock.valueDec === 3 &&
    items[1] instanceof asn1js.Sequence
  ) {
    return '检测到 PFX / PKCS#12 容器文件：请导入公钥证书文件（.cer / .crt / .pem / .der / .p7b）'
  }
  // PKCS#1 RSAPrivateKey / SEC1 ECPrivateKey / PKCS#8 PrivateKeyInfo / EncryptedPrivateKeyInfo
  if (
    (items.length >= 9 && items.every((item) => item instanceof asn1js.Integer)) ||
    (items.length >= 2 && items[0] instanceof asn1js.Integer && items[0].valueBlock.valueDec === 1 && items[1] instanceof asn1js.OctetString) ||
    (items.length >= 3 && items[0] instanceof asn1js.Integer && items[0].valueBlock.valueDec === 0 && items[1] instanceof asn1js.Sequence && items[2] instanceof asn1js.OctetString) ||
    (items.length === 2 && items[0] instanceof asn1js.Sequence && items[1] instanceof asn1js.OctetString)
  ) {
    return '检测到私钥数据：P7B 仅封装公钥证书链（不包含私钥）；如需打包私钥与证书链请使用「PFX / PKCS#12」工具'
  }
  // Signed 3-tuple: distinguish CSR / CRL from Certificate
  if (
    items.length === 3 &&
    items[0] instanceof asn1js.Sequence &&
    items[1] instanceof asn1js.Sequence &&
    items[2] instanceof asn1js.BitString
  ) {
    const tbs = items[0].valueBlock.value
    const timeCandidate = tbs[0] instanceof asn1js.Integer ? tbs[3] : tbs[2]
    if (timeCandidate instanceof asn1js.UTCTime || timeCandidate instanceof asn1js.GeneralizedTime) {
      return '检测到 CRL（证书吊销列表），请提供 X.509 证书文件'
    }
    if (
      tbs.length >= 3 &&
      tbs[0] instanceof asn1js.Integer &&
      tbs[0].valueBlock.valueDec === 0 &&
      tbs[1] instanceof asn1js.Sequence &&
      tbs[2] instanceof asn1js.Sequence &&
      !(tbs[3] instanceof asn1js.Sequence)
    ) {
      return '检测到 CSR（PKCS#10 证书申请文件），请提供已签发的 X.509 证书'
    }
  }
  return null
}

function isSignedDataOid(oid: string): boolean {
  return (
    oid === P7B_CONTAINER_OIDS.pkcs7.signedData ||
    oid === P7B_CONTAINER_OIDS.gmt0010.signedData
  )
}

/**
 * 从现有 PKCS#7 / CMS / GM SignedData DER 字节中提取所有 X.509 证书原始 DER
 */
export function extractCertDersFromP7bBytes(bytes: Uint8Array): {
  certDers: Uint8Array[]
  standard: P7bContainerStandard
} | null {
  const parsed = asn1js.fromBER(toArrayBuffer(bytes))
  if (parsed.offset !== bytes.length || !(parsed.result instanceof asn1js.Sequence)) {
    return null
  }
  const outer = parsed.result.valueBlock.value
  if (outer.length < 2 || !(outer[0] instanceof asn1js.ObjectIdentifier)) {
    return null
  }
  const oid = outer[0].valueBlock.toString()
  if (!isSignedDataOid(oid)) {
    if (oid === '1.2.840.113549.1.7.3' || oid === '1.2.156.10197.6.1.4.2.3') {
      throw new Error('检测到数字信封 (EnvelopedData)，而非 P7B 证书包 (SignedData)')
    }
    return null
  }

  const standard: P7bContainerStandard = oid === P7B_CONTAINER_OIDS.gmt0010.signedData ? 'gmt0010' : 'pkcs7'
  const explicitContent = outer[1]
  if (
    explicitContent.idBlock.tagClass !== 3 ||
    explicitContent.idBlock.tagNumber !== 0 ||
    !('value' in explicitContent.valueBlock) ||
    !Array.isArray(explicitContent.valueBlock.value) ||
    !(explicitContent.valueBlock.value[0] instanceof asn1js.Sequence)
  ) {
    throw new Error('无效的 PKCS#7 SignedData 结构')
  }

  const signedDataSeq = explicitContent.valueBlock.value[0] as asn1js.Sequence
  const certDers: Uint8Array[] = []
  for (const field of signedDataSeq.valueBlock.value) {
    // certificates [0] IMPLICIT CertificateSet
    if (field instanceof asn1js.Constructed && field.idBlock.tagClass === 3 && field.idBlock.tagNumber === 0) {
      const children = field.valueBlock.value
      for (const certNode of children) {
        if (certNode instanceof asn1js.Sequence) {
          const rawView = certNode.valueBeforeDecodeView
          certDers.push(new Uint8Array(rawView.buffer.slice(rawView.byteOffset, rawView.byteOffset + rawView.byteLength)))
        }
      }
    }
  }

  if (!certDers.length) {
    throw new Error('该 P7B / PKCS#7 文件中未包含任何 X.509 证书')
  }
  return { certDers, standard }
}

/**
 * 解析单张 X.509 证书 DER 并保留其精确原始字节
 */
export function parseSingleCertificateDer(derBytes: Uint8Array, sourceLabel?: string): P7bCertificateItem {
  if (!derBytes.length) {
    throw new Error('证书内容为空')
  }
  const outerLen = readOuterSequenceLength(derBytes, 0)
  if (outerLen !== derBytes.length) {
    throw new Error('无效的 ASN.1 DER 编码结构或包含多余字节')
  }

  const parsed = asn1js.fromBER(toArrayBuffer(derBytes))
  if (parsed.offset !== derBytes.length || !(parsed.result instanceof asn1js.Sequence)) {
    throw new Error('无效的 X.509 证书 ASN.1 结构')
  }

  const nonCertReason = classifyNonCertAsn1(parsed.result)
  if (nonCertReason) {
    throw new Error(nonCertReason)
  }

  let cert: pkijs.Certificate
  try {
    cert = new pkijs.Certificate({ schema: parsed.result })
  } catch {
    throw new Error('无法解析为有效的 X.509 证书结构')
  }

  const tbsNode = parsed.result.valueBlock.value[0]
  if (!(tbsNode instanceof asn1js.Sequence)) {
    throw new Error('X.509 TBSCertificate 结构缺失')
  }

  const rawDer = Uint8Array.from(derBytes)
  const pem = formatMaterial(rawDer, { encoding: 'base64', header: 'CERTIFICATE', lineLength: 64 })
  const fingerprintSha256 = sha256Hex(rawDer)
  const subjectInfo = formatDn(cert.subject)
  const issuerInfo = formatDn(cert.issuer)

  const subjectSchema = cert.subject.toSchema()
  const issuerSchema = cert.issuer.toSchema()
  const subjectRawHex = bytesToHex(
    subjectSchema.valueBeforeDecodeView.byteLength
      ? subjectSchema.valueBeforeDecodeView
      : new Uint8Array(subjectSchema.toBER(false))
  )
  const issuerRawHex = bytesToHex(
    issuerSchema.valueBeforeDecodeView.byteLength
      ? issuerSchema.valueBeforeDecodeView
      : new Uint8Array(issuerSchema.toBER(false))
  )

  let serialBytes = cert.serialNumber.valueBlock.valueHexView
  while (serialBytes.length > 1 && serialBytes[0] === 0x00) {
    serialBytes = serialBytes.subarray(1)
  }
  const serialNumberHex = bytesToHex(serialBytes).toUpperCase() || '00'

  const sigOid = cert.signatureAlgorithm.algorithmId
  const signatureAlgorithmName = SIGNATURE_OID_NAMES[sigOid] ?? sigOid
  const algorithm = describePublicKey(cert.subjectPublicKeyInfo)
  const extInfo = parseExtensionsInfo(cert.extensions)
  const isSelfIssued = subjectRawHex === issuerRawHex
  const now = new Date()
  const validFromDate = cert.notBefore.value
  const validToDate = cert.notAfter.value
  const withinValidity = now >= validFromDate && now <= validToDate

  const role: P7bCertRole = isSelfIssued
    ? extInfo.isCa || extInfo.keyUsages.includes('证书签发')
      ? 'root-ca'
      : 'self-signed'
    : extInfo.isCa
      ? 'sub-ca'
      : 'user'

  return {
    id: `cert-${nextItemSeq++}-${fingerprintSha256.slice(0, 8)}`,
    fingerprintSha256,
    rawDer,
    pem,
    sourceLabel,
    version: cert.version + 1,
    serialNumberHex,
    subjectCn: subjectInfo.cn,
    subjectDn: subjectInfo.full,
    issuerCn: issuerInfo.cn,
    issuerDn: issuerInfo.full,
    subjectRawHex,
    issuerRawHex,
    algorithm,
    signatureAlgorithmOid: sigOid,
    signatureAlgorithmName,
    validFrom: validFromDate.toISOString(),
    validTo: validToDate.toISOString(),
    withinValidity,
    isCa: extInfo.isCa,
    pathLenConstraint: extInfo.pathLenConstraint,
    isSelfIssued,
    keyUsages: extInfo.keyUsages,
    skiHex: extInfo.skiHex,
    akiKeyIdHex: extInfo.akiKeyIdHex,
    role,
  }
}

function parseBinaryDerOrP7b(bytes: Uint8Array, sourceLabel?: string): P7bCertificateItem[] {
  if (!bytes.length) {
    throw new Error('输入数据为空')
  }
  if (bytes.length > MAX_P7B_FILE_BYTES) {
    throw new Error('单个证书或证书包大小不能超过 10 MB')
  }

  // 1. Check if it is an existing P7B / PKCS#7 SignedData
  const extractedP7b = extractCertDersFromP7bBytes(bytes)
  if (extractedP7b) {
    if (extractedP7b.certDers.length > MAX_P7B_CERTIFICATES) {
      throw new Error(`最多支持导入 ${MAX_P7B_CERTIFICATES} 张证书`)
    }
    return extractedP7b.certDers.map((der) => parseSingleCertificateDer(der, sourceLabel))
  }

  // 2. Check single or concatenated DER SEQUENCE certificates
  const firstLen = readOuterSequenceLength(bytes, 0)
  if (firstLen === bytes.length) {
    return [parseSingleCertificateDer(bytes, sourceLabel)]
  }
  if (firstLen > 0 && firstLen < bytes.length) {
    const slices: Uint8Array[] = []
    let offset = 0
    while (offset < bytes.length) {
      const seqLen = readOuterSequenceLength(bytes, offset)
      if (seqLen <= 0) {
        throw new Error('无效的串联 DER 证书数据或包含多余字节')
      }
      slices.push(bytes.subarray(offset, offset + seqLen))
      offset += seqLen
      if (slices.length > MAX_P7B_CERTIFICATES) {
        throw new Error(`最多支持导入 ${MAX_P7B_CERTIFICATES} 张证书`)
      }
    }
    return slices.map((slice) => parseSingleCertificateDer(slice, sourceLabel))
  }

  throw new Error('无法识别为有效的 X.509 证书或 P7B 结构')
}

function normalizeTextChunkToBytes(chunk: string): Uint8Array {
  const trimmed = chunk.trim()
  // Support colon-separated hex (e.g. 30:82:03:...)
  if (/^(?:0x)?[0-9a-fA-F]{2}(?:[\s:]+[0-9a-fA-F]{2})+$/.test(trimmed) && trimmed.includes(':')) {
    return decodeMaterial(trimmed.replace(/0x/gi, '').replace(/[\s:]+/g, ''), 'hex')
  }
  return decodeMaterial(trimmed, 'auto')
}

/**
 * 从粘贴文本解析一张或多张证书（支持多段 PEM、PKCS7 PEM、Base64、HEX 及空行分隔的多段 Base64/HEX）
 */
export function parseCertificatesFromText(text: string, sourceLabel = '粘贴文本'): P7bCertificateItem[] {
  const trimmed = text.trim()
  if (!trimmed) {
    throw new Error('请粘贴证书内容（支持 PEM、Base64 或 HEX 格式）')
  }

  if (trimmed.includes('-----BEGIN ')) {
    const pemPattern = /-----BEGIN ([A-Z0-9]+(?:[ -][A-Z0-9]+)*)-----[\s\S]*?-----END \1-----/g
    const matches = Array.from(trimmed.matchAll(pemPattern))
    if (!matches.length) {
      throw new Error('PEM 头尾标签不完整或不匹配（请检查 -----BEGIN ...----- 与 -----END ...-----）')
    }
    const leftover = trimmed.replace(pemPattern, '').trim()
    if (leftover) {
      throw new Error('PEM 文本中包含未闭合标签或多余内容')
    }
    if (matches.length > MAX_P7B_CERTIFICATES) {
      throw new Error(`最多支持导入 ${MAX_P7B_CERTIFICATES} 张证书`)
    }

    const results: P7bCertificateItem[] = []
    for (const block of matches) {
      const label = block[1]
      if (label.includes('PRIVATE KEY')) {
        throw new Error('检测到私钥块 (' + label + ')：P7B 仅封装公钥证书链（不含私钥）；如需封装私钥与证书链请使用「PFX / PKCS#12」工具')
      }
      if (label.includes('CERTIFICATE REQUEST')) {
        throw new Error('检测到 CSR 证书申请块 (' + label + ')，请粘贴已签发的证书内容')
      }
      if (label.includes('CRL')) {
        throw new Error('检测到 CRL 吊销列表块 (' + label + ')，请粘贴 X.509 证书内容')
      }

      const der = decodeMaterial(block[0], 'pem')
      if (label === 'PKCS7' || label === 'CMS') {
        const extracted = extractCertDersFromP7bBytes(der)
        if (!extracted) {
          throw new Error(`无效的 ${label} 证书包内容`)
        }
        for (const certDer of extracted.certDers) {
          results.push(parseSingleCertificateDer(certDer, sourceLabel))
        }
      } else if (label === 'TRUSTED CERTIFICATE') {
        const seqLen = readOuterSequenceLength(der, 0)
        if (seqLen <= 0) throw new Error('无效的 TRUSTED CERTIFICATE 内容')
        results.push(parseSingleCertificateDer(der.subarray(0, seqLen), sourceLabel))
      } else if (label === 'CERTIFICATE' || label === 'X509 CERTIFICATE') {
        results.push(parseSingleCertificateDer(der, sourceLabel))
      } else {
        throw new Error(`不支持的 PEM 标签类型: ${label}`)
      }
    }

    if (results.length > MAX_P7B_CERTIFICATES) {
      throw new Error(`最多支持导入 ${MAX_P7B_CERTIFICATES} 张证书`)
    }
    return results
  }

  // Non-PEM: first try decoding as a single Base64 / Hex block
  try {
    const singleBytes = normalizeTextChunkToBytes(trimmed)
    return parseBinaryDerOrP7b(singleBytes, sourceLabel)
  } catch (singleErr) {
    // If multiple Base64 or Hex blocks were separated by blank lines, parse each paragraph
    const paragraphs = trimmed.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean)
    if (paragraphs.length > 1) {
      if (paragraphs.length > MAX_P7B_CERTIFICATES) {
        throw new Error(`最多支持导入 ${MAX_P7B_CERTIFICATES} 张证书`)
      }
      return paragraphs.flatMap((para, idx) => {
        try {
          return parseBinaryDerOrP7b(normalizeTextChunkToBytes(para), `${sourceLabel} #${idx + 1}`)
        } catch (paraErr) {
          throw new Error(`第 ${idx + 1} 段证书解析失败：${(paraErr as Error).message}`)
        }
      })
    }
    throw singleErr
  }
}

/**
 * 从二进制或文本文件字节解析证书（自动识别 DER / PEM / Base64 / HEX / P7B）
 */
export function parseCertificatesFromBytes(bytes: Uint8Array, filename = '证书文件'): P7bCertificateItem[] {
  if (!bytes.length) {
    throw new Error('文件内容为空')
  }
  if (bytes.length > MAX_P7B_FILE_BYTES) {
    throw new Error('文件大小不能超过 10 MB')
  }

  // Fast binary DER / P7B check when starting with SEQUENCE 0x30
  if (bytes[0] === 0x30 && readOuterSequenceLength(bytes, 0) > 0) {
    try {
      return parseBinaryDerOrP7b(bytes, filename)
    } catch (err) {
      // Surface explicit non-certificate errors (private key, CSR, CRL, PFX, empty P7B)
      const msg = (err as Error).message
      if (msg.includes('检测到') || msg.includes('P7B')) {
        throw err
      }
    }
  }

  let text = ''
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
  } catch {
    return parseBinaryDerOrP7b(bytes, filename)
  }

  if (!text) {
    throw new Error('文件内容为空')
  }
  return parseCertificatesFromText(text, filename)
}

export async function parseCertificatesFromFile(file: File): Promise<P7bCertificateItem[]> {
  if (file.size === 0) {
    throw new Error(`${file.name}：文件内容为空`)
  }
  if (file.size > MAX_P7B_FILE_BYTES) {
    throw new Error(`${file.name}：文件不能超过 10 MB`)
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    return parseCertificatesFromBytes(bytes, file.name)
  } catch (err) {
    throw new Error(`${file.name}：${(err as Error).message}`)
  }
}

/**
 * 根据整个列表上下文重新刷新证书角色（兼容未携带 BasicConstraints 的 v1 CA 证书）并分析链拓扑
 */
export function analyzeCertificateBundle(items: P7bCertificateItem[]): P7bBundleAnalysis {
  const issuesOtherSet = new Set<string>()
  for (const candidate of items) {
    const issuesAnother = items.some(
      (other) =>
        other.id !== candidate.id &&
        !other.isSelfIssued &&
        other.issuerRawHex === candidate.subjectRawHex
    )
    if (issuesAnother) {
      issuesOtherSet.add(candidate.id)
    }
  }

  const links: Record<string, P7bChainLinkInfo> = {}
  let rootCaCount = 0
  let subCaCount = 0
  let endEntityCount = 0
  let selfSignedLeafCount = 0
  const missingIssuerSet = new Set<string>()
  const warnings: string[] = []

  for (const item of items) {
    const actsAsCa = item.isCa || issuesOtherSet.has(item.id) || (item.isSelfIssued && item.keyUsages.includes('证书签发'))
    const role: P7bCertRole = item.isSelfIssued
      ? actsAsCa
        ? 'root-ca'
        : 'self-signed'
      : actsAsCa
        ? 'sub-ca'
        : 'user'
    item.role = role

    if (role === 'root-ca') rootCaCount++
    else if (role === 'sub-ca') subCaCount++
    else if (role === 'self-signed') selfSignedLeafCount++
    else endEntityCount++

    if (item.isSelfIssued) {
      links[item.id] = {
        certId: item.id,
        role,
        issuerMissing: false,
        akiMismatch: false,
      }
      continue
    }

    const subjectMatches = items.filter(
      (other) => other.id !== item.id && other.subjectRawHex === item.issuerRawHex
    )
    let matchedIssuer = subjectMatches[0]
    let akiMismatch = false
    if (subjectMatches.length > 0 && item.akiKeyIdHex) {
      const exactKeyMatch = subjectMatches.find((other) => other.skiHex && other.skiHex === item.akiKeyIdHex)
      if (exactKeyMatch) {
        matchedIssuer = exactKeyMatch
      } else if (subjectMatches.every((other) => other.skiHex && other.skiHex !== item.akiKeyIdHex)) {
        akiMismatch = true
      }
    }

    if (!matchedIssuer) {
      missingIssuerSet.add(item.issuerCn)
      links[item.id] = {
        certId: item.id,
        role,
        issuerMissing: true,
        akiMismatch: false,
      }
    } else {
      links[item.id] = {
        certId: item.id,
        role,
        issuerItemId: matchedIssuer.id,
        issuerSubjectCn: matchedIssuer.subjectCn,
        issuerMissing: false,
        akiMismatch,
      }
    }
  }

  const expiredItems = items.filter((item) => !item.withinValidity)
  if (expiredItems.length > 0) {
    warnings.push(
      `列表中有 ${expiredItems.length} 张证书不在当前有效期内（${expiredItems.map((i) => i.subjectCn).join('、')}）`
    )
  }

  const akiMismatches = items.filter((item) => links[item.id]?.akiMismatch)
  if (akiMismatches.length > 0) {
    warnings.push(
      `部分证书的 AKI 与签发者 SKI 密钥标识不一致（${akiMismatches.map((i) => i.subjectCn).join('、')}），请确认是否为同一批次 CA 密钥签发`
    )
  }

  // Detect current ordering style
  let detectedOrder: P7bBundleAnalysis['detectedOrder'] = 'custom'
  if (items.length <= 1) {
    detectedOrder = 'single'
  } else {
    const indexById = new Map(items.map((item, idx) => [item.id, idx]))
    const linkedPairs = items
      .map((item) => ({ childIdx: indexById.get(item.id)!, parentId: links[item.id]?.issuerItemId }))
      .filter((p): p is { childIdx: number; parentId: string } => p.parentId !== undefined)
    if (linkedPairs.length > 0) {
      const allParentBeforeChild = linkedPairs.every((p) => indexById.get(p.parentId)! < p.childIdx)
      const allChildBeforeParent = linkedPairs.every((p) => p.childIdx < indexById.get(p.parentId)!)
      if (allParentBeforeChild) detectedOrder = 'root-to-leaf'
      else if (allChildBeforeParent) detectedOrder = 'leaf-to-root'
    }
  }

  const parts: string[] = []
  if (rootCaCount) parts.push(`根 CA ${rootCaCount} 张`)
  if (subCaCount) parts.push(`子 CA ${subCaCount} 张`)
  if (endEntityCount) parts.push(`终端/用户证书 ${endEntityCount} 张`)
  if (selfSignedLeafCount) parts.push(`自签终端证书 ${selfSignedLeafCount} 张`)
  const summaryText = items.length ? `共 ${items.length} 张证书（${parts.join(' + ')}）` : '尚未添加证书'

  return {
    totalCount: items.length,
    rootCaCount,
    subCaCount,
    endEntityCount,
    selfSignedLeafCount,
    links,
    missingIssuers: Array.from(missingIssuerSet),
    warnings,
    detectedOrder,
    summaryText,
  }
}

/**
 * 按证书链层级自动排序：
 * - 'root-to-leaf': 根 CA → 子 CA（按层级从浅到深）→ 用户/终端证书
 * - 'leaf-to-root': 用户/终端证书 → 子 CA（从签发者向上）→ 根 CA
 */
export function sortCertificatesByChain(
  items: P7bCertificateItem[],
  direction: 'root-to-leaf' | 'leaf-to-root'
): P7bCertificateItem[] {
  if (items.length <= 1) return [...items]
  const analysis = analyzeCertificateBundle(items)
  const byId = new Map(items.map((item) => [item.id, item]))
  const origIdx = new Map(items.map((item, idx) => [item.id, idx]))

  // Depth from root/topmost ancestor: Root CA = 0, Sub CA Level 1 = 1, Sub CA Level 2 = 2, Leaf = parentDepth + 1 (boosted after CAs if needed)
  const depthMemo = new Map<string, number>()
  const visiting = new Set<string>()
  const getDepth = (id: string): number => {
    if (depthMemo.has(id)) return depthMemo.get(id)!
    if (visiting.has(id)) return 0
    visiting.add(id)
    const parentId = analysis.links[id]?.issuerItemId
    const depth = parentId && byId.has(parentId) ? getDepth(parentId) + 1 : 0
    visiting.delete(id)
    depthMemo.set(id, depth)
    return depth
  }

  const roleRankRootFirst: Record<P7bCertRole, number> = {
    'root-ca': 0,
    'sub-ca': 1,
    user: 2,
    'self-signed': 3,
  }

  const sorted = [...items].sort((a, b) => {
    const depthA = getDepth(a.id)
    const depthB = getDepth(b.id)
    const rankA = roleRankRootFirst[a.role]
    const rankB = roleRankRootFirst[b.role]

    if (direction === 'root-to-leaf') {
      if (rankA !== rankB) return rankA - rankB
      if (depthA !== depthB) return depthA - depthB
      return origIdx.get(a.id)! - origIdx.get(b.id)!
    } else {
      if (rankA !== rankB) return rankB - rankA
      if (depthA !== depthB) return depthB - depthA
      return origIdx.get(a.id)! - origIdx.get(b.id)!
    }
  })

  return sorted
}

/**
 * 构建标准退化型 PKCS#7 / CMS SignedData (.p7b) 容器
 * 严格保留每张证书的原始 DER 字节（零重编码失真），按传入列表顺序写入 certificates [0] IMPLICIT
 */
export function createP7bBundle(
  items: ReadonlyArray<{ rawDer: Uint8Array }>,
  options: P7bBuildOptions = {}
): P7bBuildResult {
  if (!items.length) {
    throw new Error('请至少添加 1 张证书后再生成 P7B')
  }
  if (items.length > MAX_P7B_CERTIFICATES) {
    throw new Error(`单次最多支持封装 ${MAX_P7B_CERTIFICATES} 张证书`)
  }

  const standard = options.standard ?? 'pkcs7'
  const oids = P7B_CONTAINER_OIDS[standard]
  const lineLength = options.lineLength ?? 64
  const lineEnding = options.lineEnding ?? 'LF'
  const pemHeader = options.pemHeader ?? 'PKCS7'

  for (let i = 0; i < items.length; i++) {
    const rawDer = items[i].rawDer
    if (!rawDer?.length || readOuterSequenceLength(rawDer, 0) !== rawDer.length) {
      throw new Error(`第 ${i + 1} 张证书不是有效的 ASN.1 DER 编码`)
    }
  }

  // SignedData ::= SEQUENCE {
  //   version INTEGER (1),
  //   digestAlgorithms SET OF AlgorithmIdentifier {},
  //   encapContentInfo SEQUENCE { eContentType OID },
  //   certificates [0] IMPLICIT CertificateSet,
  //   signerInfos SET OF SignerInfo {}
  // }
  const versionDer = new Uint8Array(new asn1js.Integer({ value: 1 }).toBER(false))
  const emptySetDer = Uint8Array.of(0x31, 0x00)
  const encapContentInfoDer = new Uint8Array(
    new asn1js.Sequence({
      value: [new asn1js.ObjectIdentifier({ value: oids.data })],
    }).toBER(false)
  )
  const certSetContent = concatBytes(...items.map((item) => item.rawDer))
  const certificatesImplicit0Der = encodeDerTlv(0xa0, certSetContent)

  const signedDataDer = encodeDerTlv(
    0x30,
    concatBytes(versionDer, emptySetDer, encapContentInfoDer, certificatesImplicit0Der, emptySetDer)
  )

  const contentTypeOidDer = new Uint8Array(
    new asn1js.ObjectIdentifier({ value: oids.signedData }).toBER(false)
  )
  const explicitSignedDataDer = encodeDerTlv(0xa0, signedDataDer)
  const der = encodeDerTlv(0x30, concatBytes(contentTypeOidDer, explicitSignedDataDer))

  const pem = formatMaterial(der, {
    encoding: 'base64',
    header: pemHeader,
    lineLength,
    lineEnding,
  })
  const base64 = lineLength > 0
    ? formatMaterial(der, { encoding: 'base64', lineLength, lineEnding })
    : bytesToBase64(der)
  const hex = formatMaterial(der, {
    encoding: 'hex',
    lineLength: lineLength > 0 ? lineLength : 0,
    lineEnding,
    uppercase: true,
  })

  return {
    der,
    pem,
    base64,
    hex,
    byteLength: der.length,
    certificateCount: items.length,
    standard,
    contentTypeOid: oids.signedData,
    eContentTypeOid: oids.data,
  }
}

// ============================================================================
// 内置示例样本生成（同步零延迟，覆盖二级链 / 三级链 / 国密双证 / 四级链 / RSA 三级链）
// ============================================================================

const SAMPLE_SM2_KEYS = {
  root: '3945208f7b2144b13f36e38ac6d39f95889393692860b51a42fb81ef4df7c5b8',
  sub1: '58892b807074f53fbf67288a1dfaa1ac313455fe60355affd743789b76817c30',
  sub2: '1f7a4b92c6508341e93275a4b80163d95c2e4819a07b63512894f0c1d2e3a4b5',
  userSign: '6c01f2b3a4d5e6f708192a3b4c5d6e7f1a2b3c4d5e6f708192a3b4c5d6e7f809',
  userEnc: '2d4e6f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c',
} as const

// Authentic pre-verified RSA-2048 3-tier chain (Root CA -> Sub CA -> User, valid 2025-01-01 to 2035-01-01)
const SAMPLE_RSA_B64 = {
  root:
    'MIIDhjCCAm6gAwIBAgICEAEwDQYJKoZIhvcNAQELBQAwZDELMAkGA1UEBhMCQ04xHzAdBgNVBAoMFkV4YW1wbGUgVHJ1c3QgU2VydmljZXMxGTAXBgNVBAsMEFBLSSBUcnVzdCBBbmNob3IxGTAXBgNVBAMMEERlbW8gUlNBIFJvb3QgQ0EwHhcNMjUwMTAxMDAwMDAwWhcNMzUwMTAxMDAwMDAwWjBkMQswCQYDVQQGEwJDTjEfMB0GA1UECgwWRXhhbXBsZSBUcnVzdCBTZXJ2aWNlczEZMBcGA1UECwwQUEtJIFRydXN0IEFuY2hvcjEZMBcGA1UEAwwQRGVtbyBSU0EgUm9vdCBDQTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANZPqg7xg7qOq3KORBGEoD+eqTSVNf/7YgLhXOYYyD8rLoH8UlQoVBgyp3tsaiY8bSDy43zl4MlmHvbU+y9ZD7MsZMmJO5b3QuhXDogUI4NO8HSU3HplsTlMgcOPQs/1WPXJglj1cy7SZRTpnnyVZ/8IQKBssDMSagKUosbniUWQWmMqtEA50qfGP7+yyk/OTZ2KmxRlGAj5MVu4siLnblvCJCyvrdBTRb3sca+aZJ+Xtjzj7+BNcy43JsNmI5eTII43wdWkyz27J5XMzL9OioS48gNuOYdK9cTEh743T4s3QWT2Iv+EiFWeWhF9q69XrcOoCV5TEXR7sj2BmfoRNlkCAwEAAaNCMEAwHQYDVR0OBBYEFLjI+dpQJoX+4QdFXL63b46hTckVMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMA0GCSqGSIb3DQEBCwUAA4IBAQAs9igVYK1h7xO5gEZtgHZ5rkS5C8TqSTlFj76aHBqR5dSEWevu7wvxgpnfviO5vKfxaXSGEDhcrn57TRb3K0rKEb3iQHWnPSd/9GJ+DEHhk9Na2pSsaBHUoohvyN1hVap4h6J7rJocns/RIFlkt3HD3Fs5Dz8BL3yCNq6jBV3VhzEXJMpwpqzYjCfSZFVX5ybAv1uYo/B5R8w0YlZBBZIeblIaPGS+NyVsZoe5/6+GNO52uS0P9mjZYmV22iY0FxxcOqmx1epafcrh4XFy8auAidvCacwMEQquTSQS5znZJBTkNhf7SFcjg7OPtEks1KxbqSYzk0E8vK0tPk1VLP1M',
  sub:
    'MIIDrjCCApagAwIBAgICIAEwDQYJKoZIhvcNAQELBQAwZDELMAkGA1UEBhMCQ04xHzAdBgNVBAoMFkV4YW1wbGUgVHJ1c3QgU2VydmljZXMxGTAXBgNVBAsMEFBLSSBUcnVzdCBBbmNob3IxGTAXBgNVBAMMEERlbW8gUlNBIFJvb3QgQ0EwHhcNMjUwMTAxMDAwMDAwWhcNMzUwMTAxMDAwMDAwWjBoMQswCQYDVQQGEwJDTjEfMB0GA1UECgwWRXhhbXBsZSBUcnVzdCBTZXJ2aWNlczEWMBQGA1UECwwNSXNzdWluZyBDQSBHMTEgMB4GA1UEAwwXRGVtbyBSU0EgSXNzdWluZyBTdWIgQ0EwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCl01e4FeIsXhqdSeQ9m4JZFGAW+qc0iB10KMkdxXVoRqeM3jyJ0Kt/qiOzuxstswgHDX1Lp97MhhKUh2BXP5mEHnKX7sHIjRlraiK0OtYTTK6717mhAay6zLr+itF4DCLar8qKEnHkPBFHkN9pEYeLdY5tt69EoQkf+oQGCgUpCu7vo+hTY/TJP1RjxX8X0dL6fRer2q1SKFPLmkv8xIMa50J2rCPMAKIrcELZrMwQiZfW8l1GD3xhJE54MuW4W3kq76dHQ+KHruEB/RNe59dN6CxWidvqXDCIaorugPrWM/xD4H51g00rYqEq780X0McJKKKocCB+A9Dq7B3YDUlTAgMBAAGjZjBkMB8GA1UdIwQYMBaAFLjI+dpQJoX+4QdFXL63b46hTckVMB0GA1UdDgQWBBTNOQxrRAA8ORlEsZdJPhmOPxpVQzASBgNVHRMBAf8ECDAGAQH/AgEAMA4GA1UdDwEB/wQEAwIBBjANBgkqhkiG9w0BAQsFAAOCAQEAetupqgrfsJ6ur/xX0O6Pvcv3nU8x53szsOMxGdqudEG7arlAhH3D3+rX27kDONbkAqo60Fqzw4Ogylzxeqi1BijTKpdwF6BQWXBGF7ewi9T0cKBySunJ7qJ+RakfYK4g9Zxdo4GMSqdRSlrC3IpsRaBVDLo2WcyjFezpJ5rM+c6ITmRJMcxuwhQzlsPVEqan/wYCs65WnHlBP4uCubXuR4/jP54RWY92lEKn3MpP+SbOJtj2XiGkIilMt8VCQYhqG+jqm5XPBqAU5WKpfBLyjYcDD15/03X/Q3GKTDSKbi4cEE3vxXYNeATJz0wDGTZNcfhhB1ntG/1ibqwDZXrkPg==',
  user:
    'MIIDozCCAougAwIBAgICMAEwDQYJKoZIhvcNAQELBQAwaDELMAkGA1UEBhMCQ04xHzAdBgNVBAoMFkV4YW1wbGUgVHJ1c3QgU2VydmljZXMxFjAUBgNVBAsMDUlzc3VpbmcgQ0EgRzExIDAeBgNVBAMMF0RlbW8gUlNBIElzc3VpbmcgU3ViIENBMB4XDTI1MDEwMTAwMDAwMFoXDTM1MDEwMTAwMDAwMFowXzELMAkGA1UEBhMCQ04xFTATBgNVBAoMDEV4YW1wbGUgQ29ycDEdMBsGA1UECwwUU2VjdXJpdHkgRW5naW5lZXJpbmcxGjAYBgNVBAMMEWFsaWNlQGV4YW1wbGUuY29tMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAg4DKBIuQ8kio2BXgDwDISZGiwB39H37GY1oMIRprDrvjO37sxCIxV5viCIbNkHGbKlP0rZ9v6XG6mZgqGUlw6cuPNNcURt18bY1x1mW2gv5L62YeJugvatuEC+xs7RRUtwKA7qqC/DkM4c5PAzsAEZHOAp5zhRFK9yUWURygq/Q5xy1CccspyEVA4YLefy1kEXGEsBXUfKb3UCs0xB4cgITbDZNbnKYzcHUSC7HrI0pdcqzk/vG+APyhIhHiWLKsw3jEHYxw3in7lmsk7rUPerx5xXLrxDSCXSRaKDeWo2k+CAJBV1FcDAKrlK/g+HZfAn2ni/z7QBNDlDBGpP6XxwIDAQABo2AwXjAfBgNVHSMEGDAWgBTNOQxrRAA8ORlEsZdJPhmOPxpVQzAdBgNVHQ4EFgQUa3DiFti25Z0ybH8IChw8ncCbK+8wDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCBaAwDQYJKoZIhvcNAQELBQADggEBAESBLBT+AProKXFmTAxYQsilQutzeuleyyAfvfbkxMtGV6LTMTOq/6z8QBDZb1gAYlaTyuWF1pUwdu0hz26jfQdoAesL3ocZq4BxaVIfffrMP47AR95m3nGaYHtdLF4XlDPIWCwC97dxx/ZR7XD4EyXq/OOxNAQs2xmgDTZ3CY+37LN2uFFHUZy7U5Hu0IxGvoxCIjN2v1SCbXCMpv/Td1tcGZP8boVH74JGJxlUBHvIMZGg5oggv/1SPYONlVOYpwP+xBdhvei48KM54DzbYC1TlhFj59FcDsg/mHdoHiX4XyA86x/PottTNC3xQA5TsWOCkkIhtt0txr2kPCwyxkU=',
} as const

function buildSampleDn(rdns: [string, string][]): pkijs.RelativeDistinguishedNames {
  const sets = rdns.map(([oid, val]) => {
    const attr = new pkijs.AttributeTypeAndValue({
      type: oid,
      value:
        oid === '2.5.4.6'
          ? new asn1js.PrintableString({ value: val })
          : new asn1js.Utf8String({ value: val }),
    })
    return new asn1js.Set({ value: [attr.toSchema()] })
  })
  const seqDer = new Uint8Array(new asn1js.Sequence({ value: sets }).toBER(false))
  return new pkijs.RelativeDistinguishedNames({ schema: asn1js.fromBER(toArrayBuffer(seqDer)).result })
}

function buildSm2IdentityMaterial(privateHex: string) {
  const pubHex = sm2.getPublicKeyFromPrivateKey(privateHex)
  const pubBytes = decodeMaterial(pubHex, 'hex')
  const spkiSeq = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [
          new asn1js.ObjectIdentifier({ value: '1.2.840.10045.2.1' }),
          new asn1js.ObjectIdentifier({ value: '1.2.156.10197.1.301' }),
        ],
      }),
      new asn1js.BitString({ valueHex: toArrayBuffer(pubBytes) }),
    ],
  })
  const spki = new pkijs.PublicKeyInfo({ schema: asn1js.fromBER(spkiSeq.toBER(false)).result })
  const sm3Digest = decodeMaterial(sm3(Array.from(pubBytes)), 'hex')
  const skiBytes = sm3Digest.subarray(sm3Digest.length - 20)
  return { privateHex, pubHex, spki, skiBytes }
}

function encodeKeyUsageBits(bits: number[]): ArrayBuffer {
  const maxBit = Math.max(...bits)
  const byteLen = Math.floor(maxBit / 8) + 1
  const arr = new Uint8Array(byteLen)
  for (const b of bits) {
    arr[Math.floor(b / 8)] |= 0x80 >> (b % 8)
  }
  const lastByte = arr[byteLen - 1]
  let unusedBits = 0
  while (unusedBits < 8 && (lastByte & (1 << unusedBits)) === 0) {
    unusedBits++
  }
  return new asn1js.BitString({ unusedBits, valueHex: toArrayBuffer(arr) }).toBER(false)
}

function makeSm2CertDer(params: {
  serial: number[]
  issuerDn: pkijs.RelativeDistinguishedNames
  subjectDn: pkijs.RelativeDistinguishedNames
  subjectKey: ReturnType<typeof buildSm2IdentityMaterial>
  issuerKey: ReturnType<typeof buildSm2IdentityMaterial>
  isCa: boolean
  pathLen?: number
  keyUsageBits: number[]
  includeAki: boolean
}): Uint8Array {
  const now = new Date()
  const from = new Date(Date.UTC(now.getUTCFullYear() - 1, 0, 1, 0, 0, 0))
  const to = new Date(Date.UTC(now.getUTCFullYear() + 5, 0, 1, 0, 0, 0))
  const extensions: pkijs.Extension[] = []

  if (params.includeAki) {
    const akiDer = new asn1js.Sequence({
      value: [
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 0 },
          valueHex: toArrayBuffer(params.issuerKey.skiBytes),
        }),
      ],
    }).toBER(false)
    extensions.push(new pkijs.Extension({ extnID: '2.5.29.35', critical: false, extnValue: akiDer }))
  }

  extensions.push(
    new pkijs.Extension({
      extnID: '2.5.29.14',
      critical: false,
      extnValue: new asn1js.OctetString({ valueHex: toArrayBuffer(params.subjectKey.skiBytes) }).toBER(false),
    })
  )

  extensions.push(
    new pkijs.Extension({
      extnID: '2.5.29.19',
      critical: true,
      extnValue: new pkijs.BasicConstraints({
        cA: params.isCa,
        ...(params.isCa && params.pathLen !== undefined ? { pathLenConstraint: params.pathLen } : {}),
      })
        .toSchema()
        .toBER(false),
    })
  )

  extensions.push(
    new pkijs.Extension({
      extnID: '2.5.29.15',
      critical: true,
      extnValue: encodeKeyUsageBits(params.keyUsageBits),
    })
  )

  const sigAlg = new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.156.10197.1.501' })
  const cert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toArrayBuffer(Uint8Array.from(params.serial)) }),
    signature: sigAlg,
    issuer: params.issuerDn,
    notBefore: new pkijs.Time({ type: from.getUTCFullYear() >= 2050 ? 1 : 0, value: from }),
    notAfter: new pkijs.Time({ type: to.getUTCFullYear() >= 2050 ? 1 : 0, value: to }),
    subject: params.subjectDn,
    subjectPublicKeyInfo: params.subjectKey.spki,
    extensions,
    signatureAlgorithm: sigAlg,
  })

  const tbsBytes = new Uint8Array(cert.encodeTBS().toBER(false))
  const sigHex = sm2.doSignature(Array.from(tbsBytes), params.issuerKey.privateHex, {
    hash: true,
    der: true,
    publicKey: params.issuerKey.pubHex,
    userId: '1234567812345678',
  })
  cert.signatureValue = new asn1js.BitString({ valueHex: toArrayBuffer(decodeMaterial(sigHex, 'hex')) })
  return new Uint8Array(cert.toSchema(true).toBER(false))
}

/**
 * 一键生成内置示例证书列表（如 CA+User、CA+子CA+User、国密双证、四级链、RSA 三级链）
 */
export function generateP7bSamplePreset(preset: P7bSamplePresetKey): P7bCertificateItem[] {
  if (preset === 'rsa-ca-subca-user') {
    const items = [
      parseSingleCertificateDer(decodeMaterial(SAMPLE_RSA_B64.root, 'base64'), '示例 · RSA 根 CA'),
      parseSingleCertificateDer(decodeMaterial(SAMPLE_RSA_B64.sub, 'base64'), '示例 · RSA 子 CA'),
      parseSingleCertificateDer(decodeMaterial(SAMPLE_RSA_B64.user, 'base64'), '示例 · RSA 用户证书'),
    ]
    analyzeCertificateBundle(items)
    return items
  }

  const rootKey = buildSm2IdentityMaterial(SAMPLE_SM2_KEYS.root)
  const sub1Key = buildSm2IdentityMaterial(SAMPLE_SM2_KEYS.sub1)
  const sub2Key = buildSm2IdentityMaterial(SAMPLE_SM2_KEYS.sub2)
  const userSignKey = buildSm2IdentityMaterial(SAMPLE_SM2_KEYS.userSign)
  const userEncKey = buildSm2IdentityMaterial(SAMPLE_SM2_KEYS.userEnc)

  const rootDn = buildSampleDn([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '示例数字信任根认证中心'],
    ['2.5.4.11', 'PKI 根中心'],
    ['2.5.4.3', 'Demo Root CA'],
  ])

  const rootDer = makeSm2CertDer({
    serial: [0x01, 0x00, 0x01],
    issuerDn: rootDn,
    subjectDn: rootDn,
    subjectKey: rootKey,
    issuerKey: rootKey,
    isCa: true,
    keyUsageBits: [5, 6],
    includeAki: false,
  })

  if (preset === 'ca-user') {
    const directUserDn = buildSampleDn([
      ['2.5.4.6', 'CN'],
      ['2.5.4.10', '示例企业有限公司'],
      ['2.5.4.11', '业务安全部'],
      ['2.5.4.3', '张三 (User)'],
    ])
    const directUserDer = makeSm2CertDer({
      serial: [0x02, 0x00, 0x11],
      issuerDn: rootDn,
      subjectDn: directUserDn,
      subjectKey: userSignKey,
      issuerKey: rootKey,
      isCa: false,
      keyUsageBits: [0, 1],
      includeAki: true,
    })
    const items = [
      parseSingleCertificateDer(rootDer, '示例 · 根 CA'),
      parseSingleCertificateDer(directUserDer, '示例 · 用户证书'),
    ]
    analyzeCertificateBundle(items)
    return items
  }

  const sub1Dn = buildSampleDn([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '示例数字信任根认证中心'],
    ['2.5.4.11', preset === 'multi-subca-user' ? '二级策略 CA' : '二级签发 CA'],
    ['2.5.4.3', preset === 'multi-subca-user' ? 'Demo Policy Sub CA G1' : 'Demo Issuing Sub CA'],
  ])
  const sub1Der = makeSm2CertDer({
    serial: [0x01, 0x02, 0x01],
    issuerDn: rootDn,
    subjectDn: sub1Dn,
    subjectKey: sub1Key,
    issuerKey: rootKey,
    isCa: true,
    pathLen: preset === 'multi-subca-user' ? 1 : 0,
    keyUsageBits: [5, 6],
    includeAki: true,
  })

  if (preset === 'ca-subca-user') {
    const userDn = buildSampleDn([
      ['2.5.4.6', 'CN'],
      ['2.5.4.10', '示例政务应用单位'],
      ['2.5.4.11', '电子签章组'],
      ['2.5.4.3', '李四 (User)'],
    ])
    const userDer = makeSm2CertDer({
      serial: [0x03, 0x00, 0x21],
      issuerDn: sub1Dn,
      subjectDn: userDn,
      subjectKey: userSignKey,
      issuerKey: sub1Key,
      isCa: false,
      keyUsageBits: [0, 1],
      includeAki: true,
    })
    const items = [
      parseSingleCertificateDer(rootDer, '示例 · 根 CA'),
      parseSingleCertificateDer(sub1Der, '示例 · 子 CA'),
      parseSingleCertificateDer(userDer, '示例 · 用户证书'),
    ]
    analyzeCertificateBundle(items)
    return items
  }

  if (preset === 'ca-subca-dual') {
    const signDn = buildSampleDn([
      ['2.5.4.6', 'CN'],
      ['2.5.4.10', '示例金融科技有限公司'],
      ['2.5.4.11', '终端双证组'],
      ['2.5.4.3', '王五 (签名证书)'],
    ])
    const encDn = buildSampleDn([
      ['2.5.4.6', 'CN'],
      ['2.5.4.10', '示例金融科技有限公司'],
      ['2.5.4.11', '终端双证组'],
      ['2.5.4.3', '王五 (加密证书)'],
    ])
    const signDer = makeSm2CertDer({
      serial: [0x03, 0x01, 0x01],
      issuerDn: sub1Dn,
      subjectDn: signDn,
      subjectKey: userSignKey,
      issuerKey: sub1Key,
      isCa: false,
      keyUsageBits: [0, 1],
      includeAki: true,
    })
    const encDer = makeSm2CertDer({
      serial: [0x03, 0x01, 0x02],
      issuerDn: sub1Dn,
      subjectDn: encDn,
      subjectKey: userEncKey,
      issuerKey: sub1Key,
      isCa: false,
      keyUsageBits: [2, 3, 4],
      includeAki: true,
    })
    const items = [
      parseSingleCertificateDer(rootDer, '示例 · 根 CA'),
      parseSingleCertificateDer(sub1Der, '示例 · 子 CA'),
      parseSingleCertificateDer(signDer, '示例 · 用户签名证书'),
      parseSingleCertificateDer(encDer, '示例 · 用户加密证书'),
    ]
    analyzeCertificateBundle(items)
    return items
  }

  // multi-subca-user: Root CA -> Policy Sub CA G1 -> Issuing Sub CA G2 -> User
  const sub2Dn = buildSampleDn([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '示例数字信任根认证中心'],
    ['2.5.4.11', '三级业务签发 CA'],
    ['2.5.4.3', 'Demo Issuing Sub CA G2'],
  ])
  const sub2Der = makeSm2CertDer({
    serial: [0x01, 0x03, 0x01],
    issuerDn: sub1Dn,
    subjectDn: sub2Dn,
    subjectKey: sub2Key,
    issuerKey: sub1Key,
    isCa: true,
    pathLen: 0,
    keyUsageBits: [5, 6],
    includeAki: true,
  })
  const leafDn = buildSampleDn([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '示例集团下属子公司'],
    ['2.5.4.11', '供应链平台'],
    ['2.5.4.3', '赵六 (User)'],
  ])
  const leafDer = makeSm2CertDer({
    serial: [0x04, 0x00, 0x31],
    issuerDn: sub2Dn,
    subjectDn: leafDn,
    subjectKey: userSignKey,
    issuerKey: sub2Key,
    isCa: false,
    keyUsageBits: [0, 1],
    includeAki: true,
  })
  const items = [
    parseSingleCertificateDer(rootDer, '示例 · 根 CA'),
    parseSingleCertificateDer(sub1Der, '示例 · 二级 CA'),
    parseSingleCertificateDer(sub2Der, '示例 · 三级子 CA'),
    parseSingleCertificateDer(leafDer, '示例 · 用户证书'),
  ]
  analyzeCertificateBundle(items)
  return items
}
