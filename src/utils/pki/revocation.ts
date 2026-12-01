import * as a from 'asn1js'
import * as p from 'pkijs'
import { sm2 } from 'sm-crypto'
import { bytesToHex, decodeMaterial } from '../crypto/material-format'
import { Sm3Stream } from '../crypto/sm3-stream'
import { O, algorithm, buf, certificate, der, inspectSubject, keyMatches, loadIdentity, name, readDsaSignature, schema, signatureAlgorithms, smPublic, verifyCertificate, type Identity } from './core'

const NONCE = '1.3.6.1.5.5.7.48.1.2', BASIC = '1.3.6.1.5.5.7.48.1.1', OCSP_SIGNING = '1.3.6.1.5.5.7.3.9'
const HASHES: Record<string, string> = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256' }
const SCOPE = '仅验证导入材料，不查询在线状态或系统信任库 / Imported materials only; no online status or system trust lookup'
const MAX_CRL_BYTES = 100 * 1024 * 1024
const MAX_UI_CRL_ENTRIES = 10000

// Standard GM/T 0003.5 SM2 curve constants a || b || gx || gy (128 bytes) for ZA calculation
const SM2_CURVE_PARAMS = decodeMaterial(
  'fffffffeffffffffffffffffffffffffffffffff00000000fffffffffffffffc' +
  '28e9fa9e9d9f5e344d5a9e4bcf6509a7f39789f515ab8f92ddbcbd414d940e93' +
  '32c4ae2c1f1981195f9904466a39c9948fe30bbff2660be1715a4589334c74c7' +
  'bc3736a2f4f6779c59bdcee36b692153d0a9877cc62a474002df32e52139f0a0',
  'hex',
)

const HEX_BYTE = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))

type Status = 'good' | 'revoked' | 'unknown'
export type RevocationMode = 'request-create' | 'request-inspect' | 'response-create' | 'response-verify' | 'crl-inspect' | 'crl-verify'
export interface RevocationInput {
  mode: RevocationMode; target: string; issuer: string; responder: string; privateKey: string; password: string
  request: string; response: string; crl: string; crlBytes?: Uint8Array; hashAlgorithm: 'SHA-1' | 'SHA-256'; nonce: boolean
  status: Status; thisUpdate: string; nextUpdate: string; revocationTime: string; reason: number; userId: string; certificateUserId?: string
}
export interface RevocationArtifact { label: string; kind: 'ocsp-request' | 'ocsp-response'; hex: string; filename: string }
export interface RevocationResult {
  valid?: boolean; details: Record<string, unknown>; artifacts: RevocationArtifact[]
  crlInspection?: CrlInspection
  crlEntries?: { serial: string; revokedAt: string }[]
}

const fail = (message: string): never => { throw new Error(message) }
const equal = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && left.every((byte, idx) => byte === right[idx])
const serial = (value: a.Integer) => bytesToHex(value.valueBlock.valueHexView).replace(/^(00)+(?=..)/, '')
const date = (value: string | Date) => {
  const result = new Date(value)
  if (!Number.isFinite(result.getTime())) fail('无效的时间 / Invalid date')
  // RFC 6960 / RFC 5280 timestamps use UTC seconds without fractional seconds.
  result.setUTCMilliseconds(0)
  return result
}

/** Compute 32-byte SM2 message digest e = SM3(ZA || M) via streaming SM3 without copying M. */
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

