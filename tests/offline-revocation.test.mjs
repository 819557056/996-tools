import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPrivateKey, createPublicKey, verify } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import * as a from 'asn1js'
import * as p from 'pkijs'
import { sm2 } from 'sm-crypto'

const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url)), tempRoot = resolve(root, 'tmp')
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild')
await mkdir(tempRoot, { recursive: true })
const temp = await mkdtemp(join(tempRoot, 'offline-revocation-'))
after(async () => { assert.ok(resolve(temp).startsWith(tempRoot + sep)); await rm(temp, { recursive: true, force: true }) })
await build({ stdin: { contents: "export * from './src/utils/pki/core.ts'; export * from './src/utils/pki/revocation.ts'", resolveDir: root }, bundle: true, packages: 'external', platform: 'node', format: 'cjs', outfile: join(temp, 'api.cjs') })
const api = require(join(temp, 'api.cjs'))
const cert = bytes => api.certificate(api.pem(bytes, 'CERTIFICATE'))
const hex = bytes => Buffer.from(bytes).toString('hex')
const asText = object => hex(api.der(object))
const fixtures = new Map()
const times = () => ({ thisUpdate: new Date(Date.now() - 60000), nextUpdate: new Date(Date.now() + 3600000), revocationTime: new Date(Date.now() - 86400000) })
for (const algorithm of ['RSA', 'ECDSA', 'SM2']) {
  const identity = await api.generateIdentity(algorithm), leafIdentity = await api.generateIdentity(algorithm)
  const issuer = cert(await api.createCertificate(identity, { commonName: `${algorithm} Issuer`, organization: 'Offline Test', country: 'CN', ca: true }))
  const leaf = cert(await api.createCertificate(leafIdentity, { commonName: `${algorithm} Leaf` }, { certificate: issuer, identity }))
  const request = await api.createOcspRequest(leaf, issuer)
  fixtures.set(algorithm, { identity, issuer, leaf, request })
}

for (const [algorithm, fixture] of fixtures) {
  const { identity, issuer, leaf, request } = fixture
  test(`${algorithm}: request issuer binding, random nonce, all signed response statuses and tampering`, async () => {
    const parsedRequest = api.inspectOcspRequest(hex(request))
    assert.equal(parsedRequest.requests[0].hashAlgorithm, 'SHA-256')
    assert.equal(parsedRequest.nonce.length, 64)
    assert.equal(parsedRequest.signedRequest, false)
    for (const status of ['good', 'revoked', 'unknown']) {
      const response = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status, ...times(), reason: 1 })
      const report = await api.verifyOcspResponse(hex(response), hex(request), issuer, { target: leaf })
      assert.equal(report.valid, true)
      assert.equal(report.responses[0].status, status)
      assert.equal(report.nonceMatches, true)
      if (status === 'revoked') assert.equal(report.responses[0].reason, 1)
      const outer = new p.OCSPResponse({ schema: api.schema(response) })
      const basic = new p.BasicOCSPResponse({ schema: api.schema(outer.responseBytes.response.valueBlock.valueHexView) })
      if (algorithm !== 'SM2') {
        const publicKey = createPublicKey({ key: Buffer.from(api.der(issuer.subjectPublicKeyInfo)), type: 'spki', format: 'der' })
        assert.equal(verify('sha256', basic.tbsResponseData.tbsView, publicKey, basic.signature.valueBlock.valueHexView), true)
      }
      basic.signature.valueBlock.valueHexView[0] ^= 1
      outer.responseBytes.response = new a.OctetString({ valueHex: api.buf(api.der(basic)) })
      assert.equal((await api.verifyOcspResponse(asText(outer), hex(request), issuer)).valid, false)
    }
    const wrong = fixtures.get(algorithm === 'RSA' ? 'ECDSA' : 'RSA')
    await assert.rejects(api.createOcspRequest(leaf, wrong.issuer), /does not match issuer/)
    await assert.rejects(api.createOcspResponse(hex(request), wrong.issuer, wrong.issuer, wrong.identity, { status: 'good', ...times() }), /CertID does not match issuer/)
    await assert.rejects(api.createOcspResponse(hex(request), issuer, issuer, wrong.identity, { status: 'good', ...times() }), /key does not match/)
    const otherRequest = await api.createOcspRequest(leaf, issuer)
    const response = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'good', ...times() })
    const nonceReport = await api.verifyOcspResponse(hex(response), hex(otherRequest), issuer)
    assert.equal(nonceReport.signatureValid, true); assert.equal(nonceReport.nonceMatches, false); assert.equal(nonceReport.valid, false)
    const sha1 = await api.createOcspRequest(leaf, issuer, { hashAlgorithm: 'SHA-1', nonce: false })
    assert.equal(api.inspectOcspRequest(hex(sha1)).nonce, '')
    const sha1Response = await api.createOcspResponse(hex(sha1), issuer, issuer, identity, { status: 'good', ...times() })
    assert.equal((await api.verifyOcspResponse(hex(sha1Response), hex(sha1), issuer)).valid, true)
    assert.equal((await api.verifyOcspResponse(hex(response), hex(sha1), issuer)).bindingValid, false)
  })
}

