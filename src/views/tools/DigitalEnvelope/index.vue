<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { Copy, ArrowRight, KeyRound } from 'lucide-vue-next';
import useDigitalEnvelope from './useDigitalEnvelope';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseInput from '@/components/ui/BaseInput.vue';
import BaseTextarea from '@/components/ui/BaseTextarea.vue';
import BaseLabel from '@/components/ui/BaseLabel.vue';
import { useToast } from '@/composables/useToast';

const {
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
} = useDigitalEnvelope();

const toast = useToast();

const copyToClipboard = async (text: string) => {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast.success('已复制到剪贴板');
  } catch {
    toast.error('复制失败');
  }
};

const handleGenerateKeys = () => {
  generateTestKeyPair();
  toast.success('已生成测试 SM2 密钥对并同步填充公私钥');
};

const handleCopyToDecrypt = () => {
  copyToDecrypt();
  toast.success('已复制信封到解密区');
};
</script>

<template>
  <div class="h-full flex flex-col gap-6">
    <BaseCard class="p-6">
      <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <h1 class="text-2xl font-bold">数字信封工具</h1>
        <div class="flex flex-wrap items-center gap-3">
          <BaseButton size="sm" variant="outline" @click="handleGenerateKeys">
            <KeyRound class="w-4 h-4 mr-1.5" />生成测试密钥对
          </BaseButton>
          <div class="flex bg-muted rounded-lg p-1">
            <button
              v-for="mode in ['envelope', 'envelope-decrypt']"
              :key="mode"
              @click="operationMode = mode as any"
              :class="[
                'px-4 py-2 rounded-md text-sm font-medium transition-all',
                operationMode === mode
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              ]"
            >
              {{ mode === 'envelope' ? '数字信封' : '解数字信封' }}
            </button>
          </div>
        </div>
      </div>

      <!-- Digital Envelope Mode -->
      <div v-if="operationMode === 'envelope'" class="max-w-3xl mx-auto space-y-6">
        <div class="bg-blue-50 dark:bg-blue-950/30 p-4 rounded-lg text-sm text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
          <p class="font-semibold mb-1">数字信封流程 (GM/T 0010)：</p>
          <ol class="list-decimal list-inside space-y-1">
            <li>使用安全随机数生成 128 位 (16 字节) SM4 会话密钥</li>
            <li>使用 SM4-CBC (OID 1.2.156.10197.1.104.2) 加密业务数据</li>
            <li>使用接收方 SM2 公钥加密 16 字节会话密钥并编码为标准 SM2cipher ASN.1 DER</li>
            <li>封装并输出标准 GM/T 0010 EnvelopedData 数字信封</li>
          </ol>
        </div>

        <div class="space-y-4">
          <div class="space-y-2">
            <div class="flex justify-between items-center">
              <BaseLabel>接收方公钥 (Hex / Base64 / SPKI PEM)</BaseLabel>
            </div>
            <BaseInput
              v-model="envelopePublicKey"
              placeholder="请输入接收方 SM2 公钥（支持 130/128 位 Hex 或 SPKI PEM）..."
              class="font-mono"
            />
          </div>

          <div class="space-y-2">
            <BaseLabel>待加密数据</BaseLabel>
            <BaseTextarea
              v-model="envelopeData"
              placeholder="请输入需要加密的数据..."
              :rows="4"
            />
          </div>

          <BaseButton class="w-full" @click="generateEnvelope">生成数字信封</BaseButton>

          <div v-if="envelopeError" role="alert" class="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 break-all">
            {{ envelopeError }}
          </div>

          <div v-if="envelopeResult" class="mt-8 space-y-6 border-t pt-6">
            <EncodedOutput :value="envelopeResult.asn1" label="GM/T 0010 数字信封" kind="envelope" :rows="6">
              <template #actions>
                <BaseButton size="sm" variant="outline" @click="handleCopyToDecrypt">
                  <ArrowRight class="w-4 h-4 mr-1" />复制到解密
                </BaseButton>
              </template>
            </EncodedOutput>

            <details class="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
              <summary class="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                调试详情（会话密钥与中间密文）
              </summary>
              <div class="grid gap-4 pt-3">
                <EncodedOutput :value="envelopeResult.sessionKey" label="SM4 会话密钥 (16 字节)" kind="sm4-key" :rows="2" />
                <EncodedOutput :value="envelopeResult.encryptedSessionKey" label="加密后的会话密钥 (SM2cipher DER)" kind="ciphertext" :rows="3" />
                <EncodedOutput :value="envelopeResult.encryptedData" label="SM4-CBC 密文数据" kind="ciphertext" :rows="4" />
              </div>
            </details>
          </div>
        </div>
      </div>

      <!-- Digital Envelope Decrypt Mode -->
      <div v-if="operationMode === 'envelope-decrypt'" class="max-w-3xl mx-auto space-y-6">
        <div class="bg-blue-50 dark:bg-blue-950/30 p-4 rounded-lg text-sm text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
          <p class="font-semibold mb-1">解数字信封流程：</p>
          <ol class="list-decimal list-inside space-y-1">
            <li>解析 GM/T 0010 EnvelopedData ASN.1 结构</li>
            <li>提取 EncryptedKey（兼容标准 SM2cipher DER 与旧版裸密文），使用 SM2 私钥还原会话密钥</li>
            <li>提取 SM4-CBC 初始向量与加密内容，校验 PKCS#7 填充并还原 UTF-8 原文</li>
          </ol>
        </div>

        <div class="space-y-4">
          <div class="space-y-2">
            <BaseLabel>接收方私钥 (Hex / Base64 / PKCS#8 / SEC1 PEM)</BaseLabel>
            <BaseInput
              v-model="envelopeDecryptPrivateKey"
              placeholder="请输入接收方 SM2 私钥（支持 64 位 Hex 或 PEM）..."
              class="font-mono"
            />
          </div>

          <div class="space-y-2">
            <BaseLabel>数字信封数据 (Hex / Base64 / BEGIN-END)</BaseLabel>
            <EncodedInputFormat v-model="envelopeEncoding" />
            <BaseTextarea
              v-model="envelopeDecryptInput"
              placeholder="请输入 GM/T 0010 数字信封..."
              class="font-mono text-sm"
              :rows="6"
            />
          </div>

          <BaseButton class="w-full" @click="openEnvelope">解开数字信封</BaseButton>

          <div v-if="decryptError" role="alert" class="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 break-all">
            {{ decryptError }}
          </div>

          <div v-if="envelopeDecryptResult" class="mt-8 space-y-6 border-t pt-6">
            <div class="space-y-2">
              <div class="flex justify-between items-center">
                <BaseLabel>解密出的原始内容 (Decrypted Data)</BaseLabel>
                <BaseButton size="sm" variant="ghost" @click="copyToClipboard(envelopeDecryptResult.decryptedData)">
                  <Copy class="w-4 h-4 mr-1" />复制
                </BaseButton>
              </div>
              <BaseTextarea
                readonly
                :model-value="envelopeDecryptResult.decryptedData"
                class="bg-muted font-mono text-sm"
                :rows="4"
              />
            </div>

            <details class="rounded-lg border border-border bg-muted/20 p-4">
              <summary class="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                调试详情（已恢复的 SM4 会话密钥）
              </summary>
              <div class="pt-3">
                <EncodedOutput :value="envelopeDecryptResult.sessionKey" label="恢复的 SM4 会话密钥" kind="sm4-key" :rows="2" />
              </div>
            </details>
          </div>
        </div>
      </div>
    </BaseCard>
  </div>
</template>
