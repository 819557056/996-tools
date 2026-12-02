import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

function toBuf(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

function buildExtension(oid, valueBytes, critical = false) {
  return new pkijs.Extension({ extnID: oid, critical, extnValue: toBuf(valueBytes) })
}

function buildTestCertPem() {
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
      rdn('2.5.4.3', utf8('viewer-e2e.example.test')),
      rdn('1.3.6.1.4.1.99999.1', utf8('自定义DN属性')),
    ],
  })
  const issuerSeq = new asn1js.Sequence({
    value: [
      rdn('2.5.4.6', new asn1js.PrintableString({ value: 'CN' })),
      rdn('2.5.4.3', utf8('Test Root CA')),
    ],
  })

  const sm2Pub = new Uint8Array(65)
  sm2Pub[0] = 0x04
  sm2Pub.fill(0x3b, 1)
  const spki = new pkijs.PublicKeyInfo({
    algorithm: new pkijs.AlgorithmIdentifier({
      algorithmId: '1.2.840.10045.2.1',
      algorithmParams: new asn1js.ObjectIdentifier({ value: '1.2.156.10197.1.301' }),
    }),
    subjectPublicKey: new asn1js.BitString({ valueHex: toBuf(sm2Pub) }),
  })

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

  const customTaxBytes = new Uint8Array(utf8('91110000100001234X').toBER(false))
  const customNestedBytes = new Uint8Array(
    new asn1js.Sequence({
      value: [
        new asn1js.Sequence({
          value: [
            new asn1js.ObjectIdentifier({ value: '1.3.6.1.4.1.99999.10.99' }),
            new asn1js.Sequence({
              value: [utf8('嵌套详情测试'), new asn1js.Integer({ value: 42 }), ia5('https://oid.example.test')],
            }),
          ],
        }),
      ],
    }).toBER(false)
  )
  const customDoubleWrappedBytes = new Uint8Array(
    new asn1js.OctetString({
      valueHex: toBuf(new Uint8Array(utf8('双层封装内容').toBER(false))),
    }).toBER(false)
  )
  const customRawBinaryBytes = Uint8Array.of(0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04)

  const cert = new pkijs.Certificate({
    version: 2,
    serialNumber: new asn1js.Integer({ valueHex: toBuf(Uint8Array.of(0x01, 0xab, 0xcd, 0xef)) }),
    signature: new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.156.10197.1.501' }),
    issuer: new pkijs.RelativeDistinguishedNames({ schema: asn1js.fromBER(issuerSeq.toBER(false)).result }),
    notBefore: new pkijs.Time({ type: 0, value: new Date(Date.now() - 86400000) }),
    notAfter: new pkijs.Time({ type: 0, value: new Date(Date.now() + 86400000 * 180) }),
    subject: new pkijs.RelativeDistinguishedNames({ schema: asn1js.fromBER(subjectSeq.toBER(false)).result }),
    subjectPublicKeyInfo: spki,
    extensions: [
      buildExtension('2.5.29.31', cdpBytes, false),
      buildExtension('1.2.156.10197.6.1.4.2.2', customTaxBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.1', customNestedBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.2', customDoubleWrappedBytes, false),
      buildExtension('1.3.6.1.4.1.99999.10.4', customRawBinaryBytes, false),
    ],
    signatureAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: '1.2.156.10197.1.501' }),
    signatureValue: new asn1js.BitString({ valueHex: toBuf(Uint8Array.of(0x12, 0x34, 0x56, 0x78)) }),
  })

  const derBytes = new Uint8Array(cert.toSchema(true).toBER(false))
  return `-----BEGIN CERTIFICATE-----\n${Buffer.from(derBytes).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----`
}

const origin = process.env.CERT_VIEWER_URL || 'http://127.0.0.1:4173'
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (err) => errors.push(err.message))

try {
  await page.goto(`${origin}/tools/certificate-viewer`, { waitUntil: 'networkidle' })
  const pem = buildTestCertPem()

  await page.locator('textarea').first().fill(pem)
  await page.getByRole('button', { name: '解析证书' }).click()

  // Verify General tab shows subject CN, SM2 badge, and custom DN OID
  await page.getByRole('heading', { name: 'viewer-e2e.example.test' }).waitFor()
  assert.ok(await page.getByText('自定义DN属性').isVisible())
  assert.ok(await page.getByText('国密 SM2').isVisible())

  // Switch to Details tab
  await page.getByRole('button', { name: /详细信息/ }).click()

  // 1. Click CRL Distribution Points (2.5.29.31) and verify URL in bottom detail pane
  await page.locator('tbody tr', { hasText: '2.5.29.31' }).click()
  await page.getByText('http://crl.example.test/root.crl').first().waitFor()

  // 2. Click custom nested OID (1.3.6.1.4.1.99999.10.1) and verify nested details + ASN.1 + Hex modes
  await page.locator('tbody tr', { hasText: '1.3.6.1.4.1.99999.10.1' }).click()
  await page.getByText('嵌套详情测试').first().waitFor()
  await page.getByText('https://oid.example.test').first().waitFor()

  await page.getByRole('button', { name: 'ASN.1 结构', exact: true }).click()
  await page.locator('pre', { hasText: 'UTF8String: "嵌套详情测试"' }).waitFor()

  await page.getByRole('button', { name: '原始十六进制', exact: true }).click()
  await page.locator('pre', { hasText: '0000' }).waitFor()

  await page.getByRole('button', { name: '解析详情', exact: true }).click()

  // 3. Click raw binary OID (1.3.6.1.4.1.99999.10.4) and verify hex shown in detail pane
  await page.locator('tbody tr', { hasText: '1.3.6.1.4.1.99999.10.4' }).click()
  await page.getByText('DE AD BE EF 01 02 03 04').first().waitFor()

  // 4. Switch industry template to Tax and verify live re-parse updates OID name to 纳税人识别号
  await page.locator('main select').selectOption('tax')
  await page.locator('tbody tr', { hasText: '纳税人识别号' }).click()
  await page.getByText('91110000100001234X').first().waitFor()

  // 5. Search filter for double-wrapped OID
  await page.getByPlaceholder('搜索字段名、OID 或扩展内容...').fill('99999.10.2')
  await page.locator('tbody tr', { hasText: '1.3.6.1.4.1.99999.10.2' }).waitFor()
  await page.getByText('双层封装内容').first().waitFor()

  assert.deepEqual(errors, [])
  console.log('certificate-viewer browser E2E passed')
} finally {
  await browser.close()
}