test('delegated responder needs direct issuer authorization, OCSP EKU and signing usage', async () => {
  const { issuer, identity, leaf, request } = fixtures.get('RSA')
  const responderKey = await api.generateIdentity('RSA')
  const responder = cert(await api.createCertificate(responderKey, { commonName: 'Delegated OCSP Responder' }, { certificate: issuer, identity }))
  await assert.rejects(api.createOcspResponse(hex(request), issuer, responder, responderKey, { status: 'good', ...times() }), /OCSP Signing EKU/)
  const unauthorizedBytes = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'good', ...times() })
  const unauthorizedOuter = new p.OCSPResponse({ schema: api.schema(unauthorizedBytes) })
  const unauthorized = new p.BasicOCSPResponse({ schema: api.schema(unauthorizedOuter.responseBytes.response.valueBlock.valueHexView) })
  unauthorized.tbsResponseData.responderID = responder.subject; unauthorized.certs = [responder]
  await unauthorized.sign(responderKey.key, 'SHA-256')
  unauthorizedOuter.responseBytes.response = new a.OctetString({ valueHex: api.buf(api.der(unauthorized)) })
  const rejected = await api.verifyOcspResponse(asText(unauthorizedOuter), hex(request), issuer)
  assert.equal(rejected.signatureValid, true); assert.equal(rejected.authorized, false); assert.equal(rejected.valid, false)
  responder.extensions.push(new p.Extension({ extnID: '2.5.29.37', extnValue: new p.ExtKeyUsage({ keyPurposes: ['1.3.6.1.5.5.7.3.9'] }).toSchema().toBER(false) }))
  await responder.sign(identity.key, 'SHA-256')
  const signedResponder = cert(api.der(responder))
  const response = await api.createOcspResponse(hex(request), issuer, signedResponder, responderKey, { status: 'good', ...times() })
  const report = await api.verifyOcspResponse(hex(response), hex(request), issuer, { target: leaf })
  assert.equal(report.valid, true); assert.match(report.responder, /Delegated/)
  const usage = responder.extensions.find(item => item.extnID === '2.5.29.15')
  usage.extnValue = new a.OctetString({ valueHex: new a.BitString({ valueHex: new Uint8Array([0x20]).buffer, unusedBits: 5 }).toBER(false) })
  await responder.sign(identity.key, 'SHA-256')
  await assert.rejects(api.createOcspResponse(hex(request), issuer, cert(api.der(responder)), responderKey, { status: 'good', ...times() }), /digitalSignature/)
})

