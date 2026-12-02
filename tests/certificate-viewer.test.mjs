import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'

const require = createRequire(import.meta.url)
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild')
const root = fileURLToPath(new URL('..', import.meta.url))
const tempRoot = resolve(root, 'tmp')
await mkdir(tempRoot, { recursive: true })
const temp = await mkdtemp(join(tempRoot, 'cert-viewer-'))
after(async () => {
  assert.ok(resolve(temp).startsWith(tempRoot + sep))
  await rm(temp, { recursive: true, force: true })
})
await build({
  stdin: { contents: "export * from './src/utils/certificateViewer.ts'", resolveDir: root },
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'cjs',
  outfile: join(temp, 'cert-viewer.cjs'),
})
const { parseCertificate, parseCertificateFromFile } = require(join(temp, 'cert-viewer.cjs'))

function toBuf(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

function buildExtension(oid, valueBytes, critical = false) {
  return new pkijs.Extension({
    extnID: oid,
    critical,
    extnValue: toBuf(valueBytes),
  })
}

function buildRichTestCertificate({ sm2 = false } = {}) {
  const utf8 = (text) => new asn1js.Utf8String({ value: text })
  const ia5 = (text) => new asn1js.IA5String({ value: text })
  const rdn = (oid, val) =>
    new asn1js.Set({
      value: [new pkijs.AttributeTypeAndValue({ type: oid, value: val }).toSchema()],
    })

  const subjectSeq = new asn1js.Sequence({
    value: [
      rdn('2.5.4.6', new asn1js.PrintableString({ value: 'CN' })),
      rdn('2.5.4.10', utf8('测试科技有限公司')),
      rdn('2.5.4.3', utf8('viewer.example.test')),
      rdn('1.2.156.10197.6.1.4.2.1', utf8('TAX-REG-8888')),
      rdn('1.3.6.1.4.1.99999.1', utf8('自定义DN属性')),
    ],
  })

  const issuerSeq = new asn1js.Sequence({
    value: [
      rdn('2.5.4.6', new asn1js.PrintableString({ value: 'CN' })),
      rdn('2.5.4.10', utf8('测试根证书机构')),
      rdn('2.5.4.3', utf8('Test Root CA')),
    ],
  })

  const subjectDn = new pkijs.RelativeDistinguishedNames({
    schema: asn1js.fromBER(subjectSeq.toBER(false)).result,
  })
  const issuerDn = new pkijs.RelativeDistinguishedNames({
    schema: asn1js.fromBER(issuerSeq.toBER(false)).result,
  })

  // SPKI: either SM2 (id-ecPublicKey + sm2p256v1) or RSA (2048-like dummy modulus)
  let spki
  let sigAlgOid
  if (sm2) {
    const sm2Pub = new Uint8Array(65)
    sm2Pub[0] = 0x04
    sm2Pub.fill(0x2a, 1)
    spki = new pkijs.PublicKeyInfo({
      algorithm: new pkijs.AlgorithmIdentifier({
        algorithmId: '1.2.840.10045.2.1',
        algorithmParams: new asn1js.ObjectIdentifier({ value: '1.2.156.10197.1.301' }),
      }),
      subjectPublicKey: new asn1js.BitString({ valueHex: toBuf(sm2Pub) }),
    })
    sigAlgOid = '1.2.156.10197.1.501'
  } else {
    const modulus = new Uint8Array(257)
    modulus[0] = 0x00
    modulus[1] = 0xc1
    modulus.fill(0xab, 2)
    const rsaPubDer = new Uint8Array(
      new asn1js.Sequence({
        value: [
          new asn1js.Integer({ valueHex: toBuf(modulus) }),
          new asn1js.Integer({ value: 65537 }),
        ],
      }).toBER(false)
    )
    spki = new pkijs.PublicKeyInfo({
      algorithm: new pkijs.AlgorithmIdentifier({
        algorithmId: '1.2.840.113549.1.1.1',
        algorithmParams: new asn1js.Null(),
      }),
      subjectPublicKey: new asn1js.BitString({ valueHex: toBuf(rsaPubDer) }),
    })
    sigAlgOid = '1.2.840.113549.1.1.11'
  }

  // Extensions
  const bcBytes = new Uint8Array(
    new pkijs.BasicConstraints({ cA: true, pathLenConstraint: 1 }).toSchema().toBER(false)
  )
  // KeyUsage: digitalSignature (bit 0 = 0x80), keyCertSign (bit 5 = 0x04), cRLSign (bit 6 = 0x02) -> 0x86, unusedBits=1
  const kuBytes = new Uint8Array(
    new asn1js.BitString({ unusedBits: 1, valueHex: toBuf(Uint8Array.of(0x86)) }).toBER(false)
  )
  const ekuBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.ObjectIdentifier({ value: '1.3.6.1.5.5.7.3.1' }),
        new asn1js.ObjectIdentifier({ value: '1.3.6.1.5.5.7.3.9' }),
        new asn1js.ObjectIdentifier({ value: '1.3.6.1.4.1.99999.9.1' }),
      ],
    }).toBER(false)
  )
  const skiBytes = new Uint8Array(
    new asn1js.OctetString({ valueHex: toBuf(Uint8Array.of(0x11, 0x22, 0x33, 0x44, 0x55)) }).toBER(false)
  )
  const akiBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 0 },
          valueHex: toBuf(Uint8Array.of(0xaa, 0xbb, 0xcc, 0xdd)),
        }),
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 2 },
          valueHex: toBuf(Uint8Array.of(0x01, 0x02, 0x03)),
        }),
      ],
    }).toBER(false)
  )
  const sanBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 2 },
          valueHex: toBuf(new TextEncoder().encode('viewer.example.test')),
        }),
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 7 },
          valueHex: toBuf(Uint8Array.of(127, 0, 0, 1)),
        }),
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 6 },
          valueHex: toBuf(new TextEncoder().encode('https://viewer.example.test/info')),
        }),
        new asn1js.Primitive({
          idBlock: { tagClass: 3, tagNumber: 1 },
          valueHex: toBuf(new TextEncoder().encode('admin@example.test')),
        }),
        new asn1js.Constructed({
          idBlock: { tagClass: 3, tagNumber: 0 },
          value: [
            new asn1js.ObjectIdentifier({ value: '1.3.6.1.4.1.311.20.2.3' }),
            new asn1js.Constructed({
              idBlock: { tagClass: 3, tagNumber: 0 },
              value: [utf8('user@corp.local')],
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  const cdpBytes = new Uint8Array(
    new asn1js.Sequence({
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
                      valueHex: toBuf(new TextEncoder().encode('http://crl.example.test/root.crl')),
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  const aiaBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: '1.3.6.1.5.5.7.48.1' }),
            new asn1js.Primitive({
              idBlock: { tagClass: 3, tagNumber: 6 },
              valueHex: toBuf(new TextEncoder().encode('http://ocsp.example.test')),
            }),
          ],
        }),
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: '1.3.6.1.5.5.7.48.2' }),
            new asn1js.Primitive({
              idBlock: { tagClass: 3, tagNumber: 6 },
              valueHex: toBuf(new TextEncoder().encode('http://ca.example.test/root.cer')),
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  const policiesBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: '2.23.140.1.2.1' }),
            new asn1js.Sequence({
              value: [
                new asn1js.Sequence({
                  value: [
                    new asn1js.ObjectIdentifier({ value: '1.3.6.1.5.5.7.2.1' }),
                    ia5('https://cps.example.test/policy'),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  // Custom OID 1: UTF8String
  const customTaxBytes = new Uint8Array(utf8('91110000100001234X').toBER(false))
  // Custom OID 2: deeply nested SEQUENCE (previously became "[0] 类型 16"!)
  const customNestedBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: '1.3.6.1.4.1.99999.10.99' }),
            new asn1js.Sequence({
              value: [utf8('嵌套详情测试'), new asn1js.Integer({ value: 42 })],
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  // Custom OID 3: double-wrapped OCTET STRING -> UTF8String
  const customDoubleWrappedBytes = new Uint8Array(
    new asn1js.OctetString({
      valueHex: toBuf(new Uint8Array(utf8('双层封装内容').toBER(false))),
    }).toBER(false)
  )
  // Custom OID 4: raw non-ASN.1 text inside extension OCTET STRING
  const customRawTextBytes = new TextEncoder().encode('RAW-CUSTOM-VALUE-2026')
  // Custom OID 5: raw non-ASN.1 binary bytes
  const customRawBinaryBytes = Uint8Array.of(0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04)

  const cert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x01, 0xab, 0xcd, 0xef)) }),
    signature: new pkijs.AlgorithmIdentifier({ algorithmId: sigAlgOid }),
    issuer: issuerDn,
    notBefore: new pkijs.Time({ type: 0, value: new Date(Date.now() - 86400000) }),
    notAfter: new pkijs.Time({ type: 0, value: new Date(Date.now() + 86400000 * 180) }),
    subject: subjectDn,
    subjectPublicKeyInfo: spki,
    extensions: [
      buildExtension('2.5.29.19', bcBytes, true),
      buildExtension('2.5.29.15', kuBytes, true),
      buildExtension('2.5.29.37', ekuBytes, false),
      buildExtension('2.5.29.14', skiBytes, false),
      buildExtension('2.5.29.35', akiBytes, false),
      buildExtension('2.5.29.17', sanBytes, false),
      buildExtension('2.5.29.31', cdpBytes, false),
      buildExtension('1.3.6.1.5.5.7.1.1', aiaBytes, false),
      buildExtension('2.5.29.32', policiesBytes, false),
      buildExtension('1.2.156.10197.6.1.4.2.2', customTaxBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.1', customNestedBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.2', customDoubleWrappedBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.3', customRawTextBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.4', customRawBinaryBytes, false),
    ],
    signatureAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: sigAlgOid }),
    signatureValue: new asn1js.BitString({ valueHex: toBuf(Uint8Array.of(0x12, 0x34, 0x56, 0x78)) }),
  })

  const derBytes = new Uint8Array(cert.toSchema(true).toBER(false))
  const pem = `-----BEGIN CERTIFICATE-----\n${Buffer.from(derBytes).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`
  return { derBytes, pem, hex: Buffer.from(derBytes).toString('hex').toUpperCase() }
}

