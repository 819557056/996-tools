import * as asn1js from 'asn1js'
import { sm2 } from 'sm-crypto'
import { bytesToHex, decodeMaterial } from './material-format'

export const SM2_CURVE_ORDER = BigInt('0xfffffffeffffffffffffffffffffffff7203df6b21c6052b53bbf40939d54123')
const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1'
const OID_SM2_CURVE = '1.2.156.10197.1.301'

const sm2Ex = sm2 as typeof sm2 & {
  verifyPublicKey(publicKey: string): boolean
  getPublicKeyFromPrivateKey(privateKey: string): string
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function isValidSm2PointHex(hex130: string): boolean {
  if (!/^04[0-9a-fA-F]{128}$/.test(hex130)) return false
  try {
    return sm2Ex.verifyPublicKey(hex130.toLowerCase())
  } catch {
    return false
  }
}

export function isValidSm2ScalarHex(hex64: string): boolean {
  if (!/^[0-9a-fA-F]{64}$/.test(hex64)) return false
  const scalar = BigInt(`0x${hex64}`)
  return scalar >= 1n && scalar < SM2_CURVE_ORDER
}

export function generateCsprngSm2KeyPair(): { publicKey: string; privateKey: string } {
  for (;;) {
    const raw = new Uint8Array(32)
    globalThis.crypto.getRandomValues(raw)
    const privateKey = bytesToHex(raw)
    const scalar = BigInt(`0x${privateKey}`)
    if (scalar >= 1n && scalar < SM2_CURVE_ORDER - 1n) {
      return {
        privateKey,
        publicKey: sm2Ex.getPublicKeyFromPrivateKey(privateKey),
      }
    }
  }
}

/**
 * Normalize SM2 public key from 128-hex (X||Y), 130-hex (04||X||Y),
 * Base64, raw PEM, SPKI DER/PEM, or X.509 Certificate DER/PEM to 130-char lowercase hex.
 */
export function normalizeSm2PublicKey(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('请先提供 SM2 公钥')
  }

  let bytes: Uint8Array
  try {
    bytes = decodeMaterial(trimmed, 'auto')
  } catch {
    throw new Error('SM2 公钥编码格式无效（支持 Hex、Base64、SPKI PEM）')
  }

  let candidateHex = ''
  if (bytes.length === 64) {
    candidateHex = `04${bytesToHex(bytes)}`
  } else if (bytes.length === 65 && bytes[0] === 0x04) {
    candidateHex = bytesToHex(bytes)
  } else if (bytes.length > 0 && bytes[0] === 0x30) {
    const parsed = asn1js.fromBER(toBuffer(bytes))
    if (parsed.offset !== bytes.byteLength || !(parsed.result instanceof asn1js.Sequence)) {
      throw new Error('SM2 公钥 ASN.1 DER 结构无效')
    }
    let spkiSeq: asn1js.Sequence | undefined
    const rootItems = parsed.result.valueBlock.value
    // Check SubjectPublicKeyInfo: SEQUENCE { AlgorithmIdentifier, BIT STRING }
    if (rootItems.length === 2 && rootItems[0] instanceof asn1js.Sequence && rootItems[1] instanceof asn1js.BitString) {
      spkiSeq = parsed.result
    } else if (rootItems.length === 3 && rootItems[0] instanceof asn1js.Sequence) {
      // X.509 Certificate: extract TBSCertificate -> subjectPublicKeyInfo
      const tbsItems = rootItems[0].valueBlock.value
      const idx = tbsItems[0]?.idBlock.tagClass === 3 && tbsItems[0]?.idBlock.tagNumber === 0 ? 6 : 5
      if (tbsItems[idx] instanceof asn1js.Sequence) {
        spkiSeq = tbsItems[idx] as asn1js.Sequence
      }
    }
    if (!spkiSeq) {
      throw new Error('未识别的公钥 ASN.1 结构（需要 SM2 SPKI 公钥或证书）')
    }
    const [algNode, keyNode] = spkiSeq.valueBlock.value
    if (!(algNode instanceof asn1js.Sequence) || !(keyNode instanceof asn1js.BitString) || keyNode.valueBlock.unusedBits !== 0) {
      throw new Error('无效的 SPKI 公钥结构')
    }
    const algItems = algNode.valueBlock.value
    const algOid = algItems[0] instanceof asn1js.ObjectIdentifier ? algItems[0].valueBlock.toString() : ''
    const curveOid = algItems[1] instanceof asn1js.ObjectIdentifier ? algItems[1].valueBlock.toString() : ''
    if (
      algOid !== OID_SM2_CURVE &&
      !(algOid === OID_EC_PUBLIC_KEY && curveOid === OID_SM2_CURVE)
    ) {
      throw new Error('公钥算法不是 SM2 (1.2.156.10197.1.301)')
    }
    const keyBytes = new Uint8Array(keyNode.valueBlock.valueHexView)
    if (keyBytes.length === 64) {
      candidateHex = `04${bytesToHex(keyBytes)}`
    } else if (keyBytes.length === 65 && keyBytes[0] === 0x04) {
      candidateHex = bytesToHex(keyBytes)
    } else {
      throw new Error('不支持的 SM2 公钥点编码（需未压缩公钥点）')
    }
  } else {
    throw new Error('SM2 公钥长度不正确（需 128/130 位十六进制或 SPKI DER/PEM）')
  }

  if (!isValidSm2PointHex(candidateHex)) {
    throw new Error('无效的 SM2 公钥：坐标点不在 SM2 椭圆曲线上')
  }
  return candidateHex.toLowerCase()
}