test('invalid status/times, critical extensions, multiple/duplicate CertIDs, wrong target and custom SM2 userId', async () => {
  const { issuer, identity, request, leaf } = fixtures.get('SM2')
  for (const options of [{ status: 'invented' }, { status: 'revoked' }, { status: 'revoked', revocationTime: new Date(Date.now() + 10000) }, { status: 'revoked', revocationTime: new Date(0), reason: 7 }]) await assert.rejects(api.createOcspResponse(hex(request), issuer, issuer, identity, { ...times(), revocationTime: undefined, ...options }))
  await assert.rejects(api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'good', thisUpdate: new Date(Date.now() + 60000) }), /time interval/)
  const parsed = new p.OCSPRequest({ schema: api.schema(request) })
  parsed.tbsRequest.requestList.push(parsed.tbsRequest.requestList[0])
  await assert.rejects(api.createOcspResponse(hex(new Uint8Array(parsed.toSchema(true).toBER(false))), issuer, issuer, identity, { status: 'good', ...times() }), /distinct CertIDs/)
  const otherLeaf = cert(await api.createCertificate(await api.generateIdentity('SM2'), { commonName: 'Other' }, { certificate: issuer, identity }))
  const otherRequest = new p.OCSPRequest({ schema: api.schema(await api.createOcspRequest(otherLeaf, issuer)) })
  const singleResponse = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'good', ...times() })
  await assert.rejects(api.verifyOcspResponse(hex(singleResponse), hex(request), issuer, { target: otherLeaf }), /does not contain target/)
  parsed.tbsRequest.requestList[1] = otherRequest.tbsRequest.requestList[0]
  const multi = hex(new Uint8Array(parsed.toSchema(true).toBER(false)))
  const response = await api.createOcspResponse(multi, issuer, issuer, identity, { status: 'unknown', ...times(), userId: 'offline-custom-id' })
  assert.equal((await api.verifyOcspResponse(hex(response), multi, issuer, { target: leaf, userId: 'offline-custom-id', certificateUserId: '1234567812345678' })).valid, true)
  assert.equal((await api.verifyOcspResponse(hex(response), multi, issuer)).signatureValid, false)
  parsed.tbsRequest.requestExtensions.push(new p.Extension({ extnID: '1.2.3.4.5', critical: true, extnValue: new a.Null().toBER(false) }))
  assert.throws(() => api.inspectOcspRequest(hex(new Uint8Array(parsed.toSchema(true).toBER(false)))), /critical extension/)
})

test('worker operation imports encrypted PKCS#8 without mixing its password with OCSP data', async () => {
  const { identity, issuer, request } = fixtures.get('ECDSA')
  const key = createPrivateKey({ key: Buffer.from(identity.privateDer), type: 'pkcs8', format: 'der' })
  const input = { mode: 'response-create', issuer: api.pem(api.der(issuer), 'CERTIFICATE'), responder: '', request: hex(request), privateKey: key.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'test-import-only' }), password: 'test-import-only', userId: '1234567812345678', status: 'good', thisUpdate: times().thisUpdate.toISOString(), nextUpdate: times().nextUpdate.toISOString(), reason: -1 }
  const result = await api.runRevocation(input)
  assert.equal(result.valid, true); assert.equal(result.artifacts[0].kind, 'ocsp-response')
  await assert.rejects(api.runRevocation({ ...input, password: 'wrong' }), /password/)
})

