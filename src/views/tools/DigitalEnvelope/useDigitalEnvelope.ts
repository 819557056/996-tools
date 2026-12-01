import { ref } from 'vue';
import { bytesToHex, decodeMaterial, type InputEncoding } from '@/utils/crypto/material-format';
import { convertAsn1ToRawCipher, convertRawCipherToAsn1 } from '@/utils/crypto/asn1/sm2';
import {
  decodeUtf8Strict,
  extractSm2CipherHexForDecrypt,
  generateCsprngSm2KeyPair,
  normalizeSm2PrivateKey,
  normalizeSm2PublicKey,
  pkcs7Unpad,
} from '@/utils/crypto/sm2-key-utils';
import { sm2, sm4 } from 'sm-crypto';
import forge from 'node-forge';

export default function useDigitalEnvelope() {
  // GM/T 0010 & GM/T 0006 OIDs
  const OID = {
    envelopedData: '1.2.156.10197.6.1.4.2.3',
    cmsEnvelopedData: '1.2.840.113549.1.7.3',
    data: '1.2.156.10197.6.1.4.2.1',
    cmsData: '1.2.840.113549.1.7.1',
    sm2: '1.2.156.10197.1.301',
    sm2Encrypt: '1.2.156.10197.1.301.3',
    sm4cbc: '1.2.156.10197.1.104.2',
    sm4Legacy: '1.2.156.10197.1.104',
  };

  const operationMode = ref<'envelope' | 'envelope-decrypt'>('envelope');

  const envelopePublicKey = ref('');
  const envelopeData = ref('');
  const envelopeError = ref('');
  const envelopeResult = ref<{
    sessionKey: string;
    encryptedSessionKey: string;
    encryptedData: string;
    asn1: string;
  } | null>(null);

  const envelopeDecryptPrivateKey = ref('');
  const envelopeDecryptInput = ref('');
  const envelopeEncoding = ref<InputEncoding>('auto');
  const decryptError = ref('');
  const envelopeDecryptResult = ref<{ sessionKey: string; decryptedData: string } | null>(null);

  function generateTestKeyPair() {
    const pair = generateCsprngSm2KeyPair();
    envelopePublicKey.value = pair.publicKey;
    envelopeDecryptPrivateKey.value = pair.privateKey;
    envelopeError.value = '';
    decryptError.value = '';
  }

  function copyToDecrypt() {
    if (!envelopeResult.value?.asn1) return;
    envelopeDecryptInput.value = envelopeResult.value.asn1;
    envelopeEncoding.value = 'hex';
    operationMode.value = 'envelope-decrypt';
    decryptError.value = '';
  }

  function randomBytes(byteCount: number): Uint8Array {
    const arr = new Uint8Array(byteCount);
    globalThis.crypto.getRandomValues(arr);
    return arr;
  }

  function binaryStringToUint8Array(bin: string): Uint8Array {
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i) & 0xff;
    }
    return out;
  }

  function uint8ArrayToBinaryString(bytes: Uint8Array): string {
    let result = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      result += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return result;
  }

  // 生成数字信封
  function generateEnvelope() {
    envelopeError.value = '';
    try {
      if (!envelopePublicKey.value.trim()) {
        envelopeError.value = '请先输入或生成接收方 SM2 公钥';
        return;
      }
      if (!envelopeData.value) {
        envelopeError.value = '请输入待加密的数据';
        return;
      }

      const pubHex = normalizeSm2PublicKey(envelopePublicKey.value);

      // 1. Generate 16 random bytes (128-bit SM4 Session Key) via CSPRNG
      const sessionKeyBytes = randomBytes(16);
      const sessionKey = bytesToHex(sessionKeyBytes);

      // 2. Encrypt Data with Session Key using SM4-CBC (PKCS#7)
      const ivBytes = randomBytes(16);
      const iv = bytesToHex(ivBytes);
      const encryptedData = sm4.encrypt(envelopeData.value, sessionKey, { mode: 'cbc', iv }) as string;

      // 3. Encrypt the 16 raw session key bytes via SM2 (C1C3C2) and encode as GM/T 0009 SM2cipher DER
      const rawSm2CipherHex = sm2.doEncrypt(Array.from(sessionKeyBytes), pubHex, 1);
      const sm2CipherDer = convertRawCipherToAsn1(decodeMaterial(`04${rawSm2CipherHex}`, 'hex'), 'C1C3C2');
      const encryptedSessionKey = bytesToHex(sm2CipherDer);

      // 4. Compute RFC 5280 SubjectKeyIdentifier (SHA-1 digest over uncompressed public key bytes)
      const pubKeyBin = forge.util.hexToBytes(pubHex);
      const skiBytes = forge.md.sha1.create().update(pubKeyBin).digest().getBytes();

      const asn1 = forge.asn1;

      const recipientInfos = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SET, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, forge.util.hexToBytes('02')),
          asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, false, skiBytes),
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
            asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, forge.asn1.oidToDer(OID.sm2Encrypt).getBytes()),
            asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, ''),
          ]),
          asn1.create(
            asn1.Class.UNIVERSAL,
            asn1.Type.OCTETSTRING,
            false,
            uint8ArrayToBinaryString(sm2CipherDer),
          ),
        ]),
      ]);

      const encryptedContentInfo = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, forge.asn1.oidToDer(OID.data).getBytes()),
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, forge.asn1.oidToDer(OID.sm4cbc).getBytes()),
          asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, uint8ArrayToBinaryString(ivBytes)),
        ]),
        asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, false, forge.util.hexToBytes(encryptedData)),
      ]);

      const envelopedData = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, forge.util.hexToBytes('02')),
        recipientInfos,
        encryptedContentInfo,
      ]);

      const contentInfo = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, forge.asn1.oidToDer(OID.envelopedData).getBytes()),
        asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [envelopedData]),
      ]);

      const asn1Der = forge.asn1.toDer(contentInfo);
      const asn1Hex = forge.util.bytesToHex(asn1Der.getBytes());

      envelopeResult.value = {
        sessionKey,
        encryptedSessionKey,
        encryptedData,
        asn1: asn1Hex,
      };
    } catch (e) {
      envelopeResult.value = null;
      envelopeError.value = `生成数字信封失败: ${(e as Error).message}`;
    }
  }

  function children(node: forge.asn1.Asn1): forge.asn1.Asn1[] {
    if (!Array.isArray(node?.value)) throw new Error('数字信封 ASN.1 结构不完整');
    return node.value;
  }

  function binaryValue(node: forge.asn1.Asn1): string {
    if (typeof node?.value === 'string') return node.value;
    if (Array.isArray(node?.value)) {
      return node.value.map(binaryValue).join('');
    }
    throw new Error('数字信封 ASN.1 字段值类型无效');
  }

  // 解数字信封
  function openEnvelope() {
    decryptError.value = '';
    try {
      if (!envelopeDecryptPrivateKey.value.trim()) {
        decryptError.value = '请输入接收方 SM2 私钥';
        return;
      }
      if (!envelopeDecryptInput.value.trim()) {
        decryptError.value = '请输入数字信封数据';
        return;
      }

      const privHex = normalizeSm2PrivateKey(envelopeDecryptPrivateKey.value);
      const rawEnvelopeBytes = decodeMaterial(envelopeDecryptInput.value, envelopeEncoding.value);
      const inputBuffer = forge.util.createBuffer(uint8ArrayToBinaryString(rawEnvelopeBytes));
      const contentInfo = forge.asn1.fromDer(inputBuffer);
      if (inputBuffer.length() !== 0) {
        throw new Error('数字信封 DER 数据后包含多余字节');
      }

      const contentType = forge.asn1.derToOid(binaryValue(children(contentInfo)[0]));
      if (contentType !== OID.envelopedData && contentType !== OID.cmsEnvelopedData) {
        throw new Error(`不支持的信封 ContentType OID: ${contentType}`);
      }

      const envelopedData = children(children(contentInfo)[1])[0];
      const envItems = children(envelopedData);
      const recipientInfos = envItems[1];
      const encryptedContentInfo = envItems[2];

      const recipientInfo = children(recipientInfos)[0];
      const recipientFields = children(recipientInfo);
      const keyEncAlgSeq = children(recipientFields[2]);
      const keyEncOid = forge.asn1.derToOid(binaryValue(keyEncAlgSeq[0]));
      if (keyEncOid !== OID.sm2 && keyEncOid !== OID.sm2Encrypt) {
        throw new Error(`不支持的密钥加密算法 OID: ${keyEncOid}`);
      }

      const encryptedKeyOctets = binaryStringToUint8Array(binaryValue(recipientFields[3]));
      const sm2CipherHex = extractSm2CipherHexForDecrypt(
        encryptedKeyOctets,
        'C1C3C2',
        convertAsn1ToRawCipher,
      );

      const sessionKeyPlain = sm2.doDecrypt(sm2CipherHex, privHex, 1, { output: 'array' }) as unknown as number[];
      if (!Array.isArray(sessionKeyPlain) || sessionKeyPlain.length === 0) {
        throw new Error('会话密钥解密失败，请检查接收方 SM2 私钥是否匹配');
      }

      let sessionKey = '';
      if (sessionKeyPlain.length === 16) {
        sessionKey = bytesToHex(Uint8Array.from(sessionKeyPlain));
      } else if (sessionKeyPlain.length === 32) {
        // Legacy fallback: 32-char ASCII hex session key encrypted as string
        const ascii = new TextDecoder('ascii').decode(Uint8Array.from(sessionKeyPlain));
        if (!/^[0-9a-fA-F]{32}$/.test(ascii)) {
          throw new Error('解密出的 32 字节会话密钥格式无效');
        }
        sessionKey = ascii.toLowerCase();
      } else {
        throw new Error(`解密出的会话密钥长度无效（${sessionKeyPlain.length} 字节，期望 16 字节）`);
      }

      const encContentItems = children(encryptedContentInfo);
      const contentEncryptionAlgorithm = children(encContentItems[1]);
      const contentAlgOid = forge.asn1.derToOid(binaryValue(contentEncryptionAlgorithm[0]));
      if (contentAlgOid !== OID.sm4cbc && contentAlgOid !== OID.sm4Legacy) {
        throw new Error(`不支持的内容加密算法 OID: ${contentAlgOid}`);
      }

      const ivBytes = binaryStringToUint8Array(binaryValue(contentEncryptionAlgorithm[1]));
      if (ivBytes.length !== 16) {
        throw new Error(`SM4-CBC 初始向量长度无效（${ivBytes.length} 字节，期望 16 字节）`);
      }
      const iv = bytesToHex(ivBytes);

      const encryptedContentBytes = binaryStringToUint8Array(binaryValue(encContentItems[2]));
      if (encryptedContentBytes.length < 16 || encryptedContentBytes.length % 16 !== 0) {
        throw new Error('信封加密内容长度不是 16 字节分组的整数倍');
      }

      const rawPadded = sm4.decrypt(
        bytesToHex(encryptedContentBytes),
        sessionKey,
        { mode: 'cbc', iv, padding: 'none', output: 'array' } as any,
      ) as unknown as number[];

      if (!Array.isArray(rawPadded) || rawPadded.length !== encryptedContentBytes.length) {
        throw new Error('SM4 内容解密失败');
      }

      const unpadded = pkcs7Unpad(Uint8Array.from(rawPadded), 16);
      const decryptedData = decodeUtf8Strict(unpadded);

      envelopeDecryptResult.value = {
        sessionKey,
        decryptedData,
      };
    } catch (e) {
      envelopeDecryptResult.value = null;
      decryptError.value = `解数字信封失败: ${(e as Error).message}`;
    }
  }

  return {
    operationMode,
    envelopePublicKey,
    envelopeData,
    envelopeError,
    envelopeResult,
    generateEnvelope,
    generateTestKeyPair,
    copyToDecrypt,
    envelopeDecryptPrivateKey,
    envelopeDecryptInput,
    envelopeEncoding,
    decryptError,
    envelopeDecryptResult,
    openEnvelope,
  };
}
