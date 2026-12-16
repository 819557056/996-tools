import * as a from 'asn1js'
import * as p from 'pkijs'
import { sm2 } from 'sm-crypto'
import { bytesToHex, decodeMaterial } from '../crypto/material-format'
import { Sm3Stream } from '../crypto/sm3-stream'
import {
  O,
  algorithm,
  buf,
  certificate,
  createCertificate,
  der,
  generateIdentity,
  inspectSubject,
  name,
  pem,
  readDsaSignature,
  schema,
  signatureAlgorithms,
  smPublic,
  verifyCertificate,
} from './core'

export const MAX_CRL_CHECK_BYTES = 100 * 1024 * 1024
export const MAX_PREVIEW_ENTRIES = 10000

// Standard GM/T 0003.5 SM2 curve constants a || b || gx || gy (128 bytes) for ZA calculation
const SM2_CURVE_PARAMS = decodeMaterial(
  'fffffffeffffffffffffffffffffffffffffffff00000000fffffffffffffffc' +
    '28e9fa9e9d9f5e344d5a9e4bcf6509a7f39789f515ab8f92ddbcbd414d940e93' +
    '32c4ae2c1f1981195f9904466a39c9948fe30bbff2660be1715a4589334c74c7' +
    'bc3736a2f4f6779c59bdcee36b692153d0a9877cc62a474002df32e52139f0a0',
  'hex',
)

const HEX_BYTE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))

export const CRL_REASON_LABELS: Record<number, { code: number; key: string; zh: string; en: string }> = {
  0: { code: 0, key: 'unspecified', zh: '未指定原因 (unspecified)', en: 'Unspecified (0)' },
  1: { code: 1, key: 'keyCompromise', zh: '密钥泄露 (keyCompromise)', en: 'Key Compromise (1)' },
  2: { code: 2, key: 'cACompromise', zh: 'CA 密钥泄露 (cACompromise)', en: 'CA Compromise (2)' },
  3: { code: 3, key: 'affiliationChanged', zh: '附属关系变更 (affiliationChanged)', en: 'Affiliation Changed (3)' },
  4: { code: 4, key: 'superseded', zh: '证书已被取代 (superseded)', en: 'Superseded (4)' },
  5: { code: 5, key: 'cessationOfOperation', zh: '停止运行 (cessationOfOperation)', en: 'Cessation of Operation (5)' },
  6: { code: 6, key: 'certificateHold', zh: '证书挂起/冻结 (certificateHold)', en: 'Certificate Hold (6)' },
  8: { code: 8, key: 'removeFromCRL', zh: '从 CRL 移除挂起 (removeFromCRL)', en: 'Remove from CRL (8)' },
  9: { code: 9, key: 'privilegeWithdrawn', zh: '特权已撤销 (privilegeWithdrawn)', en: 'Privilege Withdrawn (9)' },
  10: { code: 10, key: 'aACompromise', zh: 'AA 密钥泄露 (aACompromise)', en: 'AA Compromise (10)' },
}

export type CrlCheckStatus =
  | 'not-revoked'
  | 'revoked'
  | 'on-hold'
  | 'removed-from-crl'
  | 'inapplicable'
  | 'error'

export type TimeValidityState = 'valid' | 'expired' | 'not-yet-valid'

export interface CrlCheckInput {
  certificate: string
  certificateBytes?: Uint8Array
  crl: string
  crlBytes?: Uint8Array
  issuer?: string
  issuerBytes?: Uint8Array
  userId?: string
  certificateUserId?: string
  at?: string
}

export interface RevokedEntryPreview {
  index: number
  serial: string
  revokedAt: string
  reasonCode?: number
}

export interface MatchedRevocationRecord {
  index: number
  serialHex: string
  serialDecimal: string
  revocationTime: string
  reasonCode?: number
  invalidityDate?: string
  entryIssuerDn?: string
}

export interface CertificateSummary {
  subject: string
  issuer: string
  serialHex: string
  serialDecimal: string
  version: number
  signatureAlgorithmOid: string
  signatureAlgorithmName?: string
  publicKeyAlgorithm: string
  notBefore: string
  notAfter: string
  timeState: TimeValidityState
  isCa: boolean
  isSelfIssued: boolean
  skiHex?: string
  akiHex?: string
  cdpUrls: string[]
}

export interface CrlSummary {
  issuer: string
  version: number
  signatureAlgorithmOid: string
  signatureAlgorithmName?: string
  thisUpdate: string
  nextUpdate?: string
  timeState: TimeValidityState
  revokedCount: number
  crlNumberDecimal?: string
  deltaBaseCrlNumberDecimal?: string
  isDeltaCrl: boolean
  isIndirectCrl: boolean
  onlyContainsUserCerts: boolean
  onlyContainsCACerts: boolean
  onlyContainsAttributeCerts: boolean
  onlySomeReasons: boolean
  idpUrls: string[]
  akiHex?: string
}

export interface CrlCheckItem {
  key: string
  labelZh: string
  labelEn: string
  state: 'passed' | 'failed' | 'warning' | 'parsed' | 'pending'
  detailZh: string
  detailEn: string
  extraLines?: { label?: string; value: string; mono?: boolean }[]
}

export interface CrlCheckResult {
  status: CrlCheckStatus
  listed: boolean
  applicable: boolean
  inapplicableReasonsZh: string[]
  inapplicableReasonsEn: string[]
  warningsZh: string[]
  warningsEn: string[]
  errorZh?: string
  errorEn?: string
  matchedEntry?: MatchedRevocationRecord
  serialCollisionOtherIssuer?: boolean
  certificateSummary?: CertificateSummary
  crlSummary?: CrlSummary
  checks: CrlCheckItem[]
  entries: RevokedEntryPreview[]
  issuerSignatureVerified?: boolean
  certSignatureVerified?: boolean
}

const fail = (zh: string, en: string): never => {
  throw new Error(`${zh} / ${en}`)
}

function splitBilingual(message: string): { zh: string; en: string } {
  const idx = message.indexOf(' / ')
  if (idx >= 0 && /[\u3400-\u9fff]/.test(message.slice(0, idx))) {
    return { zh: message.slice(0, idx), en: message.slice(idx + 3) }
  }
  return { zh: message, en: message }
}

const equalBytes = (left: Uint8Array, right: Uint8Array): boolean =>
  left.length === right.length && left.every((byte, idx) => byte === right[idx])

type Dn = ReturnType<typeof inspectSubject>

function comparableDn(dn: Dn): string {
  return JSON.stringify(
    dn.map(rdn => rdn.map(attr => JSON.stringify([attr.field, p.stringPrep(attr.value)])).sort()),
  )
}

function formatDn(dn: Dn): string {
  return dn.map(rdn => rdn.map(attr => `${attr.field}=${attr.value}`).join(' + ')).join(', ') || '(Empty DN)'
}

function hexToDecimalString(hex: string): string {
  const clean = hex.replace(/^0+/, '') || '0'
  try {
    return BigInt('0x' + clean).toString(10)
  } catch {
    return clean
  }
}

function canonicalSerialHexFromBytes(raw: Uint8Array): string {
  if (!raw.length || (raw[0] & 0x80) !== 0) {
    fail('证书序列号必须为非负整数', 'Certificate serial number must be non-negative')
  }
  let start = 0
  while (start < raw.length - 1 && raw[start] === 0) start++
  let out = ''
  for (let i = start; i < raw.length; i++) {
    out += HEX_BYTE[raw[i]]
  }
  return out
}

// ============================================================================
// DER Low-level Fast Helpers for Large CRLs (up to 100 MB)
// ============================================================================

interface DerTlv {
  tagByte: number
  start: number
  valueStart: number
  end: number
}

function readDerTlv(bytes: Uint8Array, offset: number, boundary: number): DerTlv {
  if (offset + 2 > boundary) fail('无效的 X.509 CRL 数据结构', 'Expected a valid X.509 CRL')
  const start = offset
  const tagByte = bytes[offset++]
  if ((tagByte & 0x1f) === 0x1f) fail('无效的 ASN.1 标签', 'Invalid ASN.1 tag')
  const lenByte = bytes[offset++]
  let len = lenByte
  if (lenByte >= 0x80) {
    const width = lenByte & 0x7f
    if (width === 0 || width > 4 || offset + width > boundary || bytes[offset] === 0) {
      fail('无效的 ASN.1 DER 长度', 'Invalid ASN.1 DER length')
    }
    len = 0
    for (let i = 0; i < width; i++) len = len * 256 + bytes[offset++]
    if (len < 128) fail('ASN.1 长度不是最小编码', 'Non-minimal ASN.1 length')
  }
  const end = offset + len
  if (end > boundary) fail('ASN.1 长度越界，需要完整的 X.509 CRL 文件', 'Truncated ASN.1 structure in X.509 CRL')
  return { tagByte, start, valueStart: offset, end }
}