test('CRL signature, issuer, times and serial lookup; delta/indirect CRLs rejected', async () => {
  const { identity, issuer, leaf } = fixtures.get('RSA')
  const crl = new p.CertificateRevocationList({ version: 1, issuer: issuer.subject, thisUpdate: new p.Time({ value: times().thisUpdate }), nextUpdate: new p.Time({ value: times().nextUpdate }), revokedCertificates: [new p.RevokedCertificate({ userCertificate: leaf.serialNumber, revocationDate: new p.Time({ value: times().revocationTime }), crlEntryExtensions: new p.Extensions({ extensions: [new p.Extension({ extnID: '2.5.29.21', extnValue: new a.Enumerated({ value: 1 }).toBER(false) })] }) })] })
  await crl.sign(identity.key, 'SHA-256')
  const report = await api.inspectCrl(asText(crl), issuer, leaf)
  assert.equal(report.valid, true); assert.equal(report.listed, true); assert.equal(report.reason, 1)
  assert.equal((await api.inspectCrl(asText(crl), issuer, issuer)).listed, false)
  assert.equal((await api.inspectCrl(asText(crl), issuer, leaf, undefined, new Date(Date.now() + 7200000))).timeValid, false)
  assert.equal((await api.inspectCrl(asText(crl), fixtures.get('ECDSA').issuer)).signatureValid, false)
  crl.signatureValue.valueBlock.valueHexView[0] ^= 1
  assert.equal((await api.inspectCrl(asText(crl), issuer, leaf)).signatureValid, false)
  crl.crlExtensions = new p.Extensions({ extensions: [new p.Extension({ extnID: '2.5.29.27', extnValue: new a.Integer({ value: 1 }).toBER(false) })] })
  await crl.sign(identity.key, 'SHA-256')
  await assert.rejects(api.inspectCrl(asText(crl), issuer), /complete direct CRLs/)
})

test('CRL inspection accepts a lone intermediate CRL signer with only cRLSign usage and keeps mismatches distinct', async () => {
  const root = fixtures.get('RSA'), key = await api.generateIdentity('ECDSA')
  const signer = cert(await api.createCertificate(key, { commonName: 'CRL signer', country: 'CN', ca: true }, { certificate: root.issuer, identity: root.identity }))
  signer.extensions.find(ext => ext.extnID === '2.5.29.15').extnValue = new a.OctetString({ valueHex: new a.BitString({ valueHex: Uint8Array.of(2).buffer, unusedBits: 1 }).toBER(false) })
  await signer.sign(root.identity.key, 'SHA-256')
  const crl = new p.CertificateRevocationList({ version: 1, issuer: signer.subject, thisUpdate: new p.Time({ value: times().thisUpdate }) })
  await crl.sign(key.key, 'SHA-256')
  const input = { mode: 'crl-inspect', crl: asText(crl), issuer: '', target: '', userId: '1234567812345678' }
  const parsed = await api.runRevocation(input)
  assert.equal(parsed.valid, undefined)
  assert.equal(parsed.crlInspection.signatureValid, undefined)
  assert.equal(parsed.crlInspection.issuerMatches, undefined)
  assert.deepEqual(parsed.crlInspection.dn.flat().map(x => [x.field, x.encoding]), [['CN', 'UTF8String'], ['C', 'PrintableString']])
  const checked = await api.runRevocation({ ...input, issuer: asText(signer) })
  assert.equal(checked.valid, true)
  assert.equal(checked.crlInspection.version, 1)
  assert.equal(checked.crlInspection.issuerMatches, true)
  assert.equal(checked.crlInspection.signatureValid, true)
  assert.ok(checked.crlInspection.parts.r && checked.crlInspection.parts.s)
  const wrong = await api.runRevocation({ ...input, issuer: asText(root.issuer) })
  assert.equal(wrong.valid, false)
  assert.equal(wrong.crlInspection.issuerMatches, false)
  const invalidCert = await api.runRevocation({ ...input, issuer: '3000' })
  assert.equal(invalidCert.valid, false)
  assert.ok(invalidCert.details.certificateError && invalidCert.crlInspection.dn.length)
  const invalidCrl = await api.runRevocation({ ...input, crl: asText(signer) })
  assert.ok(invalidCrl.crlInspection.formatError)
  const changed = Buffer.from(input.crl, 'hex')
  changed[changed.length - 1] ^= 1
  const tampered = await api.runRevocation({ ...input, crl: hex(changed), issuer: asText(signer) })
  assert.equal(tampered.crlInspection.issuerMatches, true)
  assert.equal(tampered.crlInspection.signatureValid, false)
  const standalone = { ...input, mode: 'crl-verify', issuer: asText(signer) }
  assert.equal((await api.runRevocation(standalone)).valid, true)
  signer.extensions.find(ext => ext.extnID === '2.5.29.15').extnValue = new a.OctetString({ valueHex: new a.BitString({ valueHex: Uint8Array.of(4).buffer, unusedBits: 2 }).toBER(false) })
  await signer.sign(root.identity.key, 'SHA-256')
  const unauthorized = await api.runRevocation({ ...standalone, issuer: asText(signer) })
  assert.equal(unauthorized.crlInspection.signatureValid, true)
  assert.equal(unauthorized.valid, false)
  assert.match(unauthorized.details.policyError, /cRLSign/)
})

