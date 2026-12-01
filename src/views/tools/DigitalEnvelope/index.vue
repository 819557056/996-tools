<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { Copy, ArrowRight, KeyRound, Mail, Unlock } from 'lucide-vue-next';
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

const modeOptions = [
  { value: 'envelope', label: '数字信封' },
  { value: 'envelope-decrypt', label: '解数字信封' },
] as const;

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
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <!-- Compact Top Bar -->
    <BaseCard class="px-4 py-3 flex-none">
      <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div class="min-w-0">
          <h1 class="text-xl font-bold leading-tight">数字信封工具</h1>
          <p class="text-xs text-muted-foreground mt-0.5">
            基于 GM/T 0010 标准的 SM2 + SM4 数字信封封装与解封
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5 shrink-0">
          <BaseButton size="sm" variant="outline" @click="handleGenerateKeys">
            <KeyRound class="w-4 h-4 mr-1.5" />生成测试密钥对
          </BaseButton>
          <div class="flex bg-muted rounded-lg p-1">
            <button
              v-for="mode in modeOptions"
              :key="mode.value"
              type="button"
              @click="operationMode = mode.value"
              :class="[
                'px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-all',
                operationMode === mode.value
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              ]"
            >
              {{ mode.label }}
            </button>
          </div>
        </div>
      </div>
    </BaseCard>

    <!-- Main Side-by-Side Workbench -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
      <!-- Left Card: Input & Controls -->
      <BaseCard class="lg:col-span-5 p-4 flex flex-col gap-3.5 overflow-y-auto min-h-0 scrollbar-thin">
        <template v-if="operationMode === 'envelope'">
          <div class="space-y-1.5 flex-none">
            <BaseLabel>接收方公钥 (Hex / Base64 / SPKI PEM)</BaseLabel>
            <BaseInput
              v-model="envelopePublicKey"
              placeholder="请输入接收方 SM2 公钥（支持 130/128 位 Hex 或 SPKI PEM）..."
              class="font-mono"
            />
          </div>

          <div class="flex-1 flex flex-col gap-1.5 min-h-[150px]">
            <BaseLabel>待加密数据</BaseLabel>
            <BaseTextarea
              v-model="envelopeData"
              placeholder="请输入需要加密的数据..."
              :rows="5"
              class="flex-1 min-h-[120px]"
            />
          </div>

          <BaseButton class="w-full flex-none" @click="generateEnvelope">生成数字信封</BaseButton>

          <div
            v-if="envelopeError"
            role="alert"
            class="flex-none p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 break-all"
          >
            {{ envelopeError }}
          </div>

          <details class="flex-none rounded-lg bg-blue-50/80 dark:bg-blue-950/30 px-3.5 py-2.5 text-xs text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
            <summary class="cursor-pointer font-semibold select-none">
              数字信封流程 (GM/T 0010)
            </summary>
            <ol class="list-decimal list-inside space-y-1 mt-2 leading-relaxed">
              <li>使用安全随机数生成 128 位 (16 字节) SM4 会话密钥</li>
              <li>使用 SM4-CBC (OID 1.2.156.10197.1.104.2) 加密业务数据</li>
              <li>使用接收方 SM2 公钥加密 16 字节会话密钥并编码为标准 SM2cipher ASN.1 DER</li>
              <li>封装并输出标准 GM/T 0010 EnvelopedData 数字信封</li>
            </ol>
          </details>
        </template>

        <template v-else>
          <div class="space-y-1.5 flex-none">
            <BaseLabel>接收方私钥 (Hex / Base64 / PKCS#8 / SEC1 PEM)</BaseLabel>
            <BaseInput
              v-model="envelopeDecryptPrivateKey"
              placeholder="请输入接收方 SM2 私钥（支持 64 位 Hex 或 PEM）..."
              class="font-mono"
            />
          </div>

          <div class="flex-1 flex flex-col gap-1.5 min-h-[180px]">
            <BaseLabel>数字信封数据 (Hex / Base64 / BEGIN-END)</BaseLabel>
            <EncodedInputFormat v-model="envelopeEncoding" />
            <BaseTextarea
              v-model="envelopeDecryptInput"
              placeholder="请输入 GM/T 0010 数字信封..."
              class="flex-1 min-h-[140px] font-mono text-xs"
              :rows="6"
            />
          </div>

          <BaseButton class="w-full flex-none" @click="openEnvelope">解开数字信封</BaseButton>

          <div
            v-if="decryptError"
            role="alert"
            class="flex-none p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 break-all"
          >
            {{ decryptError }}
          </div>

          <details class="flex-none rounded-lg bg-blue-50/80 dark:bg-blue-950/30 px-3.5 py-2.5 text-xs text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60">
            <summary class="cursor-pointer font-semibold select-none">
              解数字信封流程 (GM/T 0010)
            </summary>
            <ol class="list-decimal list-inside space-y-1 mt-2 leading-relaxed">
              <li>解析 GM/T 0010 EnvelopedData ASN.1 结构</li>
              <li>提取 EncryptedKey（兼容标准 SM2cipher DER 与旧版裸密文），使用 SM2 私钥还原会话密钥</li>
              <li>提取 SM4-CBC 初始向量与加密内容，校验 PKCS#7 填充并还原 UTF-8 原文</li>
            </ol>
          </details>
        </template>
      </BaseCard>

      <!-- Right Card: Result Output -->
      <BaseCard class="lg:col-span-7 p-4 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
        <div class="flex items-center justify-between gap-2 flex-none">
          <h2 class="text-base font-semibold">
            {{ operationMode === 'envelope' ? '生成结果' : '解封结果' }}
          </h2>
          <span class="text-xs text-muted-foreground font-mono">
            {{ operationMode === 'envelope' ? 'GM/T 0010 EnvelopedData' : 'UTF-8 Plaintext' }}
          </span>
        </div>

        <!-- Envelope Mode Output -->
        <template v-if="operationMode === 'envelope'">
          <div
            v-if="!envelopeResult"
            class="flex-1 flex flex-col items-center justify-center text-muted-foreground border border-dashed rounded-lg p-6 text-center min-h-[220px]"
          >
            <Mail class="w-9 h-9 mb-2.5 opacity-45" />
            <p class="text-sm font-medium text-foreground/80">尚未生成数字信封</p>
            <p class="text-xs mt-1 max-w-md">
              在左侧填写接收方 SM2 公钥与待加密明文（或点击右上角「生成测试密钥对」），点击「生成数字信封」后将在此展示 GM/T 0010 EnvelopedData 结构与会话密钥详情。
            </p>
          </div>

          <div v-else class="space-y-4">
            <EncodedOutput :value="envelopeResult.asn1" label="GM/T 0010 数字信封" kind="envelope" :rows="7">
              <template #actions>
                <BaseButton size="sm" variant="outline" @click="handleCopyToDecrypt">
                  <ArrowRight class="w-4 h-4 mr-1" />复制到解密
                </BaseButton>
              </template>
            </EncodedOutput>

            <details class="rounded-lg border border-border bg-muted/20 p-3.5">
              <summary class="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground select-none">
                调试详情（会话密钥与中间密文）
              </summary>
              <div class="grid gap-3.5 pt-3">
                <EncodedOutput :value="envelopeResult.sessionKey" label="SM4 会话密钥 (16 字节)" kind="sm4-key" :rows="2" />
                <EncodedOutput :value="envelopeResult.encryptedSessionKey" label="加密后的会话密钥 (SM2cipher DER)" kind="ciphertext" :rows="3" />
                <EncodedOutput :value="envelopeResult.encryptedData" label="SM4-CBC 密文数据" kind="ciphertext" :rows="4" />
              </div>
            </details>
          </div>
        </template>

        <!-- Decrypt Mode Output -->
        <template v-else>
          <div
            v-if="!envelopeDecryptResult"
            class="flex-1 flex flex-col items-center justify-center text-muted-foreground border border-dashed rounded-lg p-6 text-center min-h-[220px]"
          >
            <Unlock class="w-9 h-9 mb-2.5 opacity-45" />
            <p class="text-sm font-medium text-foreground/80">等待解开数字信封</p>
            <p class="text-xs mt-1 max-w-md">
              在左侧输入接收方 SM2 私钥与 GM/T 0010 数字信封数据，点击「解开数字信封」后将在此显示还原的明文及恢复出的 SM4 会话密钥。
            </p>
          </div>

          <div v-else class="space-y-4">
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
                :rows="7"
              />
            </div>

            <details class="rounded-lg border border-border bg-muted/20 p-3.5">
              <summary class="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground select-none">
                调试详情（已恢复的 SM4 会话密钥）
              </summary>
              <div class="pt-3">
                <EncodedOutput :value="envelopeDecryptResult.sessionKey" label="恢复的 SM4 会话密钥" kind="sm4-key" :rows="2" />
              </div>
            </details>
          </div>
        </template>
      </BaseCard>
    </div>
  </div>
</template>