function parseDigits(bytes: Uint8Array, pos: number, count: number): number {
  let n = 0
  for (let i = 0; i < count; i++) {
    const d = bytes[pos + i] - 48
    if (d < 0 || d > 9) fail('无效的时间字段编码', 'Invalid time field encoding')
    n = n * 10 + d
  }
  return n
}

function parseDerTimeMs(bytes: Uint8Array, tlv: DerTlv): number {
  const len = tlv.end - tlv.valueStart
  const pos = tlv.valueStart
  if (tlv.tagByte === 0x17) {
    if ((len !== 13 && len !== 11) || bytes[tlv.end - 1] !== 90) {
      fail('无效的 UTCTime 时间格式', 'Invalid UTCTime in CRL')
    }
    const yy = parseDigits(bytes, pos, 2)
    const year = yy >= 50 ? 1900 + yy : 2000 + yy
    const month = parseDigits(bytes, pos + 2, 2)
    const day = parseDigits(bytes, pos + 4, 2)
    const hour = parseDigits(bytes, pos + 6, 2)
    const minute = parseDigits(bytes, pos + 8, 2)
    const second = len === 13 ? parseDigits(bytes, pos + 10, 2) : 0
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      fail('无效的 UTCTime 日期范围', 'Invalid UTCTime calendar values')
    }
    return Date.UTC(year, month - 1, day, hour, minute, second)
  }
  if (tlv.tagByte === 0x18) {
    if (len < 15 || bytes[tlv.end - 1] !== 90) {
      fail('无效的 GeneralizedTime 时间格式', 'Invalid GeneralizedTime in CRL')
    }
    const year = parseDigits(bytes, pos, 4)
    const month = parseDigits(bytes, pos + 4, 2)
    const day = parseDigits(bytes, pos + 6, 2)
    const hour = parseDigits(bytes, pos + 8, 2)
    const minute = parseDigits(bytes, pos + 10, 2)
    const second = parseDigits(bytes, pos + 12, 2)
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      fail('无效的 GeneralizedTime 日期范围', 'Invalid GeneralizedTime calendar values')
    }
    return Date.UTC(year, month - 1, day, hour, minute, second)
  }
  return fail('需要 UTCTime 或 GeneralizedTime 时间字段', 'Expected UTCTime or GeneralizedTime')
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function formatEpochIso(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}.000Z`
}

function isOid2529(bytes: Uint8Array, start: number, end: number, lastByte: number): boolean {
  return end - start === 3 && bytes[start] === 0x55 && bytes[start + 1] === 0x1d && bytes[start + 2] === lastByte
}

// ============================================================================
// Certificate & CRL Extension Extractors
// ============================================================================

function parseSingleCert(text: string, rawBytes?: Uint8Array): p.Certificate {
  if (rawBytes?.length) {
    return new p.Certificate({ schema: schema(rawBytes) })
  }
  return certificate(text)
}

function extractSkiHex(extensions?: p.Extension[]): string | undefined {
  const ext = extensions?.find(item => item.extnID === '2.5.29.14')
  if (!ext) return undefined
  try {
    const val = schema(ext.extnValue.valueBlock.valueHexView)
    if (val instanceof a.OctetString) {
      return bytesToHex(val.valueBlock.valueHexView)
    }
  } catch { /* ignore malformed non-critical SKI */ }
  return undefined
}

function extractAkiHex(extensions?: p.Extension[]): string | undefined {
  const ext = extensions?.find(item => item.extnID === '2.5.29.35')
  if (!ext) return undefined
  try {
    const seq = schema(ext.extnValue.valueBlock.valueHexView)
    if (seq instanceof a.Sequence) {
      for (const child of seq.valueBlock.value) {
        // [0] IMPLICIT KeyIdentifier
        if (child.idBlock.tagClass === 3 && child.idBlock.tagNumber === 0 && 'valueHexView' in child.valueBlock) {
          return bytesToHex((child.valueBlock as { valueHexView: Uint8Array }).valueHexView)
        }
      }
    }
  } catch { /* ignore malformed AKI */ }
  return undefined
}

function extractGeneralNameUrls(node: a.BaseBlock): string[] {
  const urls: string[] = []
  if (node instanceof a.Sequence || node instanceof a.Constructed) {
    for (const item of node.valueBlock.value) {
      // GeneralName uniformResourceIdentifier [6] IA5String
      if (item.idBlock.tagClass === 3 && item.idBlock.tagNumber === 6 && !item.idBlock.isConstructed && 'valueHexView' in item.valueBlock) {
        const text = new TextDecoder('utf-8', { fatal: false }).decode((item.valueBlock as { valueHexView: Uint8Array }).valueHexView).trim()
        if (text) urls.push(text)
      } else {
        urls.push(...extractGeneralNameUrls(item))
      }
    }
  }
  return urls
}

function extractCdpUrls(extensions?: p.Extension[]): string[] {
  const ext = extensions?.find(item => item.extnID === '2.5.29.31')
  if (!ext) return []
  try {
    const parsed = schema(ext.extnValue.valueBlock.valueHexView)
    return [...new Set(extractGeneralNameUrls(parsed))]
  } catch {
    return []
  }
}

interface ParsedIdp {
  onlyContainsUserCerts: boolean
  onlyContainsCACerts: boolean
  onlyContainsAttributeCerts: boolean
  onlySomeReasons: boolean
  indirectCRL: boolean
  urls: string[]
}

function extractIdp(extensions?: p.Extension[]): ParsedIdp {
  const result: ParsedIdp = {
    onlyContainsUserCerts: false,
    onlyContainsCACerts: false,
    onlyContainsAttributeCerts: false,
    onlySomeReasons: false,
    indirectCRL: false,
    urls: [],
  }
  const ext = extensions?.find(item => item.extnID === '2.5.29.28')
  if (!ext) return result
  try {
    const seq = schema(ext.extnValue.valueBlock.valueHexView)
    if (seq instanceof a.Sequence) {
      for (const item of seq.valueBlock.value) {
        if (item.idBlock.tagClass !== 3) continue
        const tagNum = item.idBlock.tagNumber
        if (tagNum === 0) {
          result.urls.push(...extractGeneralNameUrls(item))
        } else if (tagNum === 1 && 'valueHexView' in item.valueBlock) {
          const v = (item.valueBlock as { valueHexView: Uint8Array }).valueHexView
          result.onlyContainsUserCerts = v.length === 1 && v[0] !== 0
        } else if (tagNum === 2 && 'valueHexView' in item.valueBlock) {
          const v = (item.valueBlock as { valueHexView: Uint8Array }).valueHexView
          result.onlyContainsCACerts = v.length === 1 && v[0] !== 0
        } else if (tagNum === 3) {
          result.onlySomeReasons = true
        } else if (tagNum === 4 && 'valueHexView' in item.valueBlock) {
          const v = (item.valueBlock as { valueHexView: Uint8Array }).valueHexView
          result.indirectCRL = v.length === 1 && v[0] !== 0
        } else if (tagNum === 5 && 'valueHexView' in item.valueBlock) {
          const v = (item.valueBlock as { valueHexView: Uint8Array }).valueHexView
          result.onlyContainsAttributeCerts = v.length === 1 && v[0] !== 0
        }
      }
    }
  } catch { /* ignore */ }
  result.urls = [...new Set(result.urls)]
  return result
}

function extractIntegerExtensionDecimal(extensions: p.Extension[] | undefined, oid: string): string | undefined {
  const ext = extensions?.find(item => item.extnID === oid)
  if (!ext) return undefined
  try {
    const val = schema(ext.extnValue.valueBlock.valueHexView)
    if (val instanceof a.Integer) {
      return hexToDecimalString(bytesToHex(val.valueBlock.valueHexView))
    }
  } catch { /* ignore */ }
  return undefined
}

function getTimeState(notBefore: Date, notAfter: Date | undefined, at: Date): TimeValidityState {
  if (at < notBefore) return 'not-yet-valid'
  if (notAfter && at > notAfter) return 'expired'
  return 'valid'
}

function describePublicKeyAlgorithm(spki: p.PublicKeyInfo): string {
  try {
    return algorithm(spki)
  } catch {
    return spki.algorithm.algorithmId
  }
}

function summarizeCertificate(cert: p.Certificate, at: Date): { summary: CertificateSummary; subjectDn: Dn; issuerDn: Dn } {
  const subjectDn = inspectSubject(cert.subject)
  const issuerDn = inspectSubject(cert.issuer)
  const serialRaw = cert.serialNumber.valueBlock.valueHexView
  const serialHex = canonicalSerialHexFromBytes(serialRaw)
  const bcExt = cert.extensions?.find(item => item.extnID === '2.5.29.19')
  let isCa = false
  if (bcExt) {
    try {
      isCa = !!new p.BasicConstraints({ schema: schema(bcExt.extnValue.valueBlock.valueHexView) }).cA
    } catch { /* ignore */ }
  }
  const sigOid = cert.signatureAlgorithm.algorithmId
  const sigInfo = signatureAlgorithms[sigOid]
  return {
    subjectDn,
    issuerDn,
    summary: {
      subject: formatDn(subjectDn),
      issuer: formatDn(issuerDn),
      serialHex,
      serialDecimal: hexToDecimalString(serialHex),
      version: (cert.version ?? 0) + 1,
      signatureAlgorithmOid: sigOid,
      signatureAlgorithmName: sigInfo?.[0],
      publicKeyAlgorithm: describePublicKeyAlgorithm(cert.subjectPublicKeyInfo),
      notBefore: cert.notBefore.value.toISOString(),
      notAfter: cert.notAfter.value.toISOString(),
      timeState: getTimeState(cert.notBefore.value, cert.notAfter.value, at),
      isCa,
      isSelfIssued: comparableDn(subjectDn) === comparableDn(issuerDn),
      skiHex: extractSkiHex(cert.extensions),
      akiHex: extractAkiHex(cert.extensions),
      cdpUrls: extractCdpUrls(cert.extensions),
    },
  }
}

interface ParsedFastCrl {
  version: number
  tbsView: Uint8Array
  innerSignature: p.AlgorithmIdentifier
  signatureAlgorithm: p.AlgorithmIdentifier
  signatureValue: a.BitString
  issuer: p.RelativeDistinguishedNames
  issuerDn: Dn
  thisUpdate: Date
  nextUpdate?: Date
  crlExtensions: p.Extension[]
  revokedSlice?: { valueStart: number; end: number; source: Uint8Array }
}

function parseFastCrl(crlText: string, crlBytes?: Uint8Array): ParsedFastCrl {
  const bytes = crlBytes?.length ? crlBytes : decodeMaterial(crlText)
  if (!bytes.length || bytes.length > MAX_CRL_CHECK_BYTES) {
    fail(
      `CRL 为空或超过 ${Math.round(MAX_CRL_CHECK_BYTES / (1024 * 1024))} MB`,
      `CRL is empty or exceeds ${Math.round(MAX_CRL_CHECK_BYTES / (1024 * 1024))} MB`,
    )
  }
  const outer = readDerTlv(bytes, 0, bytes.length)
  if (outer.tagByte !== 0x30 || outer.end !== bytes.length) {
    fail('无效的 X.509 CRL 文件（外层非完整 ASN.1 SEQUENCE）', 'Expected an X.509 CRL SEQUENCE')
  }

  const tbsTlv = readDerTlv(bytes, outer.valueStart, outer.end)
  if (tbsTlv.tagByte !== 0x30) fail('无效的 CRL TBSCertList 结构', 'Invalid CRL TBSCertList')
  const sigAlgTlv = readDerTlv(bytes, tbsTlv.end, outer.end)
  if (sigAlgTlv.tagByte !== 0x30) fail('无效的 CRL 签名算法结构', 'Invalid CRL signatureAlgorithm')
  const sigValTlv = readDerTlv(bytes, sigAlgTlv.end, outer.end)
  if (sigValTlv.tagByte !== 0x03 || sigValTlv.end !== outer.end) {
    fail('无效的 CRL 签名值 BIT STRING', 'Invalid CRL signatureValue BIT STRING')
  }

  // Guard against accidentally passing an X.509 Certificate in the CRL slot!
  const firstChild = readDerTlv(bytes, tbsTlv.valueStart, tbsTlv.end)
  if (firstChild.tagByte === 0xa0) {
    fail(
      '当前导入到 CRL 框的是 X.509 证书而非 CRL 吊销列表，请检查两个输入框是否放反',
      'An X.509 Certificate was supplied instead of an X.509 CRL; check your inputs',
    )
  }

  const tbsView = bytes.subarray(tbsTlv.start, tbsTlv.end)
  const signatureAlgorithm = new p.AlgorithmIdentifier({
    schema: schema(bytes.subarray(sigAlgTlv.start, sigAlgTlv.end)),
  })
  const sigValSchema = schema(bytes.subarray(sigValTlv.start, sigValTlv.end))
  if (!(sigValSchema instanceof a.BitString)) {
    fail('无效的 CRL 签名 BIT STRING', 'Invalid CRL signature BIT STRING')
  }

  let cursor = tbsTlv.valueStart
  const tbsEnd = tbsTlv.end
  let version = 0
  let current = firstChild
  if (current.tagByte === 0x02) {
    const vLen = current.end - current.valueStart
    if (vLen === 0 || vLen > 4 || (bytes[current.valueStart] & 0x80) !== 0) {
      fail('不支持的 CRL 版本字段', 'Unsupported CRL version integer')
    }
    for (let i = current.valueStart; i < current.end; i++) version = version * 256 + bytes[i]
    cursor = current.end
    current = readDerTlv(bytes, cursor, tbsEnd)
  }

  if (current.tagByte !== 0x30) fail('无效的 CRL 内部签名算法字段', 'Invalid inner CRL signature field')
  const innerSignature = new p.AlgorithmIdentifier({
    schema: schema(bytes.subarray(current.start, current.end)),
  })
  cursor = current.end

  const issuerTlv = readDerTlv(bytes, cursor, tbsEnd)
  if (issuerTlv.tagByte !== 0x30) fail('无效的 CRL 颁发者 DN 结构', 'Invalid CRL issuer DN')
  const issuer = new p.RelativeDistinguishedNames({
    schema: schema(bytes.subarray(issuerTlv.start, issuerTlv.end)),
  })
  cursor = issuerTlv.end

  const thisUpdateTlv = readDerTlv(bytes, cursor, tbsEnd)
  if (thisUpdateTlv.tagByte === 0x30) {
    // Certificate v1 has Validity SEQUENCE right after Issuer!
    fail(
      '当前导入到 CRL 框的是 X.509 v1 证书而非 CRL 吊销列表',
      'An X.509 v1 Certificate was supplied instead of an X.509 CRL',
    )
  }
  const thisUpdate = new Date(parseDerTimeMs(bytes, thisUpdateTlv))
  cursor = thisUpdateTlv.end

  let nextUpdate: Date | undefined
  let revokedSlice: { valueStart: number; end: number; source: Uint8Array } | undefined
  let crlExtensions: p.Extension[] = []

  if (cursor < tbsEnd) {
    let next = readDerTlv(bytes, cursor, tbsEnd)
    if (next.tagByte === 0x17 || next.tagByte === 0x18) {
      nextUpdate = new Date(parseDerTimeMs(bytes, next))
      cursor = next.end
      next = cursor < tbsEnd ? readDerTlv(bytes, cursor, tbsEnd) : next
    }
    if (cursor < tbsEnd && next.tagByte === 0x30) {
      revokedSlice = { valueStart: next.valueStart, end: next.end, source: bytes }
      cursor = next.end
      next = cursor < tbsEnd ? readDerTlv(bytes, cursor, tbsEnd) : next
    }
    if (cursor < tbsEnd && next.tagByte === 0xa0) {
      const extSeq = new p.Extensions({
        schema: schema(bytes.subarray(next.valueStart, next.end)),
      })
      crlExtensions = extSeq.extensions
      cursor = next.end
    }
    if (cursor !== tbsEnd) {
      fail('CRL TBSCertList 包含无法识别的尾部字段', 'Unexpected trailing fields in TBSCertList')
    }
  }

  return {
    version,
    tbsView,
    innerSignature,
    signatureAlgorithm,
    signatureValue: sigValSchema,
    issuer,
    issuerDn: inspectSubject(issuer),
    thisUpdate,
    nextUpdate,
    crlExtensions,
    revokedSlice,
  }
}

function parseCertificateIssuerExtensionDn(bytes: Uint8Array, valStart: number, valEnd: number): Dn | undefined {
  try {
    const gns = schema(bytes.subarray(valStart, valEnd))
    if (gns instanceof a.Sequence) {
      for (const gn of gns.valueBlock.value) {
        // directoryName [4] EXPLICIT Name
        if (gn.idBlock.tagClass === 3 && gn.idBlock.tagNumber === 4 && gn instanceof a.Constructed && gn.valueBlock.value.length === 1) {
          const rdn = new p.RelativeDistinguishedNames({ schema: gn.valueBlock.value[0] })
          return inspectSubject(rdn)
        }
      }
    }
  } catch { /* ignore */ }
  return undefined
}

interface ScanOutcome {
  revokedCount: number
  entries: RevokedEntryPreview[]
  matchedEntry?: MatchedRevocationRecord
  serialCollisionOtherIssuer: boolean
  unsupportedCriticalEntryExt: boolean
}

function scanCrlForCertificate(
  crl: ParsedFastCrl,
  targetSerialHex: string,
  targetCertIssuerComparable: string,
  isIndirectCrl: boolean,
): ScanOutcome {
  const slice = crl.revokedSlice
  if (!slice || slice.valueStart === slice.end) {
    return {
      revokedCount: 0,
      entries: [],
      serialCollisionOtherIssuer: false,
      unsupportedCriticalEntryExt: false,
    }
  }

  const bytes = slice.source
  let cursor = slice.valueStart
  const end = slice.end
  let revokedCount = 0
  const entries: RevokedEntryPreview[] = []
  let matchedEntry: MatchedRevocationRecord | undefined
  let serialCollisionOtherIssuer = false
  let unsupportedCriticalEntryExt = false

  // Per RFC 5280 §5.3.3, in an indirect CRL the current certificate issuer defaults
  // to the CRL issuer and updates whenever a certificateIssuer (2.5.29.29) entry extension appears.
  let currentEntryIssuerComparable = comparableDn(crl.issuerDn)
  let currentEntryIssuerFormatted = formatDn(crl.issuerDn)

  while (cursor < end) {
    const entryTlv = readDerTlv(bytes, cursor, end)
    if (entryTlv.tagByte !== 0x30) fail('无效的 CRL 吊销条目', 'Invalid CRL revokedCertificate entry')
    cursor = entryTlv.end
    revokedCount++

    let inner = entryTlv.valueStart
    const serialTlv = readDerTlv(bytes, inner, entryTlv.end)
    if (serialTlv.tagByte !== 0x02) fail('无效的 CRL 吊销条目序列号', 'Invalid serial number in CRL entry')
    inner = serialTlv.end

    const rawSerial = bytes.subarray(serialTlv.valueStart, serialTlv.end)
    const entrySerialHex = canonicalSerialHexFromBytes(rawSerial)

    const timeTlv = readDerTlv(bytes, inner, entryTlv.end)
    const revokedMs = parseDerTimeMs(bytes, timeTlv)
    inner = timeTlv.end

    let reasonCode: number | undefined
    let invalidityDate: string | undefined

    const isSerialMatch = entrySerialHex === targetSerialHex
    const collectPreview = entries.length < MAX_PREVIEW_ENTRIES

    if (inner < entryTlv.end) {
      const extsTlv = readDerTlv(bytes, inner, entryTlv.end)
      if (extsTlv.tagByte !== 0x30 || extsTlv.end !== entryTlv.end) {
        fail('无效的 CRL 吊销条目扩展结构', 'Invalid CRL entry extensions')
      }
      // Parse entry extensions when:
      // 1) Indirect CRL (must track sticky certificateIssuer 2.5.29.29 across entries), OR
      // 2) Serial matches target certificate, OR
      // 3) Entry is within preview window (to show reason codes in table)
      if (isIndirectCrl || isSerialMatch || collectPreview) {
        let extCursor = extsTlv.valueStart
        while (extCursor < extsTlv.end) {
          const extItem = readDerTlv(bytes, extCursor, extsTlv.end)
          if (extItem.tagByte !== 0x30) fail('无效的 CRL 条目扩展项', 'Invalid CRL entry extension')
          extCursor = extItem.end

          const oidTlv = readDerTlv(bytes, extItem.valueStart, extItem.end)
          if (oidTlv.tagByte !== 0x06 || oidTlv.end === oidTlv.valueStart) {
            fail('无效的扩展 OID', 'Invalid extension OID')
          }

          let critical = false
          const secondTlv = readDerTlv(bytes, oidTlv.end, extItem.end)
          let valTlv = secondTlv
          if (secondTlv.tagByte === 0x01) {
            if (secondTlv.end - secondTlv.valueStart !== 1) {
              fail('无效的扩展 critical 布尔值', 'Invalid extension critical BOOLEAN')
            }
            critical = bytes[secondTlv.valueStart] !== 0
            valTlv = readDerTlv(bytes, secondTlv.end, extItem.end)
          }
          if (valTlv.tagByte !== 0x04 || valTlv.end !== extItem.end) {
            fail('无效的扩展 OCTET STRING', 'Invalid extension value OCTET STRING')
          }

          // 2.5.29.21 = CRLReason
          if (isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x15)) {
            const enumTlv = readDerTlv(bytes, valTlv.valueStart, valTlv.end)
            if (enumTlv.tagByte === 0x0a && enumTlv.end - enumTlv.valueStart === 1) {
              reasonCode = bytes[enumTlv.valueStart]
            }
          } else if (isSerialMatch && isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x18)) {
            // 2.5.29.24 = invalidityDate
            const invTlv = readDerTlv(bytes, valTlv.valueStart, valTlv.end)
            if (invTlv.tagByte === 0x18 || invTlv.tagByte === 0x17) {
              invalidityDate = formatEpochIso(parseDerTimeMs(bytes, invTlv))
            }
          } else if (isIndirectCrl && isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x1d)) {
            // 2.5.29.29 = certificateIssuer
            const newDn = parseCertificateIssuerExtensionDn(bytes, valTlv.valueStart, valTlv.end)
            if (newDn) {
              currentEntryIssuerComparable = comparableDn(newDn)
              currentEntryIssuerFormatted = formatDn(newDn)
            }
          } else if (isSerialMatch && critical) {
            unsupportedCriticalEntryExt = true
          }
        }
      }
    }

    const revokedIso = formatEpochIso(revokedMs)

    if (collectPreview) {
      entries.push({
        index: revokedCount,
        serial: entrySerialHex,
        revokedAt: revokedIso,
        reasonCode,
      })
    }

    if (isSerialMatch) {
      if (!isIndirectCrl) {
        if (!matchedEntry) {
          matchedEntry = {
            index: revokedCount,
            serialHex: entrySerialHex,
            serialDecimal: hexToDecimalString(entrySerialHex),
            revocationTime: revokedIso,
            reasonCode,
            invalidityDate,
          }
        }
      } else {
        if (currentEntryIssuerComparable === targetCertIssuerComparable) {
          if (!matchedEntry) {
            matchedEntry = {
              index: revokedCount,
              serialHex: entrySerialHex,
              serialDecimal: hexToDecimalString(entrySerialHex),
              revocationTime: revokedIso,
              reasonCode,
              invalidityDate,
              entryIssuerDn: currentEntryIssuerFormatted,
            }
          }
        } else {
          serialCollisionOtherIssuer = true
        }
      }
    }
  }

  return {
    revokedCount,
    entries,
    matchedEntry,
    serialCollisionOtherIssuer,
    unsupportedCriticalEntryExt,
  }
}

// ============================================================================
// Cryptographic Signature Verification (SM2 / RSA / ECDSA)
// ============================================================================

function computeSm2DigestWithZa(message: Uint8Array, publicKeyHex: string, userId: string): Uint8Array {
  const userIdBytes = new TextEncoder().encode(userId)
  const entlBits = userIdBytes.length * 8
  const entl = Uint8Array.of((entlBits >>> 8) & 0xff, entlBits & 0xff)
  const pubBytes = decodeMaterial(publicKeyHex, 'hex')
  const zaHex = new Sm3Stream()
    .update(entl)
    .update(userIdBytes)
    .update(SM2_CURVE_PARAMS)
    .update(pubBytes.subarray(1, 65))
    .digest()
  const zaBytes = decodeMaterial(zaHex, 'hex')
  const eHex = new Sm3Stream().update(zaBytes).update(message).digest()
  return decodeMaterial(eHex, 'hex')
}

async function verifyCrlSignatureWithCert(
  crl: ParsedFastCrl,
  signer: p.Certificate,
  userId: string,
): Promise<{ valid: boolean; errorZh?: string; errorEn?: string }> {
  try {
    if (crl.signatureValue.valueBlock.unusedBits !== 0 || crl.signatureValue.idBlock.isConstructed) {
      return { valid: false, errorZh: '无效的 CRL 签名 BIT STRING', errorEn: 'Invalid CRL signature BIT STRING' }
    }
    if (!equalBytes(der(crl.innerSignature), der(crl.signatureAlgorithm))) {
      return {
        valid: false,
        errorZh: 'CRL 内外层签名算法不一致',
        errorEn: 'Inner and outer CRL signature algorithms differ',
      }
    }
    const sigInfo = signatureAlgorithms[crl.signatureAlgorithm.algorithmId]
    if (!sigInfo) {
      return {
        valid: false,
        errorZh: `暂不支持验证该签名算法 (${crl.signatureAlgorithm.algorithmId})`,
        errorEn: `Unsupported CRL signature algorithm (${crl.signatureAlgorithm.algorithmId})`,
      }
    }
    const signerKeyAlg = algorithm(signer.subjectPublicKeyInfo)
    if (signerKeyAlg !== sigInfo[1]) {
      return {
        valid: false,
        errorZh: `CA 公钥算法 (${signerKeyAlg}) 与 CRL 签名算法 (${sigInfo[0]}) 不匹配`,
        errorEn: `CA public key (${signerKeyAlg}) does not match CRL signature (${sigInfo[0]})`,
      }
    }
    if (crl.signatureAlgorithm.algorithmId === O.smSign) {
      const [r, s] = readDsaSignature(crl.signatureValue.valueBlock.valueHexView).map(hex => {
        const padded = hex.padStart(64, '0')
        if (padded.length > 64 || padded >= 'fffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123') {
          throw new Error('SM2 签名分量越界')
        }
        return padded
      })
      const pubHex = smPublic(signer.subjectPublicKeyInfo)
      const digestBytes = computeSm2DigestWithZa(crl.tbsView, pubHex, userId || '1234567812345678')
      const ok = sm2.doVerifySignature(Array.from(digestBytes), r + s, pubHex, { hash: false, der: false })
      return ok
        ? { valid: true }
        : { valid: false, errorZh: 'SM2 签名验证未通过（请检查签发者证书或 SM2 userId）', errorEn: 'SM2 signature verification failed' }
    }
    const ok = await p.getCrypto(true).verifyWithPublicKey(
      buf(crl.tbsView),
      crl.signatureValue,
      signer.subjectPublicKeyInfo,
      crl.signatureAlgorithm,
    )
    return ok
      ? { valid: true }
      : { valid: false, errorZh: 'CA 公钥未能验证 CRL 签名', errorEn: 'Issuer public key failed to verify CRL signature' }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const { zh, en } = splitBilingual(msg)
    return { valid: false, errorZh: zh, errorEn: en }
  }
}

function checkIssuerCrlSignKeyUsage(issuerCert: p.Certificate): { ok: boolean; detailZh: string; detailEn: string } {
  const bcExt = issuerCert.extensions?.find(item => item.extnID === '2.5.29.19')
  const isCa = bcExt ? !!new p.BasicConstraints({ schema: schema(bcExt.extnValue.valueBlock.valueHexView) }).cA : false
  if (!isCa) {
    return {
      ok: false,
      detailZh: '所提供的签发者证书 BasicConstraints 非 CA (cA=false)',
      detailEn: 'Provided issuer certificate is not a CA (BasicConstraints cA=false)',
    }
  }
  const kuExt = issuerCert.extensions?.find(item => item.extnID === '2.5.29.15')
  if (kuExt) {
    const bits = schema(kuExt.extnValue.valueBlock.valueHexView)
    if (!(bits instanceof a.BitString) || !(bits.valueBlock.valueHexView[0] & 0x02)) {
      return {
        ok: false,
        detailZh: '签发者 CA 证书的 KeyUsage 未包含 cRLSign 权限位',
        detailEn: 'Issuer CA certificate KeyUsage does not permit cRLSign',
      }
    }
  }
  return {
    ok: true,
    detailZh: '签发者证书具备 CA 标识及 cRLSign 签发权限',
    detailEn: 'Issuer certificate is a CA and permits cRLSign',
  }
}

// ============================================================================
// Main Revocation Check Entry Point
// ============================================================================

export async function checkCertificateInCrl(input: CrlCheckInput): Promise<CrlCheckResult> {
  const at = input.at ? new Date(input.at) : new Date()
  const userId = input.userId?.trim() || '1234567812345678'
  const certUserId = input.certificateUserId?.trim() || userId

  if ([userId, certUserId].some(id => new TextEncoder().encode(id).length > 8191)) {
    return {
      status: 'error',
      listed: false,
      applicable: false,
      inapplicableReasonsZh: [],
      inapplicableReasonsEn: [],
      warningsZh: [],
      warningsEn: [],
      errorZh: 'SM2 userId 长度不能超过 8191 字节',
      errorEn: 'SM2 userId must not exceed 8191 bytes',
      checks: [],
      entries: [],
    }
  }

  let targetCert: p.Certificate
  try {
    targetCert = parseSingleCert(input.certificate, input.certificateBytes)
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err)
    // Detect if user accidentally put a CRL into the Certificate box
    const isCrlInCertBox = /BEGIN [A-Z0-9 -]*CRL/.test(input.certificate)
    const { zh, en } = isCrlInCertBox
      ? {
          zh: '待检证书框中导入的是 CRL 吊销列表文件，请将其移至下方 CRL 输入框',
          en: 'A CRL was provided in the Target Certificate field; move it to the CRL field',
        }
      : splitBilingual(rawMsg)
    return {
      status: 'error',
      listed: false,
      applicable: false,
      inapplicableReasonsZh: [],
      inapplicableReasonsEn: [],
      warningsZh: [],
      warningsEn: [],
      errorZh: `待检证书解析失败：${zh}`,
      errorEn: `Failed to parse target certificate: ${en}`,
      checks: [],
      entries: [],
    }
  }

  let parsedCrl: ParsedFastCrl
  try {
    parsedCrl = parseFastCrl(input.crl, input.crlBytes)
  } catch (err) {
    const { zh, en } = splitBilingual(err instanceof Error ? err.message : String(err))
    return {
      status: 'error',
      listed: false,
      applicable: false,
      inapplicableReasonsZh: [],
      inapplicableReasonsEn: [],
      warningsZh: [],
      warningsEn: [],
      errorZh: `CRL 解析失败：${zh}`,
      errorEn: `Failed to parse CRL: ${en}`,
      checks: [],
      entries: [],
    }
  }

  let certInfo: ReturnType<typeof summarizeCertificate>
  try {
    certInfo = summarizeCertificate(targetCert, at)
  } catch (err) {
    const { zh, en } = splitBilingual(err instanceof Error ? err.message : String(err))
    return {
      status: 'error',
      listed: false,
      applicable: false,
      inapplicableReasonsZh: [],
      inapplicableReasonsEn: [],
      warningsZh: [],
      warningsEn: [],
      errorZh: `读取待检证书字段失败：${zh}`,
      errorEn: `Failed to inspect certificate fields: ${en}`,
      checks: [],
      entries: [],
    }
  }

  const { summary: certSummary, issuerDn: certIssuerDn } = certInfo
  const idp = extractIdp(parsedCrl.crlExtensions)
  const crlNumberDecimal = extractIntegerExtensionDecimal(parsedCrl.crlExtensions, '2.5.29.20')
  const deltaBaseCrlNumberDecimal = extractIntegerExtensionDecimal(parsedCrl.crlExtensions, '2.5.29.27')
  const isDeltaCrl = deltaBaseCrlNumberDecimal !== undefined
  const crlAkiHex = extractAkiHex(parsedCrl.crlExtensions)

  const supportedCriticalCrlExts = new Set(['2.5.29.20', '2.5.29.27', '2.5.29.28', '2.5.29.35'])
  const unsupportedCriticalCrlExts = parsedCrl.crlExtensions
    .filter(ext => ext.critical && !supportedCriticalCrlExts.has(ext.extnID))
    .map(ext => ext.extnID)

  let scanned: ScanOutcome
  try {
    scanned = scanCrlForCertificate(
      parsedCrl,
      certSummary.serialHex,
      comparableDn(certIssuerDn),
      idp.indirectCRL,
    )
  } catch (err) {
    const { zh, en } = splitBilingual(err instanceof Error ? err.message : String(err))
    return {
      status: 'error',
      listed: false,
      applicable: false,
      inapplicableReasonsZh: [],
      inapplicableReasonsEn: [],
      warningsZh: [],
      warningsEn: [],
      errorZh: `扫描 CRL 吊销条目失败：${zh}`,
      errorEn: `Failed to scan CRL revoked entries: ${en}`,
      certificateSummary: certSummary,
      checks: [],
      entries: [],
    }
  }

  const crlSigOid = parsedCrl.signatureAlgorithm.algorithmId
  const crlSigInfo = signatureAlgorithms[crlSigOid]
  const crlTimeState = getTimeState(parsedCrl.thisUpdate, parsedCrl.nextUpdate, at)

  const crlSummary: CrlSummary = {
    issuer: formatDn(parsedCrl.issuerDn),
    version: parsedCrl.version + 1,
    signatureAlgorithmOid: crlSigOid,
    signatureAlgorithmName: crlSigInfo?.[0],
    thisUpdate: parsedCrl.thisUpdate.toISOString(),
    nextUpdate: parsedCrl.nextUpdate?.toISOString(),
    timeState: crlTimeState,
    revokedCount: scanned.revokedCount,
    crlNumberDecimal,
    deltaBaseCrlNumberDecimal,
    isDeltaCrl,
    isIndirectCrl: idp.indirectCRL,
    onlyContainsUserCerts: idp.onlyContainsUserCerts,
    onlyContainsCACerts: idp.onlyContainsCACerts,
    onlyContainsAttributeCerts: idp.onlyContainsAttributeCerts,
    onlySomeReasons: idp.onlySomeReasons,
    idpUrls: idp.urls,
    akiHex: crlAkiHex,
  }

  const checks: CrlCheckItem[] = []
  const inapplicableReasonsZh: string[] = []
  const inapplicableReasonsEn: string[] = []
  const warningsZh: string[] = []
  const warningsEn: string[] = []

  // 1. Issuer DN Match Check
  const certIssuerComparable = comparableDn(certIssuerDn)
  const crlIssuerComparable = comparableDn(parsedCrl.issuerDn)
  const directIssuerMatch = certIssuerComparable === crlIssuerComparable

  if (!idp.indirectCRL) {
    if (directIssuerMatch) {
      checks.push({
        key: 'issuer-dn',
        labelZh: '颁发者 DN 一致性',
        labelEn: 'Issuer DN Match',
        state: 'passed',
        detailZh: '待检证书的颁发者 DN 与 CRL 颁发者 DN 完全一致',
        detailEn: 'Target certificate Issuer DN matches CRL Issuer DN',
        extraLines: [{ label: 'Issuer', value: crlSummary.issuer }],
      })
    } else {
      inapplicableReasonsZh.push('待检证书的颁发者 DN 与此 CRL 的颁发者 DN 不一致（可能选错了根 CA / 子 CA 的 CRL）')
      inapplicableReasonsEn.push('Target certificate Issuer DN does not match CRL Issuer DN (wrong CA CRL)')
      checks.push({
        key: 'issuer-dn',
        labelZh: '颁发者 DN 一致性',
        labelEn: 'Issuer DN Match',
        state: 'failed',
        detailZh: '颁发者不一致！此 CRL 并非由签发该待检证书的 CA 签发',
        detailEn: 'Issuer mismatch! This CRL was not issued by the CA that issued the target certificate',
        extraLines: [
          { label: 'Cert Issuer', value: certSummary.issuer },
          { label: 'CRL Issuer', value: crlSummary.issuer },
        ],
      })
    }
  } else {
    checks.push({
      key: 'issuer-dn',
      labelZh: '颁发者模式（间接 CRL）',
      labelEn: 'Issuer Mode (Indirect CRL)',
      state: 'parsed',
      detailZh: directIssuerMatch
        ? '此 CRL 为间接 CRL (indirectCRL=true)，且默认颁发者与证书颁发者一致'
        : '此 CRL 为间接 CRL (indirectCRL=true)，按条目 certificateIssuer 扩展匹配证书颁发者',
      detailEn: 'Indirect CRL (indirectCRL=true); entries are matched against certificateIssuer extensions',
    })
  }

  // 2. Authority Key Identifier (AKI) Match Check
  // When Cert is self-issued CA, its SKI may match CRL AKI; otherwise Cert AKI should match CRL AKI
  const effectiveCertKeyId = certSummary.akiHex ?? (certSummary.isSelfIssued && certSummary. isCa ? certSummary.skiHex : undefined)
  if (effectiveCertKeyId && crlAkiHex) {
    if (effectiveCertKeyId === crlAkiHex) {
      checks.push({
        key: 'aki-match',
        labelZh: '颁发者密钥标识 (AKI) 绑定',
        labelEn: 'Authority Key Identifier (AKI)',
        state: 'passed',
        detailZh: '证书与 CRL 的颁发者密钥标识 (AKI) 一致，确认源自同一 CA 密钥对',
        detailEn: 'Certificate and CRL share the exact same Authority Key Identifier (AKI)',
        extraLines: [{ label: 'KeyID', value: crlAkiHex, mono: true }],
      })
    } else if (!idp.indirectCRL) {
      inapplicableReasonsZh.push('待检证书与 CRL 的颁发者密钥标识 (AKI) 不一致（可能是同名 CA 换钥后的不同代 CRL）')
      inapplicableReasonsEn.push('Authority Key Identifier (AKI) mismatch between certificate and CRL')
      checks.push({
        key: 'aki-match',
        labelZh: '颁发者密钥标识 (AKI) 绑定',
        labelEn: 'Authority Key Identifier (AKI)',
        state: 'failed',
        detailZh: 'AKI 密钥标识不一致！即使 DN 相同，证书与 CRL 也由不同 CA 密钥签发',
        detailEn: 'AKI mismatch! Certificate and CRL were signed by different CA keys',
        extraLines: [
          { label: 'Cert AKI', value: effectiveCertKeyId, mono: true },
          { label: 'CRL AKI', value: crlAkiHex, mono: true },
        ],
      })
    }
  } else {
    checks.push({
      key: 'aki-match',
      labelZh: '颁发者密钥标识 (AKI) 绑定',
      labelEn: 'Authority Key Identifier (AKI)',
      state: 'parsed',
      detailZh: !effectiveCertKeyId && !crlAkiHex
        ? '证书与 CRL 均未携带 AKI 扩展，仅依据颁发者 DN 关联'
        : effectiveCertKeyId
          ? '证书含 AKI，但 CRL 未携带 AKI 扩展（常见于 v1 CRL）'
          : 'CRL 含 AKI，但待检证书未携带 AKI 扩展',
      detailEn: 'AKI extension is absent on one or both inputs; bound via Issuer DN',
    })
  }

  // 3. CRL Scope & Extension Applicability Check (IDP / Delta / Critical Exts)
  if ( ![0, 1].includes(parsedCrl.version) ) {
    inapplicableReasonsZh.push(`不支持的 CRL 版本 v${parsedCrl.version + 1}`)
    inapplicableReasonsEn.push(`Unsupported CRL version v${parsedCrl.version + 1}`)
  }
  if (unsupportedCriticalCrlExts.length) {
    inapplicableReasonsZh.push(`CRL 含有未识别的关键扩展: ${unsupportedCriticalCrlExts.join(', ')}`)
    inapplicableReasonsEn.push(`CRL contains unsupported critical extensions: ${unsupportedCriticalCrlExts.join(', ')}`)
  }
  if (scanned.unsupportedCriticalEntryExt) {
    warningsZh.push('命中的 CRL 吊销条目包含未识别的关键扩展，请结合 ASN.1 解析器核查')
    warningsEn.push('Matched CRL entry contains an unrecognized critical extension')
  }
  if (idp.onlyContainsAttributeCerts) {
    inapplicableReasonsZh.push('此 CRL 限定仅包含属性证书 (onlyContainsAttributeCerts)，不适用于公钥证书')
    inapplicableReasonsEn.push('CRL scope is restricted to attribute certificates (onlyContainsAttributeCerts)')
  }
  if (idp.onlyContainsCACerts && !certSummary.isCa) {
    inapplicableReasonsZh.push('此 CRL 限定仅包含 CA 证书吊销记录 (onlyContainsCACerts)，而待检证书为终端/用户证书')
    inapplicableReasonsEn.push('CRL only covers CA certificates (onlyContainsCACerts), whereas target is an end-entity certificate')
  }
  if (idp.onlyContainsUserCerts && certSummary.isCa) {
    inapplicableReasonsZh.push('此 CRL 限定仅包含用户证书吊销记录 (onlyContainsUserCerts)，而待检证书为 CA 证书')
    inapplicableReasonsEn.push('CRL only covers user certificates (onlyContainsUserCerts), whereas target is a CA certificate')
  }

  const listed = Boolean(scanned.matchedEntry)

  if (isDeltaCrl && !listed) {
    inapplicableReasonsZh.push(
      `此文件是增量 CRL (Delta CRL，基准 CRL 号 #${deltaBaseCrlNumberDecimal})，未在此增量列表中不代表未被基础完整 CRL 吊销`,
    )
    inapplicableReasonsEn.push(
      `This is a Delta CRL (Base CRL #${deltaBaseCrlNumberDecimal}); absence from a Delta CRL alone cannot confirm unrevoked status`,
    )
  }
  if (idp.onlySomeReasons && !listed) {
    inapplicableReasonsZh.push(
      '此 CRL 仅按部分吊销原因分区签发 (onlySomeReasons)，未列入此分片不代表未因其他原因被吊销',
    )
    inapplicableReasonsEn.push(
      'This CRL is partitioned by reason codes (onlySomeReasons); absence does not cover all revocation reasons',
    )
  }

  const scopeFailed =
    ![0, 1].includes(parsedCrl.version) ||
    unsupportedCriticalCrlExts.length > 0 ||
    idp.onlyContainsAttributeCerts ||
    (idp.onlyContainsCACerts && !certSummary.isCa) ||
    (idp.onlyContainsUserCerts && certSummary.isCa) ||
    (isDeltaCrl && !listed) ||
    (idp.onlySomeReasons && !listed)

  const scopeTags: string[] = []
  if (isDeltaCrl) scopeTags.push(`Delta CRL (Base #${deltaBaseCrlNumberDecimal})`)
  else scopeTags.push('完整 CRL (Full CRL)')
  if (crlNumberDecimal) scopeTags.push(`CRL #${crlNumberDecimal}`)
  if (idp.indirectCRL) scopeTags.push('间接 CRL')
  if (idp.onlyContainsUserCerts) scopeTags.push('仅用户证书')
  if (idp.onlyContainsCACerts) scopeTags.push('仅 CA 证书')

  checks.push({
    key: 'crl-scope',
    labelZh: 'CRL 类型与适用范围',
    labelEn: 'CRL Type & Scope',
    state: scopeFailed ? 'failed' : isDeltaCrl || idp.onlySomeReasons ? 'warning' : 'passed',
    detailZh: scopeFailed
      ? 'CRL 分区/类型范围无法覆盖当前待检证书判定'
      : `CRL 范围适用（${scopeTags.join(' · ')}）`,
    detailEn: scopeFailed
      ? 'CRL scope/type cannot conclusively cover this target certificate'
      : `CRL scope is applicable (${scopeTags.join(' · ')})`,
  })

  // 4. CRL Freshness / Validity Window Check
  if (crlTimeState === 'valid') {
    checks.push({
      key: 'crl-time',
      labelZh: 'CRL 时效性检查',
      labelEn: 'CRL Freshness',
      state: 'passed',
      detailZh: parsedCrl.nextUpdate
        ? '当前时间处于 CRL 的 thisUpdate 至 nextUpdate 有效更新周期内'
        : 'CRL 已生效 (thisUpdate 已到达，未设置 nextUpdate 上限)',
      detailEn: parsedCrl.nextUpdate
        ? 'Current time is within CRL thisUpdate .. nextUpdate window'
        : 'CRL is active (thisUpdate reached; no nextUpdate specified)',
      extraLines: [
        { label: 'thisUpdate', value: crlSummary.thisUpdate, mono: true },
        ...(crlSummary.nextUpdate ? [{ label: 'nextUpdate', value: crlSummary.nextUpdate, mono: true }] : []),
      ],
    })
  } else if (crlTimeState === 'expired') {
    warningsZh.push(`此 CRL 已过下次更新时间 (nextUpdate: ${crlSummary.nextUpdate})，建议获取最新 CRL 以确认最新状态`)
    warningsEn.push(`This CRL has passed its nextUpdate (${crlSummary.nextUpdate}); fetch a newer CRL for live status`)
    checks.push({
      key: 'crl-time',
      labelZh: 'CRL 时效性检查',
      labelEn: 'CRL Freshness',
      state: 'warning',
      detailZh: '此 CRL 已超过 nextUpdate 时间，列表可能不是最新状态',
      detailEn: 'CRL is past its nextUpdate timestamp and may be stale',
      extraLines: [
        { label: 'thisUpdate', value: crlSummary.thisUpdate, mono: true },
        ...(crlSummary.nextUpdate ? [{ label: 'nextUpdate', value: crlSummary.nextUpdate, mono: true }] : []),
      ],
    })
  } else {
    warningsZh.push(`此 CRL 的本次更新时间 (thisUpdate: ${crlSummary.thisUpdate}) 晚于当前系统时间`)
    warningsEn.push(`CRL thisUpdate (${crlSummary.thisUpdate}) is in the future`)
    checks.push({
      key: 'crl-time',
      labelZh: 'CRL 时效性检查',
      labelEn: 'CRL Freshness',
      state: 'warning',
      detailZh: 'CRL 的 thisUpdate 尚未到达（晚于当前参考时间）',
      detailEn: 'CRL thisUpdate is in the future relative to check time',
    })
  }

  // 5. Optional Issuer CA Cryptographic Signature Verification
  let issuerSignatureVerified: boolean | undefined
  let certSignatureVerified: boolean | undefined

  if (input.issuer?.trim() || input.issuerBytes?.length) {
    try {
      const issuerCert = parseSingleCert(input.issuer ?? '', input.issuerBytes)
      const issuerSubjectDn = inspectSubject(issuerCert.subject)
      const issuerMatchesCrl = comparableDn(issuerSubjectDn) === crlIssuerComparable
      const kuCheck = checkIssuerCrlSignKeyUsage(issuerCert)
      const sigRes = await verifyCrlSignatureWithCert(parsedCrl, issuerCert, userId)

      issuerSignatureVerified = issuerMatchesCrl && kuCheck.ok && sigRes.valid

      if (!issuerMatchesCrl) {
        inapplicableReasonsZh.push('所提供的签发者 CA 证书主体 DN 与 CRL 颁发者 DN 不匹配')
        inapplicableReasonsEn.push('Provided Issuer CA Subject DN does not match CRL Issuer DN')
      } else if (!sigRes.valid) {
        inapplicableReasonsZh.push(sigRes.errorZh || 'CRL 签名验证失败')
        inapplicableReasonsEn.push(sigRes.errorEn || 'CRL signature verification failed')
      } else if (!kuCheck.ok) {
        inapplicableReasonsZh.push(kuCheck.detailZh)
        inapplicableReasonsEn.push(kuCheck.detailEn)
      }

      checks.push({
        key: 'crl-signature',
        labelZh: 'CRL 数字签名验证',
        labelEn: 'CRL Signature Verification',
        state: issuerSignatureVerified ? 'passed' : 'failed',
        detailZh: issuerSignatureVerified
          ? `已使用签发者 CA 公钥验证 CRL 签名 (${crlSummary.signatureAlgorithmName ?? crlSigOid})，且具备 cRLSign 权限`
          : !issuerMatchesCrl
            ? '所提供的 CA 证书主体与 CRL 颁发者不一致'
            : !sigRes.valid
              ? sigRes.errorZh || 'CRL 签名验证未通过'
              : kuCheck.detailZh,
        detailEn: issuerSignatureVerified
          ? `CRL signature verified with Issuer CA public key (${crlSummary.signatureAlgorithmName ?? crlSigOid})`
          : !issuerMatchesCrl
            ? 'Issuer CA Subject DN does not match CRL Issuer DN'
            : !sigRes.valid
              ? sigRes.errorEn || 'CRL signature verification failed'
              : kuCheck.detailEn,
      })

      // Also verify Target Certificate signature against Issuer CA
      try {
        certSignatureVerified = await verifyCertificate(targetCert, issuerCert, certUserId)
      } catch {
        certSignatureVerified = false
      }

      if (!certSignatureVerified && !idp.indirectCRL) {
        inapplicableReasonsZh.push('所提供的签发者 CA 公钥无法验证待检证书的数字签名')
        inapplicableReasonsEn.push('Target certificate signature could not be verified with the provided Issuer CA public key')
      }

      checks.push({
        key: 'cert-signature',
        labelZh: '待检证书签发签名验证',
        labelEn: 'Target Certificate Signature',
        state: certSignatureVerified ? 'passed' : idp.indirectCRL ? 'warning' : 'failed',
        detailZh: certSignatureVerified
          ? '已使用签发者 CA 公钥验证待检证书签名有效'
          : '该 CA 公钥未能验证待检证书签名（请检查是否为直接签发 CA 或 SM2 userId）',
        detailEn: certSignatureVerified
          ? 'Target certificate signature verified with Issuer CA public key'
          : 'Issuer CA public key did not verify target certificate signature',
      })
    } catch (err) {
      issuerSignatureVerified = false
      const { zh, en } = splitBilingual(err instanceof Error ? err.message : String(err))
      inapplicableReasonsZh.push(`签发者 CA 证书解析失败：${zh}`)
      inapplicableReasonsEn.push(`Issuer CA certificate error: ${en}`)
      checks.push({
        key: 'crl-signature',
        labelZh: 'CRL 数字签名验证',
        labelEn: 'CRL Signature Verification',
        state: 'failed',
        detailZh: `签发者 CA 证书无法解析：${zh}`,
        detailEn: `Could not parse Issuer CA certificate: ${en}`,
      })
    }
  } else {
    warningsZh.push('未提供签发者 CA 证书：已完成颁发者 DN / AKI 绑定与序列号检索，但未校验 CRL 本身的数字签名')
    warningsEn.push('Issuer CA certificate not provided: checked Issuer DN / AKI binding and serial list, without verifying CRL cryptographic signature')
    checks.push({
      key: 'crl-signature',
      labelZh: 'CRL 数字签名验证',
      labelEn: 'CRL Signature Verification',
      state: 'pending',
      detailZh: '未提供签发者 CA 证书（可选：展开左侧「签发者 CA 证书」上传后可同时验签）',
      detailEn: 'Skipped (optional: supply the Issuer CA certificate to cryptographically verify the CRL signature)',
    })
  }

  // 6. Target Certificate Validity Window Note
  if (certSummary.timeState !== 'valid') {
    warningsZh.push(
      certSummary.timeState === 'expired'
        ? `待检证书自身已于 ${certSummary.notAfter} 过期（注：过期证书往往会在过期后被 CA 从后续 CRL 中移除）`
        : `待检证书尚未到生效时间 (notBefore: ${certSummary.notBefore})`,
    )
    warningsEn.push(
      certSummary.timeState === 'expired'
        ? `Target certificate itself expired on ${certSummary.notAfter} (note: CAs often prune expired certificates from subsequent CRLs)`
        : `Target certificate is not yet valid (notBefore: ${certSummary.notBefore})`,
    )
  }

  if (scanned.serialCollisionOtherIssuer) {
    warningsZh.push('在间接 CRL 中发现相同序列号条目，但其所属颁发者与待检证书颁发者不同，已按规范排除误判')
    warningsEn.push('Found a matching serial number under a different certificateIssuer in this indirect CRL; excluded per RFC 5280')
  }

  // 7. Serial Lookup Check Item & Final Status Verdict
  const applicable = inapplicableReasonsZh.length === 0
  let status: CrlCheckStatus

  if (!applicable) {
    status = 'inapplicable'
    checks.unshift({
      key: 'serial-lookup',
      labelZh: 'CRL 吊销列表序列号检索',
      labelEn: 'CRL Serial Number Lookup',
      state: 'warning',
      detailZh: listed
        ? `按序列号在列表中检索到同号记录（第 #${scanned.matchedEntry!.index} 条），但因 CRL 适用性校验未通过，不能直接作为有效判定`
        : `按序列号检索未命中（共扫描 ${scanned.revokedCount.toLocaleString()} 条），但因 CRL 与证书不匹配/不适用，无法证明证书未吊销`,
      detailEn: listed
        ? `Serial number appeared at entry #${scanned.matchedEntry!.index}, but CRL applicability checks failed`
        : `Serial number not found across ${scanned.revokedCount.toLocaleString()} entries, but CRL is inapplicable to this certificate`,
      extraLines: [{ label: 'Serial (Hex)', value: certSummary.serialHex, mono: true }],
    })
  } else if (listed && scanned.matchedEntry) {
    const match = scanned.matchedEntry
    const reasonMeta = match.reasonCode !== undefined ? CRL_REASON_LABELS[match.reasonCode] : undefined
    if (match.reasonCode === 8) {
      status = 'removed-from-crl'
    } else if (match.reasonCode === 6) {
      status = 'on-hold'
    } else {
      status = 'revoked'
    }
    checks.unshift({
      key: 'serial-lookup',
      labelZh: 'CRL 吊销列表序列号检索',
      labelEn: 'CRL Serial Number Lookup',
      state: status === 'removed-from-crl' ? 'warning' : 'failed',
      detailZh:
        status === 'removed-from-crl'
          ? `命中增量 CRL 第 #${match.index.toLocaleString()} 条记录，原因码为 8 (removeFromCRL，表示解除此前挂起状态)`
          : `命中吊销列表！位于第 #${match.index.toLocaleString()} / ${scanned.revokedCount.toLocaleString()} 条记录`,
      detailEn:
        status === 'removed-from-crl'
          ? `Matched entry #${match.index.toLocaleString()} with reason 8 (removeFromCRL —解除 prior certificateHold)`
          : `Listed in CRL! Matched at entry #${match.index.toLocaleString()} of ${scanned.revokedCount.toLocaleString()}`,
      extraLines: [
        { label: 'Serial (Hex)', value: match.serialHex, mono: true },
        { label: 'Revoked At', value: match.revocationTime, mono: true },
        ...(reasonMeta ? [{ label: 'Reason', value: `${reasonMeta.zh}` }] : []),
        ...(match.invalidityDate ? [{ label: 'Invalidity', value: match.invalidityDate, mono: true }] : []),
      ],
    })
  } else {
    status = 'not-revoked'
    checks.unshift({
      key: 'serial-lookup',
      labelZh: 'CRL 吊销列表序列号检索',
      labelEn: 'CRL Serial Number Lookup',
      state: 'passed',
      detailZh: `未在吊销列表中找到该证书序列号（已完整检索全部 ${scanned.revokedCount.toLocaleString()} 条吊销记录）`,
      detailEn: `Certificate serial number is NOT in the revocation list (scanned all ${scanned.revokedCount.toLocaleString()} entries)`,
      extraLines: [
        { label: 'Serial (Hex)', value: certSummary.serialHex, mono: true },
        { label: 'Serial (Dec)', value: certSummary.serialDecimal, mono: true },
      ],
    })
  }

  return {
    status,
    listed,
    applicable,
    inapplicableReasonsZh,
    inapplicableReasonsEn,
    warningsZh,
    warningsEn,
    matchedEntry: scanned.matchedEntry,
    serialCollisionOtherIssuer: scanned.serialCollisionOtherIssuer,
    certificateSummary: certSummary,
    crlSummary,
    checks,
    entries: scanned.entries,
    issuerSignatureVerified,
    certSignatureVerified,
  }
}