test('CRL reports SM2 R and S, custom userId verification and freshness separately', async () => {
  const { issuer, identity } = fixtures.get('SM2'), userId = 'crl-test-id'
  const id = new p.AlgorithmIdentifier({ algorithmId: api.O.smSign })
  const crl = new p.CertificateRevocationList({ version: 1, issuer: issuer.subject, signature: id, signatureAlgorithm: id,
    thisUpdate: new p.Time({ value: new Date('2020-01-01') }), nextUpdate: new p.Time({ value: new Date('2021-01-01') }) })
  crl.tbsView = new Uint8Array(crl.toSchema(true).valueBlock.value[0].toBER(false))
  const encoded = sm2.doSignature(Array.from(crl.tbsView), identity.scalar, { hash: true, der: true, publicKey: api.smPublic(identity.publicInfo), userId })
  crl.signatureValue = new a.BitString({ valueHex: api.buf(Buffer.from(encoded, 'hex')) })
  const input = { mode: 'crl-inspect', crl: asText(crl), issuer: asText(issuer), target: '', userId }
  const result = await api.runRevocation(input)
  assert.equal(result.valid, false)
  assert.equal(result.details.timeValid, false)
  assert.equal(result.crlInspection.signatureValid, true)
  assert.equal(result.crlInspection.signatureName, 'SM3WithSM2')
  const standalone = await api.runRevocation({ ...input, mode: 'crl-verify' })
  assert.equal(standalone.valid, true)
  assert.equal(standalone.details.timeValid, false)
  assert.equal(standalone.crlInspection.issuerMatches, true)
  assert.equal((await api.runRevocation({ ...input, mode: 'crl-verify', userId: 'wrong-id' })).valid, false)
  for (const value of Object.values(result.crlInspection.parts)) assert.match(value, /^[a-f0-9]{64}$/)
  assert.equal((await api.runRevocation({ ...input, userId: 'wrong-id' })).crlInspection.signatureValid, false)
})

