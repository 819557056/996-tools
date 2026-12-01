import { ref, computed } from 'vue';
import { bytesToHex, decodeMaterial, type InputEncoding } from '@/utils/crypto/material-format';
import { sm2 } from 'sm-crypto';
import { convertRawCipherToAsn1, convertAsn1ToRawCipher, Sm2Asn1Error } from '@/utils/crypto/asn1/sm2';
import {
  decodeUtf8Strict,
  extractSm2CipherHexForDecrypt,
  generateCsprngSm2KeyPair,
  normalizeSm2PrivateKey,
  normalizeSm2PublicKey,
} from '@/utils/crypto/sm2-key-utils';

export default function useSm2Encrypt() {
  const publicKey = ref('');
  const privateKey = ref('');

  function generateKeyPair() {
    const keypair = generateCsprngSm2KeyPair();
    publicKey.value = keypair.publicKey;
    privateKey.value = keypair.privateKey;
  }

  const normalizedPublicKey = computed(() => {
    try {
      return publicKey.value.trim() ? normalizeSm2PublicKey(publicKey.value) : '';
    } catch {
      return publicKey.value;
    }
  });

  const normalizedPrivateKey = computed(() => {
    try {
      return privateKey.value.trim() ? normalizeSm2PrivateKey(privateKey.value) : '';
    } catch {
      return privateKey.value;
    }
  });

  const cipherMode = ref<0 | 1>(1); // 1: C1C3C2 (新标准), 0: C1C2C3 (旧标准)
  const outputFormat = ref<'hex' | 'asn1'>('hex');

  const encryptInput = ref('');
  const encryptOutput = ref('');
  const encryptError = ref('');

  const decryptInput = ref('');
  const decryptEncoding = ref<InputEncoding>('auto');
  const decryptOutput = ref('');
  const decryptError = ref('');

  function doEncrypt() {
    encryptError.value = '';
    try {
      if (!publicKey.value.trim()) {
        encryptError.value = '请先生成或输入公钥';
        return;
      }
      if (!encryptInput.value) {
        encryptError.value = '请输入要加密的内容';
        return;
      }

      const pubHex = normalizeSm2PublicKey(publicKey.value);
      const rawHex = sm2.doEncrypt(encryptInput.value, pubHex, cipherMode.value);

      if (outputFormat.value === 'asn1') {
        const rawBytes = decodeMaterial(`04${rawHex}`, 'hex');
        const asn1Der = convertRawCipherToAsn1(rawBytes, cipherMode.value === 1 ? 'C1C3C2' : 'C1C2C3');
        encryptOutput.value = bytesToHex(asn1Der);
      } else {
        encryptOutput.value = rawHex;
      }
    } catch (error: unknown) {
      encryptOutput.value = '';
      if (error instanceof Sm2Asn1Error) {
        encryptError.value = `ASN.1 编码错误: ${error.message}`;
      } else {
        encryptError.value = `加密失败: ${(error as Error).message}`;
      }
    }
  }

  function doDecrypt() {
    decryptError.value = '';
    decryptOutput.value = '';
    try {
      if (!privateKey.value.trim()) {
        decryptError.value = '请先生成或输入私钥';
        return;
      }
      if (!decryptInput.value.trim()) {
        decryptError.value = '请输入要解密的密文';
        return;
      }

      const privHex = normalizeSm2PrivateKey(privateKey.value);
      const inputBytes = decodeMaterial(decryptInput.value, decryptEncoding.value);
      const modeName = cipherMode.value === 1 ? 'C1C3C2' : 'C1C2C3';
      const cipherHex = extractSm2CipherHexForDecrypt(
        inputBytes,
        modeName,
        convertAsn1ToRawCipher,
        outputFormat.value === 'asn1',
      );

      const decryptedBytes = sm2.doDecrypt(cipherHex, privHex, cipherMode.value, { output: 'array' }) as unknown as number[];
      if (!Array.isArray(decryptedBytes) || decryptedBytes.length === 0) {
        throw new Error('密文 MAC 校验失败，请检查私钥、密文完整性或 C1C3C2/C1C2C3 模式');
      }

      decryptOutput.value = decodeUtf8Strict(Uint8Array.from(decryptedBytes));
    } catch (error: unknown) {
      decryptOutput.value = '';
      if (error instanceof Sm2Asn1Error) {
        decryptError.value = `ASN.1 解码错误: ${error.message}`;
      } else {
        decryptError.value = `解密失败: ${(error as Error).message}`;
      }
    }
  }

  function copyToDecrypt() {
    if (encryptOutput.value && !encryptError.value) {
      decryptInput.value = encryptOutput.value;
      decryptEncoding.value = 'hex';
    }
  }

  return {
    publicKey,
    privateKey,
    normalizedPublicKey,
    normalizedPrivateKey,
    generateKeyPair,
    cipherMode,
    outputFormat,
    encryptInput,
    encryptOutput,
    encryptError,
    decryptInput,
    decryptEncoding,
    decryptOutput,
    decryptError,
    doEncrypt,
    doDecrypt,
    copyToDecrypt,
  };
}
