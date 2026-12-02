import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { sm2 } from 'sm-crypto'
import { Sm3Stream } from './crypto/sm3-stream'
import { isValidSm2PointHex } from './crypto/sm2-key-utils'
import { decodeSm2SignatureDer, encodeSm2SignatureDer } from './crypto/asn1/sm2'
import {
  parseCertificate,
  parseCertificateFromFile,
  type CertificateInfo,
  type CertificateDnEntry,
} from './certificateViewer'
import { getOidMetadata } from './certificateOids'

export type GmStandardVersion = '2023' | '2012'

export type GmCertProfileInput =
  | 'auto'
  | 'ca'
  | 'sub-ca'
  | 'user'
  | 'server'
  | 'terminal'
  | 'terminal-sign'
  | 'terminal-encrypt'

export type GmResolvedProfile =
  | 'ca'
  | 'sub-ca'
  | 'user'
  | 'server'
  | 'terminal-sign'
  | 'terminal-encrypt'

export type GmCheckStatus = 'pass' | 'warn' | 'fail' | 'optional' | 'info'

export type GmCheckCategory =
  | 'structure'
  | 'basic'
  | 'subject-structure'
  | 'required-ext'
  | 'criticality'
  | 'optional-ext'
  | 'chain-crypto'

export interface GmCheckItem {
  id: string
  category: GmCheckCategory
  clause: string
  field: string
  title: string
  status: GmCheckStatus
  expected: string
  actual: string
  message: string
}

export interface GmProfileSummary {
  profile: GmResolvedProfile
  label: string
  shortLabel: string
  tableRef: string
  passCount: number
  warnCount: number
  failCount: number
  compliant: boolean
}

export interface GmCheckReport {
  standardVersion: GmStandardVersion
  requestedProfile: GmCertProfileInput
  resolvedProfile: GmResolvedProfile
  detectedProfile: GmResolvedProfile
  detectedReason: string
  profileLabel: string
  tableRef: string
  overallStatus: 'compliant' | 'warning' | 'non-compliant'
  isGmAlgorithm: boolean
  counts: {
    pass: number
    warn: number
    fail: number
    optional: number
    info: number
    totalActive: number
  }
  certificateInfo: CertificateInfo
  items: GmCheckItem[]
  profileMatrix: GmProfileSummary[]
}

export interface GmSamplePreset {
  key: 'ca' | 'sub-ca' | 'user' | 'server' | 'terminal-sign' | 'terminal-encrypt' | 'non-compliant'
  label: string
  description: string
  profile: GmCertProfileInput
  certPem: string
  issuerPem?: string
}

export const GM_PROFILE_OPTIONS: Array<{
  value: GmCertProfileInput
  label: string
  tableRef: string
  description: string
}> = [
  {
    value: 'auto',
    label: '自动识别类型',
    tableRef: '附录 A~C',
    description: '根据基本约束、主颁发者关系、SAN 与密钥用法自动匹配证书规范表',
  },
  {
    value: 'ca',
    label: 'CA 证书（自签名根 CA）',
    tableRef: '附录 C.2 表 C.1',
    description: '检查信任根自签名 CA 证书的强制基本域、SM3 SKI、SIA、基本约束与密钥用法',
  },
  {
    value: 'sub-ca',
    label: '下级 CA 证书（二级 CA）',
    tableRef: '附录 C.3 表 C.2',
    description: '检查下级 CA 证书的 AKI/SKI、基本约束、策略、CRL 分发点、AIA 与 SIA',
  },
  {
    value: 'user',
    label: '用户证书',
    tableRef: '附录 B.1 表 B.1',
    description: '检查用户证书主体 DN 排列顺序（按实际提供项核对）及必选扩展',
  },
  {
    value: 'server',
    label: '服务器证书',
    tableRef: '附录 B.2 表 B.2',
    description: '检查服务器证书主体 DN 排列顺序、SAN 主体替换名称、密钥用法与 CRL 分发点',
  },
  {
    value: 'terminal',
    label: '终端证书（自动区分签名/加密）',
    tableRef: '附录 C.4/C.5 表 C.3/C.4',
    description: '按双证体系自动区分终端实体签名证书（表 C.3）或加密证书（表 C.4）进行检查',
  },
  {
    value: 'terminal-sign',
    label: '终端实体签名证书',
    tableRef: '附录 C.4 表 C.3',
    description: '严格按表 C.3 检查终端签名证书必选扩展与签名专属密钥用法位',
  },
  {
    value: 'terminal-encrypt',
    label: '终端实体加密证书',
    tableRef: '附录 C.5 表 C.4',
    description: '严格按表 C.4 检查终端加密证书必选扩展与加密/密钥协商密钥用法位',
  },
]

export const GM_CATEGORY_LABELS: Record<GmCheckCategory, string> = {
  structure: '一、证书构成与签名算法域（表 A.1 / 5.2.2）',
  basic: '二、基本证书域 TBSCertificate（表 A.2 / 5.2.3）',
  'subject-structure': '三、主体与颁发者甄别名称结构（表 B.1 / B.2 / 5.2.3）',
  'required-ext': '四、证书类型必选扩展与位值约束（表 B / 表 C）',
  criticality: '五、标准扩展域关键度与通则校验（表 A.3 / C.1）',
  'optional-ext': '六、可选扩展与国密实体标识扩展（表 A.3 / 表 C）',
  'chain-crypto': '七、密钥标识符派生与密码学验签（5.2.4.2 / SM2+SM3）',
}

const RESOLVED_PROFILE_META: Record<
  GmResolvedProfile,
  { label: string; shortLabel: string; tableRef: string }
> = {
  ca: {
    label: 'CA 证书（自签名根 CA）',
    shortLabel: '根 CA (表 C.1)',
    tableRef: 'GM/T 0015 附录 C.2 表 C.1',
  },
  'sub-ca': {
    label: '下级 CA 证书（二级 CA）',
    shortLabel: '下级 CA (表 C.2)',
    tableRef: 'GM/T 0015 附录 C.3 表 C.2',
  },
  user: {
    label: '用户证书',
    shortLabel: '用户证书 (表 B.1)',
    tableRef: 'GM/T 0015 附录 B.1 表 B.1',
  },
  server: {
    label: '服务器证书',
    shortLabel: '服务器证书 (表 B.2)',
    tableRef: 'GM/T 0015 附录 B.2 表 B.2',
  },
  'terminal-sign': {
    label: '终端实体签名证书',
    shortLabel: '终端签名 (表 C.3)',
    tableRef: 'GM/T 0015 附录 C.4 表 C.3',
  },
  'terminal-encrypt': {
    label: '终端实体加密证书',
    shortLabel: '终端加密 (表 C.4)',
    tableRef: 'GM/T 0015 附录 C.5 表 C.4',
  },
}

const OID = {
  sm2: '1.2.156.10197.1.301',
  sm3WithSm2: '1.2.156.10197.1.501',
  ecPublicKey: '1.2.840.10045.2.1',
  rsaEncryption: '1.2.840.113549.1.1.1',
  sha1WithRsa: '1.2.840.113549.1.1.5',
  sha256WithRsa: '1.2.840.113549.1.1.11',
  subjectDirectoryAttributes: '2.5.29.9',
  subjectKeyIdentifier: '2.5.29.14',
  keyUsage: '2.5.29.15',
  privateKeyUsagePeriod: '2.5.29.16',
  subjectAltName: '2.5.29.17',
  issuerAltName: '2.5.29.18',
  basicConstraints: '2.5.29.19',
  nameConstraints: '2.5.29.30',
  crlDistributionPoints: '2.5.29.31',
  certificatePolicies: '2.5.29.32',
  anyPolicy: '2.5.29.32.0',
  policyMappings: '2.5.29.33',
  authorityKeyIdentifier: '2.5.29.35',
  policyConstraints: '2.5.29.36',
  extKeyUsage: '2.5.29.37',
  freshestCRL: '2.5.29.46',
  inhibitAnyPolicy: '2.5.29.54',
  authorityInfoAccess: '1.3.6.1.5.5.7.1.1',
  subjectInfoAccess: '1.3.6.1.5.5.7.1.11',
  ocsp: '1.3.6.1.5.5.7.48.1',
  caIssuers: '1.3.6.1.5.5.7.48.2',
  caRepository: '1.3.6.1.5.5.7.48.5',
  serverAuth: '1.3.6.1.5.5.7.3.1',
  clientAuth: '1.3.6.1.5.5.7.3.2',
  identifyCode: '1.2.156.10260.4.1.1',
  residenterCardNumber: '1.2.156.10260.4.1.1.1',
  passportNumber: '1.2.156.10260.4.1.1.2',
  insuranceNumber: '1.2.156.10260.4.1.2',
  icRegistrationNumber: '1.2.156.10260.4.1.3',
  organizationCode: '1.2.156.10260.4.1.4',
  taxationNumber: '1.2.156.10260.4.1.5',
  usci: '1.2.156.10260.4.4',
} as const

// 表 A.3 中定义的全部标准扩展集合（用于 C.1 通则：未列在工作表中的关键扩展不应使用）
const TABLE_A3_STANDARD_EXTENSION_OIDS = new Set<string>([
  OID.authorityKeyIdentifier,
  OID.subjectKeyIdentifier,
  OID.keyUsage,
  OID.extKeyUsage,
  OID.privateKeyUsagePeriod,
  OID.certificatePolicies,
  OID.policyMappings,
  OID.subjectAltName,
  OID.issuerAltName,
  OID.subjectDirectoryAttributes,
  OID.basicConstraints,
  OID.nameConstraints,
  OID.policyConstraints,
  OID.crlDistributionPoints,
  OID.inhibitAnyPolicy,
  OID.freshestCRL,
  OID.authorityInfoAccess,
  OID.subjectInfoAccess,
  OID.identifyCode,
  OID.residenterCardNumber,
  OID.passportNumber,
  OID.insuranceNumber,
  OID.icRegistrationNumber,
  OID.organizationCode,
  OID.taxationNumber,
  OID.usci,
])

const KEY_USAGE_NAMES = [
  'digitalSignature (数字签名)',
  'nonRepudiation (防抵赖)',
  'keyEncipherment (密钥加密)',
  'dataEncipherment (数据加密)',
  'keyAgreement (密钥协议)',
  'keyCertSign (证书签发)',
  'cRLSign (黑名单签名)',
  'encipherOnly (仅加密)',
  'decipherOnly (仅解密)',
] as const

// ============================================================================
// Pure-TS Byte / Hash / ASN.1 Helpers
// ============================================================================

function toBuf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '').replace(/[\s:-]/g, '')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToHexUpper(bytes: Uint8Array, sep = ''): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(sep)
}

function bytesToHexLower(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function sm3Bytes(data: Uint8Array): Uint8Array {
  const hex = new Sm3Stream().update(data).digest()
  return hexToBytes(hex)
}

/** Pure TypeScript synchronous SHA-1 (RFC 3174) for GM/T 0015-2012 SKI compatibility check */
function sha1Bytes(data: Uint8Array): Uint8Array {
  const rol = (n: number, c: number) => (n << c) | (n >>> (32 - c))
  const padLen = ((data.length + 8) >>> 6) + 1
  const words = new Int32Array(padLen * 16)
  for (let i = 0; i < data.length; i++) {
    words[i >>> 2] |= data[i] << (24 - (i & 3) * 8)
  }
  words[data.length >>> 2] |= 0x80 << (24 - (data.length & 3) * 8)
  const bitLen = BigInt(data.length) * 8n
  words[words.length - 2] = Number((bitLen >> 32n) & 0xffffffffn)
  words[words.length - 1] = Number(bitLen & 0xffffffffn)

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0
  const w = new Int32Array(80)

  for (let i = 0; i < words.length; i += 16) {
    for (let t = 0; t < 16; t++) w[t] = words[i + t]
    for (let t = 16; t < 80; t++) w[t] = rol(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1)

    let a = h0,
      b = h1,
      c = h2,
      d = h3,
      e = h4

    for (let t = 0; t < 80; t++) {
      const f =
        t < 20
          ? (b & c) | (~b & d)
          : t < 40
            ? b ^ c ^ d
            : t < 60
              ? (b & c) | (b & d) | (c & d)
              : b ^ c ^ d
      const k =
        t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6
      const temp = (rol(a, 5) + f + e + k + w[t]) | 0
      e = d
      d = c
      c = rol(b, 30)
      b = a
      a = temp
    }

    h0 = (h0 + a) | 0
    h1 = (h1 + b) | 0
    h2 = (h2 + c) | 0
    h3 = (h3 + d) | 0
    h4 = (h4 + e) | 0
  }

  const out = new Uint8Array(20)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, h0 >>> 0)
  dv.setUint32(4, h1 >>> 0)
  dv.setUint32(8, h2 >>> 0)
  dv.setUint32(12, h3 >>> 0)
  dv.setUint32(16, h4 >>> 0)
  return out
}

function getChildren(block?: asn1js.BaseBlock | null): asn1js.BaseBlock[] {
  if (!block) return []
  const vb = block.valueBlock as any
  return Array.isArray(vb?.value) ? (vb.value as asn1js.BaseBlock[]) : []
}

function getValueBytes(block?: asn1js.BaseBlock | null): Uint8Array {
  if (!block) return new Uint8Array(0)
  const vb = block.valueBlock as any
  if (vb?.valueHexView instanceof Uint8Array) return vb.valueHexView
  if (vb?.valueHex instanceof ArrayBuffer) return new Uint8Array(vb.valueHex)
  if (block.valueBeforeDecodeView instanceof Uint8Array) return block.valueBeforeDecodeView
  return new Uint8Array(0)
}

function getEncodedBytes(block: asn1js.BaseBlock): Uint8Array {
  if (block.valueBeforeDecodeView instanceof Uint8Array && block.valueBeforeDecodeView.length > 0) {
    return block.valueBeforeDecodeView
  }
  return new Uint8Array(block.toBER(false))
}

function decodeStrictDer(bytes: Uint8Array): asn1js.BaseBlock | null {
  if (!bytes.length) return null
  try {
    const res = asn1js.fromBER(toBuf(bytes))
    if (res.offset !== bytes.length || res.result.error) return null
    return res.result
  } catch {
    return null
  }
}

function getUniversalTagName(tagClass: number, tagNumber: number): string {
  if (tagClass !== 1) return `[Class ${tagClass} Tag ${tagNumber}]`
  const map: Record<number, string> = {
    1: 'BOOLEAN',
    2: 'INTEGER',
    3: 'BIT STRING',
    4: 'OCTET STRING',
    5: 'NULL',
    6: 'OBJECT IDENTIFIER',
    12: 'UTF8String',
    16: 'SEQUENCE',
    17: 'SET',
    18: 'NumericString',
    19: 'PrintableString',
    20: 'TeletexString',
    22: 'IA5String',
    23: 'UTCTime',
    24: 'GeneralizedTime',
    26: 'VisibleString',
    28: 'UniversalString',
    30: 'BMPString',
  }
  return map[tagNumber] || `UNIVERSAL(${tagNumber})`
}

// ============================================================================
// Low-Level Raw Certificate Structure Inspector
// ============================================================================

interface RawTimeInspection {
  tagNumber: number
  tagName: string
  rawAscii: string
  date: Date
  year: number
}

interface RawDnAttribute {
  oid: string
  shortName?: string
  tagClass: number
  tagNumber: number
  tagName: string
  valueBytes: Uint8Array
}

interface RawExtensionNode {
  oid: string
  critical: boolean
  criticalExplicit: boolean
  extnValueBytes: Uint8Array
  decodedValue: asn1js.BaseBlock | null
}

interface RawCertInspection {
  derBytes: Uint8Array
  tbsBytes: Uint8Array
  outerSigAlgBytes: Uint8Array
  outerSigAlgOid: string
  outerSigParamTag: string | null
  outerSigParamOid?: string
  sigValueUnusedBits: number
  sigValueBytes: Uint8Array
  hasExplicitVersion: boolean
  versionInt: number
  serialRawBytes: Uint8Array
  serialTrimmedLength: number
  serialIsNegative: boolean
  serialIsZero: boolean
  serialIsCanonical: boolean
  tbsSigAlgBytes: Uint8Array
  tbsSigAlgOid: string
  tbsSigParamTag: string | null
  issuerRawBytes: Uint8Array
  issuerAttrs: RawDnAttribute[]
  subjectRawBytes: Uint8Array
  subjectAttrs: RawDnAttribute[]
  notBefore: RawTimeInspection
  notAfter: RawTimeInspection
  spkiAlgOid: string
  spkiParamTag: string | null
  spkiCurveOid?: string
  spkiUnusedBits: number
  spkiKeyBytes: Uint8Array
  rsaModulusBits?: number
  hasIssuerUniqueId: boolean
  hasSubjectUniqueId: boolean
  hasExtensionsWrapper: boolean
  extensions: RawExtensionNode[]
}

function parseTimeInspection(block: asn1js.BaseBlock, isoFallback: string): RawTimeInspection {
  const tagNumber = block.idBlock.tagNumber
  const tagName = getUniversalTagName(block.idBlock.tagClass, tagNumber)
  const rawAscii = new TextDecoder('ascii').decode(getValueBytes(block))
  const date = new Date(isoFallback)
  let year = date.getUTCFullYear()
  if (tagNumber === 23 && /^\d{2}/.test(rawAscii)) {
    const yy = parseInt(rawAscii.slice(0, 2), 10)
    year = yy >= 50 ? 1900 + yy : 2000 + yy
  } else if (tagNumber === 24 && /^\d{4}/.test(rawAscii)) {
    year = parseInt(rawAscii.slice(0, 4), 10)
  }
  return { tagNumber, tagName, rawAscii, date, year }
}

function extractDnAttributes(dnBlock: asn1js.BaseBlock): RawDnAttribute[] {
  const out: RawDnAttribute[] = []
  for (const rdn of getChildren(dnBlock)) {
    for (const atv of getChildren(rdn)) {
      const parts = getChildren(atv)
      if (parts.length < 2 || !(parts[0] instanceof asn1js.ObjectIdentifier)) continue
      const oid = parts[0].valueBlock.toString()
      const val = parts[1]
      out.push({
        oid,
        tagClass: val.idBlock.tagClass,
        tagNumber: val.idBlock.tagNumber,
        tagName: getUniversalTagName(val.idBlock.tagClass, val.idBlock.tagNumber),
        valueBytes: getValueBytes(val),
      })
    }
  }
  return out
}