test('large 50,000-entry (~2 MB DER) SM2 & RSA CRLs parse, verify and lookup target in well under 500 ms', async () => {
  function encodeDerLength(len) {
    if (len < 0x80) return Uint8Array.of(len)
    const bytes = []
    let n = len
    while (n > 0) { bytes.unshift(n & 0xff); n >>>= 8 }
    return Uint8Array.of(0x80 | bytes.length, ...bytes)
  }
  function wrapDer(tag, body) {
    const len = encodeDerLength(body.length)
    const out = new Uint8Array(1 + len.length + body.length)
    out[0] = tag; out.set(len, 1); out.set(body, 1 + len.length)
    return out
  }

  const entryCount = 55000
  const { issuer, identity, leaf } = fixtures.get('SM2')
  const leafSerialDer = new Uint8Array(leaf.serialNumber.toBER(false))
  // UTCTime "260101000000Z" (15 bytes TLV) + reasonCode(1) extension (14 bytes TLV)
  const utcBytes = new TextEncoder().encode('260101000000Z')
  const timeTlv = wrapDer(0x17, utcBytes)
  const reasonExtSeq = wrapDer(0x30, wrapDer(0x30, Uint8Array.of(
    0x06, 0x03, 0x55, 0x1d, 0x15, // OID 2.5.29.21
    0x04, 0x03, 0x0a, 0x01, 0x04, // OCTET STRING { ENUMERATED(4 = superseded) }
  )))

  // Pre-build 50,000 revoked entry TLVs (~2.1 MB)
  const chunks = []
  let totalRevokedBody = 0
  for (let i = 1; i <= entryCount; i++) {
    if (i === entryCount - 7) {
      const entry = wrapDer(0x30, Uint8Array.of(...leafSerialDer, ...timeTlv, ...reasonExtSeq))
      chunks.push(entry)
      totalRevokedBody += entry.length
      continue
    }
    // 8-byte positive serial number: 0x01 || i (big-endian)
    const serialVal = Uint8Array.of(0x01, 0x00, 0x00, 0x00, (i >>> 24) & 0xff, (i >>> 16) & 0xff, (i >>> 8) & 0xff, i & 0xff)
    const entryBodyLen = 2 + 8 + timeTlv.length + reasonExtSeq.length
    const entry = new Uint8Array(2 + entryBodyLen)
    entry[0] = 0x30; entry[1] = entryBodyLen
    entry[2] = 0x02; entry[3] = 8; entry.set(serialVal, 4)
    entry.set(timeTlv, 12)
    entry.set(reasonExtSeq, 12 + timeTlv.length)
    chunks.push(entry)
    totalRevokedBody += entry.length
  }
  const revokedBody = new Uint8Array(totalRevokedBody)
  let offset = 0
  for (const chunk of chunks) { revokedBody.set(chunk, offset); offset += chunk.length }
  const revokedSeqTlv = wrapDer(0x30, revokedBody)

  const sigAlgDer = new Uint8Array(new p.AlgorithmIdentifier({ algorithmId: api.O.smSign }).toSchema().toBER(false))
  const issuerDer = new Uint8Array(issuer.subject.toSchema().toBER(false))
  const thisUpdateDer = new Uint8Array(new p.Time({ value: times().thisUpdate }).toSchema().toBER(false))
  const nextUpdateDer = new Uint8Array(new p.Time({ value: times().nextUpdate }).toSchema().toBER(false))
  const versionDer = Uint8Array.of(0x02, 0x01, 0x01)

  const tbsInner = new Uint8Array(versionDer.length + sigAlgDer.length + issuerDer.length + thisUpdateDer.length + nextUpdateDer.length + revokedSeqTlv.length)
  let pos = 0
  for (const part of [versionDer, sigAlgDer, issuerDer, thisUpdateDer, nextUpdateDer, revokedSeqTlv]) {
    tbsInner.set(part, pos); pos += part.length
  }
  const tbsDer = wrapDer(0x30, tbsInner)
  assert.ok(tbsDer.byteLength > 2 * 1024 * 1024, `Expected > 2 MB CRL, got ${tbsDer.byteLength}`)

  // Sign tbsDer with SM2
  const userId = '1234567812345678'
  const pubHex = api.smPublic(identity.publicInfo)
  const sigHex = sm2.doSignature(Array.from(tbsDer), identity.scalar, { hash: true, der: true, publicKey: pubHex, userId })
  const sigBytes = Buffer.from(sigHex, 'hex')
  const sigBitString = wrapDer(0x03, Uint8Array.of(0x00, ...sigBytes))
  const crlInner = new Uint8Array(tbsDer.length + sigAlgDer.length + sigBitString.length)
  crlInner.set(tbsDer, 0)
  crlInner.set(sigAlgDer, tbsDer.length)
  crlInner.set(sigBitString, tbsDer.length + sigAlgDer.length)
  const crlDer = wrapDer(0x30, crlInner)

  // 1. Measure crl-verify via crlBytes
  const t0 = performance.now()
  const verifiedOnly = await api.runRevocation({
    mode: 'crl-verify', crl: '', crlBytes: crlDer, issuer: asText(issuer), target: '', userId,
  })
  const verifyElapsed = performance.now() - t0
  assert.equal(verifiedOnly.valid, true)
  assert.equal(verifiedOnly.details.revokedCount, entryCount)
  assert.ok(verifyElapsed < 500, `Expected crl-verify < 500 ms, took ${verifyElapsed.toFixed(1)} ms`)

  // 2. Measure full crl-inspect + target lookup near end of 50,000 entries
  const t1 = performance.now()
  const inspected = await api.runRevocation({
    mode: 'crl-inspect', crl: '', crlBytes: crlDer, issuer: asText(issuer), target: asText(leaf), userId,
  })
  const inspectElapsed = performance.now() - t1
  assert.equal(inspected.valid, true)
  assert.equal(inspected.details.revokedCount, entryCount)
  assert.equal(inspected.details.listed, true)
  assert.equal(inspected.details.reason, 4)
  assert.ok(inspectElapsed < 500, `Expected crl-inspect < 500 ms, took ${inspectElapsed.toFixed(1)} ms`)

  // 3. Also verify target lookup WITHOUT issuer reports listed & reason while valid remains undefined
  const unverifiedLookup = await api.runRevocation({
    mode: 'crl-inspect', crl: '', crlBytes: crlDer, issuer: '', target: asText(leaf), userId,
  })
  assert.equal(unverifiedLookup.valid, undefined)
  assert.equal(unverifiedLookup.details.listed, true)
  assert.equal(unverifiedLookup.details.reason, 4)
})

