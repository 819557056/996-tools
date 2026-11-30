import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import vm from 'node:vm'

const assets = new URL('../dist/assets/', import.meta.url)
const file = (await readdir(assets, { recursive: true })).find(name => /(?:^|[/\\])asn1-decoder\.worker-[^/\\]+\.js$/.test(name))
assert.ok(file, 'Run pnpm build before testing the production worker')
const source = await readFile(new URL(file, assets), 'utf8')

function decode(input) {
  let response
  let closed = false
  const context = { TextDecoder, performance, Uint8Array, btoa,
    postMessage(value) { response = value }, close() { closed = true } }
  context.self = context
  // No DOM, Node runtime or network APIs are available to the bundled parser.
  vm.runInNewContext(source, context, { timeout: 5000 })
  context.input = { format: 'auto', definition: 'auto', ...input }
  vm.runInNewContext('self.onmessage({data: input})', context, { timeout: 5000 })
  assert.ok(closed)
  return response
}

const generic = '30 1B 02 01 2A 0C 0A 48 65 6C 6C 6F 20 41 53 4E 31 06 07 2A 86 48 CE 3D 02 01 01 01 FF'

test('generic ASN.1 stays generic and preserves exact TLV offsets', () => {
  const { result, error } = decode({ text: generic })
  assert.equal(error, undefined)
  assert.equal(result.definition, '通用 ASN.1')
  assert.equal(result.nodes.length, 5)
  assert.ok(result.nodes.every(node => !node.field))
  const textNode = result.nodes.find(node => node.type === 'UTF8String')
  assert.equal(textNode.value, 'Hello ASN1')
  assert.equal(textNode.offset, 5)
  assert.equal(textNode.lengthOffset, 6)
  assert.equal(textNode.contentOffset, 7)
  assert.equal(textNode.end, 17)
  assert.equal(result.nodes.at(-1).end, result.bytes.length)
})

test('binary DER, Base64, Base64URL, flexible HEX, and PEM with metadata produce identical objects', () => {
  const bytes = Buffer.from(generic.replaceAll(' ', ''), 'hex')
  const base64 = bytes.toString('base64')
  const base64url = bytes.toString('base64url')
  const colonHex = generic.replaceAll(' ', ':')
  const prefixedHex = generic.split(' ').map(b => `0x${b}`).join(', ')
  const pem = `-----BEGIN ASN1-----\n${base64}\n-----END ASN1-----`

  for (const input of [
    { bytes: new Uint8Array(bytes) },
    { text: base64, format: 'base64' },
    { text: base64url, format: 'auto' },
    { text: colonHex, format: 'auto' },
    { text: prefixedHex, format: 'auto' },
  ]) {
    const { result, error } = decode(input)
    assert.equal(error, undefined)
    assert.equal(Buffer.from(result.bytes).toString('hex'), bytes.toString('hex'))
    assert.equal(result.roots.length, 1)
  }

  const { result } = decode({ text: `Bag Attributes\n  subject=/CN=demo\n${pem}\n${pem}` })
  assert.equal(result.roots.length, 2)
  assert.equal(result.objects.length, 2)
  assert.equal(result.objects[0].pemType, 'ASN1')
  assert.ok(result.ignoredNote)
  assert.equal(result.nodes[5].offset, bytes.length)
})

test('GM/T and industry OIDs resolve Chinese names in worker', () => {
  // SEQUENCE { OID 1.2.156.10197.1.104 (SM4), OID 1.2.156.10197.6.1.4.2.2 (Tax ID) }
  const sm4AndTaxHex = '30 16 06 08 2A 81 1C CF 55 01 68 00 06 0A 2A 81 1C CF 55 06 01 04 02 02'
  // Build valid SM4 OID (1.2.156.10197.1.104 -> 2a 81 1c cf 55 01 68) + Tax OID (1.2.156.10197.6.1.4.2.2 -> 2a 81 1c cf 55 06 01 04 02 02)
  const validHex = '30 15 06 07 2A 81 1C CF 55 01 68 06 0A 2A 81 1C CF 55 06 01 04 02 02'
  void sm4AndTaxHex
  const { result, error } = decode({ text: validHex, industry: 'tax' })
  assert.equal(error, undefined)
  assert.match(result.nodes[1].oidName, /SM4/)
  assert.equal(result.nodes[2].oidName, '纳税人识别号')
})