function parseSec1Sm2Scalar(seq: asn1js.Sequence, outerCurve?: string): string {
  const items = seq.valueBlock.value
  if (
    items.length < 2 ||
    !(items[0] instanceof asn1js.Integer) ||
    items[0].valueBlock.valueDec !== 1 ||
    !(items[1] instanceof asn1js.OctetString)
  ) {
    throw new Error('无效的 EC SEC1 私钥结构')
  }
  let innerCurve: string | undefined
  for (const extra of items.slice(2)) {
    if (extra instanceof asn1js.Constructed && extra.idBlock.tagClass === 3 && extra.idBlock.tagNumber === 0) {
      const oidNode = extra.valueBlock.value[0]
      if (oidNode instanceof asn1js.ObjectIdentifier) {
        innerCurve = oidNode.valueBlock.toString()
      }
    }
  }
  const curve = innerCurve ?? outerCurve
  if (curve && curve !== OID_SM2_CURVE) {
    throw new Error('私钥曲线不是 SM2 (1.2.156.10197.1.301)')
  }
  const rawScalar = new Uint8Array(items[1].valueBlock.valueHexView)
  if (rawScalar.length === 0 || rawScalar.length > 32) {
    throw new Error('SM2 私钥标量长度无效')
  }
  const hex = bytesToHex(rawScalar).padStart(64, '0').toLowerCase()
  if (!isValidSm2ScalarHex(hex)) {
    throw new Error('SM2 私钥数值超出有效曲线阶范围')
  }
  return hex
}

/**
 * Normalize SM2 private key from 64-hex raw scalar, Base64, raw PEM,
 * PKCS#8 DER/PEM, or SEC1 EC PRIVATE KEY DER/PEM to 64-char lowercase hex.
 */
export function normalizeSm2PrivateKey(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error('请先提供 SM2 私钥')
  }

  let bytes: Uint8Array
  try {
    bytes = decodeMaterial(trimmed, 'auto')
  } catch {
    throw new Error('SM2 私钥编码格式无效（支持 Hex、Base64、PKCS#8 / SEC1 PEM）')
  }

  if (bytes.length === 32) {
    const hex = bytesToHex(bytes).toLowerCase()
    if (!isValidSm2ScalarHex(hex)) {
      throw new Error('SM2 私钥数值超出有效曲线阶范围')
    }
    return hex
  }

  if (bytes.length > 0 && bytes[0] === 0x30) {
    const parsed = asn1js.fromBER(toBuffer(bytes))
    if (parsed.offset !== bytes.byteLength || !(parsed.result instanceof asn1js.Sequence)) {
      throw new Error('SM2 私钥 ASN.1 DER 结构无效')
    }
    const items = parsed.result.valueBlock.value
    // SEC1 ECPrivateKey: SEQUENCE { version INTEGER(1), privateKey OCTET STRING, ... }
    if (items[0] instanceof asn1js.Integer && items[0].valueBlock.valueDec === 1 && items[1] instanceof asn1js.OctetString) {
      return parseSec1Sm2Scalar(parsed.result)
    }
    // PKCS#8 PrivateKeyInfo: SEQUENCE { version INTEGER(0), privateKeyAlgorithm SEQUENCE, privateKey OCTET STRING, ... }
    if (
      items.length >= 3 &&
      items[0] instanceof asn1js.Integer &&
      items[0].valueBlock.valueDec === 0 &&
      items[1] instanceof asn1js.Sequence &&
      items[2] instanceof asn1js.OctetString
    ) {
      const algItems = items[1].valueBlock.value
      const algOid = algItems[0] instanceof asn1js.ObjectIdentifier ? algItems[0].valueBlock.toString() : ''
      const curveOid = algItems[1] instanceof asn1js.ObjectIdentifier ? algItems[1].valueBlock.toString() : ''
      if (
        algOid !== OID_SM2_CURVE &&
        !(algOid === OID_EC_PUBLIC_KEY && curveOid === OID_SM2_CURVE)
      ) {
        throw new Error('PKCS#8 私钥算法不是 SM2')
      }
      const innerBytes = new Uint8Array(items[2].valueBlock.valueHexView)
      if (innerBytes.length === 32) {
        const hex = bytesToHex(innerBytes).toLowerCase()
        if (!isValidSm2ScalarHex(hex)) throw new Error('SM2 私钥数值超出有效曲线阶范围')
        return hex
      }
      const innerParsed = asn1js.fromBER(toBuffer(innerBytes))
      if (innerParsed.offset !== innerBytes.byteLength || !(innerParsed.result instanceof asn1js.Sequence)) {
        throw new Error('PKCS#8 内部 ECPrivateKey 结构无效')
      }
      return parseSec1Sm2Scalar(innerParsed.result, curveOid || OID_SM2_CURVE)
    }
    throw new Error('未识别的私钥 ASN.1 结构（需要 PKCS#8 或 SEC1 私钥）')
  }

  throw new Error('SM2 私钥长度不正确（需 64 位十六进制或 PKCS#8 / SEC1 私钥）')
}