function extensions(items: p.Extension[] = [], supported: string[] = []) {
  if (new Set(items.map(item => item.extnID)).size !== items.length) fail('包含重复扩展 / Duplicate extensions')
  if (items.some(item => item.critical && !supported.includes(item.extnID))) fail('存在不支持的关键扩展 / Unsupported critical extension')
}
function nonceOf(items: p.Extension[] = []) {
  extensions(items, [NONCE])
  const item = items.find(extension => extension.extnID === NONCE)
  if (!item) return undefined
  const value = schema(item.extnValue.valueBlock.valueHexView)
  if (!(value instanceof a.OctetString) || value.idBlock.isConstructed || value.valueBlock.valueHexView.length < 1 || value.valueBlock.valueHexView.length > 32) fail('OCSP nonce 必须为 1–32 字节 / OCSP nonce must contain 1–32 bytes')
  return (value as a.OctetString).valueBlock.valueHexView
}
function requireUsage(cert: p.Certificate, bit: number, label: string) {
  const extension = cert.extensions?.find(item => item.extnID === '2.5.29.15')
  if (!extension) return
  const bits = schema(extension.extnValue.valueBlock.valueHexView)
  if (!(bits instanceof a.BitString) || !(bits.valueBlock.valueHexView[0] & bit)) fail(`证书 KeyUsage 不允许 ${label} / Certificate KeyUsage does not permit ${label}`)
}
function requireCa(cert: p.Certificate, usage: 'keyCertSign' | 'cRLSign' = 'keyCertSign') {
  const extension = cert.extensions?.find(item => item.extnID === '2.5.29.19')
  if (!extension || !new p.BasicConstraints({ schema: schema(extension.extnValue.valueBlock.valueHexView) }).cA) fail('签发者必须是 CA 证书 / Issuer must be a CA certificate')
  requireUsage(cert, usage === 'cRLSign' ? 0x02 : 0x04, usage)
}
function validAt(cert: p.Certificate, at: Date) {
  if (at < cert.notBefore.value || at > cert.notAfter.value) fail('签发者或响应者证书不在有效期内 / Issuer or responder certificate is outside validity')
}
async function targetIssuer(target: p.Certificate, issuer: p.Certificate, userId: string) {
  requireCa(issuer)
  if (!await verifyCertificate(target, issuer, userId)) fail('目标证书与签发者不匹配 / Target certificate does not match issuer')
}
async function certIdFor(serialNumber: a.Integer, issuer: p.Certificate, hashAlgorithm: string) {
  const hashOid = Object.keys(HASHES).find(oid => HASHES[oid] === hashAlgorithm)
  if (!hashOid) fail('CertID 仅支持 SHA-1 / SHA-256 / CertID supports SHA-1 / SHA-256')
  return new p.CertID({ hashAlgorithm: new p.AlgorithmIdentifier({ algorithmId: hashOid!, algorithmParams: new a.Null() }), serialNumber,
    issuerNameHash: new a.OctetString({ valueHex: await crypto.subtle.digest(hashAlgorithm, buf(der(issuer.subject))) }),
    issuerKeyHash: new a.OctetString({ valueHex: await crypto.subtle.digest(hashAlgorithm, buf(issuer.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView)) }) })
}
function certIdKey(id: p.CertID) { return `${id.hashAlgorithm.algorithmId}:${bytesToHex(id.issuerNameHash.valueBlock.valueHexView)}:${bytesToHex(id.issuerKeyHash.valueBlock.valueHexView)}:${serial(id.serialNumber)}` }
function describeId(id: p.CertID) { return { hashAlgorithm: HASHES[id.hashAlgorithm.algorithmId] ?? id.hashAlgorithm.algorithmId, issuerNameHash: bytesToHex(id.issuerNameHash.valueBlock.valueHexView), issuerKeyHash: bytesToHex(id.issuerKeyHash.valueBlock.valueHexView), serialNumber: serial(id.serialNumber) } }
function parseRequest(text: string) {
  const request = new p.OCSPRequest({ schema: schema(decodeMaterial(text)) })
  if (request.tbsRequest.version !== undefined && request.tbsRequest.version !== 0) fail('不支持的 OCSP 请求版本 / Unsupported OCSP request version')
  const entries = request.tbsRequest.requestList
  if (!entries.length || entries.length > 64 || new Set(entries.map(entry => certIdKey(entry.reqCert))).size !== entries.length) fail('OCSP 请求须含 1–64 个不重复的 CertID / Expected 1–64 distinct CertIDs')
  for (const entry of entries) {
    extensions(entry.singleRequestExtensions)
    if (!HASHES[entry.reqCert.hashAlgorithm.algorithmId]) fail('不支持的 CertID 摘要算法 / Unsupported CertID hash')
    const raw = entry.reqCert.serialNumber.valueBlock.valueHexView
    if (!raw.length || raw[0] & 0x80) fail('证书序号必须为非负整数 / Certificate serial must be non-negative')
  }
  nonceOf(request.tbsRequest.requestExtensions)
  return request
}
async function bindIssuer(request: p.OCSPRequest, issuer: p.Certificate) {
  requireCa(issuer)
  for (const item of request.tbsRequest.requestList) {
    const expected = await certIdFor(item.reqCert.serialNumber, issuer, HASHES[item.reqCert.hashAlgorithm.algorithmId])
    if (certIdKey(item.reqCert) !== certIdKey(expected)) fail('请求 CertID 与签发者不匹配 / Request CertID does not match issuer')
  }
}
export async function createOcspRequest(target: p.Certificate, issuer: p.Certificate, options: { hashAlgorithm?: 'SHA-1' | 'SHA-256'; nonce?: boolean; userId?: string } = {}) {
  await targetIssuer(target, issuer, options.userId ?? '1234567812345678')
  const request = new p.OCSPRequest({ tbsRequest: new p.TBSRequest({ requestList: [new p.Request({ reqCert: await certIdFor(target.serialNumber, issuer, options.hashAlgorithm ?? 'SHA-256') })] }) })
  if (options.nonce !== false) request.tbsRequest.requestExtensions = [new p.Extension({ extnID: NONCE, extnValue: new a.OctetString({ valueHex: crypto.getRandomValues(new Uint8Array(32)).buffer }).toBER(false) })]
  return new Uint8Array(request.toSchema(true).toBER(false))
}
export function inspectOcspRequest(text: string) {
  const request = parseRequest(text)
  return { requests: request.tbsRequest.requestList.map(item => describeId(item.reqCert)), nonce: bytesToHex(nonceOf(request.tbsRequest.requestExtensions) ?? new Uint8Array()), signedRequest: !!request.optionalSignature, requestSignature: '未验证 / Not verified', scope: SCOPE }
}
async function authorizeResponder(responder: p.Certificate, issuer: p.Certificate, at: Date, userId: string) {
  requireCa(issuer); validAt(issuer, at); validAt(responder, at)
  if (equal(der(responder), der(issuer))) return
  if (!await verifyCertificate(responder, issuer, userId)) fail('响应者不是该签发者直接授权的证书 / Responder is not directly issued by this issuer')
  const extension = responder.extensions?.find(item => item.extnID === '2.5.29.37')
  if (!extension || !new p.ExtKeyUsage({ schema: schema(extension.extnValue.valueBlock.valueHexView) }).keyPurposes.includes(OCSP_SIGNING)) fail('响应者缺少 OCSP Signing EKU / Responder lacks OCSP Signing EKU')
  requireUsage(responder, 0x80, 'digitalSignature')
}
function statusNode(status: Status, revocationTime?: Date, reason?: number) {
  if (status === 'good' || status === 'unknown') return new a.Primitive({ idBlock: { tagClass: 3, tagNumber: status === 'good' ? 0 : 2 } })
  if (status !== 'revoked' || !revocationTime) fail('吊销状态需要吊销时间 / Revoked status requires a revocation time')
  if (reason !== undefined && ![0, 1, 2, 3, 4, 5, 6, 8, 9, 10].includes(reason)) fail('无效的吊销原因 / Invalid revocation reason')
  return new a.Constructed({ idBlock: { tagClass: 3, tagNumber: 1 }, value: [new a.GeneralizedTime({ valueDate: date(revocationTime!) }), ...(reason === undefined ? [] : [new a.Constructed({ idBlock: { tagClass: 3, tagNumber: 0 }, value: [new a.Enumerated({ value: reason })] })])] })
}
function describeStatus(value: a.BaseBlock): { status: Status; revocationTime?: string; reason?: number } {
  if (value.idBlock.tagClass !== 3) return fail('无效的 OCSP 状态 / Invalid OCSP status')
  if (value instanceof a.Primitive && [0, 2].includes(value.idBlock.tagNumber) && !value.valueBlock.valueHexView.length) return { status: value.idBlock.tagNumber === 0 ? 'good' : 'unknown' }
  if (!(value instanceof a.Constructed) || value.idBlock.tagNumber !== 1 || !(value.valueBlock.value[0] instanceof a.GeneralizedTime)) return fail('无效的吊销状态 / Invalid revoked status')
  const time = value.valueBlock.value[0].toDate(), extra = value.valueBlock.value[1]
  let reason: number | undefined
  if (extra) {
    if (!(extra instanceof a.Constructed) || extra.idBlock.tagClass !== 3 || extra.idBlock.tagNumber !== 0 || extra.valueBlock.value.length !== 1 || !(extra.valueBlock.value[0] instanceof a.Enumerated)) return fail('无效的吊销原因 / Invalid revocation reason')
    reason = extra.valueBlock.value[0].valueBlock.valueDec
  }
  if (value.valueBlock.value.length > 2) return fail('无效的吊销状态 / Invalid revoked status')
  statusNode('revoked', time, reason)
  return { status: 'revoked', revocationTime: time.toISOString(), reason }
}
export async function createOcspResponse(requestText: string, issuer: p.Certificate, responder: p.Certificate, identity: Identity, options: { status: Status; thisUpdate: Date; nextUpdate?: Date; revocationTime?: Date; reason?: number; userId?: string; certificateUserId?: string }) {
  const request = parseRequest(requestText), userId = options.userId ?? '1234567812345678', producedAt = date(new Date())
  await bindIssuer(request, issuer)
  await authorizeResponder(responder, issuer, producedAt, options.certificateUserId ?? userId)
  if (!await keyMatches(identity, responder)) fail('响应私钥与响应者证书不匹配 / Response key does not match responder certificate')
  const thisUpdate = date(options.thisUpdate), nextUpdate = options.nextUpdate ? date(options.nextUpdate) : undefined
  if (thisUpdate > producedAt || nextUpdate && nextUpdate <= thisUpdate) fail('thisUpdate 不能在未来，nextUpdate 须晚于 thisUpdate / Invalid response time interval')
  if (options.revocationTime && date(options.revocationTime) > thisUpdate) fail('吊销时间不能晚于 thisUpdate / Revocation time must not follow thisUpdate')
  const nonce = request.tbsRequest.requestExtensions?.find(item => item.extnID === NONCE)
  const response = new p.BasicOCSPResponse({ tbsResponseData: new p.ResponseData({ responderID: responder.subject, producedAt,
    responses: request.tbsRequest.requestList.map(item => new p.SingleResponse({ certID: item.reqCert, certStatus: statusNode(options.status, options.revocationTime, options.reason), thisUpdate, ...(nextUpdate ? { nextUpdate } : {}) })),
    ...(nonce ? { responseExtensions: [nonce] } : {}) }), certs: [responder] })
  if (identity.algorithm === 'SM2') {
    response.signatureAlgorithm = new p.AlgorithmIdentifier({ algorithmId: O.smSign })
    response.tbsResponseData.tbsView = new Uint8Array(response.tbsResponseData.toSchema(true).toBER(false))
    const signature = sm2.doSignature(Array.from(response.tbsResponseData.tbsView), identity.scalar!, { hash: true, der: true, publicKey: smPublic(identity.publicInfo), userId })
    response.signature = new a.BitString({ valueHex: buf(decodeMaterial(signature, 'hex')) })
  } else await response.sign(identity.key!, 'SHA-256')
  return der(new p.OCSPResponse({ responseStatus: new a.Enumerated({ value: 0 }), responseBytes: new p.ResponseBytes({ responseType: BASIC, response: new a.OctetString({ valueHex: buf(der(response)) }) }) }))
}

