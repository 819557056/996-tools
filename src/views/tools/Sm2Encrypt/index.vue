<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { Copy, ArrowRight } from 'lucide-vue-next';
import useSm2Encrypt from './useSm2Encrypt';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseTextarea from '@/components/ui/BaseTextarea.vue';
import BaseLabel from '@/components/ui/BaseLabel.vue';
import { useToast } from '@/composables/useToast';

const {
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
} = useSm2Encrypt();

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

const handleCopyToDecrypt = () => {
  if (!encryptOutput.value || encryptError.value) return;
  copyToDecrypt();
  toast.success('已复制到解密输入框');
};
</script>

<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <!-- Compact Top Key Bar -->
    <BaseCard class="px-4 py-3 flex-none space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h1 class="text-xl font-bold leading-tight">SM2 加密解密</h1>
        <BaseButton size="sm" variant="outline" @click="generateKeyPair">生成密钥对</BaseButton>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="space-y-1">
          <BaseLabel class="text-xs">公钥 (Hex / Base64 / SPKI PEM)</BaseLabel>
          <BaseTextarea
            v-model="publicKey"
            placeholder="请输入 130/128 位 Hex 公钥或 SPKI PEM..."
            class="font-mono text-xs"
            :rows="2"
          />
          <EncodedOutput v-if="publicKey" :value="normalizedPublicKey" label="公钥" kind="sm2-public" collapsible :rows="2" />
        </div>
        <div class="space-y-1">
          <BaseLabel class="text-xs">私钥 (Hex / Base64 / PKCS#8 / SEC1 PEM)</BaseLabel>
          <BaseTextarea
            v-model="privateKey"
            placeholder="请输入 64 位 Hex 私钥或 PKCS#8 / SEC1 PEM..."
            class="font-mono text-xs"
            :rows="2"
          />
          <EncodedOutput v-if="privateKey" :value="normalizedPrivateKey" label="私钥" kind="sm2-private" collapsible :rows="2" />
        </div>
      </div>
    </BaseCard>

    <!-- Main 2-Column Grid -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- Left: Encrypt -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3 min-h-0 scrollbar-thin">
        <h2 class="text-base font-semibold flex items-center gap-2">
          加密区
        </h2>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div class="space-y-1">
            <BaseLabel class="text-xs">加密模式</BaseLabel>
            <div class="flex flex-wrap gap-3 px-2.5 py-1.5 bg-muted/50 rounded-md">
              <label class="flex items-center space-x-1.5 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="1" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C3C2 (新标准)</span>
              </label>
              <label class="flex items-center space-x-1.5 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="0" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C2C3 (旧标准)</span>
              </label>
            </div>
          </div>

          <div class="space-y-1">
            <BaseLabel class="text-xs">输出格式</BaseLabel>
            <div class="flex flex-wrap gap-3 px-2.5 py-1.5 bg-muted/50 rounded-md">
              <label class="flex items-center space-x-1.5 cursor-pointer">
                <input type="radio" v-model="outputFormat" value="hex" class="accent-primary" />
                <span class="text-xs sm:text-sm">Hex (原始格式)</span>
              </label>
              <label class="flex items-center space-x-1.5 cursor-pointer">
                <input type="radio" v-model="outputFormat" value="asn1" class="accent-primary" />
                <span class="text-xs sm:text-sm">ASN.1 DER</span>
              </label>
            </div>
          </div>
        </div>

        <div class="space-y-1.5">
          <BaseLabel>待加密内容</BaseLabel>
          <BaseTextarea
            v-model="encryptInput"
            placeholder="请输入需要加密的内容..."
            :rows="3"
          />
        </div>

        <BaseButton class="w-full flex-none" @click="doEncrypt">执行加密</BaseButton>

        <div class="space-y-2 mt-auto">
          <EncodedOutput :value="encryptOutput" label="加密结果" kind="ciphertext" :rows="4">
            <template #actions>
              <BaseButton size="sm" variant="outline" :disabled="!encryptOutput || !!encryptError" @click="handleCopyToDecrypt">
                <ArrowRight class="w-4 h-4 mr-1" />去解密
              </BaseButton>
            </template>
          </EncodedOutput>
          <div v-if="encryptError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">
            {{ encryptError }}
          </div>
        </div>
      </BaseCard>

      <!-- Right: Decrypt -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3 min-h-0 scrollbar-thin">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-semibold">解密区</h2>
          <span class="px-2 py-0.5 rounded bg-muted/70 text-xs text-muted-foreground">
            当前模式: {{ cipherMode === 1 ? 'C1C3C2' : 'C1C2C3' }} (支持原始 / 04前缀 / ASN.1 DER)
          </span>
        </div>

        <div class="space-y-1.5">
          <BaseLabel>密文 (Hex / Base64 / BEGIN-END)</BaseLabel>
          <EncodedInputFormat v-model="decryptEncoding" />
          <BaseTextarea
            v-model="decryptInput"
            placeholder="请输入需要解密的密文..."
            class="font-mono text-xs"
            :rows="3"
          />
        </div>

        <BaseButton class="w-full flex-none" variant="outline" @click="doDecrypt">执行解密</BaseButton>

        <div class="space-y-1.5 mt-auto">
          <div class="flex justify-between items-center">
            <BaseLabel>解密结果</BaseLabel>
            <BaseButton size="sm" variant="ghost" :disabled="!decryptOutput" @click="copyToClipboard(decryptOutput)">
              <Copy class="w-4 h-4 mr-1" /> 复制
            </BaseButton>
          </div>
          <BaseTextarea
            readonly
            :model-value="decryptOutput"
            class="bg-muted text-sm"
            :rows="4"
          />
          <div v-if="decryptError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">
            {{ decryptError }}
          </div>
        </div>
      </BaseCard>
    </div>
  </div>
</template>