function inspectRawCert(certInfo: CertificateInfo): RawCertInspection {
  const derBytes = hexToBytes(certInfo.raw.der)
  const parsed = asn1js.fromBER(toBuf(derBytes))
  const rootChildren = getChildren(parsed.result)
  const tbsNode = rootChildren[0]
  const outerSigAlgNode = rootChildren[1]
  const sigValueNode = rootChildren[2]

  const tbsBytes = getEncodedBytes(tbsNode)
  const outerSigAlgBytes = getEncodedBytes(outerSigAlgNode)
  const outerSigParts = getChildren(outerSigAlgNode)
  const outerSigAlgOid =
    outerSigParts[0] instanceof asn1js.ObjectIdentifier ? outerSigParts[0].valueBlock.toString() : ''
  const outerSigParamNode = outerSigParts[1]
  const outerSigParamTag = outerSigParamNode
    ? getUniversalTagName(outerSigParamNode.idBlock.tagClass, outerSigParamNode.idBlock.tagNumber)
    : null
  const outerSigParamOid =
    outerSigParamNode instanceof asn1js.ObjectIdentifier
      ? outerSigParamNode.valueBlock.toString()
      : undefined

  const sigValueUnusedBits =
    sigValueNode instanceof asn1js.BitString ? sigValueNode.valueBlock.unusedBits || 0 : 0
  const sigValueBytes = getValueBytes(sigValueNode)

  const tbsChildren = getChildren(tbsNode)
  let idx = 0
  let hasExplicitVersion = false
  let versionInt = 0
  if (tbsChildren[0]?.idBlock.tagClass === 3 && tbsChildren[0]?.idBlock.tagNumber === 0) {
    hasExplicitVersion = true
    const vNode = getChildren(tbsChildren[0])[0]
    if (vNode instanceof asn1js.Integer) {
      versionInt = vNode.valueBlock.valueDec
    }
    idx = 1
  }

  const serialNode = tbsChildren[idx++]
  const tbsSigAlgNode = tbsChildren[idx++]
  const issuerNode = tbsChildren[idx++]
  const validityNode = tbsChildren[idx++]
  const subjectNode = tbsChildren[idx++]
  const spkiNode = tbsChildren[idx++]

  const serialRawBytes = getValueBytes(serialNode)
  const serialIsNegative = serialRawBytes.length > 0 && (serialRawBytes[0] & 0x80) !== 0
  const serialIsZero = serialRawBytes.length === 0 || serialRawBytes.every((b) => b === 0)
  const serialIsCanonical =
    serialRawBytes.length > 0 &&
    !(serialRawBytes.length > 1 && serialRawBytes[0] === 0x00 && (serialRawBytes[1] & 0x80) === 0) &&
    !(serialRawBytes.length > 1 && serialRawBytes[0] === 0xff && (serialRawBytes[1] & 0x80) !== 0)
  const serialTrimmedLength =
    serialRawBytes.length > 1 && serialRawBytes[0] === 0x00
      ? serialRawBytes.length - 1
      : serialRawBytes.length

  const tbsSigAlgBytes = getEncodedBytes(tbsSigAlgNode)
  const tbsSigParts = getChildren(tbsSigAlgNode)
  const tbsSigAlgOid =
    tbsSigParts[0] instanceof asn1js.ObjectIdentifier ? tbsSigParts[0].valueBlock.toString() : ''
  const tbsSigParamTag = tbsSigParts[1]
    ? getUniversalTagName(tbsSigParts[1].idBlock.tagClass, tbsSigParts[1].idBlock.tagNumber)
    : null

  const issuerRawBytes = getEncodedBytes(issuerNode)
  const subjectRawBytes = getEncodedBytes(subjectNode)
  const issuerAttrs = extractDnAttributes(issuerNode)
  const subjectAttrs = extractDnAttributes(subjectNode)

  const validityParts = getChildren(validityNode)
  const notBefore = parseTimeInspection(validityParts[0], certInfo.validFrom)
  const notAfter = parseTimeInspection(validityParts[1], certInfo.validTo)

  const spkiParts = getChildren(spkiNode)
  const spkiAlgParts = getChildren(spkiParts[0])
  const spkiAlgOid =
    spkiAlgParts[0] instanceof asn1js.ObjectIdentifier ? spkiAlgParts[0].valueBlock.toString() : ''
  const spkiParamNode = spkiAlgParts[1]
  const spkiParamTag = spkiParamNode
    ? getUniversalTagName(spkiParamNode.idBlock.tagClass, spkiParamNode.idBlock.tagNumber)
    : null
  const spkiCurveOid =
    spkiParamNode instanceof asn1js.ObjectIdentifier ? spkiParamNode.valueBlock.toString() : undefined

  const spkiBitString = spkiParts[1]
  const spkiUnusedBits =
    spkiBitString instanceof asn1js.BitString ? spkiBitString.valueBlock.unusedBits || 0 : 0
  const spkiKeyBytes = getValueBytes(spkiBitString)

  let rsaModulusBits: number | undefined
  if (spkiAlgOid === OID.rsaEncryption) {
    const rsaSeq = decodeStrictDer(spkiKeyBytes)
    const modNode = getChildren(rsaSeq)[0]
    if (modNode instanceof asn1js.Integer) {
      const mBytes = getValueBytes(modNode)
      let s = 0
      while (s < mBytes.length && mBytes[s] === 0) s++
      if (s < mBytes.length) {
        const leading = 8 - Math.clz32(mBytes[s]) + 24
        rsaModulusBits = leading + (mBytes.length - s - 1) * 8
      }
    }
  }

  let hasIssuerUniqueId = false
  let hasSubjectUniqueId = false
  let hasExtensionsWrapper = false
  const extensions: RawExtensionNode[] = []

  for (let i = idx; i < tbsChildren.length; i++) {
    const field = tbsChildren[i]
    if (field.idBlock.tagClass !== 3) continue
    if (field.idBlock.tagNumber === 1) hasIssuerUniqueId = true
    if (field.idBlock.tagNumber === 2) hasSubjectUniqueId = true
    if (field.idBlock.tagNumber === 3) {
      hasExtensionsWrapper = true
      const extSeq = getChildren(field)[0]
      for (const ext of getChildren(extSeq)) {
        const parts = getChildren(ext)
        if (parts.length < 2 || !(parts[0] instanceof asn1js.ObjectIdentifier)) continue
        const oid = parts[0].valueBlock.toString()
        let critical = false
        let criticalExplicit = false
        let valNode = parts[1]
        if (parts.length >= 3 && parts[1] instanceof asn1js.Boolean) {
          critical = parts[1].valueBlock.value
          criticalExplicit = true
          valNode = parts[2]
        }
        const extnValueBytes = getValueBytes(valNode)
        extensions.push({
          oid,
          critical,
          criticalExplicit,
          extnValueBytes,
          decodedValue: decodeStrictDer(extnValueBytes),
        })
      }
    }
  }

  return {
    derBytes,
    tbsBytes,
    outerSigAlgBytes,
    outerSigAlgOid,
    outerSigParamTag,
    outerSigParamOid,
    sigValueUnusedBits,
    sigValueBytes,
    hasExplicitVersion,
    versionInt,
    serialRawBytes,
    serialTrimmedLength,
    serialIsNegative,
    serialIsZero,
    serialIsCanonical,
    tbsSigAlgBytes,
    tbsSigAlgOid,
    tbsSigParamTag,
    issuerRawBytes,
    issuerAttrs,
    subjectRawBytes,
    subjectAttrs,
    notBefore,
    notAfter,
    spkiAlgOid,
    spkiParamTag,
    spkiCurveOid,
    spkiUnusedBits,
    spkiKeyBytes,
    rsaModulusBits,
    hasIssuerUniqueId,
    hasSubjectUniqueId,
    hasExtensionsWrapper,
    extensions,
  }
}

// ============================================================================
// Extension Structural Extractors
// ============================================================================

interface ParsedKeyUsage {
  bits: boolean[] // length 9
  activeIndices: number[]
  activeLabels: string[]
}

function extractKeyUsage(ext?: RawExtensionNode): ParsedKeyUsage | null {
  if (!ext || !(ext.decodedValue instanceof asn1js.BitString)) return null
  const bytes = getValueBytes(ext.decodedValue)
  const unused = ext.decodedValue.valueBlock.unusedBits || 0
  const totalBits = Math.max(0, bytes.length * 8 - unused)
  const bits = Array.from({ length: 9 }, (_, i) => {
    if (i >= totalBits) return false
    return (bytes[Math.floor(i / 8)] & (0x80 >> (i % 8))) !== 0
  })
  const activeIndices: number[] = []
  const activeLabels: string[] = []
  bits.forEach((on, i) => {
    if (on) {
      activeIndices.push(i)
      activeLabels.push(KEY_USAGE_NAMES[i])
    }
  })
  return { bits, activeIndices, activeLabels }
}

function extractBasicConstraints(ext?: RawExtensionNode): { isCA: boolean; pathLen?: number } | null {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) return null
  let isCA = false
  let pathLen: number | undefined
  for (const child of getChildren(ext.decodedValue)) {
    if (child instanceof asn1js.Boolean) isCA = child.valueBlock.value
    else if (child instanceof asn1js.Integer) pathLen = child.valueBlock.valueDec
  }
  return { isCA, pathLen }
}

function extractSkiBytes(ext?: RawExtensionNode): Uint8Array | null {
  if (!ext || !(ext.decodedValue instanceof asn1js.OctetString)) return null
  return getValueBytes(ext.decodedValue)
}

function extractAkiInfo(ext?: RawExtensionNode): {
  hasKeyId: boolean
  keyIdBytes?: Uint8Array
  hasCertIssuer: boolean
  hasCertSerial: boolean
} | null {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) return null
  let keyIdBytes: Uint8Array | undefined
  let hasCertIssuer = false
  let hasCertSerial = false
  for (const child of getChildren(ext.decodedValue)) {
    if (child.idBlock.tagClass !== 3) continue
    if (child.idBlock.tagNumber === 0) keyIdBytes = getValueBytes(child)
    if (child.idBlock.tagNumber === 1) hasCertIssuer = true
    if (child.idBlock.tagNumber === 2) hasCertSerial = true
  }
  return {
    hasKeyId: Boolean(keyIdBytes && keyIdBytes.length > 0),
    keyIdBytes,
    hasCertIssuer,
    hasCertSerial,
  }
}

function extractAccessDescriptions(
  ext?: RawExtensionNode
): Array<{ methodOid: string; tagNumber: number; uri?: string }> {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) return []
  const out: Array<{ methodOid: string; tagNumber: number; uri?: string }> = []
  for (const desc of getChildren(ext.decodedValue)) {
    const parts = getChildren(desc)
    if (parts.length < 2 || !(parts[0] instanceof asn1js.ObjectIdentifier)) continue
    const methodOid = parts[0].valueBlock.toString()
    const gn = parts[1]
    let uri: string | undefined
    if (gn.idBlock.tagClass === 3 && gn.idBlock.tagNumber === 6) {
      uri = new TextDecoder('ascii').decode(getValueBytes(gn))
    }
    out.push({ methodOid, tagNumber: gn.idBlock.tagNumber, uri })
  }
  return out
}

function extractCdpInfo(ext?: RawExtensionNode): {
  count: number
  uris: string[]
  hasDirectoryName: boolean
} {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) {
    return { count: 0, uris: [], hasDirectoryName: false }
  }
  const dps = getChildren(ext.decodedValue)
  const uris: string[] = []
  let hasDirectoryName = false
  for (const dp of dps) {
    for (const part of getChildren(dp)) {
      if (part.idBlock.tagClass === 3 && part.idBlock.tagNumber === 0) {
        for (const choice of getChildren(part)) {
          if (choice.idBlock.tagClass === 3 && choice.idBlock.tagNumber === 0) {
            for (const gn of getChildren(choice)) {
              if (gn.idBlock.tagClass === 3 && gn.idBlock.tagNumber === 6) {
                uris.push(new TextDecoder('ascii').decode(getValueBytes(gn)))
              } else if (gn.idBlock.tagClass === 3 && gn.idBlock.tagNumber === 4) {
                hasDirectoryName = true
              }
            }
          }
        }
      }
    }
  }
  return { count: dps.length, uris, hasDirectoryName }
}

function extractPoliciesInfo(ext?: RawExtensionNode): {
  policyOids: string[]
  hasQualifiers: boolean
} {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) {
    return { policyOids: [], hasQualifiers: false }
  }
  const policyOids: string[] = []
  let hasQualifiers = false
  for (const pi of getChildren(ext.decodedValue)) {
    const parts = getChildren(pi)
    if (parts[0] instanceof asn1js.ObjectIdentifier) {
      policyOids.push(parts[0].valueBlock.toString())
    }
    if (parts.length > 1 && getChildren(parts[1]).length > 0) {
      hasQualifiers = true
    }
  }
  return { policyOids, hasQualifiers }
}

function extractEkuOids(ext?: RawExtensionNode): string[] {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) return []
  return getChildren(ext.decodedValue)
    .filter((c): c is asn1js.ObjectIdentifier => c instanceof asn1js.ObjectIdentifier)
    .map((c) => c.valueBlock.toString())
}

function extractSanInfo(ext?: RawExtensionNode): {
  total: number
  dnsNames: string[]
  ipAddresses: number[]
  emails: string[]
  uris: string[]
  hasInvalidIpLen: boolean
} {
  if (!ext || !(ext.decodedValue instanceof asn1js.Sequence)) {
    return { total: 0, dnsNames: [], ipAddresses: [], emails: [], uris: [], hasInvalidIpLen: false }
  }
  const children = getChildren(ext.decodedValue)
  const dnsNames: string[] = []
  const ipAddresses: number[] = []
  const emails: string[] = []
  const uris: string[] = []
  let hasInvalidIpLen = false

  for (const gn of children) {
    if (gn.idBlock.tagClass !== 3) continue
    const raw = getValueBytes(gn)
    if (gn.idBlock.tagNumber === 1) emails.push(new TextDecoder('ascii').decode(raw))
    else if (gn.idBlock.tagNumber === 2) dnsNames.push(new TextDecoder('ascii').decode(raw))
    else if (gn.idBlock.tagNumber === 6) uris.push(new TextDecoder('ascii').decode(raw))
    else if (gn.idBlock.tagNumber === 7) {
      ipAddresses.push(raw.length)
      if (raw.length !== 4 && raw.length !== 16) hasInvalidIpLen = true
    }
  }
  return { total: children.length, dnsNames, ipAddresses, emails, uris, hasInvalidIpLen }
}

function formatDnInActualOrder(entries: CertificateDnEntry[]): string {
  return entries.map((e) => `${e.shortName || e.label}=${e.value}`).join(', ')
}

function isSameDn(raw: RawCertInspection): boolean {
  if (
    raw.issuerRawBytes.length === raw.subjectRawBytes.length &&
    raw.issuerRawBytes.every((b, idx) => b === raw.subjectRawBytes[idx])
  ) {
    return true
  }
  if (!raw.issuerAttrs.length || raw.issuerAttrs.length !== raw.subjectAttrs.length) return false
  return raw.issuerAttrs.every((attr, i) => {
    const sub = raw.subjectAttrs[i]
    return (
      attr.oid === sub.oid &&
      new TextDecoder('utf-8').decode(attr.valueBytes).trim() ===
        new TextDecoder('utf-8').decode(sub.valueBytes).trim()
    )
  })
}

// ============================================================================
// Auto-Detection of Certificate Profile
// ============================================================================

export function detectGmCertProfile(raw: RawCertInspection): {
  profile: GmResolvedProfile
  reason: string
} {
  const byOid = (oid: string) => raw.extensions.find((e) => e.oid === oid)
  const bc = extractBasicConstraints(byOid(OID.basicConstraints))
  const ku = extractKeyUsage(byOid(OID.keyUsage))
  const ski = extractSkiBytes(byOid(OID.subjectKeyIdentifier))
  const aki = extractAkiInfo(byOid(OID.authorityKeyIdentifier))
  const san = extractSanInfo(byOid(OID.subjectAltName))
  const eku = extractEkuOids(byOid(OID.extKeyUsage))

  const isCaFlag = Boolean(bc?.isCA || ku?.bits[5])
  if (isCaFlag) {
    const sameDn = isSameDn(raw)
    const akiMatchesSelf =
      !aki?.keyIdBytes ||
      (ski &&
        aki.keyIdBytes.length === ski.length &&
        aki.keyIdBytes.every((b, idx) => b === ski[idx]))
    if (sameDn && akiMatchesSelf) {
      return {
        profile: 'ca',
        reason: '检测到 BasicConstraints CA=TRUE（或 keyCertSign），且颁发者与主体 DN 一致，判定为自签名根 CA 证书（表 C.1）',
      }
    }
    return {
      profile: 'sub-ca',
      reason: '检测到 BasicConstraints CA=TRUE（或 keyCertSign），且由上级机构签发，判定为下级 CA 证书（表 C.2）',
    }
  }

  // 服务器证书特征：EKU 含 serverAuth，或 SAN 含 dNSName / iPAddress
  if (eku.includes(OID.serverAuth) || san.dnsNames.length > 0 || san.ipAddresses.length > 0) {
    return {
      profile: 'server',
      reason: eku.includes(OID.serverAuth)
        ? '检测到增强密钥用法包含 serverAuth (1.3.6.1.5.5.7.3.1)，判定为服务器证书（表 B.2）'
        : '检测到 SAN 主体替换名称包含域名或 IP 地址，判定为服务器证书（表 B.2）',
    }
  }

  const hasEncryptBits = Boolean(ku && (ku.bits[2] || ku.bits[3] || ku.bits[4]))
  const hasSignBits = Boolean(ku && (ku.bits[0] || ku.bits[1]))

  if (hasEncryptBits && !hasSignBits) {
    return {
      profile: 'terminal-encrypt',
      reason: '检测到密钥用法仅启用加密/密钥协商位，判定为终端实体加密证书（表 C.4）',
    }
  }

  // 若包含表 C.3 要求的证书策略或机构信息访问，归为终端实体签名证书；否则若具备用户证书特征归为用户证书
  const hasTableC3Exts = Boolean(byOid(OID.certificatePolicies) || byOid(OID.authorityInfoAccess))
  if (hasTableC3Exts) {
    return {
      profile: 'terminal-sign',
      reason: '检测到签名密钥用法且包含证书策略/AIA 等完整 PKI 扩展，判定为终端实体签名证书（表 C.3）',
    }
  }

  return {
    profile: 'user',
    reason: '检测到非 CA 终端实体证书（无服务器 SAN/EKU 与表 C 策略扩展），按用户证书结构实例（表 B.1）检测',
  }
}

function resolveProfile(
  requested: GmCertProfileInput,
  raw: RawCertInspection,
  detected: GmResolvedProfile
): GmResolvedProfile {
  if (requested === 'auto') return detected
  if (requested === 'terminal') {
    const ku = extractKeyUsage(raw.extensions.find((e) => e.oid === OID.keyUsage))
    const hasEncryptBits = Boolean(ku && (ku.bits[2] || ku.bits[3] || ku.bits[4]))
    const hasSignBits = Boolean(ku && (ku.bits[0] || ku.bits[1]))
    return hasEncryptBits && !hasSignBits ? 'terminal-encrypt' : 'terminal-sign'
  }
  return requested
}