function dsaComponents(signature: Uint8Array, sm2Signature: boolean) {
  const [r, s] = readDsaSignature(signature).map(hex => {
    if (!sm2Signature) return hex
    const padded = hex.padStart(64, '0')
    if (padded.length > 64 || padded >= 'fffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123') throw new Error('SM2 签名分量越界 / SM2 signature component out of range')
    return padded
  })
  return { r, s }
}

async function verifySignature(data: Uint8Array, signature: a.BitString, sigAlg: p.AlgorithmIdentifier, signer: p.Certificate, userId: string) {
  if (signature.valueBlock.unusedBits) return false
  if (sigAlg.algorithmId === O.smSign) {
    let parts: { r: string; s: string }
    try {
      parts = dsaComponents(signature.valueBlock.valueHexView, true)
    } catch {
      return false
    }
    const pubHex = smPublic(signer.subjectPublicKeyInfo)
    const effectiveUserId = userId || '1234567812345678'
    const digestBytes = computeSm2DigestWithZa(data, pubHex, effectiveUserId)
    return sm2.doVerifySignature(Array.from(digestBytes), parts.r + parts.s, pubHex, { hash: false, der: false })
  }
  return p.getCrypto(true).verifyWithPublicKey(buf(data), signature, signer.subjectPublicKeyInfo, sigAlg)
}

