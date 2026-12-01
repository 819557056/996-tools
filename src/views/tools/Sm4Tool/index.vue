<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { Copy, RefreshCw } from 'lucide-vue-next';
import useSm4Tool from './useSm4Tool';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseInput from '@/components/ui/BaseInput.vue';
import BaseTextarea from '@/components/ui/BaseTextarea.vue';
import BaseLabel from '@/components/ui/BaseLabel.vue';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import { useToast } from '@/composables/useToast';

const {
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
} = useSm4Tool();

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
</script>

<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <!-- Compact Top Bar -->
    <BaseCard class="px-4 py-3 flex-none">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2.5">
          <h1 class="text-xl font-bold leading-tight">SM4 加解密工具</h1>
          <span class="px-2 py-0.5 rounded-md bg-muted text-xs font-mono text-muted-foreground">
            128-bit · PKCS#7 · ECB / CBC
          </span>
        </div>
      </div>
      <details class="mt-1.5 text-xs text-muted-foreground">
        <summary class="cursor-pointer font-medium hover:text-foreground select-none inline-flex items-center gap-1">
          关于 SM4 国密分组算法说明
        </summary>
        <div class="mt-2 pt-2 border-t space-y-1">
          <p>SM4 是中国国家密码管理局发布的分组密码算法标准，也被称为 SMS4。</p>
          <ul class="list-disc pl-5 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-0.5">
            <li>分组长度：128 位 (16 字节)，采用 PKCS#7 填充</li>
            <li>密钥长度：128 位 (16 字节 = 32 个十六进制字符)</li>
            <li>支持模式：ECB、CBC 等</li>
            <li>ECB 模式：简单但不够安全，相同明文块产生相同密文块</li>
            <li>CBC 模式：更安全，需要 16 字节初始向量 (IV)，相同明文块产生不同密文块</li>
          </ul>
        </div>
      </details>
    </BaseCard>

    <!-- Main Side-by-Side Workbench -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- Left: SM4 Encryption -->
      <BaseCard class="p-4 flex flex-col gap-3 overflow-y-auto min-h-0 scrollbar-thin">
        <h2 class="text-base font-semibold">SM4 加密</h2>

        <div class="space-y-1.5">
          <BaseLabel>密钥 (32位十六进制字符):</BaseLabel>
          <div class="flex gap-2">
            <BaseInput
              v-model="encryptKey"
              placeholder="0123456789abcdeffedcba9876543210"
              class="font-mono"
            />
            <BaseButton size="sm" variant="outline" @click="generateRandomKey" class="whitespace-nowrap shrink-0 h-10">
              生成随机密钥
            </BaseButton>
          </div>
          <EncodedOutput :value="encryptKey.trim()" label="SM4 密钥" kind="sm4-key" collapsible :rows="2" />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="space-y-1.5" :class="encryptMode !== 'cbc' ? 'sm:col-span-2' : ''">
            <BaseLabel>加密模式:</BaseLabel>
            <BaseSelect v-model="encryptMode">
              <option v-for="opt in modeOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </BaseSelect>
          </div>

          <div v-if="encryptMode === 'cbc'" class="space-y-1.5">
            <BaseLabel>初始向量 IV:</BaseLabel>
            <div class="flex gap-2">
              <BaseInput
                v-model="encryptIv"
                placeholder="0123456789abcdeffedcba9876543210"
                class="font-mono"
              />
              <BaseButton variant="outline" size="icon" @click="generateRandomIv" title="生成随机IV" aria-label="生成随机IV" class="shrink-0">
                <RefreshCw class="w-4 h-4" />
              </BaseButton>
            </div>
            <EncodedOutput :value="encryptIv.trim()" label="初始向量 IV" kind="iv" collapsible :rows="2" />
          </div>
        </div>

        <div class="space-y-1.5">
          <BaseLabel>明文:</BaseLabel>
          <BaseTextarea
            v-model="encryptInput"
            placeholder="请输入要加密的文本"
            :rows="3"
          />
        </div>

        <div class="space-y-2 mt-auto">
          <p v-if="encryptError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">{{ encryptError }}</p>
          <EncodedOutput :value="encryptResult" label="密文" kind="ciphertext" :rows="4">
            <template #actions>
              <BaseButton size="sm" variant="outline" :disabled="!encryptResult || !!encryptError" @click="copyToDecrypt">
                复制到解密
              </BaseButton>
            </template>
          </EncodedOutput>
        </div>
      </BaseCard>

      <!-- Right: SM4 Decryption -->
      <BaseCard class="p-4 flex flex-col gap-3 overflow-y-auto min-h-0 scrollbar-thin">
        <h2 class="text-base font-semibold">SM4 解密</h2>

        <div class="space-y-1.5">
          <BaseLabel>密钥 (32位十六进制字符):</BaseLabel>
          <BaseInput
            v-model="decryptKey"
            placeholder="0123456789abcdeffedcba9876543210"
            class="font-mono"
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="space-y-1.5" :class="decryptMode !== 'cbc' ? 'sm:col-span-2' : ''">
            <BaseLabel>解密模式:</BaseLabel>
            <BaseSelect v-model="decryptMode">
              <option v-for="opt in modeOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </BaseSelect>
          </div>

          <div v-if="decryptMode === 'cbc'" class="space-y-1.5">
            <BaseLabel>初始向量 IV:</BaseLabel>
            <BaseInput
              v-model="decryptIv"
              placeholder="0123456789abcdeffedcba9876543210"
              class="font-mono"
            />
          </div>
        </div>

        <div class="space-y-1.5">
          <BaseLabel>密文 (Hex / Base64 / BEGIN-END):</BaseLabel>
          <EncodedInputFormat v-model="decryptEncoding" />
          <BaseTextarea
            v-model="decryptInput"
            placeholder="请输入要解密的密文"
            class="font-mono text-xs"
            :rows="4"
          />
        </div>

        <div class="space-y-1.5 mt-auto">
          <p v-if="decryptError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">{{ decryptError }}</p>
          <div class="flex justify-between items-center">
            <BaseLabel>明文:</BaseLabel>
            <BaseButton size="sm" variant="ghost" :disabled="!decryptResult" @click="copyToClipboard(decryptResult)">
              <Copy class="w-4 h-4 mr-1" /> 复制
            </BaseButton>
          </div>
          <BaseTextarea
            readonly
            :model-value="decryptResult"
            class="bg-muted text-sm"
            :rows="4"
          />
        </div>
      </BaseCard>
    </div>
  </div>
</template>