// ============================================================================
// Core GM/T 0015 Profile Evaluator
// ============================================================================

interface CryptoVerifyContext {
  issuerCertInfo?: CertificateInfo
  issuerRaw?: RawCertInspection
  userId: string
  asyncSigVerified?: boolean
  asyncSigError?: string
}

function checkSkiDigestDerivation(
  keyIdBytes: Uint8Array,
  spkiKeyBytes: Uint8Array,
  standardVersion: GmStandardVersion,
  isEndEntity: boolean,
  labelPrefix: string
): { status: GmCheckStatus; detail: string } {
  const sm3 = sm3Bytes(spkiKeyBytes)
  const sm3Low160 = sm3.subarray(12, 32)
  const sm3High160 = sm3.subarray(0, 20)
  const sm3MethodB = sm3.subarray(24, 32).slice()
  sm3MethodB[0] = (sm3MethodB[0] & 0x0f) | 0x40

  const sha1 = sha1Bytes(spkiKeyBytes)
  const sha1MethodB = sha1.subarray(12, 20).slice()
  sha1MethodB[0] = (sha1MethodB[0] & 0x0f) | 0x40

  const eq = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((v, idx) => v === b[idx])

  if (eq(keyIdBytes, sm3Low160)) {
    return {
      status: 'pass',
      detail: `${labelPrefix}严格匹配公钥 BIT STRING 的 SM3 杂凑值低 160 比特（符合 GM/T 0015-2023 5.2.4.2.2 方法 a）`,
    }
  }
  if (eq(keyIdBytes, sm3MethodB)) {
    return {
      status: 'pass',
      detail: `${labelPrefix}严格匹配 0100 + 公钥 SM3 杂凑值低 60 比特（符合 GM/T 0015-2023 5.2.4.2.2 方法 b）`,
    }
  }
  if (eq(keyIdBytes, sm3)) {
    return {
      status: 'pass',
      detail: `${labelPrefix}匹配公钥完整 256 比特（32 字节）SM3 杂凑值`,
    }
  }
  if (eq(keyIdBytes, sm3High160)) {
    return {
      status: 'pass',
      detail: `${labelPrefix}匹配公钥 SM3 杂凑值高 160 比特（前 20 字节截断）`,
    }
  }
  if (eq(keyIdBytes, sha1) || eq(keyIdBytes, sha1MethodB)) {
    if (standardVersion === '2012') {
      return {
        status: 'pass',
        detail: `${labelPrefix}匹配公钥 SHA-1 摘要值（符合 GM/T 0015-2012 5.2.4.2.2）`,
      }
    }
    return {
      status: 'warn',
      detail: `${labelPrefix}为公钥 SHA-1 (160 bit) 摘要（旧版 GM/T 0015-2012 做法）；GM/T 0015-2023 已改为采用 SM3 杂凑值`,
    }
  }

  return {
    status: 'warn',
    detail: isEndEntity
      ? `${labelPrefix} (${keyIdBytes.length} 字节) 未匹配标准公钥 SM3 派生值；5.2.4.2.3 要求终端实体证书密钥标识符应由公钥通过 SM3 方法导出`
      : `${labelPrefix} (${keyIdBytes.length} 字节) 未匹配公钥直接 SM3 摘要（5.2.4.2.2 允许 CA 采用其他生成唯一值的方法导出，推荐使用公钥 SM3 摘要）`,
  }
}