async function responderMatches(value: unknown, cert: p.Certificate) {
  if (value instanceof p.RelativeDistinguishedNames) return value.isEqual(cert.subject)
  if (value instanceof a.OctetString) return equal(value.valueBlock.valueHexView, new Uint8Array(await crypto.subtle.digest('SHA-1', buf(cert.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView))))
  return false
}
export async function verifyOcspResponse(responseText: string, requestText: string, issuer: p.Certificate, options: { responder?: p.Certificate; target?: p.Certificate; userId?: string; certificateUserId?: string; at?: Date } = {}) {
  const request = parseRequest(requestText), userId = options.userId ?? '1234567812345678', at = options.at ?? new Date()
  await bindIssuer(request, issuer)
  const outer = new p.OCSPResponse({ schema: schema(decodeMaterial(responseText)) })
  if (outer.responseStatus.valueBlock.valueDec !== 0 || outer.responseBytes?.responseType !== BASIC) fail('需要 successful BasicOCSPResponse / Expected successful BasicOCSPResponse')
  const response = new p.BasicOCSPResponse({ schema: schema(outer.responseBytes!.response.valueBlock.valueHexView) }), data = response.tbsResponseData
  if (data.version !== undefined && data.version !== 0) fail('不支持的 OCSP 响应版本 / Unsupported OCSP response version')
  const requestNonce = nonceOf(request.tbsRequest.requestExtensions), responseNonce = nonceOf(data.responseExtensions)
  const nonceMatches = equal(requestNonce ?? new Uint8Array(), responseNonce ?? new Uint8Array())
  const requested = new Set(request.tbsRequest.requestList.map(item => certIdKey(item.reqCert)))
  const bindingValid = data.responses.length === requested.size && new Set(data.responses.map(item => certIdKey(item.certID))).size === requested.size && data.responses.every(item => requested.has(certIdKey(item.certID)))
  if (options.target) {
    await targetIssuer(options.target, issuer, options.certificateUserId ?? userId)
    if (!request.tbsRequest.requestList.some(item => serial(item.reqCert.serialNumber) === serial(options.target!.serialNumber))) fail('请求未包含目标证书 / Request does not contain target certificate')
  }
  const responses = data.responses.map(item => { extensions(item.singleExtensions); return { ...describeId(item.certID), ...describeStatus(item.certStatus), thisUpdate: item.thisUpdate.toISOString(), nextUpdate: item.nextUpdate?.toISOString() } })
  const timeValid = Number.isFinite(data.producedAt.getTime()) && data.producedAt.getTime() <= at.getTime() + 300000 && responses.every(item => {
    const start = date(item.thisUpdate), end = item.nextUpdate ? date(item.nextUpdate) : undefined
    return start <= data.producedAt && start.getTime() <= at.getTime() + 300000 && (!end || end > start && end >= at && data.producedAt <= end) && (!item.revocationTime || date(item.revocationTime) <= start)
  })
  const candidates = options.responder ? [options.responder] : [...(response.certs ?? []), issuer]
  if (candidates.length > 17) fail('响应者证书过多 / Too many responder certificates')
  let signatureValid = false, authorized = false, signerName = '', authorizationError = ''
  for (const candidate of candidates) {
    if (!await responderMatches(data.responderID, candidate)) continue
    if (!await verifySignature(data.tbsView, response.signature, response.signatureAlgorithm, candidate, userId)) continue
    signatureValid = true; signerName = name(candidate.subject)
    try { await authorizeResponder(candidate, issuer, data.producedAt, options.certificateUserId ?? userId); validAt(candidate, at); authorized = true; break }
    catch (error) { authorizationError = (error as Error).message }
  }
  return { valid: signatureValid && authorized && bindingValid && nonceMatches && timeValid, signatureValid, authorized, bindingValid, nonceMatches, noncePresent: !!requestNonce, timeValid, responder: signerName, producedAt: data.producedAt.toISOString(), responses, authorizationError,
    freshness: responses.every(item => item.nextUpdate) ? '已检查 nextUpdate / nextUpdate checked' : '无 nextUpdate 的响应无法确定新鲜度上限 / No freshness upper bound for responses without nextUpdate', scope: SCOPE,
    warning: '状态来自响应签发者；本工具生成的是用户指定状态的离线测试响应 / Status is asserted by the signer; this tool generates offline test responses with user-selected status' }
}

// ============================================================================
// Fast Zero-Allocation Definite-Length DER/BER CRL Parser
// ============================================================================

interface DerTlv {
  tagByte: number
  start: number
  valueStart: number
  end: number
}

function readDerTlv(bytes: Uint8Array, offset: number, boundary: number): DerTlv {
  if (offset + 2 > boundary) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  const start = offset
  const tagByte = bytes[offset++]
  if ((tagByte & 0x1f) === 0x1f) fail('无效的 ASN.1 标签 / Invalid ASN.1 tag')
  const lenByte = bytes[offset++]
  let len = lenByte
  if (lenByte >= 0x80) {
    const width = lenByte & 0x7f
    if (width === 0 || width > 4 || offset + width > boundary || bytes[offset] === 0) {
      fail('无效的 ASN.1 DER 长度 / Invalid ASN.1 DER length')
    }
    len = 0
    for (let i = 0; i < width; i++) len = len * 256 + bytes[offset++]
    if (len < 128) fail('ASN.1 长度不是最小编码 / Non-minimal ASN.1 length')
  }
  const end = offset + len
  if (end > boundary) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  return { tagByte, start, valueStart: offset, end }
}

function parseDigits(bytes: Uint8Array, pos: number, count: number): number {
  let n = 0
  for (let i = 0; i < count; i++) {
    const d = bytes[pos + i] - 48
    if (d < 0 || d > 9) fail('无效的 CRL 时间编码 / Invalid CRL time encoding')
    n = n * 10 + d
  }
  return n
}

