import { ref, computed } from 'vue';
import { bytesToHex, decodeMaterial, type InputEncoding } from '@/utils/crypto/material-format';
import { decodeUtf8Strict, pkcs7Unpad } from '@/utils/crypto/sm2-key-utils';
import { sm4 } from 'sm-crypto';

const HEX_16_BYTES_RE = /^[0-9a-fA-F]{32}$/;

export default function useSm4Tool() {
  const encryptInput = ref('Hello, SM4!');
  const encryptKey = ref('0123456789abcdeffedcba9876543210');
  const encryptMode = ref<'ecb' | 'cbc'>('ecb');
  const encryptIv = ref('0123456789abcdeffedcba9876543210');

  const encryptState = computed(() => {
    if (!encryptInput.value) {
      return { result: '', error: '' };
    }
    const key = encryptKey.value.trim();
    if (!HEX_16_BYTES_RE.test(key)) {
      return { result: '', error: '密钥格式错误：必须为 32 个十六进制字符（16 字节）' };
    }
    const iv = encryptIv.value.trim();
    if (encryptMode.value === 'cbc' && !HEX_16_BYTES_RE.test(iv)) {
      return { result: '', error: '初始向量 IV 格式错误：CBC 模式必须提供 32 个十六进制字符（16 字节）' };
    }
    try {
      const cipherHex =
        encryptMode.value === 'cbc'
          ? sm4.encrypt(encryptInput.value, key.toLowerCase(), {
              mode: 'cbc',
              padding: 'pkcs#7',
              output: 'string',
              iv: iv.toLowerCase(),
            })
          : sm4.encrypt(encryptInput.value, key.toLowerCase(), {
              padding: 'pkcs#7',
              output: 'string',
            });
      return { result: cipherHex, error: '' };
    } catch (error: unknown) {
      return { result: '', error: `加密失败: ${(error as Error).message}` };
    }
  });

  const encryptResult = computed(() => encryptState.value.result);
  const encryptError = computed(() => encryptState.value.error);

  const decryptInput = ref('');
  const decryptEncoding = ref<InputEncoding>('auto');
  const decryptKey = ref('0123456789abcdeffedcba9876543210');
  const decryptMode = ref<'ecb' | 'cbc'>('ecb');
  const decryptIv = ref('0123456789abcdeffedcba9876543210');

  const decryptState = computed(() => {
    if (!decryptInput.value.trim()) {
      return { result: '', error: '' };
    }
    const key = decryptKey.value.trim();
    if (!HEX_16_BYTES_RE.test(key)) {
      return { result: '', error: '密钥格式错误：必须为 32 个十六进制字符（16 字节）' };
    }
    const iv = decryptIv.value.trim();
    if (decryptMode.value === 'cbc' && !HEX_16_BYTES_RE.test(iv)) {
      return { result: '', error: '初始向量 IV 格式错误：CBC 模式必须提供 32 个十六进制字符（16 字节）' };
    }
    try {
      const cipherBytes = decodeMaterial(decryptInput.value, decryptEncoding.value);
      if (cipherBytes.length < 16 || cipherBytes.length % 16 !== 0) {
        return {
          result: '',
          error: `密文长度无效：SM4 分组长度为 16 字节，当前密文为 ${cipherBytes.length} 字节`,
        };
      }
      const options: {
        mode: 'ecb' | 'cbc';
        padding: 'none';
        output: 'array';
        iv?: string;
      } = {
        mode: decryptMode.value,
        padding: 'none',
        output: 'array',
      };
      if (decryptMode.value === 'cbc') {
        options.iv = iv.toLowerCase();
      }

      const rawPadded = sm4.decrypt(
        bytesToHex(cipherBytes),
        key.toLowerCase(),
        options as any,
      ) as unknown as number[];
      if (!Array.isArray(rawPadded) || rawPadded.length !== cipherBytes.length) {
        return { result: '', error: '解密失败：无法还原分组数据，请检查密钥、模式与 IV' };
      }

      const unpadded = pkcs7Unpad(Uint8Array.from(rawPadded), 16);
      const plaintext = decodeUtf8Strict(unpadded);
      return { result: plaintext, error: '' };
    } catch (error: unknown) {
      return { result: '', error: `解密失败: ${(error as Error).message}` };
    }
  });

  const decryptResult = computed(() => decryptState.value.result);
  const decryptError = computed(() => decryptState.value.error);

  function generateRandomKey() {
    const array = new Uint8Array(16);
    globalThis.crypto.getRandomValues(array);
    const key = bytesToHex(array);
    encryptKey.value = key;
    decryptKey.value = key;
  }

  function generateRandomIv() {
    const array = new Uint8Array(16);
    globalThis.crypto.getRandomValues(array);
    const iv = bytesToHex(array);
    encryptIv.value = iv;
    decryptIv.value = iv;
  }

  function copyToDecrypt() {
    if (!encryptResult.value || encryptError.value) return;
    decryptInput.value = encryptResult.value;
    decryptEncoding.value = 'hex';
    decryptKey.value = encryptKey.value.trim();
    decryptMode.value = encryptMode.value;
    decryptIv.value = encryptIv.value.trim();
  }

  const modeOptions = [
    { label: 'ECB (电子密码本模式)', value: 'ecb' },
    { label: 'CBC (密码分组链接模式)', value: 'cbc' },
  ];

  return {
    encryptInput,
    encryptKey,
    encryptMode,
    encryptIv,
    encryptResult,
    encryptError,
    decryptInput,
    decryptEncoding,
    decryptKey,
    decryptMode,
    decryptIv,
    decryptResult,
    decryptError,
    generateRandomKey,
    generateRandomIv,
    copyToDecrypt,
    modeOptions,
  };
}
