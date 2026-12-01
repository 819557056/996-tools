import { ref, computed } from 'vue';
import { bytesToHex, decodeMaterial, type InputEncoding } from '@/utils/crypto/material-format';
import { sm2 } from 'sm-crypto';
import { encodeSm2SignatureDer, decodeSm2SignatureDer, Sm2Asn1Error } from '@/utils/crypto/asn1/sm2';
import { generateP7SignedData, verifyP7SignedData, isP7SignedData, P7Error } from '@/utils/crypto/asn1/signed-data';
import {
  deriveSm2PublicKeyHex,
  generateCsprngSm2KeyPair,
  isValidSm2ScalarHex,
  normalizeSm2PrivateKey,
  normalizeSm2PublicKey,
} from '@/utils/crypto/sm2-key-utils';

export default function useSm2Sign() {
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

  const signatureFormat = ref<'hex' | 'asn1' | 'p7'>('hex');
  const useSm3Hash = ref(true);
  const userId = ref('1234567812345678');

  // P7 相关配置
  const p7Mode = ref<'attached' | 'detached'>('attached');
  const p7Certificate = ref('');
  const p7IncludeSigningTime = ref(true);
  const signInput = ref('');
  const signOutput = ref('');
  const signResultKind = ref<'signature' | 'pkcs7'>('signature');
  const signError = ref('');

  const verifyMessage = ref('');
  const verifySignature = ref('');
  const verifyEncoding = ref<InputEncoding>('auto');
  const verifyResult = ref<boolean | null>(null);
  const verifyError = ref('');
  const verifyDetectedFormat = ref('');
  const verifySigningTime = ref<Date | null>(null);

  function doSign() {
    signError.value = '';
    try {
      if (!privateKey.value.trim()) {
        signError.value = '请先生成或输入私钥';
        return;
      }
      if (!signInput.value) {
        signError.value = '请输入待签名的消息';
        return;
      }

      const privHex = normalizeSm2PrivateKey(privateKey.value);
      const effectiveUserId = userId.value || '1234567812345678';

      if (signatureFormat.value === 'p7') {
        const p7Der = generateP7SignedData({
          message: signInput.value,
          privateKey: privHex,
          certificate: p7Certificate.value.trim() || undefined,
          mode: p7Mode.value,
          includeSigningTime: p7IncludeSigningTime.value,
          userId: effectiveUserId,
        });

        signOutput.value = bytesToHex(p7Der);
      } else {
        const derivedPubHex = deriveSm2PublicKeyHex(privHex);
        const rawSig = sm2.doSignature(
          signInput.value,
          privHex,
          useSm3Hash.value
            ? { hash: true, publicKey: derivedPubHex, userId: effectiveUserId }
            : { hash: false },
        );

        if (signatureFormat.value === 'asn1') {
          if (rawSig.length !== 128) {
            signError.value = `签名格式错误: 期望 128 个 hex 字符，实际 ${rawSig.length} 个`;
            return;
          }
          const r = decodeMaterial(rawSig.slice(0, 64), 'hex');
          const s = decodeMaterial(rawSig.slice(64, 128), 'hex');
          const asn1Der = encodeSm2SignatureDer({ r, s });
          signOutput.value = bytesToHex(asn1Der);
        } else {
          signOutput.value = rawSig;
        }
      }
      signResultKind.value = signatureFormat.value === 'p7' ? 'pkcs7' : 'signature';
    } catch (error: unknown) {
      if (error instanceof P7Error) {
        signError.value = `P7 生成错误: ${error.message}`;
      } else if (error instanceof Sm2Asn1Error) {
        signError.value = `ASN.1 编码错误: ${error.message}`;
      } else {
        signError.value = `签名失败: ${(error as Error).message}`;
      }
    }
  }

  function doVerify() {
    verifyError.value = '';
    verifyDetectedFormat.value = '';
    verifySigningTime.value = null;

    try {
      if (!verifySignature.value.trim()) {
        verifyError.value = '请输入签名值';
        verifyResult.value = null;
        return;
      }

      const sigBytes = decodeMaterial(verifySignature.value, verifyEncoding.value);
      const effectiveUserId = userId.value || '1234567812345678';

      if (isP7SignedData(sigBytes) || verifySignature.value.trim().startsWith('-----BEGIN PKCS7-----')) {
        verifyDetectedFormat.value = 'P7 SignedData';
        const pubHex = publicKey.value.trim() ? normalizeSm2PublicKey(publicKey.value) : undefined;
        const result = verifyP7SignedData({
          p7Der: sigBytes,
          message: verifyMessage.value || undefined,
          publicKey: pubHex,
          userId: effectiveUserId,
        });
        verifyResult.value = result.valid;
        verifyError.value = result.error || '';
        verifySigningTime.value = result.signingTime ?? null;
        return;
      }

      if (!publicKey.value.trim()) {
        verifyError.value = '请先输入公钥';
        verifyResult.value = null;
        return;
      }
      if (!verifyMessage.value) {
        verifyError.value = '请输入待验签消息';
        verifyResult.value = null;
        return;
      }

      const pubHex = normalizeSm2PublicKey(publicKey.value);
      let sigHex = '';

      if (sigBytes.length > 0 && sigBytes[0] === 0x30) {
        try {
          const { r, s } = decodeSm2SignatureDer(sigBytes);
          sigHex = bytesToHex(r) + bytesToHex(s);
          verifyDetectedFormat.value = 'ASN.1 DER (P1)';
        } catch (asn1Err) {
          // Only fall back to raw 64-byte signature if length is 64 and user didn't select ASN.1 format
          if (sigBytes.length === 64 && signatureFormat.value !== 'asn1') {
            sigHex = bytesToHex(sigBytes);
            verifyDetectedFormat.value = 'Hex (原始格式)';
          } else {
            throw asn1Err;
          }
        }
      } else {
        if (sigBytes.length !== 64) {
          throw new Sm2Asn1Error('ERR_SM2_FIELD_LENGTH', `原始签名长度须为 64 字节，当前为 ${sigBytes.length} 字节`);
        }
        sigHex = bytesToHex(sigBytes);
        verifyDetectedFormat.value = 'Hex (原始格式)';
      }

      const rHex = sigHex.slice(0, 64);
      const sHex = sigHex.slice(64, 128);
      if (!isValidSm2ScalarHex(rHex) || !isValidSm2ScalarHex(sHex)) {
        throw new Sm2Asn1Error('ERR_SM2_VALUE_RANGE', 'SM2 签名分量 (r, s) 超出有效范围');
      }

      verifyResult.value = sm2.doVerifySignature(
        verifyMessage.value,
        sigHex,
        pubHex,
        useSm3Hash.value ? { hash: true, userId: effectiveUserId } : { hash: false },
      );
    } catch (error: unknown) {
      if (error instanceof P7Error) {
        verifyError.value = `P7 验证错误: ${error.message}`;
      } else if (error instanceof Sm2Asn1Error) {
        verifyError.value = `ASN.1 解码错误: ${error.message}`;
      } else {
        verifyError.value = `验签失败: ${(error as Error).message}`;
      }
      verifyResult.value = false;
    }
  }

  function copyToVerify() {
    if (signOutput.value && !signError.value) {
      verifyMessage.value = signInput.value;
      verifySignature.value = signOutput.value;
      verifyEncoding.value = 'hex';
    }
  }

  return {
    publicKey,
    privateKey,
    normalizedPublicKey,
    normalizedPrivateKey,
    generateKeyPair,
    signatureFormat,
    useSm3Hash,
    userId,
    signInput,
    signOutput,
    signResultKind,
    signError,
    verifyMessage,
    verifySignature,
    verifyEncoding,
    verifyResult,
    verifyError,
    verifyDetectedFormat,
    verifySigningTime,
    doSign,
    doVerify,
    copyToVerify,
    p7Mode,
    p7Certificate,
    p7IncludeSigningTime,
  };
}