function checkUriSchemes(uris: string[]): { status: GmCheckStatus; msg: string } {
  if (!uris.length) {
    return { status: 'pass', msg: '采用目录名 (directoryName) 方式' }
  }
  const invalid = uris.filter((u) => !/^(ldap|http|https|ldaps):\/\//i.test(u))
  if (invalid.length > 0) {
    return {
      status: 'fail',
      msg: `存在不符合规范的 URI 格式: ${invalid.join(', ')}（表 C 要求采用 "ldap://" 或 "http://" 形式）`,
    }
  }
  const tlsOnly = uris.filter((u) => /^(https|ldaps):\/\//i.test(u))
  if (tlsOnly.length > 0) {
    return {
      status: 'pass',
      msg: `URI 格式有效（含 ${tlsOnly.join(', ')}；注：表 C 字面示例为 http:// 或 ldap://）`,
    }
  }
  return { status: 'pass', msg: `URI 符合 "ldap://" 或 "http://" 规范: ${uris.join(', ')}` }
}

function evaluateForProfile(
  profile: GmResolvedProfile,
  standardVersion: GmStandardVersion,
  certInfo: CertificateInfo,
  raw: RawCertInspection,
  cryptoCtx: CryptoVerifyContext
): GmCheckItem[] {
  const items: GmCheckItem[] = []
  const isCaProfile = profile === 'ca' || profile === 'sub-ca'
  const isAppendixC =
    profile === 'ca' ||
    profile === 'sub-ca' ||
    profile === 'terminal-sign' ||
    profile === 'terminal-encrypt'

  const byOid = (oid: string) => raw.extensions.find((e) => e.oid === oid)
  const extInfoByOid = (oid: string) =>
    certInfo.extensions.find((e) => e.oid === oid && e.source === 'extension')

  // --------------------------------------------------------------------------
  // 一、证书构成与签名算法域（表 A.1 / 5.2.2 / 表 C）
  // --------------------------------------------------------------------------

  const algBytesMatch =
    raw.outerSigAlgBytes.length === raw.tbsSigAlgBytes.length &&
    raw.outerSigAlgBytes.every((b, idx) => b === raw.tbsSigAlgBytes[idx])

  items.push({
    id: 'struct-tbs-sig-match',
    category: 'structure',
    clause: '附录 A.1 表 A.1 / 5.2.2 / 5.2.3.3',
    field: 'signatureAlgorithm == tbsCertificate.signature',
    title: '外层签名算法域与内部待签算法一致性',
    status: algBytesMatch ? 'pass' : 'fail',
    expected: 'Certificate.signatureAlgorithm 与 TBSCertificate.signature 的 OID 及参数编码完全一致',
    actual: algBytesMatch
      ? `一致 (${raw.outerSigAlgOid}${raw.outerSigParamTag ? `, 参数: ${raw.outerSigParamTag}` : ', 无参数'})`
      : `外层 ${raw.outerSigAlgOid} (${raw.outerSigParamTag || '无参数'}) ≠ 内层 ${raw.tbsSigAlgOid} (${raw.tbsSigParamTag || '无参数'})`,
    message: algBytesMatch
      ? '内外签名算法标识符及参数编码完全一致'
      : '外层 signatureAlgorithm 与 TBSCertificate.signature 不一致，违反 5.2.2 与表 C 强制要求',
  })

  // 签名算法 OID 检查
  if (raw.outerSigAlgOid === OID.sm3WithSm2) {
    const paramStatus: GmCheckStatus =
      raw.outerSigParamTag === null ? 'pass' : raw.outerSigParamTag === 'NULL' ? 'warn' : 'fail'
    items.push({
      id: 'struct-sig-alg',
      category: 'structure',
      clause: '5.2.2 / 附录 C 表 C.1~C.4',
      field: `signatureAlgorithm (${OID.sm3WithSm2})`,
      title: '国密签名算法标识符与参数',
      status: paramStatus,
      expected: 'SM3WithSM2Encryption (1.2.156.10197.1.501)，当为 SM2 密码算法时 parameters 为空（不需要）',
      actual: `SM3WithSM2Encryption (1.2.156.10197.1.501)，parameters: ${raw.outerSigParamTag ?? '未携带（空）'}`,
      message:
        paramStatus === 'pass'
          ? '采用标准国密 SM3WithSM2Encryption 算法且未携带多余 parameters'
          : paramStatus === 'warn'
            ? '采用国密 SM3WithSM2 算法，但携带了 NULL 参数（正文 5.2.2 与表 C 规定 SM2 时不需要此项，附录 D 示例曾出现 NULL，建议省略）'
            : `SM3WithSM2 签名算法携带了非法参数类型: ${raw.outerSigParamTag}`,
    })
  } else if (raw.outerSigAlgOid === OID.sha256WithRsa) {
    items.push({
      id: 'struct-sig-alg',
      category: 'structure',
      clause: '附录 C 表 C.1~C.4',
      field: `signatureAlgorithm (${OID.sha256WithRsa})`,
      title: '证书签名算法标识符',
      status: raw.outerSigParamTag === 'NULL' ? 'warn' : 'fail',
      expected: '国密证书应优先采用 SM3WithSM2Encryption (1.2.156.10197.1.501)；表 C 兼容列出 sha256WithRSAEncryption (参数 NULL)',
      actual: `sha256WithRSAEncryption (${OID.sha256WithRsa})，parameters: ${raw.outerSigParamTag ?? '缺失'}`,
      message:
        raw.outerSigParamTag === 'NULL'
          ? '符合附录 C 表中可选的 sha256WithRSAEncryption 结构，但并非国密 SM3withSM2 签名算法'
          : 'RSA 签名算法的 parameters 应显式编码为 NULL',
    })
  } else if (raw.outerSigAlgOid === OID.sha1WithRsa) {
    items.push({
      id: 'struct-sig-alg',
      category: 'structure',
      clause: standardVersion === '2023' ? 'GM/T 0015-2023 前言 n) / 附录 C' : 'GM/T 0015-2012 附录 C',
      field: `signatureAlgorithm (${OID.sha1WithRsa})`,
      title: '证书签名算法标识符',
      status: standardVersion === '2023' ? 'fail' : 'warn',
      expected:
        standardVersion === '2023'
          ? 'SM3WithSM2Encryption (1.2.156.10197.1.501)；2023 版已删除 SHA-1 算法'
          : 'SM3WithSM2Encryption (1.2.156.10197.1.501)',
      actual: `sha1WithRSAEncryption (${OID.sha1WithRsa})`,
      message:
        standardVersion === '2023'
          ? 'GM/T 0015-2023 已正式删除 SHA-1 算法，不得使用 sha1WithRSAEncryption'
          : '旧版 2012 附录 C 曾保留 sha-1WithRSAEncryption，但安全性不足且非国密算法',
    })
  } else {
    items.push({
      id: 'struct-sig-alg',
      category: 'structure',
      clause: '附录 C 表 C.1~C.4',
      field: 'signatureAlgorithm',
      title: '证书签名算法标识符',
      status: 'fail',
      expected: 'SM3WithSM2Encryption (1.2.156.10197.1.501)',
      actual: `${certInfo.signatureAlgorithm} (${raw.outerSigAlgOid || '未知'})`,
      message: '签名算法不在 GM/T 0015 允许的国密算法范围内',
    })
  }

  // signatureValue 编码格式检查 (5.2.2 + GM/T 0009)
  if (raw.outerSigAlgOid === OID.sm3WithSm2) {
    let sm2SigCanonical = false
    let sigMsg = ''
    if (raw.sigValueUnusedBits !== 0) {
      sigMsg = `signatureValue BIT STRING unusedBits=${raw.sigValueUnusedBits}（应为 0）`
    } else {
      try {
        const decoded = decodeSm2SignatureDer(raw.sigValueBytes)
        const reencoded = encodeSm2SignatureDer(decoded)
        sm2SigCanonical =
          reencoded.length === raw.sigValueBytes.length &&
          reencoded.every((b, idx) => b === raw.sigValueBytes[idx])
        sigMsg = sm2SigCanonical
          ? `ASN.1 DER SEQUENCE { R, S } 规范正整数编码（${raw.sigValueBytes.length} 字节）`
          : 'SM2 签名值 SEQUENCE { R, S } 非规范最短正整数 DER 编码'
      } catch (e: any) {
        sigMsg = `SM2 签名值不符合 GM/T 0009 ASN.1 DER 结构: ${e?.message || '解析失败'}`
      }
    }
    items.push({
      id: 'struct-sig-value',
      category: 'structure',
      clause: '5.2.2 / GM/T 0009',
      field: 'signatureValue',
      title: 'SM2 签名值 ASN.1 DER 编码格式',
      status: sm2SigCanonical ? 'pass' : 'fail',
      expected: 'BIT STRING (unusedBits=0)，内部遵循 GM/T 0009 编码为规范 DER SEQUENCE { R INTEGER, S INTEGER }',
      actual: sigMsg,
      message: sm2SigCanonical ? 'SM2 签名值域符合 GM/T 0009 规范编码要求' : sigMsg,
    })
  } else {
    const ok = raw.sigValueUnusedBits === 0 && raw.sigValueBytes.length > 0
    items.push({
      id: 'struct-sig-value',
      category: 'structure',
      clause: '附录 A.1 表 A.1 / 5.2.2',
      field: 'signatureValue',
      title: '签名值域 BIT STRING 结构',
      status: ok ? 'pass' : 'fail',
      expected: '非空 BIT STRING 且 unusedBits = 0',
      actual: `${raw.sigValueBytes.length} 字节, unusedBits=${raw.sigValueUnusedBits}`,
      message: ok ? '签名值域结构完整' : '签名值域为空或比特未对齐',
    })
  }

  // --------------------------------------------------------------------------
  // 二、基本证书域 TBSCertificate（表 A.2 / 5.2.3）
  // --------------------------------------------------------------------------

  // 1. version
  const isV3 = raw.hasExplicitVersion && raw.versionInt === 2
  items.push({
    id: 'basic-version',
    category: 'basic',
    clause: '附录 A.2 表 A.2 / 5.2.2 / 表 C.1~C.4',
    field: 'version',
    title: '证书版本号 (Version)',
    status: isV3 ? 'pass' : 'fail',
    expected: 'v3（显式编码 [0] EXPLICIT INTEGER 2）',
    actual: `${certInfo.version} (raw=${raw.hasExplicitVersion ? raw.versionInt : '缺省 v1'})`,
    message: isV3
      ? '版本号为 V3（整数值 2），支持标准扩展域'
      : 'GM/T 0015 证书包含扩展项时版本必须为 v3（整数 2）',
  })

  // 2. serialNumber
  const serialOk =
    !raw.serialIsNegative &&
    !raw.serialIsZero &&
    raw.serialIsCanonical &&
    raw.serialTrimmedLength >= 1 &&
    raw.serialTrimmedLength <= 20
  const serialIssues: string[] = []
  if (raw.serialIsNegative || raw.serialIsZero) serialIssues.push('非正整数（含负数或全零）')
  if (!raw.serialIsCanonical) serialIssues.push('DER 整数包含冗余前导字节')
  if (raw.serialTrimmedLength > 20) serialIssues.push(`长度 ${raw.serialTrimmedLength} 字节超过 20 字节上限`)

  items.push({
    id: 'basic-serial',
    category: 'basic',
    clause: '附录 A.2 表 A.2 / 5.2.3.2',
    field: 'serialNumber',
    title: '证书序列号正整数与长度约束',
    status: serialOk ? 'pass' : 'fail',
    expected: '唯一正整数 (INTEGER > 0)，规范 DER 编码，最大长度为 20 个八比特字节',
    actual: `0x${certInfo.serialNumber || '00'} (${raw.serialTrimmedLength} 字节)`,
    message: serialOk
      ? `序列号为合法正整数，长度 ${raw.serialTrimmedLength} 字节（≤ 20 字节）`
      : `序列号不符合 5.2.3.2 要求：${serialIssues.join('；')}`,
  })

  // 3. validity 编码与时间窗口
  const checkSingleTime = (t: RawTimeInspection, label: string): string[] => {
    const errs: string[] = []
    if (Number.isNaN(t.date.getTime())) {
      errs.push(`${label} 时间无法解析`)
      return errs
    }
    if (t.year <= 2049) {
      if (t.tagNumber !== 23) {
        errs.push(`${label} 年份为 ${t.year}（≤2049），应使用 UTCTime 而非 ${t.tagName}`)
      } else if (!/^\d{12}Z$/.test(t.rawAscii)) {
        errs.push(`${label} UTCTime "${t.rawAscii}" 不符合严格 YYMMDDHHMMSSZ 格林威治含秒格式`)
      }
    } else {
      if (t.tagNumber !== 24) {
        errs.push(`${label} 年份为 ${t.year}（≥2050），应使用 GeneralizedTime 而非 ${t.tagName}`)
      } else if (!/^\d{14}Z$/.test(t.rawAscii)) {
        errs.push(
          `${label} GeneralizedTime "${t.rawAscii}" 不符合严格 YYYYMMDDHHMMSSZ 格式（须含整秒且不得含小数秒）`
        )
      }
    }
    return errs
  }

  const timeEncodingErrors = [
    ...checkSingleTime(raw.notBefore, '起始时间 notBefore'),
    ...checkSingleTime(raw.notAfter, '终止时间 notAfter'),
  ]
  if (raw.notBefore.date.getTime() > raw.notAfter.date.getTime()) {
    timeEncodingErrors.push('起始时间晚于终止时间 (notBefore > notAfter)')
  }

  items.push({
    id: 'basic-validity-encoding',
    category: 'basic',
    clause: '5.2.3.5.2~5.2.3.5.4 / 表 C.1~C.4',
    field: 'validity (notBefore / notAfter)',
    title: '有效期 ASN.1 时间编码规范',
    status: timeEncodingErrors.length === 0 ? 'pass' : 'fail',
    expected:
      '≤2049 年采用 UTCTime (YYMMDDHHMMSSZ)，≥2050 年采用 GeneralizedTime (YYYYMMDDHHMMSSZ，无小数秒)',
    actual: `notBefore: ${raw.notBefore.tagName}("${raw.notBefore.rawAscii}") · notAfter: ${raw.notAfter.tagName}("${raw.notAfter.rawAscii}")`,
    message:
      timeEncodingErrors.length === 0
        ? '起始与终止时间的 UTCTime / GeneralizedTime 类型选择及 Zulu 秒级格式完全合规'
        : timeEncodingErrors.join('；'),
  })

  const nowMs = Date.now()
  const inValidityWindow =
    nowMs >= raw.notBefore.date.getTime() && nowMs <= raw.notAfter.date.getTime()
  items.push({
    id: 'basic-validity-window',
    category: 'basic',
    clause: '附录 A.2 表 A.2 / 5.2.3.5',
    field: 'validity (当前时效)',
    title: '证书当前有效期状态',
    status: inValidityWindow ? 'pass' : 'warn',
    expected: '当前时间处于 [notBefore, notAfter] 有效区间内',
    actual: `${certInfo.validFrom} 至 ${certInfo.validTo}`,
    message: inValidityWindow
      ? '证书当前处于有效期内'
      : nowMs < raw.notBefore.date.getTime()
        ? '证书尚未到达生效时间（结构检测不受影响，但线上业务暂不可用）'
        : '证书已超过终止有效期（历史样本结构检测不受影响，线上业务需更新证书）',
  })

  // 4. subjectPublicKeyInfo
  const isSm2Spki =
    (raw.spkiAlgOid === OID.ecPublicKey && raw.spkiCurveOid === OID.sm2) ||
    raw.spkiAlgOid === OID.sm2
  if (isSm2Spki) {
    const pubHex = bytesToHexLower(raw.spkiKeyBytes)
    const normalizedPoint =
      raw.spkiKeyBytes.length === 65 && raw.spkiKeyBytes[0] === 0x04
        ? pubHex
        : raw.spkiKeyBytes.length === 64
          ? `04${pubHex}`
          : ''
    const pointValid =
      raw.spkiUnusedBits === 0 &&
      raw.spkiKeyBytes.length === 65 &&
      raw.spkiKeyBytes[0] === 0x04 &&
      isValidSm2PointHex(normalizedPoint)
    const directOidWarn =
      raw.spkiAlgOid === OID.sm2 && raw.spkiCurveOid !== OID.sm2
        ? '（注：algorithm 直接使用了 1.2.156.10197.1.301，标准推荐使用 id-ecPublicKey 1.2.840.10045.2.1 + 参数 1.2.156.10197.1.301）'
        : ''

    items.push({
      id: 'basic-spki',
      category: 'basic',
      clause: '5.2.3.7 / GM/T 0010 / 表 C.1~C.4',
      field: 'subjectPublicKeyInfo',
      title: '主体公钥算法与 SM2 椭圆曲线点校验',
      status: pointValid ? (directOidWarn ? 'warn' : 'pass') : 'fail',
      expected:
        'algorithm = id-ecPublicKey (1.2.840.10045.2.1) + parameters = SM2 (1.2.156.10197.1.301)，256 位未压缩有效曲线点 (04||X||Y)',
      actual: `alg=${raw.spkiAlgOid}, params=${raw.spkiCurveOid || raw.spkiParamTag || '无'}, keyLen=${raw.spkiKeyBytes.length} 字节`,
      message: pointValid
        ? `SM2 256 位公钥参数合规，且公钥坐标点经椭圆曲线方程验证有效${directOidWarn}`
        : raw.spkiKeyBytes.length !== 65 || raw.spkiKeyBytes[0] !== 0x04
          ? `SM2 公钥 BIT STRING 应为 65 字节未压缩点格式 (0x04||X||Y)，实际为 ${raw.spkiKeyBytes.length} 字节`
          : 'SM2 公钥坐标点不在 sm2p256v1 椭圆曲线上或 unusedBits 不为 0',
    })
  } else if (raw.spkiAlgOid === OID.rsaEncryption) {
    const bits = raw.rsaModulusBits || 0
    const rsaStructOk = bits >= 2048 && raw.spkiParamTag === 'NULL' && raw.spkiUnusedBits === 0
    items.push({
      id: 'basic-spki',
      category: 'basic',
      clause: '5.2.3.7 / 表 C.1~C.4',
      field: 'subjectPublicKeyInfo',
      title: '主体公钥算法与密钥长度',
      status: rsaStructOk ? 'warn' : 'fail',
      expected: '国密证书应采用 SM2 256 位公钥；表 C 兼容 RSA 时要求 parameters=NULL 且模长 ≥ 2048 位',
      actual: `RSA (${bits} 位), parameters=${raw.spkiParamTag || '缺失'}`,
      message: rsaStructOk
        ? `RSA 模长 ${bits} 位满足表 C 最低 2048 位要求，但该证书非国密 SM2 公钥证书`
        : `RSA 公钥不符合表 C 要求（模长 ${bits} 位需 ≥ 2048 位，且参数须为 NULL）`,
    })
  } else {
    items.push({
      id: 'basic-spki',
      category: 'basic',
      clause: '5.2.3.7 / 表 C.1~C.4',
      field: 'subjectPublicKeyInfo',
      title: '主体公钥算法与曲线参数',
      status: 'fail',
      expected: 'SM2 椭圆曲线公钥 (1.2.840.10045.2.1 + 1.2.156.10197.1.301)',
      actual: `${certInfo.publicKey.algorithm} (alg=${raw.spkiAlgOid}, curve=${raw.spkiCurveOid || '无'})`,
      message: '公钥算法或椭圆曲线不是国密 SM2 (1.2.156.10197.1.301)',
    })
  }

  // 5. issuerUniqueID & subjectUniqueID (表 A.2: 本文件中不使用)
  items.push({
    id: 'basic-unique-ids',
    category: 'basic',
    clause: '附录 A.2 表 A.2 / 5.2.3.8 / 5.2.3.9',
    field: 'issuerUniqueID / subjectUniqueID',
    title: '唯一标识符禁用检查',
    status: !raw.hasIssuerUniqueId && !raw.hasSubjectUniqueId ? 'pass' : 'fail',
    expected: '本文件中不使用（证书中应不包含 issuerUniqueID 与 subjectUniqueID）',
    actual:
      !raw.hasIssuerUniqueId && !raw.hasSubjectUniqueId
        ? '均未包含'
        : [
            raw.hasIssuerUniqueId ? '包含 issuerUniqueID' : '',
            raw.hasSubjectUniqueId ? '包含 subjectUniqueID' : '',
          ]
            .filter(Boolean)
            .join('、'),
    message:
      !raw.hasIssuerUniqueId && !raw.hasSubjectUniqueId
        ? '未包含禁用的 issuerUniqueID 与 subjectUniqueID 字段'
        : '违反表 A.2 与 5.2.3.8~9“本文件中不使用 / 证书中应不包含本项”的规定',
  })

  // 6. extensions 存在性与无重复 OID (5.2.4.1)
  const seenOids = new Set<string>()
  const duplicateOids = new Set<string>()
  for (const ext of raw.extensions) {
    if (seenOids.has(ext.oid)) duplicateOids.add(ext.oid)
    seenOids.add(ext.oid)
  }

  items.push({
    id: 'basic-extensions-seq',
    category: 'basic',
    clause: '5.2.3.10 / 5.2.4.1',
    field: 'extensions',
    title: '扩展域序列与 OID 唯一性',
    status: raw.hasExtensionsWrapper && raw.extensions.length > 0 && duplicateOids.size === 0 ? 'pass' : 'fail',
    expected: '包含 [3] EXPLICIT Extensions 非空序列，且同一扩展 OID 在单张证书中只出现一次',
    actual: raw.hasExtensionsWrapper
      ? `共 ${raw.extensions.length} 个扩展${duplicateOids.size ? `，重复 OID: ${[...duplicateOids].join(', ')}` : '，无重复 OID'}`
      : '缺失扩展域',
    message:
      !raw.hasExtensionsWrapper || raw.extensions.length === 0
        ? '证书缺失扩展项序列'
        : duplicateOids.size > 0
          ? `存在重复出现的扩展 OID: ${[...duplicateOids].join(', ')}，违反 5.2.4.1`
          : `扩展域包含 ${raw.extensions.length} 项扩展，OID 均唯一`,
  })

  // --------------------------------------------------------------------------
  // 三、主体与颁发者甄别名称结构（表 B.1 / 表 B.2 / 5.2.3.4 / 5.2.3.6）
  // --------------------------------------------------------------------------

  const ALLOWED_DIR_TAGS = new Set([12, 19, 20, 28, 30, 22]) // UTF8, Printable, Teletex, Universal, BMP (+ IA5 for legacy emailAddress)
  const checkDnEncoding = (attrs: RawDnAttribute[]) => {
    const bad = attrs.filter(
      (a) => a.tagClass !== 1 || (!ALLOWED_DIR_TAGS.has(a.tagNumber) && a.oid !== '1.2.840.113549.1.9.1')
    )
    const nonUtf8Chinese = attrs.filter(
      (a) => a.oid !== '2.5.4.6' && a.tagNumber === 20 // TeletexString
    )
    return { bad, nonUtf8Chinese }
  }

  const issuerActualStr = formatDnInActualOrder(certInfo.issuerEntries)
  const subjectActualStr = formatDnInActualOrder(certInfo.subjectEntries)

  const issuerEnc = checkDnEncoding(raw.issuerAttrs)
  items.push({
    id: 'dn-issuer',
    category: 'subject-structure',
    clause: '5.2.3.4 / 表 C.1~C.4',
    field: 'issuer (颁发者)',
    title: '颁发者 DN 非空与字符串编码',
    status:
      raw.issuerAttrs.length === 0 || issuerEnc.bad.length > 0
        ? 'fail'
        : issuerEnc.nonUtf8Chinese.length > 0
          ? 'warn'
          : 'pass',
    expected: '非空 RDNSequence，属性值采用 DirectoryString（首选 UTF8String，国家 C 为 PrintableString）',
    actual: issuerActualStr || '(空)',
    message:
      raw.issuerAttrs.length === 0
        ? '颁发者 issuer 不能为空甄别名称'
        : issuerEnc.bad.length > 0
          ? `颁发者包含非标准字符串标签: ${issuerEnc.bad.map((b) => b.tagName).join(', ')}`
          : issuerEnc.nonUtf8Chinese.length > 0
            ? '颁发者使用了 TeletexString，5.2.3.4 规定 UTF8String 是首选编码类型'
            : `颁发者包含 ${raw.issuerAttrs.length} 个属性项，编码合规`,
  })

  // 根 CA / 下级 CA 的颁发者与主体关系
  const sameIssuerSubject = isSameDn(raw)
  if (profile === 'ca') {
    items.push({
      id: 'dn-ca-self-match',
      category: 'subject-structure',
      clause: '附录 C.2 表 C.1',
      field: 'issuer == subject',
      title: '自签名根 CA 颁发者与主体一致性',
      status: sameIssuerSubject ? 'pass' : 'fail',
      expected: '自签名 CA 证书的 issuer.Name 应与 subject.Name（主题 DN）一致',
      actual: sameIssuerSubject ? '一致' : `issuer="${issuerActualStr}" ≠ subject="${subjectActualStr}"`,
      message: sameIssuerSubject
        ? '自签名根 CA 证书的颁发者与主体 DN 完全一致'
        : '自签名根 CA 证书的颁发者与主体 DN 不一致，不符合表 C.1 要求',
    })
  } else if (profile === 'sub-ca') {
    items.push({
      id: 'dn-subca-diff',
      category: 'subject-structure',
      clause: '附录 C.3 表 C.2',
      field: 'issuer / subject',
      title: '下级 CA 颁发者与主体层级区分',
      status: !sameIssuerSubject ? 'pass' : 'warn',
      expected: '下级 CA 由上级根 CA 签发，issuer 应与上级发行者主题 DN 一致且区别于自身 subject',
      actual: !sameIssuerSubject ? '主体与上级颁发者已区分' : 'issuer 与 subject 完全相同（疑似自签名根 CA）',
      message: !sameIssuerSubject
        ? '下级 CA 颁发者与自身主体 DN 层次清晰'
        : '当前证书 issuer 与 subject 相同，若为根 CA 请切换为「CA 证书（自签名根 CA）」检测',
    })
  }

  // 主体非空与编码检查 (5.2.3.6)
  const sanNode = byOid(OID.subjectAltName)
  const subEnc = checkDnEncoding(raw.subjectAttrs)
  if (raw.subjectAttrs.length === 0) {
    const emptySubjectValid = !isCaProfile && Boolean(sanNode && sanNode.critical)
    items.push({
      id: 'dn-subject',
      category: 'subject-structure',
      clause: '5.2.3.6',
      field: 'subject (主体)',
      title: '主体 DN 存在性与空序列规则',
      status: emptySubjectValid ? 'pass' : 'fail',
      expected: isCaProfile
        ? 'CA 证书主体必须是非空甄别名称'
        : '主体非空；若命名信息仅出现在 subjectAltName 中，主体须为空序列且 subjectAltName 必须标记为关键 (TRUE)',
      actual: emptySubjectValid ? '空序列（已配置关键 SAN 扩展）' : '空序列（未配置关键 SAN 或为 CA 证书）',
      message: emptySubjectValid
        ? '主体为空序列且 subjectAltName 已标记为关键，符合 5.2.3.6 规则'
        : isCaProfile
          ? 'CA 证书的 subject 不能为空'
          : '终端证书 subject 为空时，必须包含 subjectAltName 扩展并将其标记为关键 (critical=TRUE)',
    })
  } else {
    const countryAttr = raw.subjectAttrs.find((a) => a.oid === '2.5.4.6')
    const countryVal = certInfo.subject.C || ''
    const countryWarn =
      countryAttr && (!/^[A-Za-z]{2}$/.test(countryVal) || countryVal.toUpperCase() !== countryVal)
        ? `国家代码 C="${countryVal}" 建议使用两位大写国家码（如 CN）`
        : ''

    items.push({
      id: 'dn-subject',
      category: 'subject-structure',
      clause: '5.2.3.6 / GB/T 16264.8',
      field: 'subject (主体)',
      title: '主体 DN 属性与 DirectoryString 编码',
      status:
        subEnc.bad.length > 0
          ? 'fail'
          : subEnc.nonUtf8Chinese.length > 0 || Boolean(countryWarn)
            ? 'warn'
            : 'pass',
      expected: '非空 RDNSequence，采用 UTF8String / PrintableString 等合规 DirectoryString 编码',
      actual: subjectActualStr,
      message:
        subEnc.bad.length > 0
          ? `主体包含非标准 ASN.1 字符串类型: ${subEnc.bad.map((b) => b.tagName).join(', ')}`
          : countryWarn ||
            (subEnc.nonUtf8Chinese.length > 0
              ? '主体使用了 TeletexString，建议使用首选的 UTF8String'
              : `主体包含 ${raw.subjectAttrs.length} 个 RDN 属性项，编码规范`),
    })

    // 主体 DN 排列顺序检查（按表 B.1 / 表 B.2 定义的层级顺序 C → ST → L → O → OU → CN，仅对当前证书已提供的项检查顺序，不要求写全）
    const SUBJECT_ORDER_SPEC: Record<string, { rank: number; short: string; label: string }> = {
      '2.5.4.6': { rank: 1, short: 'C', label: '国家(C)' },
      '2.5.4.8': { rank: 2, short: 'ST', label: '省份(ST)' },
      '2.5.4.7': { rank: 3, short: 'L', label: '地市(L)' },
      '2.5.4.10': { rank: 4, short: 'O', label: '组织(O)' },
      '2.5.4.11': { rank: 5, short: 'OU', label: '机构(OU)' },
      '2.5.4.3': { rank: 6, short: 'CN', label: '名称(CN)' },
    }

    const presentRanked = certInfo.subjectEntries
      .map((entry) => {
        const spec = SUBJECT_ORDER_SPEC[entry.oid]
        return spec ? { ...spec, value: entry.value } : null
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    const orderClause =
      profile === 'user'
        ? '附录 B.1 表 B.1'
        : profile === 'server'
          ? '附录 B.2 表 B.2'
          : '附录 B 表 B.1/B.2 / 5.2.3.6'

    if (presentRanked.length > 0) {
      let inOrder = true
      let maxRankSeen = 0
      for (const item of presentRanked) {
        if (item.rank < maxRankSeen) {
          inOrder = false
          break
        }
        maxRankSeen = item.rank
      }

      const actualOrderStr = presentRanked.map((x) => x.short).join(' → ')
      const expectedSortedStr = [...presentRanked]
        .sort((a, b) => a.rank - b.rank)
        .map((x) => x.short)
        .join(' → ')

      items.push({
        id: 'dn-subject-order',
        category: 'subject-structure',
        clause: orderClause,
        field: 'subject RDN 顺序 (C → ST → L → O → OU → CN)',
        title: '主体 DN 属性排列顺序',
        status: inOrder ? 'pass' : 'fail',
        expected: `无需写全 6 项，当前证书已包含的属性项按 C → ST → L → O → OU → CN 顺序应排列为：${expectedSortedStr}`,
        actual: `${subjectActualStr}（实际顺序：${actualOrderStr}）`,
        message: inOrder
          ? `当前证书提供的 ${presentRanked.length} 项主体标准属性按 ${actualOrderStr} 顺序排列，符合规范`
          : `主体属性顺序不符合标准层级要求：当前顺序为 ${actualOrderStr}，应调整为 ${expectedSortedStr}`,
      })
    }
  }

  // --------------------------------------------------------------------------
  // 四、证书类型必选扩展与位值约束（表 B.1~B.2 / 表 C.1~C.4）
  // --------------------------------------------------------------------------

  // 1. authorityKeyIdentifier (除自签名根 CA 外必选！)
  const akiNode = byOid(OID.authorityKeyIdentifier)
  const akiParsed = extractAkiInfo(akiNode)
  if (profile === 'ca') {
    if (akiNode) {
      const skiBytes = extractSkiBytes(byOid(OID.subjectKeyIdentifier))
      const selfAkiMatch =
        !akiParsed?.keyIdBytes ||
        !skiBytes ||
        (akiParsed.keyIdBytes.length === skiBytes.length &&
          akiParsed.keyIdBytes.every((b, idx) => b === skiBytes[idx]))
      items.push({
        id: 'req-aki',
        category: 'required-ext',
        clause: '5.2.4.2.2 / 附录 C.2 表 C.1',
        field: `authorityKeyIdentifier (${OID.authorityKeyIdentifier})`,
        title: '自签名根 CA 颁发机构密钥标识符',
        status: !akiNode.critical && selfAkiMatch ? 'pass' : 'fail',
        expected: '自签名 CA 可省略本项；若包含则应为非关键 (FALSE) 且与自身主体密钥标识符一致',
        actual: `已包含 (critical=${akiNode.critical}, KeyID=${akiParsed?.keyIdBytes ? bytesToHexUpper(akiParsed.keyIdBytes, ':') : '无'})`,
        message:
          !akiNode.critical && selfAkiMatch
            ? '自签名 CA 包含 AKI 且与自身 SKI 一致、标记为非关键'
            : akiNode.critical
              ? 'authorityKeyIdentifier 必须标记为非关键 (FALSE)'
              : '自签名根 CA 的 AKI.keyIdentifier 与自身 SKI 不一致',
      })
    } else {
      items.push({
        id: 'req-aki',
        category: 'required-ext',
        clause: '5.2.4.2.2 / 附录 C.2 表 C.1',
        field: `authorityKeyIdentifier (${OID.authorityKeyIdentifier})`,
        title: '自签名根 CA 颁发机构密钥标识符',
        status: 'pass',
        expected: '5.2.4.2.2 规定：CA 以自签证书形式发放其公钥时，可省略颁发机构密钥标识符',
        actual: '已按自签证书规范省略',
        message: '符合表 C.1 与 5.2.4.2.2 自签根 CA 省略 AKI 的规范',
      })
    }
  } else {
    const akiOk = Boolean(akiNode && !akiNode.critical && akiParsed?.hasKeyId)
    items.push({
      id: 'req-aki',
      category: 'required-ext',
      clause:
        profile === 'sub-ca'
          ? '5.2.4.2.2 / 表 C.2'
          : profile === 'user'
            ? '5.2.4.2.2 / 表 B.1'
            : profile === 'server'
              ? '5.2.4.2.2 / 表 B.2'
              : `5.2.4.2.2 / ${profile === 'terminal-sign' ? '表 C.3' : '表 C.4'}`,
      field: `authorityKeyIdentifier (${OID.authorityKeyIdentifier})`,
      title: '颁发机构密钥标识符 (AKI)',
      status: akiOk ? 'pass' : 'fail',
      expected: '必须包含，critical = FALSE（非关键），且必须包含 keyIdentifier (OCTET STRING) 项',
      actual: !akiNode
        ? '缺失'
        : `critical=${akiNode.critical}, keyIdentifier=${akiParsed?.keyIdBytes ? bytesToHexUpper(akiParsed.keyIdBytes, ':') : '缺失'}`,
      message: !akiNode
        ? '5.2.4.2.2 规定：除自签证书之外，所有的证书应包含 authorityKeyIdentifier 扩展且包含 keyIdentifier 项'
        : akiNode.critical
          ? 'authorityKeyIdentifier 必须为非关键扩展 (critical=FALSE)'
          : !akiParsed?.hasKeyId
            ? 'authorityKeyIdentifier 缺少必须包含的 keyIdentifier 字段'
            : '已包含非关键 AKI 扩展及 keyIdentifier',
    })
  }

  // 2. subjectKeyIdentifier (所有证书类型在表 B.1~B.2 与表 C.1~C.4 中均为必选！)
  const skiNode = byOid(OID.subjectKeyIdentifier)
  const skiBytes = extractSkiBytes(skiNode)
  const skiStructOk = Boolean(skiNode && !skiNode.critical && skiBytes && skiBytes.length > 0)
  items.push({
    id: 'req-ski',
    category: 'required-ext',
    clause: '5.2.4.2.3 / 表 A.3 / 表 B / 表 C',
    field: `subjectKeyIdentifier (${OID.subjectKeyIdentifier})`,
    title: '主体密钥标识符 (SKI) 存在性与关键度',
    status: skiStructOk ? 'pass' : 'fail',
    expected: '必须包含，critical = FALSE（非关键），值为非空 OCTET STRING',
    actual: !skiNode
      ? '缺失'
      : `critical=${skiNode.critical}, KeyID=${skiBytes ? bytesToHexUpper(skiBytes, ':') : '无效结构'}`,
    message: !skiNode
      ? '缺少必须包含的主体密钥标识符 (subjectKeyIdentifier) 扩展'
      : skiNode.critical
        ? 'subjectKeyIdentifier 必须标记为非关键 (critical=FALSE)'
        : !skiBytes || !skiBytes.length
          ? 'subjectKeyIdentifier 编码不是有效的非空 OCTET STRING'
          : '已包含非关键 SKI 扩展',
  })

  // 3. basicConstraints
  const bcNode = byOid(OID.basicConstraints)
  const bcParsed = extractBasicConstraints(bcNode)
  if (isCaProfile) {
    const pathLenValid =
      bcParsed?.pathLen === undefined || (Number.isInteger(bcParsed.pathLen) && bcParsed.pathLen >= 0)
    const caBcOk = Boolean(bcNode && bcNode.critical && bcParsed?.isCA && pathLenValid)
    items.push({
      id: 'req-basic-constraints',
      category: 'required-ext',
      clause: `5.2.4.2.12 / 表 A.3 / ${profile === 'ca' ? '表 C.1' : '表 C.2'}`,
      field: `basicConstraints (${OID.basicConstraints})`,
      title: 'CA 基本限制 (BasicConstraints)',
      status: caBcOk ? 'pass' : 'fail',
      expected: 'CA 证书必须包含，标记为关键 (critical=TRUE)，且 cA = TRUE（若有 pathLenConstraint 应 ≥ 0）',
      actual: !bcNode
        ? '缺失'
        : `critical=${bcNode.critical}, cA=${bcParsed?.isCA ?? false}${bcParsed?.pathLen !== undefined ? `, pathLenConstraint=${bcParsed.pathLen}` : ''}`,
      message: !bcNode
        ? 'CA 证书缺少必须包含的 basicConstraints 扩展'
        : !bcNode.critical
          ? '表 A.3 与 5.2.4.2.12 规定 CA 证书的 basicConstraints 必须标记为关键 (critical=TRUE)'
          : !bcParsed?.isCA
            ? 'CA 证书的 basicConstraints.cA 必须置为 TRUE'
            : !pathLenValid
              ? 'pathLenConstraint 必须为大于或等于 0 的整数'
              : 'CA 基本限制扩展符合关键度与 cA=TRUE 要求',
    })
  } else {
    // 终端实体证书：表 B/C 未强制必须出现，但如果出现，表 A.3 明确规定：“终端实体证书标记为非关键”，且 cA 须为 FALSE！
    if (bcNode) {
      const eeBcStatus: GmCheckStatus =
        bcParsed?.isCA ? 'fail' : bcNode.critical ? 'fail' : 'pass'
      items.push({
        id: 'req-basic-constraints',
        category: 'required-ext',
        clause: '附录 A.3 表 A.3 / 5.2.4.2.12',
        field: `basicConstraints (${OID.basicConstraints})`,
        title: '终端实体证书基本限制 (BasicConstraints)',
        status: eeBcStatus,
        expected: '终端实体证书可省略；若包含则 cA 应为 FALSE，且按表 A.3 规定“终端实体证书标记为非关键 (FALSE)”',
        actual: `critical=${bcNode.critical}, cA=${bcParsed?.isCA ?? false}`,
        message: bcParsed?.isCA
          ? '非 CA 终端证书的 basicConstraints.cA 被错误置为 TRUE！'
          : bcNode.critical
            ? '违反表 A.3 规定：终端实体证书的 basicConstraints 应标记为非关键 (critical=FALSE)'
            : '终端实体证书 basicConstraints (cA=FALSE, 非关键) 合规',
      })
    } else {
      items.push({
        id: 'req-basic-constraints',
        category: 'required-ext',
        clause: '附录 A.3 表 A.3 / 表 B / 表 C.3~C.4',
        field: `basicConstraints (${OID.basicConstraints})`,
        title: '终端实体证书基本限制 (BasicConstraints)',
        status: 'pass',
        expected: '终端实体证书在表 B.1/B.2 与表 C.3/C.4 中均不要求包含 basicConstraints（若包含须 cA=FALSE 且非关键）',
        actual: '未包含（符合终端实体证书规范）',
        message: '未包含多余 CA 权限，符合终端实体证书规范',
      })
    }
  }

  // 4. keyUsage (所有证书类型必选！)
  const kuNode = byOid(OID.keyUsage)
  const kuParsed = extractKeyUsage(kuNode)
  if (!kuNode || !kuParsed) {
    items.push({
      id: 'req-key-usage',
      category: 'required-ext',
      clause: '5.2.4.2.4 / 表 A.3 / 表 B / 表 C',
      field: `keyUsage (${OID.keyUsage})`,
      title: '密钥用法 (KeyUsage) 扩展与位值',
      status: 'fail',
      expected: '必须包含 keyUsage 扩展，且标记为关键 (critical=TRUE)',
      actual: '缺失或编码损坏',
      message: '缺少必须包含的密钥用法 (KeyUsage) 扩展',
    })
  } else {
    // 关键度检查：2023 版表 A.3 与表 C 均要求 critical = TRUE；2012 版单证书允许非关键
    const critRequired = standardVersion === '2023' || isAppendixC || isCaProfile
    const critOk = critRequired ? kuNode.critical : true

    const b = kuParsed.bits
    const hasSign = b[0] || b[1]
    const hasEnc = b[2] || b[3] || b[4]
    const hasCaSign = b[5] || b[6]
    const invalidEncDecOnly = !b[4] && (b[7] || b[8])

    let kuStatus: GmCheckStatus = critOk ? 'pass' : 'fail'
    let kuExpected = ''
    let kuMsg = ''

    if (isCaProfile) {
      kuExpected = 'critical=TRUE；keyCertSign(1)、cRLSign(1)，其余位在表 C.1/C.2 中均为 0'
      const strictCaMatch = b[5] && b[6] && !b[0] && !b[1] && !b[2] && !b[3] && !b[4] && !b[7] && !b[8]
      if (!b[5] || !b[6] || hasEnc || invalidEncDecOnly) {
        kuStatus = 'fail'
        kuMsg = !b[5] || !b[6]
          ? 'CA 证书的 KeyUsage 必须同时置位 keyCertSign 与 cRLSign（表 C.1 / C.2）'
          : 'CA 证书不得启用加密/密钥协商位'
      } else if (!strictCaMatch) {
        kuStatus = kuStatus === 'fail' ? 'fail' : 'warn'
        kuMsg =
          '已启用 keyCertSign 与 cRLSign，但额外开启了签名位（正文 5.2.4.2.4 允许用于在线管理事务签名，表 C.1/C.2 典型值为 0）'
      } else {
        kuMsg = '完全符合表 C.1 / C.2 CA 证书密钥用法位要求（keyCertSign + cRLSign）'
      }
    } else if (profile === 'terminal-sign') {
      kuExpected = 'critical=TRUE；digitalSignature=1、nonRepudiation=1，其余位均为 0（表 C.3）'
      if (!hasSign || hasEnc || hasCaSign || invalidEncDecOnly) {
        kuStatus = 'fail'
        kuMsg = hasCaSign
          ? '终端实体签名证书不得包含 keyCertSign 或 cRLSign 权限'
          : hasEnc
            ? '终端实体签名证书不得包含加密位（违反表 C.3 与 C.1 双证分离原则）'
            : '终端实体签名证书必须启用 digitalSignature / nonRepudiation 签名位'
      } else if (!(b[0] && b[1])) {
        kuStatus = kuStatus === 'fail' ? 'fail' : 'warn'
        kuMsg =
          '符合 5.2.4.2.4 签名证书定义（a/b 位至少置一），注：表 C.3 标准工作表中 digitalSignature 与 nonRepudiation 均置为 1'
      } else {
        kuMsg = '完全符合表 C.3 终端实体签名证书密钥用法（digitalSignature + nonRepudiation）'
      }
    } else if (profile === 'terminal-encrypt') {
      kuExpected =
        'critical=TRUE；keyEncipherment / dataEncipherment / keyAgreement 置位（表 C.4 为全 1），签名位与 CA 位均为 0'
      if (!hasEnc || hasSign || hasCaSign || invalidEncDecOnly) {
        kuStatus = 'fail'
        kuMsg = hasSign
          ? '终端实体加密证书不得包含 digitalSignature 或 nonRepudiation 签名位（违反表 C.4 与 C.1 双证分离）'
          : hasCaSign
            ? '终端实体加密证书不得包含 CA 签发位'
            : invalidEncDecOnly
              ? '未置 keyAgreement 位时不得单独设置 encipherOnly / decipherOnly (5.2.4.2.4)'
              : '终端实体加密证书必须启用加密/密钥协商位 (keyEncipherment / dataEncipherment / keyAgreement)'
      } else if (!(b[2] && b[3] && b[4])) {
        kuMsg =
          '符合 5.2.4.2.4 加密证书定义（已启用加密/协商位且未混用签名位；注：表 C.4 典型示例将 c/d/e 三位均标为 1）'
      } else {
        kuMsg = '完全符合表 C.4 终端实体加密证书密钥用法位（keyEncipherment + dataEncipherment + keyAgreement）'
      }
    } else {
      // 用户证书 (表 B.1) 或 服务器证书 (表 B.2)
      kuExpected =
        'critical=TRUE；按单用途使用签名位 (digitalSignature/nonRepudiation) 或加密位 (keyEncipherment/dataEncipherment/keyAgreement)，不得置 CA 签发位，不宜单证兼作签密'
      if (hasCaSign || (!hasSign && !hasEnc) || invalidEncDecOnly) {
        kuStatus = 'fail'
        kuMsg = hasCaSign
          ? '用户/服务器终端证书不得包含 keyCertSign 或 cRLSign 权限'
          : 'KeyUsage 未设置任何有效签名或加密用途位'
      } else if (hasSign && hasEnc) {
        kuStatus = kuStatus === 'fail' ? 'fail' : 'warn'
        kuMsg =
          '单张终端证书同时启用了签名与加密用法；附录 C.1 通则指出：“既用作签名又用于加密的单张终端实体证书，由于其安全和可管理性存在问题，因此不宜使用”'
      } else {
        kuMsg = hasSign
          ? `密钥用法合规（${profile === 'server' ? '服务器签名证书' : '用户签名证书'}）`
          : `密钥用法合规（${profile === 'server' ? '服务器加密证书' : '用户加密证书'}）`
      }
    }

    if (!critOk) {
      kuStatus = 'fail'
      kuMsg = `违反表 A.3 与表 C 要求：keyUsage 扩展必须标记为关键 (critical=TRUE)，当前为 FALSE。${kuMsg}`
    }

    items.push({
      id: 'req-key-usage',
      category: 'required-ext',
      clause: '5.2.4.2.4 / 表 A.3 / 附录 C.1 / 表 B~C',
      field: `keyUsage (${OID.keyUsage})`,
      title: '密钥用法 (KeyUsage) 关键度与位值校验',
      status: kuStatus,
      expected: kuExpected,
      actual: `critical=${kuNode.critical}；启用位: ${kuParsed.activeLabels.join('、') || '无'}`,
      message: kuMsg,
    })
  }

  // 5. 服务器证书专属必选扩展：SAN 主体替换名称 (表 B.2)
  if (profile === 'server') {
    const sanParsed = extractSanInfo(sanNode)
    const expectedCrit = raw.subjectAttrs.length === 0
    const sanCritOk = sanNode ? sanNode.critical === expectedCrit : false
    const hasServerIdentity = sanParsed.dnsNames.length > 0 || sanParsed.ipAddresses.length > 0
    const sanOk = Boolean(sanNode && sanParsed.total > 0 && !sanParsed.hasInvalidIpLen && sanCritOk && hasServerIdentity)

    items.push({
      id: 'req-server-san',
      category: 'required-ext',
      clause: '附录 B.2 表 B.2 / 5.2.4.2.9',
      field: `subjectAltName (${OID.subjectAltName})`,
      title: '服务器证书 SAN 主体替换名称',
      status: !sanNode || sanParsed.total === 0 || sanParsed.hasInvalidIpLen || !sanCritOk
        ? 'fail'
        : hasServerIdentity
          ? 'pass'
          : 'warn',
      expected: `服务器证书（表 B.2）必须包含 SAN 主体替换名称，critical=${expectedCrit}，且包含服务器域名 (dNSName) 或 IP 地址 (iPAddress)`,
      actual: !sanNode
        ? '缺失'
        : `critical=${sanNode.critical}，共 ${sanParsed.total} 项 (${extInfoByOid(OID.subjectAltName)?.summary || ''})`,
      message: !sanNode
        ? '违反表 B.2：服务器证书必须包含 SAN 主体替换名称 (subjectAltName) 扩展'
        : !sanCritOk
          ? `subjectAltName 关键度错误：主体${expectedCrit ? '为空时必须为关键(TRUE)' : '非空时应为非关键(FALSE)'}`
          : sanParsed.hasInvalidIpLen
            ? 'SAN 中 iPAddress OCTET STRING 字节长度无效（IPv4 应为 4 字节，IPv6 应为 16 字节）'
            : sanOk
              ? `SAN 包含有效服务器身份标识（DNS ${sanParsed.dnsNames.length} 项 / IP ${sanParsed.ipAddresses.length} 项）`
              : '已包含 SAN 扩展，但未发现 dNSName 或 iPAddress 条目',
    })
  }

  // 6. CRLDistributionPoints（除自签名根 CA 外，表 B.1、表 B.2、表 C.2、表 C.3、表 C.4 均要求包含！）
  const cdpNode = byOid(OID.crlDistributionPoints)
  if (profile !== 'ca') {
    const cdpInfo = extractCdpInfo(cdpNode)
    const uriCheck = checkUriSchemes(cdpInfo.uris)
    const hasValidDp = cdpInfo.count > 0 && (cdpInfo.uris.length > 0 || cdpInfo.hasDirectoryName)
    const cdpStatus: GmCheckStatus =
      !cdpNode || cdpNode.critical || !hasValidDp ? 'fail' : uriCheck.status

    items.push({
      id: 'req-cdp',
      category: 'required-ext',
      clause:
        profile === 'user'
          ? '附录 B.1 表 B.1 / 5.2.4.2.15'
          : profile === 'server'
            ? '附录 B.2 表 B.2 / 5.2.4.2.15'
            : `5.2.4.2.15 / ${RESOLVED_PROFILE_META[profile].tableRef}`,
      field: `cRLDistributionPoints (${OID.crlDistributionPoints})`,
      title: 'CRL 分发点 (CRLDistributionPoints)',
      status: cdpStatus,
      expected: '必须包含，critical = FALSE（非关键），包含 directoryName 或采用 "ldap://" / "http://" 的 URI',
      actual: !cdpNode
        ? '缺失'
        : `critical=${cdpNode.critical}, 分发点 ${cdpInfo.count} 个 (${cdpInfo.uris.join(', ') || (cdpInfo.hasDirectoryName ? 'directoryName' : '空')})`,
      message: !cdpNode
        ? `当前类型规范要求包含 CRLDistributionPoints 扩展`
        : cdpNode.critical
          ? '表 A.3 规定 CRLDistributionPoints 应标记为非关键 (critical=FALSE)'
          : !hasValidDp
            ? 'CRLDistributionPoints 未包含有效的分发点 URI 或 directoryName'
            : uriCheck.msg,
    })
  }

  // 7. certificatePolicies（表 C.2 下级 CA、表 C.3 终端签名、表 C.4 终端加密的必须扩展！）
  const cpNode = byOid(OID.certificatePolicies)
  if (profile === 'sub-ca' || profile === 'terminal-sign' || profile === 'terminal-encrypt') {
    const cpInfo = extractPoliciesInfo(cpNode)
    const cpBaseOk = Boolean(cpNode && !cpNode.critical && cpInfo.policyOids.length > 0)
    items.push({
      id: 'req-cert-policies',
      category: 'required-ext',
      clause: `5.2.4.2.7 / ${RESOLVED_PROFILE_META[profile].tableRef}`,
      field: `certificatePolicies (${OID.certificatePolicies})`,
      title: '证书策略 (certificatePolicies)',
      status: !cpBaseOk ? 'fail' : cpInfo.hasQualifiers ? 'warn' : 'pass',
      expected: '表 C.2~C.4 必须扩展，critical = FALSE，包含策略 OID（表 C 注明不建议包含 policyQualifiers）',
      actual: !cpNode
        ? '缺失'
        : `critical=${cpNode.critical}, 策略 OID: ${cpInfo.policyOids.join(', ') || '无'}${cpInfo.hasQualifiers ? '（含限定符）' : ''}`,
      message: !cpNode
        ? `${RESOLVED_PROFILE_META[profile].tableRef}“必须的扩展”要求包含 certificatePolicies`
        : cpNode.critical
          ? '表 A.3 规定 certificatePolicies 应为非关键 (critical=FALSE)'
          : cpInfo.policyOids.length === 0
            ? 'certificatePolicies 未解析到有效的 policyIdentifier OID'
            : cpInfo.hasQualifiers
              ? '已包含证书策略 OID；注：表 C 描述建议“The inclusion of policy qualifiers is discouraged（不建议包含策略限定语）”'
              : '证书策略扩展结构与关键度完全合规',
    })
  }

  // 8. authorityInfoAccess（表 C.2 下级 CA、表 C.3 终端签名、表 C.4 终端加密的必须扩展！）
  const aiaNode = byOid(OID.authorityInfoAccess)
  if (profile === 'sub-ca' || profile === 'terminal-sign' || profile === 'terminal-encrypt') {
    const aiaDescs = extractAccessDescriptions(aiaNode)
    const methods = aiaDescs.map((d) => d.methodOid)
    const hasCaIssuersOrOcsp = methods.includes(OID.caIssuers) || methods.includes(OID.ocsp)
    const uris = aiaDescs.map((d) => d.uri).filter((u): u is string => Boolean(u))
    const uriCheck = checkUriSchemes(uris)
    const aiaOk = Boolean(aiaNode && !aiaNode.critical && hasCaIssuersOrOcsp)

    items.push({
      id: 'req-aia',
      category: 'required-ext',
      clause: `5.2.4.3.2 / ${RESOLVED_PROFILE_META[profile].tableRef}`,
      field: `authorityInfoAccess (${OID.authorityInfoAccess})`,
      title: '机构信息访问 (authorityInfoAccess)',
      status: !aiaOk ? 'fail' : uris.length ? uriCheck.status : 'warn',
      expected:
        '表 C.2~C.4 必须扩展，critical = FALSE，包含 id-ad-caIssuers (1.3.6.1.5.5.7.48.2) 和/或 id-ad-ocsp (1.3.6.1.5.5.7.48.1)',
      actual: !aiaNode
        ? '缺失'
        : `critical=${aiaNode.critical}, 方法: ${methods.join(', ') || '无'}, URI: ${uris.join(', ') || '非 URI 形式'}`,
      message: !aiaNode
        ? `${RESOLVED_PROFILE_META[profile].tableRef}“必须的扩展”要求包含 authorityInfoAccess`
        : aiaNode.critical
          ? 'authorityInfoAccess 必须标记为非关键 (critical=FALSE)'
          : !hasCaIssuersOrOcsp
            ? 'authorityInfoAccess 未包含标准的 id-ad-caIssuers 或 id-ad-ocsp 访问方法'
            : uris.length
              ? uriCheck.msg
              : '包含访问方法但未采用 URI (ldap:// 或 http://) 形式',
    })
  }

  // 9. subjectInfoAccess（表 C.1 根 CA 与 表 C.2 下级 CA 的必须扩展！）
  const siaNode = byOid(OID.subjectInfoAccess)
  if (isCaProfile) {
    const siaDescs = extractAccessDescriptions(siaNode)
    const repoDescs = siaDescs.filter((d) => d.methodOid === OID.caRepository)
    const repoUris = repoDescs.map((d) => d.uri).filter((u): u is string => Boolean(u))
    const uriCheck = repoUris.length ? checkUriSchemes(repoUris) : { status: 'fail' as GmCheckStatus, msg: '缺少 URI' }

    items.push({
      id: 'req-ca-sia',
      category: 'required-ext',
      clause: `5.2.4.3.3 / ${profile === 'ca' ? '表 C.1' : '表 C.2'}`,
      field: `subjectInfoAccess (${OID.subjectInfoAccess})`,
      title: 'CA 主体信息访问存储库 (subjectInfoAccess)',
      status: !siaNode || siaNode.critical || repoDescs.length === 0 || !repoUris.length ? 'fail' : uriCheck.status,
      expected:
        '表 C.1/C.2 必须扩展，critical = FALSE，至少包含一个 id-ad-caRepository (1.3.6.1.5.5.7.48.5) 实例且采用 ldap:// 或 http:// URI',
      actual: !siaNode
        ? '缺失'
        : `critical=${siaNode.critical}, caRepository URI: ${repoUris.join(', ') || '未包含'}`,
      message: !siaNode
        ? `${profile === 'ca' ? '表 C.1' : '表 C.2'}“必须的扩展”要求 CA 证书包含 subjectInfoAccess (id-ad-caRepository)`
        : siaNode.critical
          ? 'subjectInfoAccess 必须为非关键扩展 (critical=FALSE)'
          : repoDescs.length === 0 || !repoUris.length
            ? 'CA 证书 subjectInfoAccess 至少应包含一个指向 CA 证书位置的 id-ad-caRepository (1.3.6.1.5.5.7.48.5) URI'
            : uriCheck.msg,
    })
  }

  // --------------------------------------------------------------------------
  // 五、标准扩展域关键度与通则校验（表 A.3 / C.1 通则）
  // --------------------------------------------------------------------------

  // 逐一核对当前证书中所有已出现扩展的关键度是否符合表 A.3，并拦截未知关键扩展 (C.1 通则)
  const criticalityViolations: string[] = []
  const unknownCriticalOids: string[] = []
  const caOnlyInEndEntity: string[] = []

  const MUST_BE_NON_CRITICAL = new Set<string>([
    OID.authorityKeyIdentifier,
    OID.subjectKeyIdentifier,
    OID.privateKeyUsagePeriod,
    OID.certificatePolicies,
    OID.issuerAltName,
    OID.subjectDirectoryAttributes,
    OID.crlDistributionPoints,
    OID.freshestCRL,
    OID.authorityInfoAccess,
    OID.subjectInfoAccess,
    OID.identifyCode,
    OID.residenterCardNumber,
    OID.passportNumber,
    OID.insuranceNumber,
    OID.icRegistrationNumber,
    OID.organizationCode,
    OID.taxationNumber,
    OID.usci,
  ])

  const CA_ONLY_EXTENSIONS = new Set<string>([
    OID.policyMappings,
    OID.nameConstraints,
    OID.policyConstraints,
    OID.inhibitAnyPolicy,
  ])

  for (const ext of raw.extensions) {
    const meta = getOidMetadata(ext.oid)
    const extLabel = meta.known && meta.name !== ext.oid ? `${meta.name} (${ext.oid})` : ext.oid

    if (MUST_BE_NON_CRITICAL.has(ext.oid) && ext.critical) {
      criticalityViolations.push(`${extLabel} 在表 A.3 中规定为「非关键」，实际为 critical=TRUE`)
    }
    if (ext.oid === OID.subjectAltName) {
      const mustCrit = raw.subjectAttrs.length === 0
      if (mustCrit && !ext.critical) {
        criticalityViolations.push('subject 为空时 subjectAltName 必须标记为关键 (TRUE)')
      } else if (!mustCrit && ext.critical) {
        criticalityViolations.push('subject 非空时表 A.3 规定 subjectAltName 为非关键 (FALSE)')
      }
    }
    if (!TABLE_A3_STANDARD_EXTENSION_OIDS.has(ext.oid) && ext.critical) {
      unknownCriticalOids.push(extLabel)
    }
    if (!isCaProfile && CA_ONLY_EXTENSIONS.has(ext.oid)) {
      caOnlyInEndEntity.push(extLabel)
    }
  }

  items.push({
    id: 'crit-table-a3-all',
    category: 'criticality',
    clause: '附录 A.3 表 A.3',
    field: 'Extension.critical',
    title: '已含标准扩展的关键度 (Criticality) 合规性',
    status: criticalityViolations.length === 0 ? 'pass' : 'fail',
    expected: '所有标准扩展项的 critical 布尔值严格匹配表 A.3《标准的扩展域》关键度要求',
    actual:
      criticalityViolations.length === 0
        ? `已检查 ${raw.extensions.length} 个扩展，关键度全部匹配表 A.3`
        : criticalityViolations.join('；'),
    message:
      criticalityViolations.length === 0
        ? '全部已出现标准扩展的关键度标记均符合 GM/T 0015 表 A.3'
        : criticalityViolations.join('；'),
  })

  items.push({
    id: 'crit-unknown-critical',
    category: 'criticality',
    clause: '附录 C.1 通则',
    field: '未列在工作表中的关键扩展',
    title: '非标准关键扩展禁用检查',
    status: unknownCriticalOids.length === 0 ? 'pass' : 'fail',
    expected: '附录 C.1 通则规定：“对于未列在工作表中的关键扩展，不应在 PKI 证书或证书撤销列表内容中使用”',
    actual: unknownCriticalOids.length === 0 ? '无非标准关键扩展' : unknownCriticalOids.join('、'),
    message:
      unknownCriticalOids.length === 0
        ? '未发现未列入标准工作表的关键扩展'
        : `存在被禁止的非标准关键扩展：${unknownCriticalOids.join('、')}`,
  })

  if (!isCaProfile) {
    items.push({
      id: 'crit-ca-only-ext',
      category: 'criticality',
      clause: '5.2.4.2.8 / 5.2.4.2.13 / 5.2.4.2.14 / 5.2.4.2.16',
      field: 'CA 专属路径/策略约束扩展',
      title: '终端证书不包含 CA 专属约束扩展',
      status: caOnlyInEndEntity.length === 0 ? 'pass' : 'fail',
      expected: '终端实体证书不应包含 policyMappings、nameConstraints、policyConstraints、inhibitAnyPolicy',
      actual: caOnlyInEndEntity.length === 0 ? '未包含' : caOnlyInEndEntity.join('、'),
      message:
        caOnlyInEndEntity.length === 0
          ? '未包含仅限 CA 使用的策略映射或名称/策略约束扩展'
          : `终端证书错误包含了仅用于 CA 证书的扩展：${caOnlyInEndEntity.join('、')}`,
    })
  }

  // privateKeyUsagePeriod 特殊约束检查 (5.2.4.2.6：仅用于数字签名密钥)
  const pkupNode = byOid(OID.privateKeyUsagePeriod)
  if (pkupNode) {
    const ku = extractKeyUsage(kuNode)
    const hasSignKey = Boolean(ku && (ku.bits[0] || ku.bits[1] || ku.bits[5] || ku.bits[6]))
    items.push({
      id: 'crit-pkup',
      category: 'criticality',
      clause: '5.2.4.2.6 / 表 A.3',
      field: `privateKeyUsagePeriod (${OID.privateKeyUsagePeriod})`,
      title: '私有密钥使用期适用范围',
      status: !pkupNode.critical && hasSignKey && profile !== 'terminal-encrypt' ? 'pass' : 'warn',
      expected: 'critical = FALSE，且 5.2.4.2.6 规定“它仅用于数字签名密钥”',
      actual: extInfoByOid(OID.privateKeyUsagePeriod)?.summary || '已包含',
      message:
        !hasSignKey || profile === 'terminal-encrypt'
          ? '5.2.4.2.6 规定 privateKeyUsagePeriod 仅用于数字签名密钥，加密证书不宜包含此项'
          : '私有密钥使用期扩展关键度与签名密钥用途匹配',
    })
  }

  // --------------------------------------------------------------------------
  // 六、可选扩展与国密实体标识扩展检查（表 A.3 / 表 C / 5.2.4.2.18~23）
  // --------------------------------------------------------------------------

  // 1. extKeyUsage（服务器证书及终端证书可选/推荐）
  const ekuNode = byOid(OID.extKeyUsage)
  const ekuOids = extractEkuOids(ekuNode)
  if (!isCaProfile) {
    if (ekuNode) {
      const serverAuthOk = profile !== 'server' || ekuOids.includes(OID.serverAuth)
      items.push({
        id: 'opt-eku',
        category: 'optional-ext',
        clause: '5.2.4.2.5 / 表 A.3 / 表 C.3~C.4',
        field: `extKeyUsage (${OID.extKeyUsage})`,
        title: '扩展密钥用途 (extKeyUsage)',
        status: ekuOids.length === 0 ? 'fail' : serverAuthOk ? 'pass' : 'warn',
        expected:
          profile === 'server'
            ? '包含有效 KeyPurposeId OID，服务器证书宜包含 id-kp-serverAuth (1.3.6.1.5.5.7.3.1)'
            : '包含至少一个有效 KeyPurposeId OID，critical 可根据是否严格限定用途设为 TRUE 或 FALSE',
        actual: `critical=${ekuNode.critical}, 用途: ${extInfoByOid(OID.extKeyUsage)?.summary || ekuOids.join(', ')}`,
        message:
          ekuOids.length === 0
            ? 'extKeyUsage 序列不能为空'
            : serverAuthOk
              ? '扩展密钥用途结构与 OID 合规'
              : '服务器证书的 extKeyUsage 未包含 serverAuth (1.3.6.1.5.5.7.3.1)',
      })
    } else {
      items.push({
        id: 'opt-eku',
        category: 'optional-ext',
        clause: '5.2.4.2.5 / 表 C.3~C.4',
        field: `extKeyUsage (${OID.extKeyUsage})`,
        title: '扩展密钥用途 (extKeyUsage)',
        status: 'optional',
        expected: '可选扩展（需要限定具体应用用途如 TLS serverAuth / clientAuth 时添加）',
        actual: '未包含',
        message: '未包含可选的扩展密钥用途项',
      })
    }
  }

  // 2. issuerAltName（表 C.1~C.4 均列为可选扩展）
  const ianNode = byOid(OID.issuerAltName)
  items.push({
    id: 'opt-ian',
    category: 'optional-ext',
    clause: '5.2.4.2.10 / 表 C.1~C.4',
    field: `issuerAltName (${OID.issuerAltName})`,
    title: '颁发者可选替换名称 (issuerAltName)',
    status: !ianNode ? 'optional' : !ianNode.critical && getChildren(ianNode.decodedValue).length > 0 ? 'pass' : 'fail',
    expected: '可选扩展；若包含则 critical = FALSE，且 GeneralNames 至少含 1 个条目',
    actual: !ianNode ? '未包含' : `critical=${ianNode.critical}, ${extInfoByOid(OID.issuerAltName)?.summary || ''}`,
    message: !ianNode
      ? '未包含可选的 issuerAltName 扩展'
      : ianNode.critical || getChildren(ianNode.decodedValue).length === 0
        ? 'issuerAltName 应为非关键且不能为空序列'
        : 'issuerAltName 扩展结构合规',
  })

  // 3. subjectAltName（非服务器终端证书为可选扩展）
  if (!isCaProfile && profile !== 'server') {
    const sanParsed = extractSanInfo(sanNode)
    items.push({
      id: 'opt-san',
      category: 'optional-ext',
      clause: '5.2.4.2.9 / 表 C.3~C.4',
      field: `subjectAltName (${OID.subjectAltName})`,
      title: '主体可选替换名称 (subjectAltName)',
      status: !sanNode
        ? 'optional'
        : sanParsed.total > 0 && !sanParsed.hasInvalidIpLen
          ? 'pass'
          : 'fail',
      expected: '可选扩展；若包含则至少含 1 个有效 GeneralName 条目',
      actual: !sanNode ? '未包含' : extInfoByOid(OID.subjectAltName)?.summary || `${sanParsed.total} 项`,
      message: !sanNode
        ? '未包含可选的 subjectAltName 扩展'
        : sanParsed.total === 0 || sanParsed.hasInvalidIpLen
          ? 'subjectAltName 为空或包含无效长度的 IP 地址条目'
          : 'subjectAltName 扩展条目编码合规',
    })
  }

  // 4. freshestCRL（下级 CA 与终端证书可选增量黑名单扩展）
  if (profile !== 'ca') {
    const fCrlNode = byOid(OID.freshestCRL)
    const fCrlInfo = extractCdpInfo(fCrlNode)
    items.push({
      id: 'opt-freshest-crl',
      category: 'optional-ext',
      clause: '5.2.4.2.17 / 表 C.2~C.4',
      field: `freshestCRL (${OID.freshestCRL})`,
      title: '最新增量 CRL (freshestCRL)',
      status: !fCrlNode
        ? 'optional'
        : !fCrlNode.critical && fCrlInfo.count > 0
          ? checkUriSchemes(fCrlInfo.uris).status
          : 'fail',
      expected: '可选扩展（使用增量 CRL 时包含）；critical = FALSE，URI 采用 ldap:// 或 http://',
      actual: !fCrlNode ? '未包含' : fCrlInfo.uris.join(', ') || `${fCrlInfo.count} 个分发点`,
      message: !fCrlNode
        ? '未使用增量黑名单扩展（可选）'
        : fCrlNode.critical || fCrlInfo.count === 0
          ? 'freshestCRL 必须为非关键且包含至少一个有效分发点'
          : checkUriSchemes(fCrlInfo.uris).msg,
    })
  }

  // 5. 国密专有个人/企业身份标识扩展检查 (5.2.4.2.18 ~ 5.2.4.2.23 & 表 A.3)
  const gmIdentitySpecs: Array<{
    oid: string
    name: string
    clause: string
    expectPrintable?: boolean
    expectUtf8?: boolean
    isChoice2012?: boolean
  }> = [
    { oid: OID.identifyCode, name: '个人身份标识码 (IdentifyCode)', clause: '5.2.4.2.18 / 表 A.3', isChoice2012: true },
    { oid: OID.residenterCardNumber, name: '居民身份证号码 (residenterCardNumber)', clause: 'GM/T 0015-2023 5.2.4.2.18', expectPrintable: true },
    { oid: OID.passportNumber, name: '个人护照号码 (passportNumber)', clause: 'GM/T 0015-2023 5.2.4.2.18', expectUtf8: true },
    { oid: OID.insuranceNumber, name: '个人社会保险号 (InsuranceNumber)', clause: '5.2.4.2.19 / 表 A.3', expectPrintable: true },
    { oid: OID.icRegistrationNumber, name: '企业工商注册号 (ICRegistrationNumber)', clause: '5.2.4.2.20 / 表 A.3', expectPrintable: true },
    { oid: OID.organizationCode, name: '企业组织机构代码 (OrganizationCode)', clause: '5.2.4.2.21 / 表 A.3', expectPrintable: true },
    { oid: OID.taxationNumber, name: '企业税号 (TaxationNumber)', clause: '5.2.4.2.22 / 表 A.3', expectPrintable: true },
    { oid: OID.usci, name: '统一社会信用代码 (UniformSocialCreditIdentifier)', clause: 'GM/T 0015-2023 5.2.4.2.23 / 表 A.3', expectPrintable: true },
  ]

  const presentGmIds = gmIdentitySpecs.filter((s) => Boolean(byOid(s.oid)))
  if (presentGmIds.length > 0) {
    for (const spec of presentGmIds) {
      const node = byOid(spec.oid)!
      const val = node.decodedValue
      const tagName = val ? getUniversalTagName(val.idBlock.tagClass, val.idBlock.tagNumber) : '原始字节'
      let status: GmCheckStatus = node.critical ? 'fail' : 'pass'
      let msg = `${spec.name} 非关键属性及 ASN.1 编码合规`

      if (node.critical) {
        msg = `表 A.3 规定 ${spec.name} 必须标记为非关键 (critical=FALSE)`
      } else if (spec.oid === OID.usci && standardVersion === '2012') {
        status = 'info'
        msg = '统一社会信用代码 (1.2.156.10260.4.4) 为 GM/T 0015-2023 新增标准扩展项，结构合规'
      } else if (spec.expectPrintable && val && val.idBlock.tagNumber !== 19) {
        status = 'warn'
        msg = `标准 5.2.4.2 定义该项类型为 PrintableString，当前编码为 ${tagName}（部分 CA 使用 UTF8String）`
      } else if (spec.expectUtf8 && val && val.idBlock.tagNumber !== 12) {
        status = 'warn'
        msg = `2023 版 5.2.4.2.18 定义护照号码类型为 UTF8String，当前编码为 ${tagName}`
      } else if (spec.isChoice2012 && val && val.idBlock.tagClass !== 3 && val.idBlock.tagNumber !== 19 && val.idBlock.tagNumber !== 12) {
        status = 'warn'
        msg = `个人身份标识码编码类型为 ${tagName}，请确认符合 CHOICE [0]/[1]/[2] 或 PrintableString 定义`
      }

      items.push({
        id: `opt-gm-id-${spec.oid}`,
        category: 'optional-ext',
        clause: spec.clause,
        field: `${spec.name} (${spec.oid})`,
        title: spec.name,
        status,
        expected: `critical = FALSE，${spec.expectPrintable ? 'PrintableString' : spec.expectUtf8 ? 'UTF8String' : 'CHOICE / PrintableString'}`,
        actual: `${extInfoByOid(spec.oid)?.summary || '(空)'} [${tagName}]`,
        message: msg,
      })
    }
  } else if (!isCaProfile) {
    items.push({
      id: 'opt-gm-identity-summary',
      category: 'optional-ext',
      clause: '5.2.4.2.18~23 / 表 A.3',
      field: '1.2.156.10260.4.*',
      title: '国密实体身份标识扩展（身份证/统一社会信用代码等）',
      status: 'optional',
      expected: '可选扩展（表 A.3 定义个人身份标识码、社保号、工商注册号、组织机构代码、税号、统一社会信用代码）',
      actual: '未包含',
      message: '当前证书未携带 1.2.156.10260.4.* 系列可选实体身份扩展',
    })
  }

  // --------------------------------------------------------------------------
  // 七、密钥标识符派生与密码学验签（5.2.4.2.2~3 / SM3 / SM2 验签）
  // --------------------------------------------------------------------------

  // 1. SKI 公钥 SM3 摘要派生核验
  if (skiBytes && skiBytes.length > 0 && raw.spkiKeyBytes.length > 0) {
    const skiCheck = checkSkiDigestDerivation(
      skiBytes,
      raw.spkiKeyBytes,
      standardVersion,
      !isCaProfile,
      '主体密钥标识符 SKI'
    )
    const expectedSm3Low160 = bytesToHexUpper(sm3Bytes(raw.spkiKeyBytes).subarray(12, 32), ':')
    items.push({
      id: 'crypto-ski-hash',
      category: 'chain-crypto',
      clause: '5.2.4.2.2 / 5.2.4.2.3 / 表 C.1~C.4',
      field: 'subjectKeyIdentifier.keyIdentifier',
      title: standardVersion === '2023' ? 'SKI 公钥 SM3 杂凑值派生核验' : 'SKI 公钥 SHA-1 / SM3 派生核验',
      status: skiCheck.status,
      expected:
        standardVersion === '2023'
          ? `公钥 BIT STRING 值的 SM3 摘要（方法 a 低 160 位应为 ${expectedSm3Low160}）`
          : '公钥 BIT STRING 值的 SHA-1 160 位摘要（或 SM3 摘要）',
      actual: bytesToHexUpper(skiBytes, ':'),
      message: skiCheck.detail,
    })
  }

  // 2. 证书密码学签名验证 & 上级 CA 链式关联校验
  if (profile === 'ca' || isSameDn(raw)) {
    // 自签名证书：直接用自身公钥进行密码学验签！
    if (raw.outerSigAlgOid === OID.sm3WithSm2 && isSm2Spki && raw.spkiKeyBytes.length === 65) {
      let sigOk = false
      let errText = ''
      try {
        const pubHex = bytesToHexLower(raw.spkiKeyBytes)
        const sigHex = bytesToHexLower(raw.sigValueBytes)
        sigOk = sm2.doVerifySignature(Array.from(raw.tbsBytes), sigHex, pubHex, {
          hash: true,
          der: true,
          userId: cryptoCtx.userId,
        })
      } catch (e: any) {
        errText = e?.message || '验签异常'
      }
      items.push({
        id: 'crypto-self-sig',
        category: 'chain-crypto',
        clause: '5.1 / 5.2.2 / GM/T 0009',
        field: 'signatureValue (自签名验签)',
        title: '自签名证书 SM3withSM2 密码学签名验证',
        status: sigOk ? 'pass' : 'fail',
        expected: `使用本证书 SM2 公钥与 ZA (userId="${cryptoCtx.userId}") 对 tbsCertificate 验证签名通过`,
        actual: sigOk ? '密码学验签通过' : `验签失败${errText ? ` (${errText})` : ''}`,
        message: sigOk
          ? '自签名证书的 SM3withSM2 数字签名真实有效，证书内容未被篡改'
          : '自签名证书 SM3withSM2 验签未通过（请检查证书完整性或签名者 userId 是否非默认值 1234567812345678）',
      })
    } else if (cryptoCtx.asyncSigVerified !== undefined) {
      items.push({
        id: 'crypto-self-sig',
        category: 'chain-crypto',
        clause: '5.1 / 5.2.2',
        field: 'signatureValue (自签名验签)',
        title: '自签名证书密码学签名验证',
        status: cryptoCtx.asyncSigVerified ? 'pass' : 'fail',
        expected: '使用本证书公钥验证 tbsCertificate 签名通过',
        actual: cryptoCtx.asyncSigVerified ? '密码学验签通过' : `验签失败 ${cryptoCtx.asyncSigError || ''}`,
        message: cryptoCtx.asyncSigVerified ? '自签名密码学验证通过' : '自签名密码学验证失败',
      })
    }
  } else if (cryptoCtx.issuerCertInfo && cryptoCtx.issuerRaw) {
    // 提供了签发者 CA 证书：校验 DN 匹配 + AKI==Issuer.SKI + 密码学签名！
    const issRaw = cryptoCtx.issuerRaw
    const dnMatch =
      raw.issuerRawBytes.length === issRaw.subjectRawBytes.length &&
      raw.issuerRawBytes.every((b, i) => b === issRaw.subjectRawBytes[i])

    items.push({
      id: 'crypto-issuer-dn',
      category: 'chain-crypto',
      clause: '5.2.3.6 / 表 C.2~C.4',
      field: 'issuer == IssuerCert.subject',
      title: '颁发者 DN 与签发 CA 证书主体一致性',
      status: dnMatch ? 'pass' : 'fail',
      expected: '本证书 issuer 甄别名称与上级 CA 证书的 subject 完全一致',
      actual: dnMatch
        ? issuerActualStr
        : `本证书 issuer="${issuerActualStr}" ≠ CA subject="${formatDnInActualOrder(cryptoCtx.issuerCertInfo.subjectEntries)}"`,
      message: dnMatch ? '与上级签发 CA 证书的主体 DN 完全一致' : '本证书的颁发者 DN 与所提供的签发 CA 证书不匹配',
    })

    const issSki = extractSkiBytes(issRaw.extensions.find((e) => e.oid === OID.subjectKeyIdentifier))
    if (akiParsed?.keyIdBytes) {
      if (issSki) {
        const keyIdMatch =
          akiParsed.keyIdBytes.length === issSki.length &&
          akiParsed.keyIdBytes.every((b, i) => b === issSki[i])
        items.push({
          id: 'crypto-aki-ski-match',
          category: 'chain-crypto',
          clause: '5.2.4.2.2 / 5.2.4.2.3',
          field: 'AKI.keyIdentifier == Issuer.SKI',
          title: 'AKI 与上级 CA 主体密钥标识符一致性',
          status: keyIdMatch ? 'pass' : 'fail',
          expected: '5.2.4.2.2 规定：若签发者证书有 SKI 扩展，本扩展 keyIdentifier 应与签发者 SKI 的值一致',
          actual: keyIdMatch
            ? bytesToHexUpper(akiParsed.keyIdBytes, ':')
            : `AKI=${bytesToHexUpper(akiParsed.keyIdBytes, ':')} ≠ CA SKI=${bytesToHexUpper(issSki, ':')}`,
          message: keyIdMatch
            ? '本证书 AKI.keyIdentifier 与签发 CA 证书 SKI 完全一致'
            : '本证书 AKI.keyIdentifier 与签发 CA 证书 SKI 不一致',
        })
      } else if (issRaw.spkiKeyBytes.length > 0) {
        const akiDeriv = checkSkiDigestDerivation(
          akiParsed.keyIdBytes,
          issRaw.spkiKeyBytes,
          standardVersion,
          false,
          'AKI.keyIdentifier 相对签发 CA 公钥'
        )
        items.push({
          id: 'crypto-aki-ski-match',
          category: 'chain-crypto',
          clause: '5.2.4.2.2',
          field: 'AKI.keyIdentifier',
          title: 'AKI 签发者公钥 SM3 摘要核验',
          status: akiDeriv.status,
          expected: '签发者公钥值的 SM3 摘要',
          actual: bytesToHexUpper(akiParsed.keyIdBytes, ':'),
          message: akiDeriv.detail,
        })
      }
    }

    // 使用上级 CA 公钥验签
    const issIsSm2 =
      (issRaw.spkiAlgOid === OID.ecPublicKey && issRaw.spkiCurveOid === OID.sm2) ||
      issRaw.spkiAlgOid === OID.sm2
    if (raw.outerSigAlgOid === OID.sm3WithSm2 && issIsSm2 && issRaw.spkiKeyBytes.length === 65) {
      let sigOk = false
      let errText = ''
      try {
        sigOk = sm2.doVerifySignature(
          Array.from(raw.tbsBytes),
          bytesToHexLower(raw.sigValueBytes),
          bytesToHexLower(issRaw.spkiKeyBytes),
          { hash: true, der: true, userId: cryptoCtx.userId }
        )
      } catch (e: any) {
        errText = e?.message || '验签异常'
      }
      items.push({
        id: 'crypto-issuer-sig',
        category: 'chain-crypto',
        clause: '5.1 / 5.2.2 / GM/T 0009',
        field: 'signatureValue (上级 CA 验签)',
        title: '上级 CA 公钥 SM3withSM2 签名验证',
        status: sigOk ? 'pass' : 'fail',
        expected: '使用签发 CA 证书的 SM2 公钥验证本证书 tbsCertificate 签名通过',
        actual: sigOk ? '上级 CA 签名验证通过' : `验签失败${errText ? ` (${errText})` : ''}`,
        message: sigOk
          ? '上级 CA 对本证书的 SM3withSM2 数字签名验证通过'
          : '上级 CA 公钥验签失败，请确认是否提供了正确的直接签发 CA 证书及 userId',
      })
    } else if (cryptoCtx.asyncSigVerified !== undefined) {
      items.push({
        id: 'crypto-issuer-sig',
        category: 'chain-crypto',
        clause: '5.1 / 5.2.2',
        field: 'signatureValue (上级 CA 验签)',
        title: '上级 CA 公钥签名验证',
        status: cryptoCtx.asyncSigVerified ? 'pass' : 'fail',
        expected: '使用签发 CA 证书公钥验证本证书签名通过',
        actual: cryptoCtx.asyncSigVerified ? '上级 CA 签名验证通过' : '上级 CA 签名验证失败',
        message: cryptoCtx.asyncSigVerified ? '上级 CA 签名验证通过' : '上级 CA 签名验证未通过',
      })
    }
  } else {
    items.push({
      id: 'crypto-issuer-hint',
      category: 'chain-crypto',
      clause: '5.1 / 5.2.4.2.2',
      field: '签发者 CA 证书关联校验',
      title: '上级签发 CA 签名与 AKI 链核验',
      status: 'info',
      expected: '可选：在左侧展开「签发者 CA 证书」粘贴上级 CA 证书后，可额外核验 AKI==CA.SKI 及 SM3withSM2 证书签名',
      actual: '未提供上级 CA 证书（仅执行单证书格式与国密规范检测）',
      message: '如需一并验证证书签名真伪与上下级密钥标识符对应关系，可在左侧补充签发者 CA 证书',
    })
  }

  return items
}

// ============================================================================
// Public Entry Points (Sync & Async)
// ============================================================================

export interface GmCheckOptions {
  standardVersion?: GmStandardVersion
  profile?: GmCertProfileInput
  issuerInput?: string
  userId?: string
}

function buildReportFromParsed(
  certInfo: CertificateInfo,
  raw: RawCertInspection,
  options: GmCheckOptions,
  asyncSigResult?: { verified: boolean; error?: string }
): GmCheckReport {
  const standardVersion = options.standardVersion ?? '2023'
  const requestedProfile = options.profile ?? 'auto'
  const userId = options.userId?.trim() || '1234567812345678'

  let issuerCertInfo: CertificateInfo | undefined
  let issuerRaw: RawCertInspection | undefined
  if (options.issuerInput?.trim()) {
    issuerCertInfo = parseCertificate(options.issuerInput.trim(), 'standard')
    issuerRaw = inspectRawCert(issuerCertInfo)
  }

  const detected = detectGmCertProfile(raw)
  const resolvedProfile = resolveProfile(requestedProfile, raw, detected.profile)

  const cryptoCtx: CryptoVerifyContext = {
    issuerCertInfo,
    issuerRaw,
    userId,
    asyncSigVerified: asyncSigResult?.verified,
    asyncSigError: asyncSigResult?.error,
  }

  const items = evaluateForProfile(resolvedProfile, standardVersion, certInfo, raw, cryptoCtx)

  const counts = {
    pass: items.filter((i) => i.status === 'pass').length,
    warn: items.filter((i) => i.status === 'warn').length,
    fail: items.filter((i) => i.status === 'fail').length,
    optional: items.filter((i) => i.status === 'optional').length,
    info: items.filter((i) => i.status === 'info').length,
    totalActive: items.filter((i) => i.status === 'pass' || i.status === 'warn' || i.status === 'fail')
      .length,
  }

  const isGmAlgorithm =
    raw.outerSigAlgOid === OID.sm3WithSm2 &&
    ((raw.spkiAlgOid === OID.ecPublicKey && raw.spkiCurveOid === OID.sm2) ||
      raw.spkiAlgOid === OID.sm2)

  const overallStatus: GmCheckReport['overallStatus'] =
    counts.fail > 0 ? 'non-compliant' : counts.warn > 0 ? 'warning' : 'compliant'

  // 多类型兼容性对比矩阵
  const allProfiles: GmResolvedProfile[] = [
    'ca',
    'sub-ca',
    'user',
    'server',
    'terminal-sign',
    'terminal-encrypt',
  ]
  const profileMatrix: GmProfileSummary[] = allProfiles.map((p) => {
    const subItems =
      p === resolvedProfile
        ? items
        : evaluateForProfile(p, standardVersion, certInfo, raw, cryptoCtx)
    const passCount = subItems.filter((i) => i.status === 'pass').length
    const warnCount = subItems.filter((i) => i.status === 'warn').length
    const failCount = subItems.filter((i) => i.status === 'fail').length
    const meta = RESOLVED_PROFILE_META[p]
    return {
      profile: p,
      label: meta.label,
      shortLabel: meta.shortLabel,
      tableRef: meta.tableRef,
      passCount,
      warnCount,
      failCount,
      compliant: failCount === 0,
    }
  })

  return {
    standardVersion,
    requestedProfile,
    resolvedProfile,
    detectedProfile: detected.profile,
    detectedReason: detected.reason,
    profileLabel: RESOLVED_PROFILE_META[resolvedProfile].label,
    tableRef: RESOLVED_PROFILE_META[resolvedProfile].tableRef,
    overallStatus,
    isGmAlgorithm,
    counts,
    certificateInfo: certInfo,
    items,
    profileMatrix,
  }
}

export function checkCertificateGm(input: string, options: GmCheckOptions = {}): GmCheckReport {
  const certInfo = parseCertificate(input, 'standard')
  const raw = inspectRawCert(certInfo)
  return buildReportFromParsed(certInfo, raw, options)
}

async function tryVerifyNonSm2Signature(
  certDerBytes: Uint8Array,
  issuerDerBytes?: Uint8Array
): Promise<{ verified: boolean; error?: string } | undefined> {
  try {
    const cert = new pkijs.Certificate({ schema: asn1js.fromBER(toBuf(certDerBytes)).result })
    const issuer = issuerDerBytes
      ? new pkijs.Certificate({ schema: asn1js.fromBER(toBuf(issuerDerBytes)).result })
      : cert
    const ok = await cert.verify(issuer)
    return { verified: ok }
  } catch (e: any) {
    return { verified: false, error: e?.message || '验签异常' }
  }
}

export async function checkCertificateGmAsync(
  input: string,
  options: GmCheckOptions = {}
): Promise<GmCheckReport> {
  const certInfo = parseCertificate(input, 'standard')
  const raw = inspectRawCert(certInfo)

  let asyncSigResult: { verified: boolean; error?: string } | undefined
  if (raw.outerSigAlgOid !== OID.sm3WithSm2) {
    if (options.issuerInput?.trim()) {
      const issInfo = parseCertificate(options.issuerInput.trim(), 'standard')
      asyncSigResult = await tryVerifyNonSm2Signature(raw.derBytes, hexToBytes(issInfo.raw.der))
    } else if (isSameDn(raw)) {
      asyncSigResult = await tryVerifyNonSm2Signature(raw.derBytes)
    }
  }

  return buildReportFromParsed(certInfo, raw, options, asyncSigResult)
}

export async function checkCertificateGmFromFile(
  file: File,
  options: GmCheckOptions = {}
): Promise<GmCheckReport> {
  const certInfo = await parseCertificateFromFile(file, 'standard')
  const raw = inspectRawCert(certInfo)

  let asyncSigResult: { verified: boolean; error?: string } | undefined
  if (raw.outerSigAlgOid !== OID.sm3WithSm2) {
    if (options.issuerInput?.trim()) {
      const issInfo = parseCertificate(options.issuerInput.trim(), 'standard')
      asyncSigResult = await tryVerifyNonSm2Signature(raw.derBytes, hexToBytes(issInfo.raw.der))
    } else if (isSameDn(raw)) {
      asyncSigResult = await tryVerifyNonSm2Signature(raw.derBytes)
    }
  }

  return buildReportFromParsed(certInfo, raw, options, asyncSigResult)
}

// ============================================================================
// Built-in Normative GM/T 0015-2023 Sample Certificate Generator
// ============================================================================

const SAMPLE_ROOT_PRIVATE_HEX =
  '3945208f7b2144b13f36e38ac6d39f95889393692860b51a42fb81ef4df7c5b8'
const SAMPLE_SUB_PRIVATE_HEX =
  '58892b807074f53fbf67288a1dfaa1ac313455fe60355affd7326e41c6b27e42'
const SAMPLE_EE_PRIVATE_HEX =
  '1f4c76b2a0c8d53b792e84a9103f6bc2e4815d90237a6f8bc12e4509d38a7c61'

const sm2Typed = sm2 as typeof sm2 & {
  getPublicKeyFromPrivateKey(privateKey: string): string
}

function buildDnSchema(pairs: Array<[string, string]>): pkijs.RelativeDistinguishedNames {
  const rdns = pairs.map(([oid, val]) => {
    const attrVal =
      oid === '2.5.4.6'
        ? new asn1js.PrintableString({ value: val })
        : new asn1js.Utf8String({ value: val })
    return new asn1js.Set({
      value: [new pkijs.AttributeTypeAndValue({ type: oid, value: attrVal }).toSchema()],
    })
  })
  const seq = new asn1js.Sequence({ value: rdns })
  return new pkijs.RelativeDistinguishedNames({
    schema: asn1js.fromBER(seq.toBER(false)).result,
  })
}

function buildSm2SpkiAndSki(privHex: string): {
  pubHex: string
  spki: pkijs.PublicKeyInfo
  skiLow160: Uint8Array
} {
  const pubHex = sm2Typed.getPublicKeyFromPrivateKey(privHex)
  const pubBytes = hexToBytes(pubHex)
  const skiLow160 = sm3Bytes(pubBytes).subarray(12, 32)
  const spki = new pkijs.PublicKeyInfo({
    algorithm: new pkijs.AlgorithmIdentifier({
      algorithmId: OID.ecPublicKey,
      algorithmParams: new asn1js.ObjectIdentifier({ value: OID.sm2 }),
    }),
    subjectPublicKey: new asn1js.BitString({ valueHex: toBuf(pubBytes) }),
  })
  return { pubHex, spki, skiLow160 }
}

function extNode(oid: string, derValue: ArrayBuffer, critical = false): pkijs.Extension {
  return new pkijs.Extension({ extnID: oid, critical, extnValue: derValue })
}

function encodeKeyUsageDer(bitIndices: number[]): ArrayBuffer {
  const maxBit = Math.max(...bitIndices, 0)
  const byteLen = Math.floor(maxBit / 8) + 1
  const bytes = new Uint8Array(byteLen)
  for (const b of bitIndices) {
    bytes[Math.floor(b / 8)] |= 0x80 >> (b % 8)
  }
  const unusedBits = byteLen * 8 - (maxBit + 1)
  return new asn1js.BitString({ unusedBits, valueHex: toBuf(bytes) }).toBER(false)
}

function encodeAkiDer(keyId: Uint8Array): ArrayBuffer {
  return new asn1js.Sequence({
    value: [
      new asn1js.Primitive({
        idBlock: { tagClass: 3, tagNumber: 0 },
        valueHex: toBuf(keyId),
      }),
    ],
  }).toBER(false)
}

function encodeSkiDer(keyId: Uint8Array): ArrayBuffer {
  return new asn1js.OctetString({ valueHex: toBuf(keyId) }).toBER(false)
}

function encodeCdpDer(uri: string): ArrayBuffer {
  return new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [
          new asn1js.Constructed({
            idBlock: { tagClass: 3, tagNumber: 0 },
            value: [
              new asn1js.Constructed({
                idBlock: { tagClass: 3, tagNumber: 0 },
                value: [
                  new asn1js.Primitive({
                    idBlock: { tagClass: 3, tagNumber: 6 },
                    valueHex: toBuf(new TextEncoder().encode(uri)),
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  }).toBER(false)
}

function encodeAccessDescDer(entries: Array<[string, string]>): ArrayBuffer {
  return new asn1js.Sequence({
    value: entries.map(
      ([methodOid, uri]) =>
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: methodOid }),
            new asn1js.Primitive({
              idBlock: { tagClass: 3, tagNumber: 6 },
              valueHex: toBuf(new TextEncoder().encode(uri)),
            }),
          ],
        })
    ),
  }).toBER(false)
}

function encodePoliciesDer(policyOid: string): ArrayBuffer {
  return new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [new asn1js.ObjectIdentifier({ value: policyOid })],
      }),
    ],
  }).toBER(false)
}

function signSm2CertToPem(
  cert: pkijs.Certificate,
  signerPrivHex: string,
  signerPubHex: string
): string {
  const sigAlg = new pkijs.AlgorithmIdentifier({ algorithmId: OID.sm3WithSm2 })
  cert.signature = sigAlg
  cert.signatureAlgorithm = sigAlg
  const tbsSchema = cert.toSchema(true).valueBlock.value[0]
  const tbsDer = new Uint8Array(tbsSchema.toBER(false))
  const sigHex = sm2.doSignature(Array.from(tbsDer), signerPrivHex, {
    hash: true,
    der: true,
    publicKey: signerPubHex,
    userId: '1234567812345678',
  })
  cert.signatureValue = new asn1js.BitString({ valueHex: toBuf(hexToBytes(sigHex)) })
  const fullDer = new Uint8Array(cert.toSchema(true).toBER(false))
  const b64 = btoa(String.fromCharCode(...fullDer))
  const lines = b64.match(/.{1,64}/g)?.join('\n') || b64
  return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----`
}

function makeStandardValidity(): { notBefore: pkijs.Time; notAfter: pkijs.Time } {
  const now = new Date()
  now.setUTCMilliseconds(0)
  const from = new Date(now.getTime() - 86400000 * 10)
  const to = new Date(now.getTime() + 86400000 * 365 * 3)
  return {
    notBefore: new pkijs.Time({ type: from.getUTCFullYear() >= 2050 ? 1 : 0, value: from }),
    notAfter: new pkijs.Time({ type: to.getUTCFullYear() >= 2050 ? 1 : 0, value: to }),
  }
}

export function generateGmSampleCertificate(
  preset: GmSamplePreset['key']
): { certPem: string; issuerPem?: string; profile: GmCertProfileInput; label: string } {
  const rootKey = buildSm2SpkiAndSki(SAMPLE_ROOT_PRIVATE_HEX)
  const subKey = buildSm2SpkiAndSki(SAMPLE_SUB_PRIVATE_HEX)
  const eeKey = buildSm2SpkiAndSki(SAMPLE_EE_PRIVATE_HEX)

  const rootDn = buildDnSchema([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '国家商用密码示例根认证中心'],
    ['2.5.4.11', 'PKI 信任根管理部'],
    ['2.5.4.3', 'GM Demo Root CA'],
  ])

  const subDn = buildDnSchema([
    ['2.5.4.6', 'CN'],
    ['2.5.4.10', '国家商用密码示例根认证中心'],
    ['2.5.4.11', '二级签发机构'],
    ['2.5.4.3', 'GM Demo Issuing Sub CA'],
  ])

  const { notBefore, notAfter } = makeStandardValidity()

  // 构建合规根 CA 证书（表 C.1）
  const rootCert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x01, 0x00, 0x20, 0x23, 0x00, 0x01)) }),
    issuer: rootDn,
    notBefore,
    notAfter,
    subject: rootDn,
    subjectPublicKeyInfo: rootKey.spki,
    extensions: [
      extNode(OID.subjectKeyIdentifier, encodeSkiDer(rootKey.skiLow160), false),
      extNode(
        OID.subjectInfoAccess,
        encodeAccessDescDer([[OID.caRepository, 'http://ca.gm-demo.cn/certs/rootca.cer']]),
        false
      ),
      extNode(
        OID.basicConstraints,
        new pkijs.BasicConstraints({ cA: true }).toSchema().toBER(false),
        true
      ),
      extNode(OID.keyUsage, encodeKeyUsageDer([5, 6]), true),
    ],
  })
  const rootPem = signSm2CertToPem(rootCert, SAMPLE_ROOT_PRIVATE_HEX, rootKey.pubHex)

  if (preset === 'ca') {
    return { certPem: rootPem, profile: 'ca', label: '合规自签名根 CA 证书（表 C.1）' }
  }

  // 构建合规下级 CA 证书（表 C.2）
  const subCert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x02, 0x00, 0x20, 0x23, 0x00, 0x02)) }),
    issuer: rootDn,
    notBefore,
    notAfter,
    subject: subDn,
    subjectPublicKeyInfo: subKey.spki,
    extensions: [
      extNode(OID.authorityKeyIdentifier, encodeAkiDer(rootKey.skiLow160), false),
      extNode(OID.subjectKeyIdentifier, encodeSkiDer(subKey.skiLow160), false),
      extNode(
        OID.basicConstraints,
        new pkijs.BasicConstraints({ cA: true, pathLenConstraint: 0 }).toSchema().toBER(false),
        true
      ),
      extNode(OID.keyUsage, encodeKeyUsageDer([5, 6]), true),
      extNode(OID.certificatePolicies, encodePoliciesDer('1.2.156.10197.6.1.1'), false),
      extNode(OID.crlDistributionPoints, encodeCdpDer('http://crl.gm-demo.cn/rootca.crl'), false),
      extNode(
        OID.authorityInfoAccess,
        encodeAccessDescDer([
          [OID.caIssuers, 'http://ca.gm-demo.cn/certs/rootca.cer'],
          [OID.ocsp, 'http://ocsp.gm-demo.cn'],
        ]),
        false
      ),
      extNode(
        OID.subjectInfoAccess,
        encodeAccessDescDer([[OID.caRepository, 'http://ca.gm-demo.cn/certs/subca.cer']]),
        false
      ),
    ],
  })
  const subPem = signSm2CertToPem(subCert, SAMPLE_ROOT_PRIVATE_HEX, rootKey.pubHex)

  if (preset === 'sub-ca') {
    return {
      certPem: subPem,
      issuerPem: rootPem,
      profile: 'sub-ca',
      label: '合规下级 CA 证书（表 C.2）',
    }
  }

  if (preset === 'user') {
    const userDn = buildDnSchema([
      ['2.5.4.6', 'CN'],
      ['2.5.4.8', '北京市'],
      ['2.5.4.7', '北京市'],
      ['2.5.4.10', '示例数字认证应用有限公司'],
      ['2.5.4.11', '信息安全部'],
      ['2.5.4.3', '张三'],
    ])
    const userCert = new pkijs.Certificate({
      version: 2,
      serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x03, 0x01, 0x88, 0x99, 0x00, 0x11)) }),
      issuer: subDn,
      notBefore,
      notAfter,
      subject: userDn,
      subjectPublicKeyInfo: eeKey.spki,
      extensions: [
        extNode(OID.authorityKeyIdentifier, encodeAkiDer(subKey.skiLow160), false),
        extNode(OID.subjectKeyIdentifier, encodeSkiDer(eeKey.skiLow160), false),
        extNode(OID.keyUsage, encodeKeyUsageDer([0, 1]), true),
        extNode(OID.crlDistributionPoints, encodeCdpDer('http://crl.gm-demo.cn/subca.crl'), false),
        extNode(
          OID.usci,
          new asn1js.PrintableString({ value: '91110108MA01GM2023' }).toBER(false),
          false
        ),
      ],
    })
    return {
      certPem: signSm2CertToPem(userCert, SAMPLE_SUB_PRIVATE_HEX, subKey.pubHex),
      issuerPem: subPem,
      profile: 'user',
      label: '合规用户证书（表 B.1）',
    }
  }

  if (preset === 'server') {
    const srvDn = buildDnSchema([
      ['2.5.4.6', 'CN'],
      ['2.5.4.8', '浙江省'],
      ['2.5.4.7', '杭州市'],
      ['2.5.4.10', '示例政务云平台有限公司'],
      ['2.5.4.11', '平台运维中心'],
      ['2.5.4.3', 'portal.gm-demo.cn'],
    ])
    const sanDer = new asn1js.Sequence({
      value: [
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 2 },
          valueHex: toBuf(new TextEncoder().encode('portal.gm-demo.cn')),
        }),
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 7 },
          valueHex: toBuf(Uint8Array.of(192, 168, 10, 20)),
        }),
      ],
    }).toBER(false)
    const ekuDer = new asn1js.Sequence({
      value: [new asn1js.ObjectIdentifier({ value: OID.serverAuth })],
    }).toBER(false)

    const srvCert = new pkijs.Certificate({
      version: 2,
      serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x04, 0x02, 0x77, 0x66, 0x00, 0x22)) }),
      issuer: subDn,
      notBefore,
      notAfter,
      subject: srvDn,
      subjectPublicKeyInfo: eeKey.spki,
      extensions: [
        extNode(OID.authorityKeyIdentifier, encodeAkiDer(subKey.skiLow160), false),
        extNode(OID.subjectKeyIdentifier, encodeSkiDer(eeKey.skiLow160), false),
        extNode(OID.keyUsage, encodeKeyUsageDer([0]), true),
        extNode(OID.subjectAltName, sanDer, false),
        extNode(OID.crlDistributionPoints, encodeCdpDer('http://crl.gm-demo.cn/subca.crl'), false),
        extNode(OID.extKeyUsage, ekuDer, false),
      ],
    })
    return {
      certPem: signSm2CertToPem(srvCert, SAMPLE_SUB_PRIVATE_HEX, subKey.pubHex),
      issuerPem: subPem,
      profile: 'server',
      label: '合规服务器证书（表 B.2）',
    }
  }

  if (preset === 'terminal-sign' || preset === 'terminal-encrypt') {
    const isEnc = preset === 'terminal-encrypt'
    const eeDn = buildDnSchema([
      ['2.5.4.6', 'CN'],
      ['2.5.4.8', '上海市'],
      ['2.5.4.7', '上海市'],
      ['2.5.4.10', '示例密码设备制造有限公司'],
      ['2.5.4.11', '密码服务终端部'],
      ['2.5.4.3', isEnc ? 'GM-Terminal-Enc-01' : 'GM-Terminal-Sign-01'],
    ])
    const eeCert = new pkijs.Certificate({
      version: 2,
      serialNumber: new asn1js.Integer({
        valueHex: toBuf(Uint8Array.of(isEnc ? 0x06 : 0x05, 0x03, 0x55, 0x44, 0x00, 0x33)),
      }),
      issuer: subDn,
      notBefore,
      notAfter,
      subject: eeDn,
      subjectPublicKeyInfo: eeKey.spki,
      extensions: [
        extNode(OID.authorityKeyIdentifier, encodeAkiDer(subKey.skiLow160), false),
        extNode(OID.subjectKeyIdentifier, encodeSkiDer(eeKey.skiLow160), false),
        extNode(OID.keyUsage, encodeKeyUsageDer(isEnc ? [2, 3, 4] : [0, 1]), true),
        extNode(OID.certificatePolicies, encodePoliciesDer('1.2.156.10197.6.1.2'), false),
        extNode(OID.crlDistributionPoints, encodeCdpDer('http://crl.gm-demo.cn/subca.crl'), false),
        extNode(
          OID.authorityInfoAccess,
          encodeAccessDescDer([
            [OID.caIssuers, 'http://ca.gm-demo.cn/certs/subca.cer'],
            [OID.ocsp, 'http://ocsp.gm-demo.cn'],
          ]),
          false
        ),
      ],
    })
    return {
      certPem: signSm2CertToPem(eeCert, SAMPLE_SUB_PRIVATE_HEX, subKey.pubHex),
      issuerPem: subPem,
      profile: preset,
      label: isEnc ? '合规终端实体加密证书（表 C.4）' : '合规终端实体签名证书（表 C.3）',
    }
  }

  // 'non-compliant': 构造包含多项典型国密不合规缺陷的证书（含主体 DN 顺序颠倒 CN -> O -> C）
  const badSubDn = buildDnSchema([
    ['2.5.4.3', 'non-compliant-demo.local'],
    ['2.5.4.10', '顺序颠倒示例企业'],
    ['2.5.4.6', 'CN'],
  ])
  const sha1Ski = sha1Bytes(hexToBytes(eeKey.pubHex))
  const longSerial = new Uint8Array(22).fill(0x1a) // > 20 bytes!
  const badCert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toBuf(longSerial) }),
    issuer: subDn,
    notBefore,
    notAfter,
    subject: badSubDn,
    subjectPublicKeyInfo: eeKey.spki,
    issuerUniqueID: Uint8Array.of(0xaa, 0x55).buffer,
    extensions: [
      // 1. KeyUsage 未标记为关键 (critical=false)，且同时开启了签名位 (0) 和加密位 (2)！
      extNode(OID.keyUsage, encodeKeyUsageDer([0, 2]), false),
      // 2. SKI 使用了旧版 SHA-1 摘要且错误标记为 critical=true
      extNode(OID.subjectKeyIdentifier, encodeSkiDer(sha1Ski), true),
      // 3. 终端实体证书错误将 basicConstraints 标记为 critical=true
      extNode(
        OID.basicConstraints,
        new pkijs.BasicConstraints({ cA: false }).toSchema().toBER(false),
        true
      ),
      // 4. 未列在表 A.3 工作表中的私有关键扩展（违反 C.1 通则）
      extNode(
        '1.3.6.1.4.1.99999.88.1',
        new asn1js.Utf8String({ value: 'PrivateCriticalExt' }).toBER(false),
        true
      ),
      // 5. 缺失 AKI 与 CRLDistributionPoints
    ],
  })
  return {
    certPem: signSm2CertToPem(badCert, SAMPLE_SUB_PRIVATE_HEX, subKey.pubHex),
    issuerPem: subPem,
    profile: 'user',
    label: '多项违规问题演示证书（异常检测示例）',
  }
}

export const GM_SAMPLE_PRESET_LIST: Array<{
  key: GmSamplePreset['key']
  label: string
  badge: string
}> = [
  { key: 'ca', label: '自签名根 CA 证书', badge: '表 C.1' },
  { key: 'sub-ca', label: '下级 CA 证书', badge: '表 C.2' },
  { key: 'user', label: '用户证书', badge: '表 B.1' },
  { key: 'server', label: '服务器证书', badge: '表 B.2' },
  { key: 'terminal-sign', label: '终端签名证书', badge: '表 C.3' },
  { key: 'terminal-encrypt', label: '终端加密证书', badge: '表 C.4' },
  { key: 'non-compliant', label: '不合规缺陷样本', badge: '异常演示' },
]