function parseDerTimeMs(bytes: Uint8Array, tlv: DerTlv): number {
  const len = tlv.end - tlv.valueStart
  const p = tlv.valueStart
  if (tlv.tagByte === 0x17) {
    // UTCTime: YYMMDDHHMMSSZ (13) or YYMMDDHHMMZ (11)
    if ((len !== 13 && len !== 11) || bytes[tlv.end - 1] !== 90) {
      fail('无效的 CRL UTCTime / Invalid CRL UTCTime')
    }
    const yy = parseDigits(bytes, p, 2)
    const year = yy >= 50 ? 1900 + yy : 2000 + yy
    const month = parseDigits(bytes, p + 2, 2)
    const day = parseDigits(bytes, p + 4, 2)
    const hour = parseDigits(bytes, p + 6, 2)
    const minute = parseDigits(bytes, p + 8, 2)
    const second = len === 13 ? parseDigits(bytes, p + 10, 2) : 0
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      fail('无效的 CRL UTCTime / Invalid CRL UTCTime')
    }
    const ms = Date.UTC(year, month - 1, day, hour, minute, second)
    if (!Number.isFinite(ms)) fail('无效的 CRL 时间 / Invalid CRL time')
    return ms
  }
  if (tlv.tagByte === 0x18) {
    // GeneralizedTime: YYYYMMDDHHMMSSZ (15) or with fractional seconds
    if (len < 15 || bytes[tlv.end - 1] !== 90) {
      fail('无效的 CRL GeneralizedTime / Invalid CRL GeneralizedTime')
    }
    const year = parseDigits(bytes, p, 4)
    const month = parseDigits(bytes, p + 4, 2)
    const day = parseDigits(bytes, p + 6, 2)
    const hour = parseDigits(bytes, p + 8, 2)
    const minute = parseDigits(bytes, p + 10, 2)
    const second = parseDigits(bytes, p + 12, 2)
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      fail('无效的 CRL GeneralizedTime / Invalid CRL GeneralizedTime')
    }
    const ms = Date.UTC(year, month - 1, day, hour, minute, second)
    if (!Number.isFinite(ms)) fail('无效的 CRL 时间 / Invalid CRL time')
    return ms
  }
  return fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function formatEpochIso(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}.000Z`
}

function serialHexFromDerInteger(bytes: Uint8Array, valueStart: number, end: number): string {
  const rawLen = end - valueStart
  if (rawLen === 0 || (bytes[valueStart] & 0x80) !== 0) {
    fail('证书序号必须为非负整数 / Certificate serial must be non-negative')
  }
  if (rawLen > 1 && bytes[valueStart] === 0 && (bytes[valueStart + 1] & 0x80) === 0) {
    fail('证书序号 DER 整数包含冗余前导零 / Non-minimal DER serial integer')
  }
  let start = valueStart
  while (start < end - 1 && bytes[start] === 0) start++
  let out = ''
  for (let i = start; i < end; i++) {
    out += HEX_BYTE[bytes[i]]
  }
  return out
}

interface ParsedFastCrl {
  version: number
  tbsView: Uint8Array
  signature: p.AlgorithmIdentifier
  signatureAlgorithm: p.AlgorithmIdentifier
  signatureValue: a.BitString
  issuer: p.RelativeDistinguishedNames
  thisUpdate: Date
  nextUpdate?: Date
  crlExtensions: p.Extension[]
  revokedSlice?: { valueStart: number; end: number; source: Uint8Array }
}

function parseFastCrl(crlInput: string | Uint8Array): ParsedFastCrl {
  const bytes = crlInput instanceof Uint8Array ? crlInput : decodeMaterial(crlInput)
  if (!bytes.length || bytes.length > MAX_CRL_BYTES) {
    fail(`CRL 为空或超过 ${MAX_CRL_BYTES} 字节 / Empty CRL or larger than ${MAX_CRL_BYTES} bytes`)
  }
  const outer = readDerTlv(bytes, 0, bytes.length)
  if (outer.tagByte !== 0x30 || outer.end !== bytes.length) {
    fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  }

  // Outer CertificateList: tbsCertList, signatureAlgorithm, signatureValue
  const tbsTlv = readDerTlv(bytes, outer.valueStart, outer.end)
  if (tbsTlv.tagByte !== 0x30) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  const sigAlgTlv = readDerTlv(bytes, tbsTlv.end, outer.end)
  if (sigAlgTlv.tagByte !== 0x30) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  const sigValTlv = readDerTlv(bytes, sigAlgTlv.end, outer.end)
  if (sigValTlv.tagByte !== 0x03 || sigValTlv.end !== outer.end) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')

  const tbsView = bytes.subarray(tbsTlv.start, tbsTlv.end)
  const signatureAlgorithm = new p.AlgorithmIdentifier({ schema: schema(bytes.subarray(sigAlgTlv.start, sigAlgTlv.end)) })
  const sigValSchema = schema(bytes.subarray(sigValTlv.start, sigValTlv.end))
  if (!(sigValSchema instanceof a.BitString)) fail('无效的签名 BIT STRING / Invalid signature BIT STRING')

  // Walk TBSCertList header fields without parsing revokedCertificates into ASN.1 objects
  let cursor = tbsTlv.valueStart
  const tbsEnd = tbsTlv.end
  if (cursor >= tbsEnd) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')

  let version = 0
  let current = readDerTlv(bytes, cursor, tbsEnd)
  if (current.tagByte === 0x02) {
    const vLen = current.end - current.valueStart
    if (vLen === 0 || vLen > 4 || (bytes[current.valueStart] & 0x80) !== 0 || (vLen > 1 && bytes[current.valueStart] === 0)) {
      fail('不支持的 CRL 版本 / Unsupported CRL version')
    }
    version = 0
    for (let i = current.valueStart; i < current.end; i++) version = version * 256 + bytes[i]
    cursor = current.end
    current = readDerTlv(bytes, cursor, tbsEnd)
  }

  if (current.tagByte !== 0x30) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  const innerSig = new p.AlgorithmIdentifier({ schema: schema(bytes.subarray(current.start, current.end)) })
  cursor = current.end

  const issuerTlv = readDerTlv(bytes, cursor, tbsEnd)
  if (issuerTlv.tagByte !== 0x30) fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
  const issuer = new p.RelativeDistinguishedNames({ schema: schema(bytes.subarray(issuerTlv.start, issuerTlv.end)) })
  cursor = issuerTlv.end

  const thisUpdateTlv = readDerTlv(bytes, cursor, tbsEnd)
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
      const extSeq = new p.Extensions({ schema: schema(bytes.subarray(next.valueStart, next.end)) })
      crlExtensions = extSeq.extensions
      cursor = next.end
    }
    if (cursor !== tbsEnd) {
      fail('需要 X.509 CRL 文件 / Expected an X.509 CRL')
    }
  }

  return {
    version,
    tbsView,
    signature: innerSig,
    signatureAlgorithm,
    signatureValue: sigValSchema as a.BitString,
    issuer,
    thisUpdate,
    nextUpdate,
    crlExtensions,
    revokedSlice,
  }
}

interface ScannedRevokedData {
  revokedCount: number
  entries?: { serial: string; revokedAt: string }[]
  matchedTarget?: { revocationTime: string; reason?: number }
}

// Fast 3-byte OID matching inside DER OID value:
// 2.5.29.21 (reasonCode)        = 55 1d 15
// 2.5.29.24 (invalidityDate)    = 55 1d 18
// 2.5.29.29 (certificateIssuer) = 55 1d 1d
function isOid2529(bytes: Uint8Array, start: number, end: number, lastByte: number): boolean {
  return end - start === 3 && bytes[start] === 0x55 && bytes[start + 1] === 0x1d && bytes[start + 2] === lastByte
}

function scanRevokedEntries(
  crl: ParsedFastCrl,
  options: {
    countOnly?: boolean
    validatePolicy?: boolean
    collectUiEntries?: boolean
    targetSerialHex?: string
  },
): ScannedRevokedData {
  const slice = crl.revokedSlice
  if (!slice || slice.valueStart === slice.end) {
    return { revokedCount: 0, entries: options.collectUiEntries ? [] : undefined }
  }
  const bytes = slice.source
  let cursor = slice.valueStart
  const end = slice.end
  let revokedCount = 0
  const entries: { serial: string; revokedAt: string }[] | undefined = options.collectUiEntries ? [] : undefined
  const seenSerials = options.validatePolicy ? new Set<string>() : undefined
  let matchedTarget: { revocationTime: string; reason?: number } | undefined

  while (cursor < end) {
    const entryTlv = readDerTlv(bytes, cursor, end)
    if (entryTlv.tagByte !== 0x30) fail('无效的 CRL 吊销条目 / Invalid CRL revoked entry')
    cursor = entryTlv.end
    revokedCount++

    let inner = entryTlv.valueStart
    const serialTlv = readDerTlv(bytes, inner, entryTlv.end)
    if (serialTlv.tagByte !== 0x02) fail('无效的 CRL 吊销序号 / Invalid CRL entry serial')
    inner = serialTlv.end

    const timeTlv = readDerTlv(bytes, inner, entryTlv.end)
    const revokedMs = parseDerTimeMs(bytes, timeTlv)
    inner = timeTlv.end

    if (options.countOnly) {
      // Still verify entry structure boundary without string/Set allocations
      const rawLen = serialTlv.end - serialTlv.valueStart
      if (rawLen === 0 || (bytes[serialTlv.valueStart] & 0x80) !== 0) {
        fail('证书序号必须为非负整数 / Certificate serial must be non-negative')
      }
      if (inner < entryTlv.end) {
        const extTlv = readDerTlv(bytes, inner, entryTlv.end)
        if (extTlv.tagByte !== 0x30 || extTlv.end !== entryTlv.end) {
          fail('无效的 CRL 条目扩展 / Invalid CRL entry extensions')
        }
      }
      continue
    }

    const serialHex = serialHexFromDerInteger(bytes, serialTlv.valueStart, serialTlv.end)
    if (seenSerials) {
      if (seenSerials.has(serialHex)) fail('CRL 含重复序号 / Duplicate CRL serial numbers')
      seenSerials.add(serialHex)
    }

    const isTarget = options.targetSerialHex !== undefined && serialHex === options.targetSerialHex
    let targetReason: number | undefined

    if (inner < entryTlv.end) {
      const extsTlv = readDerTlv(bytes, inner, entryTlv.end)
      if (extsTlv.tagByte !== 0x30 || extsTlv.end !== entryTlv.end) {
        fail('无效的 CRL 条目扩展 / Invalid CRL entry extensions')
      }
      if (options.validatePolicy || isTarget) {
        let extCursor = extsTlv.valueStart
        let firstOidKey = ''
        let seenExtOids: Set<string> | undefined
        while (extCursor < extsTlv.end) {
          const extItem = readDerTlv(bytes, extCursor, extsTlv.end)
          if (extItem.tagByte !== 0x30) fail('无效的 CRL 条目扩展 / Invalid CRL entry extension')
          extCursor = extItem.end

          const oidTlv = readDerTlv(bytes, extItem.valueStart, extItem.end)
          if (oidTlv.tagByte !== 0x06 || oidTlv.end === oidTlv.valueStart) {
            fail('无效的扩展 OID / Invalid extension OID')
          }

          if (options.validatePolicy) {
            // Check duplicate OIDs within entry
            const oidKey = bytesToHex(bytes.subarray(oidTlv.valueStart, oidTlv.end))
            if (!firstOidKey) {
              firstOidKey = oidKey
            } else {
              if (!seenExtOids) seenExtOids = new Set([firstOidKey])
              if (seenExtOids.has(oidKey)) fail('包含重复扩展 / Duplicate extensions')
              seenExtOids.add(oidKey)
            }
            if (isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x1d)) {
              fail('不支持间接 CRL 条目 / Indirect CRL entries are unsupported')
            }
          }

          const nextPos = oidTlv.end
          let critical = false
          const secondTlv = readDerTlv(bytes, nextPos, extItem.end)
          let valTlv = secondTlv
          if (secondTlv.tagByte === 0x01) {
            if (secondTlv.end - secondTlv.valueStart !== 1) fail('无效的扩展 BOOLEAN / Invalid extension BOOLEAN')
            critical = bytes[secondTlv.valueStart] !== 0
            valTlv = readDerTlv(bytes, secondTlv.end, extItem.end)
          }
          if (valTlv.tagByte !== 0x04 || valTlv.end !== extItem.end) {
            fail('无效的扩展值 / Invalid extension value')
          }

          if (options.validatePolicy && critical) {
            const supportedCritical =
              isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x15) ||
              isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x18)
            if (!supportedCritical) {
              fail('存在不支持的关键扩展 / Unsupported critical extension')
            }
          }

          if (isTarget && isOid2529(bytes, oidTlv.valueStart, oidTlv.end, 0x15)) {
            const enumTlv = readDerTlv(bytes, valTlv.valueStart, valTlv.end)
            if (
              enumTlv.tagByte !== 0x0a ||
              enumTlv.end !== valTlv.end ||
              enumTlv.end - enumTlv.valueStart !== 1
            ) {
              fail('无效的 CRL 吊销原因 / Invalid CRL reason')
            }
            targetReason = bytes[enumTlv.valueStart]
          }
        }
      }
    }

    if (isTarget && !matchedTarget) {
      matchedTarget = {
        revocationTime: formatEpochIso(revokedMs),
        reason: targetReason,
      }
    }

    if (entries && entries.length < MAX_UI_CRL_ENTRIES) {
      entries.push({ serial: serialHex, revokedAt: formatEpochIso(revokedMs) })
    }
  }

  return { revokedCount, entries, matchedTarget }
}

type Dn = ReturnType<typeof inspectSubject>
function comparableDn(dn: Dn) {
  // RDNs are ordered; attributes within one RDN form an unordered SET.
  return JSON.stringify(dn.map(rdn => rdn.map(attr => JSON.stringify([attr.field, p.stringPrep(attr.value)])).sort()))
}
function checkCrlAlgorithmParams(id: p.AlgorithmIdentifier) {
  if (id.algorithmId === '1.2.840.113549.1.1.10') {
    const params = new p.RSASSAPSSParams({ schema: id.algorithmParams })
    const mgfHash = new p.AlgorithmIdentifier({ schema: params.maskGenAlgorithm.algorithmParams })
    if (!id.algorithmParams || params.maskGenAlgorithm.algorithmId !== '1.2.840.113549.1.1.8' || mgfHash.algorithmId !== params.hashAlgorithm.algorithmId || params.trailerField !== 1 || !Number.isSafeInteger(params.saltLength) || params.saltLength < 0) throw new Error('不支持该 RSA-PSS 参数组合 / Unsupported RSA-PSS parameters')
  } else if (id.algorithmParams && !(id.algorithmParams instanceof a.Null)) {
    throw new Error('不支持该签名算法参数 / Unsupported signature algorithm parameters')
  }
}

async function crlSignatureReport(crl: ParsedFastCrl, issuer: p.Certificate | undefined, userId: string) {
  const dn = inspectSubject(crl.issuer), caDn = issuer && inspectSubject(issuer.subject)
  const issuerMatches = caDn && comparableDn(dn) === comparableDn(caDn)
  const oid = crl.signatureAlgorithm.algorithmId, signature = signatureAlgorithms[oid]
  let parts: { r: string; s: string } | undefined, signatureValid: boolean | undefined, signatureError = ''
  try {
    const value = crl.signatureValue
    if (value.valueBlock.unusedBits !== 0 || value.idBlock.isConstructed) throw new Error('无效的签名 BIT STRING / Invalid signature BIT STRING')
    if (signature && signature[1] !== 'RSA') parts = dsaComponents(value.valueBlock.valueHexView, signature[1] === 'SM2')
    if (!equal(der(crl.signature), der(crl.signatureAlgorithm))) throw new Error('CRL 内外签名算法不一致 / Inner and outer CRL signature algorithms differ')
    if (!signature) throw new Error('不支持的签名算法 / Unsupported signature algorithm')
    checkCrlAlgorithmParams(crl.signatureAlgorithm)
    if (issuer) {
      if (algorithm(issuer.subjectPublicKeyInfo) !== signature[1]) throw new Error('证书公钥与签名算法不匹配 / Certificate key and signature algorithms do not match')
      signatureValid = await verifySignature(crl.tbsView, value, crl.signatureAlgorithm, issuer, userId)
      if (!signatureValid) signatureError = '证书公钥未能验证 CRL 签名 / The certificate public key could not verify the CRL signature'
    }
  } catch (reason) {
    signatureValid = issuer ? false : undefined
    signatureError = reason instanceof Error ? reason.message : String(reason)
  }
  return { version: crl.version, oid, signatureName: signature?.[0], signatureValid, signatureError, parts, dn, caDn, issuerMatches }
}
export type CrlInspection = Awaited<ReturnType<typeof crlSignatureReport>> | { formatError: string }

function validateCrlHeaderExtensions(crl: ParsedFastCrl) {
  if (![0, 1].includes(crl.version)) fail('不支持的 CRL 版本 / Unsupported CRL version')
  const items = crl.crlExtensions
  if (items.some(item => ['2.5.29.27', '2.5.29.28'].includes(item.extnID))) fail('当前仅支持完整直接 CRL，不支持增量、间接或限定范围 CRL / Only complete direct CRLs are supported')
  extensions(items, ['2.5.29.20', '2.5.29.35'])
}

function crlMetadata(crl: ParsedFastCrl, revokedCount: number, at: Date) {
  const timeValid = crl.thisUpdate <= at && (!crl.nextUpdate || crl.nextUpdate > crl.thisUpdate && crl.nextUpdate >= at)
  return { timeValid, issuer: name(crl.issuer), thisUpdate: crl.thisUpdate.toISOString(), nextUpdate: crl.nextUpdate?.toISOString(), revokedCount }
}

export async function inspectCrl(text: string | Uint8Array, issuer: p.Certificate, target?: p.Certificate, userId = '1234567812345678', at = new Date(), certificateUserId = userId) {
  const crl = parseFastCrl(text)
  validateCrlHeaderExtensions(crl)
  requireCa(issuer, 'cRLSign')
  validAt(issuer, at)
  if (target) await targetIssuer(target, issuer, certificateUserId)

  const targetSerialHex = target ? serial(target.serialNumber) : undefined
  const scanned = scanRevokedEntries(crl, {
    validatePolicy: true,
    collectUiEntries: false,
    targetSerialHex,
  })
  const metadata = crlMetadata(crl, scanned.revokedCount, at)
  const report = await crlSignatureReport(crl, issuer, userId)
  const signatureValid = !!(report.issuerMatches && report.signatureValid)
  return {
    ...metadata,
    targetSerial: targetSerialHex,
    listed: target ? !!scanned.matchedTarget : undefined,
    revocationTime: scanned.matchedTarget?.revocationTime,
    reason: scanned.matchedTarget?.reason,
    scope: SCOPE,
    warning: '未列入所导入 CRL 不代表实时未吊销；本工具不获取更新 / Absence from this imported CRL does not establish current good status; updates are not fetched',
    signatureValid,
    valid: signatureValid && metadata.timeValid,
  }
}

async function runCrlInspection(input: RevocationInput): Promise<RevocationResult> {
  let crl: ParsedFastCrl
  try {
    crl = parseFastCrl(input.crlBytes ?? input.crl)
  } catch (reason) {
    return { artifacts: [], details: {}, valid: false, crlInspection: { formatError: (reason as Error).message } }
  }

  const at = new Date()
  let issuer: p.Certificate | undefined
  let certError = ''
  try {
    if (input.issuer?.trim()) issuer = certificate(input.issuer)
  } catch (reason) {
    certError = (reason as Error).message
  }

  let target: p.Certificate | undefined
  let targetParseError = ''
  if (input.mode !== 'crl-verify' && input.target?.trim()) {
    try {
      target = certificate(input.target)
    } catch (reason) {
      targetParseError = (reason as Error).message
    }
  }

  const isSignatureOnly = input.mode === 'crl-verify'
  const shouldValidateEntries = !isSignatureOnly && !!issuer

  let scanned: ScannedRevokedData
  let scanPolicyError = ''
  try {
    scanned = scanRevokedEntries(crl, {
      countOnly: isSignatureOnly,
      validatePolicy: shouldValidateEntries,
      collectUiEntries: !isSignatureOnly,
      targetSerialHex: target ? serial(target.serialNumber) : undefined,
    })
  } catch (reason) {
    scanPolicyError = (reason as Error).message
    // Still count entries without policy error if needed
    try {
      scanned = scanRevokedEntries(crl, { countOnly: true })
    } catch {
      return { artifacts: [], details: {}, valid: false, crlInspection: { formatError: scanPolicyError } }
    }
  }

  const metadata = crlMetadata(crl, scanned.revokedCount, at)
  const result: RevocationResult = { artifacts: [], details: { ...metadata } }
  if (!isSignatureOnly && scanned.entries) {
    result.crlEntries = scanned.entries
  }
  if (certError) {
    result.details.certificateError = certError
    result.valid = false
  }

  const inspection = await crlSignatureReport(crl, issuer, input.userId)
  result.crlInspection = inspection

  if (issuer) {
    result.valid = !!(inspection.signatureValid && inspection.issuerMatches && [0, 1].includes(crl.version))
    try {
      if (isSignatureOnly) {
        requireCa(issuer, 'cRLSign')
      } else {
        result.valid = result.valid && metadata.timeValid
        if (targetParseError) fail(targetParseError)
        validateCrlHeaderExtensions(crl)
        requireCa(issuer, 'cRLSign')
        validAt(issuer, at)
        if (target) await targetIssuer(target, issuer, input.certificateUserId ?? input.userId)
        if (scanPolicyError) fail(scanPolicyError)
        const targetSerialHex = target ? serial(target.serialNumber) : undefined
        Object.assign(result.details, {
          targetSerial: targetSerialHex,
          listed: target ? !!scanned.matchedTarget : undefined,
          revocationTime: scanned.matchedTarget?.revocationTime,
          reason: scanned.matchedTarget?.reason,
          scope: SCOPE,
          warning: '未列入所导入 CRL 不代表实时未吊销；本工具不获取更新 / Absence from this imported CRL does not establish current good status; updates are not fetched',
        })
      }
    } catch (reason) {
      result.valid = false
      result.details.policyError = (reason as Error).message
    }
  } else if (!isSignatureOnly && input.target?.trim()) {
    // Target certificate lookup without Issuer CA certificate: report serial match while noting unverified signature
    if (targetParseError) {
      result.valid = false
      result.details.policyError = targetParseError
    } else if (target) {
      const targetSerialHex = serial(target.serialNumber)
      Object.assign(result.details, {
        targetSerial: targetSerialHex,
        listed: !!scanned.matchedTarget,
        revocationTime: scanned.matchedTarget?.revocationTime,
        reason: scanned.matchedTarget?.reason,
        scope: SCOPE,
        warning: '未提供签发者 CA 证书，CRL 签名及目标证书签发关系尚未验证，仅按证书序列号在此 CRL 中检索 / Issuer CA certificate not provided; CRL signature and issuer binding were not verified (serial lookup only)',
      })
    }
  }

  return result
}

export async function runRevocation(input: RevocationInput): Promise<RevocationResult> {
  const isCrl = input.mode === 'crl-inspect' || input.mode === 'crl-verify'
  if (!globalThis.crypto?.subtle && !(isCrl && !input.issuer?.trim())) fail('需要 HTTPS 或 localhost / HTTPS or localhost required')
  if ([input.userId, input.certificateUserId ?? input.userId].some(id => new TextEncoder().encode(id).length > 8191)) fail('SM2 userId 超过 8191 字节 / SM2 userId exceeds 8191 bytes')
  if (input.mode === 'request-inspect') return { details: inspectOcspRequest(input.request), artifacts: [] }
  if (isCrl) return runCrlInspection(input)
  const issuer = certificate(input.issuer)
  if (input.mode === 'request-create') {
    const bytes = await createOcspRequest(certificate(input.target), issuer, { ...input, userId: input.certificateUserId ?? input.userId })
    return { details: inspectOcspRequest(bytesToHex(bytes)), artifacts: [{ label: 'OCSP 请求 / OCSP request', kind: 'ocsp-request', hex: bytesToHex(bytes), filename: 'request.ocsp' }] }
  }
  if (input.mode === 'response-create') {
    const responder = input.responder?.trim() ? certificate(input.responder) : issuer
    const bytes = await createOcspResponse(input.request, issuer, responder, await loadIdentity(input.privateKey, input.password), { status: input.status, thisUpdate: date(input.thisUpdate), nextUpdate: input.nextUpdate ? date(input.nextUpdate) : undefined, revocationTime: input.status === 'revoked' ? date(input.revocationTime) : undefined, reason: input.reason < 0 ? undefined : input.reason, userId: input.userId, certificateUserId: input.certificateUserId })
    const details = await verifyOcspResponse(bytesToHex(bytes), input.request, issuer, { responder, userId: input.userId, certificateUserId: input.certificateUserId })
    return { valid: details.valid, details, artifacts: [{ label: '离线测试 OCSP 响应 / Offline test OCSP response', kind: 'ocsp-response', hex: bytesToHex(bytes), filename: 'test-response.ocsp' }] }
  }
  if (input.mode === 'response-verify') {
    const details = await verifyOcspResponse(input.response, input.request, issuer, { responder: input.responder?.trim() ? certificate(input.responder) : undefined, target: input.target?.trim() ? certificate(input.target) : undefined, userId: input.userId, certificateUserId: input.certificateUserId })
    return { valid: details.valid, details, artifacts: [] }
  }
  return fail('不支持的操作 / Unsupported operation')
}