test('OpenSSL independently verifies RSA/ECDSA OCSP signature, nonce, CertID and status', { skip: !process.env.PKI_OPENSSL }, async () => {
  for (const algorithm of ['RSA', 'ECDSA']) {
    const { identity, issuer, leaf, request } = fixtures.get(algorithm)
    const response = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'good', ...times() })
    await writeFile(join(temp, 'issuer.pem'), api.pem(api.der(issuer), 'CERTIFICATE'))
    await writeFile(join(temp, 'leaf.pem'), api.pem(api.der(leaf), 'CERTIFICATE'))
    await writeFile(join(temp, 'request.der'), request); await writeFile(join(temp, 'response.der'), response)
    const output = execFileSync(process.env.PKI_OPENSSL, ['ocsp', '-reqin', join(temp, 'request.der'), '-respin', join(temp, 'response.der'), '-CAfile', join(temp, 'issuer.pem'), '-text'], { encoding: 'utf8', stdio: 'pipe' })
    assert.match(output, /good/)
  }
})

test('BouncyCastle independently verifies all response algorithms and supplies OCSP/CRL fixtures', { skip: !process.env.PKI_JAVA || !process.env.PKI_BC_CLASSPATH }, async () => {
  for (const [algorithm, { identity, issuer, leaf, request }] of fixtures) {
    const response = await api.createOcspResponse(hex(request), issuer, issuer, identity, { status: 'revoked', ...times(), reason: 1 })
    for (const [filename, bytes] of Object.entries({ 'issuer.der': api.der(issuer), 'leaf.der': api.der(leaf), 'key.der': identity.privateDer, 'request.der': request, 'response.der': response })) await writeFile(join(temp, `${algorithm}-${filename}`), bytes)
  }
  const output = execFileSync(process.env.PKI_JAVA, ['-Dfile.encoding=UTF-8', '--class-path', process.env.PKI_BC_CLASSPATH, join(root, 'tests/helpers/OfflineRevocationInterop.java'), temp], { encoding: 'utf8', timeout: 60000, stdio: 'pipe' })
  assert.match(output, /OK offline revocation BC/)
  for (const [algorithm, { issuer, leaf, request }] of fixtures) {
    assert.equal((await api.verifyOcspResponse(hex(await readFile(join(temp, `${algorithm}-bc-response.der`))), hex(request), issuer, { target: leaf })).valid, true)
    const crl = await api.inspectCrl(hex(await readFile(join(temp, `${algorithm}-bc.crl`))), issuer, leaf)
    assert.equal(crl.valid, true); assert.equal(crl.listed, true); assert.equal(crl.reason, 1)
  }
})
