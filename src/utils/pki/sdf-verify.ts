import { sm2 } from 'sm-crypto'
import { bytesToHex } from '../crypto/material-format'
import { isValidSm2PointHex, isValidSm2ScalarHex } from '../crypto/sm2-key-utils'

const SM2_BYTES = 32
const SDF_FIELD_BYTES = 64
const SM2_FIELD_PRIME = 0xfffffffeffffffffffffffffffffffffffffffff00000000ffffffffffffffffn
const lengths = {
  pucPublicKey: 4 + 2 * SDF_FIELD_BYTES,
  pucDataInput: SM2_BYTES,
  pucSignature: 2 * SDF_FIELD_BYTES,
}
type Field = keyof typeof lengths

function parseSdfLog(log: string) {
  const blocks = new Map<Field, number[]>()
  let current: { field: Field; bytes: number[] } | undefined
  for (const rawLine of log.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const header = /^(?:\([^)]*\)\s*)?(pucPublicKey|pucDataInput|pucSignature)\s*:\s*(.*)$/.exec(line)
    if (header) {
      const field = header[1] as Field
      if (blocks.has(field)) throw new Error(`${field} 重复出现，请粘贴单次验签日志 / Duplicate ${field}; paste a single verification trace`)
      const length = /^0x[\da-f]+\s*\(\s*len\s*=\s*(\d+)\s*\)\s*:\\?$/i.exec(header[2])
      if (!length || Number(length[1]) !== lengths[field]) {
        throw new Error(`${field} 的 len 应为 ${lengths[field]} 字节 / ${field} must declare len=${lengths[field]}`)
      }
      const bytes: number[] = []
      blocks.set(field, bytes)
      current = { field, bytes }
      continue
    }

    if (!current) continue
    const row = /^([\da-f]{4,8}):[ \t]*(.*)$/i.exec(line)
    if (!row) {
      current = undefined
      continue
    }
    const { field, bytes } = current
    if (parseInt(row[1], 16) !== bytes.length) {
      throw new Error(`${field} 的十六进制偏移不连续（${row[1]}） / Non-contiguous hex offset in ${field} (${row[1]})`)
    }
    // The ASCII column is separated from the byte column by padding.
    const tokens = row[2].split(/ {2,}|\t/, 1)[0].replace(/\\$/, '').trim().split(' ')
    if (tokens.length > 16 || tokens.some(token => !/^[\da-f]{2}$/i.test(token))) {
      throw new Error(`${field} 的十六进制字节格式无效（${row[1]}） / Invalid hex bytes in ${field} at offset ${row[1]}`)
    }
    if (bytes.length + tokens.length > lengths[field]) {
      throw new Error(`${field} 超出声明长度 / ${field} exceeds its declared length`)
    }
    bytes.push(...tokens.map(token => parseInt(token, 16)))
  }

  const read = (field: Field) => {
    const bytes = blocks.get(field)
    if (!bytes) throw new Error(`日志缺少 ${field} / Missing ${field} in the trace`)
    if (bytes.length !== lengths[field]) throw new Error(`${field} 字节数不足（${bytes.length}/${lengths[field]}） / Incomplete ${field} (${bytes.length}/${lengths[field]} bytes)`)
    return Uint8Array.from(bytes)
  }
  return { publicKey: read('pucPublicKey'), digest: read('pucDataInput'), signature: read('pucSignature') }
}

function readPaddedPair(bytes: Uint8Array, field: Field) {
  const first = bytes.subarray(0, SDF_FIELD_BYTES)
  const second = bytes.subarray(SDF_FIELD_BYTES)
  const padding = SDF_FIELD_BYTES - SM2_BYTES
  if ([first, second].some(part => part.subarray(0, padding).some(byte => byte !== 0))) {
    throw new Error(`${field} 的高位填充必须为零 / ${field} must be zero-padded on the left`)
  }
  return [bytesToHex(first.subarray(padding)), bytesToHex(second.subarray(padding))] as const
}

export function verifySdfLog(log: string): boolean {
  const { publicKey, digest, signature } = parseSdfLog(log)
  const bits = new DataView(publicKey.buffer, publicKey.byteOffset, 4)
  if (bits.getUint32(0, true) !== SM2_BYTES * 8 && bits.getUint32(0) !== SM2_BYTES * 8) {
    throw new Error('pucPublicKey 的位长应为 256 / pucPublicKey must declare a bit length of 256')
  }
  const [x, y] = readPaddedPair(publicKey.subarray(4), 'pucPublicKey')
  const [r, s] = readPaddedPair(signature, 'pucSignature')
  const point = `04${x}${y}`
  if ([x, y].some(coord => BigInt(`0x${coord}`) >= SM2_FIELD_PRIME) || !isValidSm2PointHex(point)) {
    throw new Error('pucPublicKey 的坐标不是有效的 SM2 曲线点 / pucPublicKey is not a valid SM2 curve point')
  }
  if (!isValidSm2ScalarHex(r) || !isValidSm2ScalarHex(s)) return false

  try {
    return sm2.doVerifySignature(Array.from(digest), r + s, point, { hash: false, der: false })
  } catch (error) {
    // sm-crypto may throw when the verification point is at infinity.
    if (error instanceof TypeError) return false
    throw error
  }
}