// ============================================================================
// Sample Presets Generator (SM2 & RSA) for One-Click Testing
// ============================================================================

export type CrlCheckPresetKey = 'sm2-revoked' | 'sm2-good' | 'rsa-revoked' | 'wrong-issuer'

export async function generateCrlCheckPreset(preset: CrlCheckPresetKey): Promise<{
  certificatePem: string
  crlPem: string
  issuerPem: string
}> {
  const alg = preset === 'rsa-revoked' ? 'RSA' : 'SM2'
  const caIdentity = await generateIdentity(alg)
  const leafIdentity = await generateIdentity(alg)
  const otherLeafIdentity = await generateIdentity(alg)

  const caDer = await createCertificate(caIdentity, {
    commonName: alg === 'SM2' ? '996 Test SM2 Root CA' : '996 Test RSA Root CA',
    organization: '996 Tools PKI Lab',
    country: 'CN',
    ca: true,
  })
  const caCert = certificate(pem(caDer, 'CERTIFICATE'))

  const leafDer = await createCertificate(
    leafIdentity,
    {
      commonName: preset === 'sm2-good' ? 'valid-user.example.cn' : 'revoked-device.example.cn',
      organization: '996 Tools PKI Lab',
      country: 'CN',
    },
    { certificate: caCert, identity: caIdentity },
  )
  const leafCert = certificate(pem(leafDer, 'CERTIFICATE'))

  const otherLeafDer = await createCertificate(
    otherLeafIdentity,
    { commonName: 'other-revoked.example.cn', country: 'CN' },
    { certificate: caCert, identity: caIdentity },
  )
  const otherLeafCert = certificate(pem(otherLeafDer, 'CERTIFICATE'))

  // Sign CRL using either the real CA or an unrelated CA (for wrong-issuer preset)
  let crlSignerIdentity = caIdentity
  let crlSignerCert = caCert
  if (preset === 'wrong-issuer') {
    crlSignerIdentity = await generateIdentity('SM2')
    const wrongCaDer = await createCertificate(crlSignerIdentity, {
      commonName: 'Unrelated Another Sub CA',
      organization: 'Other Org',
      country: 'CN',
      ca: true,
    })
    crlSignerCert = certificate(pem(wrongCaDer, 'CERTIFICATE'))
  }

  const now = Date.now()
  const revokedCerts: p.RevokedCertificate[] = [
    new p.RevokedCertificate({
      userCertificate: otherLeafCert.serialNumber,
      revocationDate: new p.Time({ value: new Date(now - 7200_000) }),
      crlEntryExtensions: new p.Extensions({
        extensions: [
          new p.Extension({
            extnID: '2.5.29.21',
            extnValue: new a.Enumerated({ value: 5 }).toBER(false),
          }),
        ],
      }),
    }),
  ]

  if (preset === 'sm2-revoked' || preset === 'rsa-revoked') {
    revokedCerts.unshift(
      new p.RevokedCertificate({
        userCertificate: leafCert.serialNumber,
        revocationDate: new p.Time({ value: new Date(now - 3600_000) }),
        crlEntryExtensions: new p.Extensions({
          extensions: [
            new p.Extension({
              extnID: '2.5.29.21',
              extnValue: new a.Enumerated({ value: preset === 'rsa-revoked' ? 1 : 4 }).toBER(false),
            }),
          ],
        }),
      }),
    )
  }

  const crl = new p.CertificateRevocationList({
    version: 1,
    issuer: crlSignerCert.subject,
    thisUpdate: new p.Time({ value: new Date(now - 300_000) }),
    nextUpdate: new p.Time({ value: new Date(now + 7 * 86400_000) }),
    revokedCertificates: revokedCerts,
    crlExtensions: new p.Extensions({
      extensions: [
        new p.Extension({
          extnID: '2.5.29.20',
          extnValue: new a.Integer({ value: 108 }).toBER(false),
        }),
      ],
    }),
  })

  if (crlSignerIdentity.algorithm === 'SM2') {
    const smSigAlg = new p.AlgorithmIdentifier({ algorithmId: O.smSign })
    crl.signature = smSigAlg
    crl.signatureAlgorithm = smSigAlg
    crl.tbsView = new Uint8Array(crl.toSchema(true).valueBlock.value[0].toBER(false))
    const sigHex = sm2.doSignature(Array.from(crl.tbsView), crlSignerIdentity.scalar!, {
      hash: true,
      der: true,
      publicKey: smPublic(crlSignerIdentity.publicInfo),
      userId: '1234567812345678',
    })
    crl.signatureValue = new a.BitString({ valueHex: buf(decodeMaterial(sigHex, 'hex')) })
  } else {
    await crl.sign(crlSignerIdentity.key!, 'SHA-256')
  }

  return {
    certificatePem: pem(leafDer, 'CERTIFICATE'),
    crlPem: pem(der(crl), 'X509 CRL'),
    issuerPem: preset === 'wrong-issuer' ? '' : pem(caDer, 'CERTIFICATE'),
  }
}
