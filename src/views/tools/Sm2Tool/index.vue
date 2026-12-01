<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { Copy, ShieldCheck, ShieldAlert } from 'lucide-vue-next';
import useSm2Tool from './useSm2Tool';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseInput from '@/components/ui/BaseInput.vue';
import BaseTextarea from '@/components/ui/BaseTextarea.vue';
import BaseLabel from '@/components/ui/BaseLabel.vue';
import { useToast } from '@/composables/useToast';

const {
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
} = useSm2Tool();

const modeOptions = [
  { value: 'encrypt', label: '加密' },
  { value: 'decrypt', label: '解密' },
  { value: 'sign', label: '签名' },
  { value: 'verify', label: '验签' },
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
</script>

<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <!-- Compact Top Key Bar -->
    <BaseCard class="px-4 py-3 flex-none space-y-2.5">
      <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-2.5">
        <h1 class="text-xl font-bold leading-tight">SM2 国密算法工具</h1>
        <div class="flex flex-wrap items-center gap-2.5">
          <BaseButton size="sm" variant="outline" @click="generateKeyPair">生成密钥对</BaseButton>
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

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="space-y-1">
          <BaseLabel class="text-xs">公钥 (Hex / Base64 / SPKI PEM)</BaseLabel>
          <BaseTextarea
            v-model="publicKey"
            placeholder="请输入公钥..."
            class="font-mono text-xs"
            :rows="2"
          />
          <EncodedOutput v-if="publicKey" :value="normalizedPublicKey" label="公钥" kind="sm2-public" collapsible :rows="2" />
        </div>
        <div class="space-y-1">
          <BaseLabel class="text-xs">私钥 (Hex / Base64 / PKCS#8 / SEC1 PEM)</BaseLabel>
          <BaseTextarea
            v-model="privateKey"
            placeholder="请输入私钥..."
            class="font-mono text-xs"
            :rows="2"
          />
          <EncodedOutput v-if="privateKey" :value="normalizedPrivateKey" label="私钥" kind="sm2-private" collapsible :rows="2" />
        </div>
      </div>
    </BaseCard>

    <!-- Main 2-Column Grid -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- Left Card: Input & Parameters -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3.5 min-h-0 scrollbar-thin">
        <template v-if="operationMode === 'encrypt'">
          <h2 class="text-base font-semibold">加密输入</h2>
          <div class="space-y-1.5">
            <BaseLabel class="text-xs">加密模式</BaseLabel>
            <div class="flex gap-4 px-2.5 py-1.5 bg-muted/50 rounded-md">
              <label class="flex items-center space-x-2 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="1" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C3C2 (新标准)</span>
              </label>
              <label class="flex items-center space-x-2 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="0" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C2C3 (旧标准)</span>
              </label>
            </div>
          </div>
          <div class="flex-1 flex flex-col gap-1.5 min-h-[140px]">
            <BaseLabel>待加密内容</BaseLabel>
            <BaseTextarea
              v-model="encryptInput"
              placeholder="请输入需要加密的内容..."
              :rows="5"
              class="flex-1 min-h-[110px]"
            />
          </div>
          <BaseButton class="w-full flex-none" @click="doEncrypt">执行加密</BaseButton>
        </template>

        <template v-else-if="operationMode === 'decrypt'">
          <h2 class="text-base font-semibold">解密输入</h2>
          <div class="space-y-1.5">
            <BaseLabel class="text-xs">加密模式</BaseLabel>
            <div class="flex gap-4 px-2.5 py-1.5 bg-muted/50 rounded-md">
              <label class="flex items-center space-x-2 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="1" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C3C2 (新标准)</span>
              </label>
              <label class="flex items-center space-x-2 cursor-pointer">
                <input type="radio" v-model="cipherMode" :value="0" class="accent-primary" />
                <span class="text-xs sm:text-sm">C1C2C3 (旧标准)</span>
              </label>
            </div>
          </div>
          <div class="flex-1 flex flex-col gap-1.5 min-h-[140px]">
            <BaseLabel>密文 (Hex / Base64 / BEGIN-END)</BaseLabel>
            <EncodedInputFormat v-model="decryptEncoding" />
            <BaseTextarea
              v-model="decryptInput"
              placeholder="请输入需要解密的密文..."
              class="flex-1 min-h-[110px] font-mono text-xs"
              :rows="5"
            />
          </div>
          <BaseButton class="w-full flex-none" @click="doDecrypt">执行解密</BaseButton>
        </template>

        <template v-else-if="operationMode === 'sign'">
          <h2 class="text-base font-semibold">签名输入</h2>
          <div class="p-2.5 rounded-md bg-muted/40 space-y-2">
            <label class="flex items-center space-x-2 cursor-pointer">
              <input type="checkbox" v-model="useSm3Hash" class="accent-primary h-4 w-4" />
              <span class="text-xs sm:text-sm">启用 SM3 + ZA 预处理 (标准默认)</span>
            </label>
            <div v-if="useSm3Hash" class="flex items-center gap-2">
              <BaseLabel class="whitespace-nowrap shrink-0 text-xs">userId:</BaseLabel>
              <BaseInput v-model="userId" placeholder="1234567812345678" class="font-mono text-xs h-8" />
            </div>
          </div>
          <div class="flex-1 flex flex-col gap-1.5 min-h-[140px]">
            <BaseLabel>待签名内容</BaseLabel>
            <BaseTextarea
              v-model="signInput"
              placeholder="请输入需要签名的内容..."
              :rows="5"
              class="flex-1 min-h-[110px]"
            />
          </div>
          <BaseButton class="w-full flex-none" @click="doSign">生成签名</BaseButton>
        </template>

        <template v-else>
          <h2 class="text-base font-semibold">验签输入</h2>
          <div class="p-2.5 rounded-md bg-muted/40 space-y-2">
            <label class="flex items-center space-x-2 cursor-pointer">
              <input type="checkbox" v-model="useSm3Hash" class="accent-primary h-4 w-4" />
              <span class="text-xs sm:text-sm">启用 SM3 + ZA 预处理 (标准默认)</span>
            </label>
            <div v-if="useSm3Hash" class="flex items-center gap-2">
              <BaseLabel class="whitespace-nowrap shrink-0 text-xs">userId:</BaseLabel>
              <BaseInput v-model="userId" placeholder="1234567812345678" class="font-mono text-xs h-8" />
            </div>
          </div>
          <div class="space-y-1.5">
            <BaseLabel>原始内容</BaseLabel>
            <BaseTextarea
              v-model="verifyMessage"
              placeholder="请输入原始内容..."
              :rows="2"
            />
          </div>
          <div class="flex-1 flex flex-col gap-1.5 min-h-[120px]">
            <BaseLabel>签名值 (Hex / Base64 / BEGIN-END)</BaseLabel>
            <EncodedInputFormat v-model="verifyEncoding" />
            <BaseTextarea
              v-model="verifySignature"
              placeholder="请输入签名值..."
              class="flex-1 min-h-[90px] font-mono text-xs"
              :rows="3"
            />
          </div>
          <BaseButton class="w-full flex-none" @click="doVerify">验证签名</BaseButton>
        </template>
      </BaseCard>

      <!-- Right Card: Output / Verification Result -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3.5 min-h-0 scrollbar-thin">
        <template v-if="operationMode === 'encrypt'">
          <h2 class="text-base font-semibold">加密输出</h2>
          <EncodedOutput :value="encryptOutput" label="加密结果" kind="ciphertext" :rows="8">
            <template #actions>
              <BaseButton size="sm" variant="outline" :disabled="!encryptOutput || !!encryptError" @click="copyToDecrypt">去解密</BaseButton>
            </template>
          </EncodedOutput>
          <p v-if="encryptError" role="alert" class="text-red-600 dark:text-red-400 text-sm break-all">{{ encryptError }}</p>
        </template>

        <template v-else-if="operationMode === 'decrypt'">
          <div class="flex justify-between items-center">
            <h2 class="text-base font-semibold">解密结果</h2>
            <BaseButton size="sm" variant="ghost" :disabled="!decryptOutput" @click="copyToClipboard(decryptOutput)">
              <Copy class="w-4 h-4 mr-1" /> 复制
            </BaseButton>
          </div>
          <BaseTextarea
            readonly
            :model-value="decryptOutput"
            class="flex-1 min-h-[160px] bg-muted text-sm"
            :rows="8"
          />
          <p v-if="decryptError" role="alert" class="text-red-600 dark:text-red-400 text-sm break-all">{{ decryptError }}</p>
        </template>

        <template v-else-if="operationMode === 'sign'">
          <h2 class="text-base font-semibold">签名输出</h2>
          <EncodedOutput :value="signOutput" label="签名结果" kind="signature" :rows="8">
            <template #actions>
              <BaseButton size="sm" variant="outline" :disabled="!signOutput || !!signError" @click="copyToVerify">去验签</BaseButton>
            </template>
          </EncodedOutput>
          <p v-if="signError" role="alert" class="text-red-600 dark:text-red-400 text-sm break-all">{{ signError }}</p>
        </template>

        <template v-else>
          <h2 class="text-base font-semibold">验证结果</h2>
          <p v-if="verifyError" role="alert" class="text-red-600 dark:text-red-400 text-sm break-all">{{ verifyError }}</p>
          <div
            v-if="verifyResult !== null"
            class="flex-1 min-h-[160px] flex flex-col items-center justify-center rounded-lg border text-lg font-medium p-6"
            :class="verifyResult ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'"
          >
            <component :is="verifyResult ? ShieldCheck : ShieldAlert" class="w-8 h-8 mb-2" />
            <span>{{ verifyResult ? '验证通过 (Signature Valid)' : '验证失败 (Signature Invalid)' }}</span>
          </div>
          <div v-else class="flex-1 min-h-[160px] flex items-center justify-center rounded-lg border border-dashed bg-muted/30 text-muted-foreground">
            等待验证...
          </div>
        </template>
      </BaseCard>
    </div>
  </div>
</template>