test('BER indefinite lengths remain inspectable', () => {
  const { result } = decode({ text: '30 80 02 01 2A 00 00' })
  assert.equal(result.hasIndefinite, true)
  assert.equal(result.nodes[0].end, 7)
  assert.equal(result.nodes[1].value, '42')
})

test('malformed, empty and oversized inputs return actionable errors', () => {
  for (const text of [
    '',
    '30 05 02 01',
    '-----BEGIN CERTIFICATE-----\nAAAA',
    `-----BEGIN ASN1-----\nAAAA\n-----END ASN1-----\n-----BEGIN BROKEN-----\nBBBB`,
    '0'.repeat(2 * 1024 * 1024 + 1),
  ]) {
    const response = decode({ text })
    assert.equal(response.result, undefined)
    assert.ok(response.error)
  }
})

function copy(text, offset, part, encoding, pemLabel) {
  const response = decode({
    action: 'export',
    bytes: new Uint8Array(Buffer.from(text.replaceAll(' ', ''), 'hex')),
    offset,
    part,
    encoding,
    pemLabel,
  })
  assert.equal(response.error, undefined)
  return response.text
}

test('every copy format preserves exact node, tag, length and value bytes including PEM', () => {
  const expected = { node: '0c0a48656c6c6f2041534e31', tag: '0c', length: '0a', value: '48656c6c6f2041534e31' }
  for (const [part, hex] of Object.entries(expected)) {
    assert.equal(copy(generic, 5, part, 'hex').replaceAll(' ', '').toLowerCase(), hex)
    assert.equal(copy(generic, 5, part, 'hex-compact'), hex.toUpperCase())
    assert.equal(copy(generic, 5, part, 'base64'), Buffer.from(hex, 'hex').toString('base64'))
    assert.equal(copy(generic, 5, part, 'base64url'), Buffer.from(hex, 'hex').toString('base64url'))
  }
  assert.equal(copy(generic, 5, 'value', 'readable'), 'Hello ASN1')
  assert.match(copy(generic, 0, 'node', 'tree'), /UTF8String @5\+10: Hello ASN1/)
  const pem = copy(generic, 0, 'node', 'pem', 'PUBLIC KEY')
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----\n[\s\S]+\n-----END PUBLIC KEY-----$/)
})

test('copy handles BER terminators, high tag numbers, long lengths and empty values', () => {
  assert.equal(copy('30 80 02 01 2A 00 00', 0, 'node', 'hex'), '30 80 02 01 2A 00 00')
  assert.equal(copy('30 80 02 01 2A 00 00', 0, 'value', 'hex'), '02 01 2A')
  assert.equal(copy('30 80 02 01 2A 00 00', 0, 'length', 'hex'), '80')
  assert.equal(copy('9F 81 01 01 FF', 0, 'tag', 'hex'), '9F 81 01')
  assert.equal(copy('04 81 80' + 'FB'.repeat(128), 0, 'length', 'hex'), '81 80')
  assert.equal(copy('05 00', 0, 'value', 'base64'), '')
  assert.equal(copy('03 02 03 F8', 0, 'value', 'hex'), '03 F8')
  assert.equal(copy('04 02 FB FF', 0, 'value', 'base64url'), '-_8')
})

test('copy uses full content, independently of the shortened UI preview', () => {
  const text = 'x'.repeat(2000)
  const encoded = '0C8207D0' + Buffer.from(text).toString('hex')
  const { result } = decode({ text: encoded })
  assert.ok(result.nodes[0].value.length < text.length)
  assert.equal(copy(encoded, 0, 'value', 'readable'), text)
  assert.equal(Buffer.from(copy(encoded, 0, 'value', 'base64'), 'base64').toString(), text)
})