export function deriveSm2PublicKeyHex(privateKeyHex: string): string {
  return sm2Ex.getPublicKeyFromPrivateKey(privateKeyHex)
}

/**
 * Normalize SM2 ciphertext bytes (ASN.1 SM2Cipher DER, 04-prefixed uncompressed raw, or bare sm-crypto raw)
 * into bare hex string (without 04 prefix) suitable for `sm2.doDecrypt`.
 */
export function extractSm2CipherHexForDecrypt(
  inputBytes: Uint8Array,
  mode: 'C1C3C2' | 'C1C2C3',
  convertAsn1Fn: (der: Uint8Array, m: 'C1C3C2' | 'C1C2C3') => Uint8Array,
  strictAsn1 = false,
): string {
  if (inputBytes.length === 0) {
    throw new Error('密文内容为空')
  }

  if (inputBytes[0] === 0x30) {
    try {
      const rawWith04 = convertAsn1Fn(inputBytes, mode)
      return bytesToHex(rawWith04.subarray(1))
    } catch (asn1Err) {
      // Only fall back to raw if NOT strictly expecting ASN.1 AND first 64 bytes form a valid SM2 curve point
      if (!strictAsn1 && inputBytes.length >= 97 && isValidSm2PointHex(`04${bytesToHex(inputBytes.subarray(0, 64))}`)) {
        return bytesToHex(inputBytes)
      }
      throw asn1Err
    }
  }

  if (inputBytes[0] === 0x04 && inputBytes.length >= 98 && isValidSm2PointHex(bytesToHex(inputBytes.subarray(0, 65)))) {
    return bytesToHex(inputBytes.subarray(1))
  }

  if (inputBytes.length < 97) {
    throw new Error('SM2 密文长度不足（原始密文至少 97 字节）')
  }

  const rawHex = bytesToHex(inputBytes)
  if (!isValidSm2PointHex(`04${rawHex.slice(0, 128)}`)) {
    throw new Error('无效的 SM2 密文：C1 椭圆曲线点校验不通过')
  }
  return rawHex
}

export function pkcs7Unpad(padded: Uint8Array, blockSize = 16): Uint8Array {
  if (padded.length < blockSize || padded.length % blockSize !== 0) {
    throw new Error(`密文长度必须是 ${blockSize} 字节的整数倍且不为空`)
  }
  const padLen = padded[padded.length - 1]
  if (padLen < 1 || padLen > blockSize) {
    throw new Error('PKCS#7 填充校验失败：密钥、IV 或密文可能不正确')
  }
  let diff = 0
  for (let i = padded.length - padLen; i < padded.length; i++) {
    diff |= padded[i] ^ padLen
  }
  if (diff !== 0) {
    throw new Error('PKCS#7 填充校验失败：密钥、IV 或密文可能不正确')
  }
  return padded.subarray(0, padded.length - padLen)
}

export function decodeUtf8Strict(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('解密结果不是有效的 UTF-8 文本，请检查密钥、模式或参数是否正确')
  }
}