test('parses RSA certificate with all standard and custom OID extensions without empty or opaque values', () => {
  const { pem } = buildRichTestCertificate({ sm2: false })
  const info = parseCertificate(pem, 'tax')

  assert.equal(info.version, 'V3')
  assert.equal(info.serialNumber, '01ABCDEF')
  assert.equal(info.publicKey.algorithm, 'RSA')
  assert.equal(info.publicKey.size, '2048 位')
  assert.equal(info.publicKey.exponent, '65537')

  // Unknown DN OID is preserved (not dropped)
  assert.equal(info.subject['1.3.6.1.4.1.99999.1'], '自定义DN属性')
  assert.equal(info.subject['税务登记号'], 'TAX-REG-8888')
  assert.ok(info.subjectEntries.some((e) => e.oid === '1.3.6.1.4.1.99999.1' && e.value === '自定义DN属性'))

  const byOid = (oid) => info.extensions.find((e) => e.oid === oid && e.source === 'extension')

  // BasicConstraints & KeyUsage (critical!)
  const bc = byOid('2.5.29.19')
  assert.equal(bc?.critical, true)
  assert.match(bc?.value || '', /CA: 是/)
  assert.match(bc?.value || '', /路径长度限制: 1/)

  const ku = byOid('2.5.29.15')
  assert.equal(ku?.critical, true)
  assert.match(ku?.value || '', /数字签名/)
  assert.match(ku?.value || '', /证书签名/)
  assert.match(ku?.value || '', /CRL 签名/)

  // EKU includes standard + OCSP + custom OID
  const eku = byOid('2.5.29.37')
  assert.match(eku?.value || '', /服务器身份验证/)
  assert.match(eku?.value || '', /OCSP 签名/)
  assert.match(eku?.value || '', /1\.3\.6\.1\.4\.1\.99999\.9\.1/)

  // SKI & AKI
  assert.equal(byOid('2.5.29.14')?.value, '11:22:33:44:55')
  const aki = byOid('2.5.29.35')
  assert.match(aki?.value || '', /AA:BB:CC:DD/)
  assert.match(aki?.value || '', /01:02:03/)

  // SAN (DNS, IP, URI, Email, OtherName UPN)
  const san = byOid('2.5.29.17')
  assert.match(san?.value || '', /DNS: viewer\.example\.test/)
  assert.match(san?.value || '', /IP: 127\.0\.0\.1/)
  assert.match(san?.value || '', /URI: https:\/\/viewer\.example\.test\/info/)
  assert.match(san?.value || '', /Email: admin@example\.test/)
  assert.match(san?.value || '', /user@corp\.local/)

  // CRL Distribution Points (previously opaque "[0] 类型 16" or binary JSON)
  const cdp = byOid('2.5.29.31')
  assert.match(cdp?.value || '', /http:\/\/crl\.example\.test\/root\.crl/)
  assert.ok(!cdp?.value.includes('类型 16'))

  // AIA
  const aia = byOid('1.3.6.1.5.5.7.1.1')
  assert.match(aia?.value || '', /http:\/\/ocsp\.example\.test/)
  assert.match(aia?.value || '', /http:\/\/ca\.example\.test\/root\.cer/)

  // Certificate Policies
  const policies = byOid('2.5.29.32')
  assert.match(policies?.value || '', /2\.23\.140\.1\.2\.1/)
  assert.match(policies?.value || '', /https:\/\/cps\.example\.test\/policy/)

  // Custom industry OID
  const taxExt = byOid('1.2.156.10197.6.1.4.2.2')
  assert.equal(taxExt?.name, '纳税人识别号')
  assert.equal(taxExt?.value, '91110000100001234X')
  assert.ok(taxExt?.asn1Tree?.includes('91110000100001234X'))

  // Custom deeply nested SEQUENCE OID (recursively decoded!)
  const nestedExt = byOid('1.3.6.1.4.1.99999.10.1')
  assert.match(nestedExt?.value || '', /1\.3\.6\.1\.4\.1\.99999\.10\.99/)
  assert.match(nestedExt?.value || '', /嵌套详情测试/)
  assert.match(nestedExt?.value || '', /42/)
  assert.ok(!nestedExt?.value.includes('类型 16'))

  // Custom double-wrapped OCTET STRING OID
  const doubleExt = byOid('1.3.6.1.4.1.99999.10.2')
  assert.equal(doubleExt?.value, '双层封装内容')

  // Custom raw UTF-8 text OID
  const rawTextExt = byOid('1.3.6.1.4.1.99999.10.3')
  assert.equal(rawTextExt?.value, 'RAW-CUSTOM-VALUE-2026')
  assert.ok(rawTextExt?.hexDump?.includes('RAW-CUSTOM-VALUE'))

  // Custom raw binary OID
  const rawBinExt = byOid('1.3.6.1.4.1.99999.10.4')
  assert.match(rawBinExt?.value || '', /DE AD BE EF 01 02 03 04/)
  assert.equal(rawBinExt?.byteLength, 8)
})

test('parses SM2 certificate with critical extensions, HEX input, and DER File upload', async () => {
  const { derBytes, hex } = buildRichTestCertificate({ sm2: true })

  // HEX input starting with 30... should not be misclassified as Base64
  const fromHex = parseCertificate(hex, 'standard')
  assert.equal(fromHex.publicKey.algorithm, 'SM2 (国密)')
  assert.equal(fromHex.publicKey.size, '256 位')
  assert.equal(fromHex.signatureAlgorithm, 'SM3withSM2 (国密)')

  const ku = fromHex.extensions.find((e) => e.oid === '2.5.29.15')
  assert.equal(ku?.critical, true)
  assert.match(ku?.value || '', /数字签名/)
  assert.match(ku?.value || '', /证书签名/)

  // Binary DER File
  const fakeFile = new File([derBytes], 'sm2-test.cer', { type: 'application/pkix-cert' })
  const fromFile = await parseCertificateFromFile(fakeFile, 'standard')
  assert.equal(fromFile.serialNumber, '01ABCDEF')
  assert.equal(fromFile.extensions.length, fromHex.extensions.length)
})
