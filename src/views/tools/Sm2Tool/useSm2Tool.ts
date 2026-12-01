import { ref, computed } from 'vue';
import { bytesToHex, decodeMaterial, type InputEncoding } from '@/utils/crypto/material-format';
import { sm2 } from 'sm-crypto';
import { convertAsn1ToRawCipher, decodeSm2SignatureDer, Sm2Asn1Error } from '@/utils/crypto/asn1/sm2';
import {
  decodeUtf8Strict,
  deriveSm2PublicKeyHex,
  extractSm2CipherHexForDecrypt,
  generateCsprngSm2KeyPair,
  isValidSm2ScalarHex,
  normalizeSm2PrivateKey,
  normalizeSm2PublicKey,
} from '@/utils/crypto/sm2-key-utils';

export default function useSm2Tool() {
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

  const operationMode = ref<'encrypt' | 'decrypt' | 'sign' | 'verify'>('encrypt');
  const cipherMode = ref<0 | 1>(1); // 1: C1C3C2 (新标准), 0: C1C2C3 (旧标准)
  const useSm3Hash = ref(true);
  const userId = ref('1234567812345678');

  const encryptInput = ref('Hello, SM2!');
  const encryptOutput = ref('');
  const encryptError = ref('');

  const decryptInput = ref('');
  const decryptEncoding = ref<InputEncoding>('auto');
  const decryptOutput = ref('');
  const decryptError = ref('');

  const signInput = ref('Message to sign');
  const signOutput = ref('');
  const signError = ref('');

  const verifyMessage = ref('');
  const verifySignature = ref('');
  const verifyEncoding = ref<InputEncoding>('auto');
  const verifyResult = ref<boolean | null>(null);
  const verifyError = ref('');

  function doEncrypt() {
    encryptError.value = '';
    try {
      if (!publicKey.value.trim()) {
        encryptOutput.value = '';
        encryptError.value = '请先生成或输入公钥';
        return;
      }
      if (!encryptInput.value) {
        encryptOutput.value = '';
        encryptError.value = '请输入要加密的内容';
        return;
      }
      const pubHex = normalizeSm2PublicKey(publicKey.value);
      encryptOutput.value = sm2.doEncrypt(encryptInput.value, pubHex, cipherMode.value);
    } catch (error: unknown) {
      encryptOutput.value = '';
      encryptError.value = `加密失败: ${(error as Error).message}`;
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
      const cipherHex = extractSm2CipherHexForDecrypt(
        inputBytes,
        cipherMode.value === 1 ? 'C1C3C2' : 'C1C2C3',
        convertAsn1ToRawCipher,
      );
      const plainBytes = sm2.doDecrypt(cipherHex, privHex, cipherMode.value, { output: 'array' }) as unknown as number[];
      if (!Array.isArray(plainBytes) || plainBytes.length === 0) {
        throw new Error('密文 MAC 校验失败，请检查私钥、密文完整性或加密模式');
      }
      decryptOutput.value = decodeUtf8Strict(Uint8Array.from(plainBytes));
    } catch (error: unknown) {
      decryptOutput.value = '';
      if (error instanceof Sm2Asn1Error) {
        decryptError.value = `ASN.1 解码错误: ${error.message}`;
      } else {
        decryptError.value = `解密失败: ${(error as Error).message}`;
      }
    }
  }

  function doSign() {
    signError.value = '';
    try {
      if (!privateKey.value.trim()) {
        signOutput.value = '';
        signError.value = '请先生成或输入私钥';
        return;
      }
      if (!signInput.value) {
        signOutput.value = '';
        signError.value = '请输入待签名的消息';
        return;
      }
      const privHex = normalizeSm2PrivateKey(privateKey.value);
      const derivedPubHex = deriveSm2PublicKeyHex(privHex);
      const effectiveUserId = userId.value || '1234567812345678';
      signOutput.value = sm2.doSignature(
        signInput.value,
        privHex,
        useSm3Hash.value
          ? { hash: true, publicKey: derivedPubHex, userId: effectiveUserId }
          : { hash: false },
      );
    } catch (error: unknown) {
      signOutput.value = '';
      signError.value = `签名失败: ${(error as Error).message}`;
    }
  }

  function doVerify() {
    verifyError.value = '';
    try {
      if (!publicKey.value.trim()) {
        verifyResult.value = null;
        verifyError.value = '请先生成或输入公钥';
        return;
      }
      if (!verifyMessage.value) {
        verifyResult.value = null;
        verifyError.value = '请输入待验签的原始内容';
        return;
      }
      if (!verifySignature.value.trim()) {
        verifyResult.value = null;
        verifyError.value = '请输入签名值';
        return;
      }

      const pubHex = normalizeSm2PublicKey(publicKey.value);
      const sigBytes = decodeMaterial(verifySignature.value, verifyEncoding.value);
      let sigHex = '';

      if (sigBytes.length > 0 && sigBytes[0] === 0x30) {
        try {
          const { r, s } = decodeSm2SignatureDer(sigBytes);
          sigHex = bytesToHex(r) + bytesToHex(s);
        } catch (asn1Err) {
          if (sigBytes.length === 64) {
            sigHex = bytesToHex(sigBytes);
          } else {
            throw asn1Err;
          }
        }
      } else {
        if (sigBytes.length !== 64) {
          throw new Sm2Asn1Error('ERR_SM2_FIELD_LENGTH', `原始签名长度须为 64 字节，当前为 ${sigBytes.length} 字节`);
        }
        sigHex = bytesToHex(sigBytes);
      }

      if (!isValidSm2ScalarHex(sigHex.slice(0, 64)) || !isValidSm2ScalarHex(sigHex.slice(64, 128))) {
        throw new Sm2Asn1Error('ERR_SM2_VALUE_RANGE', 'SM2 签名分量 (r, s) 超出有效范围');
      }

      const effectiveUserId = userId.value || '1234567812345678';
      verifyResult.value = sm2.doVerifySignature(
        verifyMessage.value,
        sigHex,
        pubHex,
        useSm3Hash.value ? { hash: true, userId: effectiveUserId } : { hash: false },
      );
    } catch (error: unknown) {
      if (error instanceof Sm2Asn1Error) {
        verifyError.value = `ASN.1 解码错误: ${error.message}`;
      } else {
        verifyError.value = `验签失败: ${(error as Error).message}`;
      }
      verifyResult.value = false;
    }
  }

  function copyToDecrypt() {
    if (encryptOutput.value && !encryptError.value) {
      decryptInput.value = encryptOutput.value;
      decryptEncoding.value = 'hex';
      operationMode.value = 'decrypt';
    }
  }

  function copyToVerify() {
    if (signOutput.value && !signError.value) {
      verifyMessage.value = signInput.value;
      verifySignature.value = signOutput.value;
      verifyEncoding.value = 'hex';
      operationMode.value = 'verify';
    }
  }

  const modeOptions = [
    { label: '加密', value: 'encrypt' },
    { label: '解密', value: 'decrypt' },
    { label: '签名', value: 'sign' },
    { label: '验签', value: 'verify' },
  ];

  const cipherModeOptions = [
    { label: 'C1C3C2 (新标准/常用)', value: 1 },
    { label: 'C1C2C3 (旧标准)', value: 0 },
  ];

  return {
    publicKey,
    privateKey,
    normalizedPublicKey,
    normalizedPrivateKey,
    generateKeyPair,
    operationMode,
    cipherMode,
    useSm3Hash,
    userId,
    encryptInput,
    encryptOutput,
    encryptError,
    decryptInput,
    decryptEncoding,
    decryptOutput,
    decryptError,
    signInput,
    signOutput,
    signError,
    verifyMessage,
    verifySignature,
    verifyEncoding,
    verifyResult,
    verifyError,
    doEncrypt,
    doDecrypt,
    doSign,
    doVerify,
    copyToDecrypt,
    copyToVerify,
    modeOptions,
    cipherModeOptions,
  };
}
