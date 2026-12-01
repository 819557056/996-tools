<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue';
import EncodedInputFormat from '@/components/crypto/EncodedInputFormat.vue';
import { ArrowRight, ShieldCheck, ShieldAlert } from 'lucide-vue-next';
import useSm2Sign from './useSm2Sign';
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
  doSign,
  doVerify,
  copyToVerify,
  p7Mode,
  p7Certificate,
  p7IncludeSigningTime,
  verifyDetectedFormat,
  verifySigningTime,
} = useSm2Sign();

const toast = useToast();

const handleCopyToVerify = () => {
  if (!signOutput.value || signError.value) return;
  copyToVerify();
  toast.success('已复制到验签输入框');
};
</script>

<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <!-- Compact Top Key Bar -->
    <BaseCard class="px-4 py-3 flex-none space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <h1 class="text-xl font-bold leading-tight">SM2 签名验签</h1>

        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center space-x-1.5 cursor-pointer">
            <input
              type="checkbox"
              v-model="useSm3Hash"
              :disabled="signatureFormat === 'p7'"
              class="accent-primary h-4 w-4"
            />
            <span class="text-xs sm:text-sm font-medium">启用 SM3 + ZA 预处理</span>
          </label>
          <div class="flex items-center gap-1.5">
            <BaseLabel class="whitespace-nowrap shrink-0 text-xs">用户标识 (userId):</BaseLabel>
            <BaseInput
              v-model="userId"
              :disabled="!useSm3Hash && signatureFormat !== 'p7'"
              placeholder="1234567812345678"
              class="font-mono text-xs h-8 w-40 sm:w-44"
            />
          </div>
          <BaseButton size="sm" variant="outline" @click="generateKeyPair">生成密钥对</BaseButton>
        </div>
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
      <!-- Left: Sign -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3 min-h-0 scrollbar-thin">
        <h2 class="text-base font-semibold flex items-center gap-2">
          签名区
        </h2>

        <div class="space-y-1.5">
          <BaseLabel>待签名内容</BaseLabel>
          <BaseTextarea
            v-model="signInput"
            placeholder="请输入需要签名的内容..."
            :rows="3"
          />
        </div>

        <div class="space-y-1">
          <BaseLabel class="text-xs">签名格式</BaseLabel>
          <div class="flex flex-wrap gap-3 px-2.5 py-1.5 bg-muted/50 rounded-md">
            <label class="flex items-center space-x-1.5 cursor-pointer">
              <input type="radio" v-model="signatureFormat" value="hex" class="accent-primary" />
              <span class="text-xs sm:text-sm">Hex (原始格式)</span>
            </label>
            <label class="flex items-center space-x-1.5 cursor-pointer">
              <input type="radio" v-model="signatureFormat" value="asn1" class="accent-primary" />
              <span class="text-xs sm:text-sm">ASN.1 DER (P1)</span>
            </label>
            <label class="flex items-center space-x-1.5 cursor-pointer">
              <input type="radio" v-model="signatureFormat" value="p7" class="accent-primary" />
              <span class="text-xs sm:text-sm">P7 SignedData</span>
            </label>
          </div>
        </div>

        <!-- P7 Advanced Configuration -->
        <div v-if="signatureFormat === 'p7'" class="border border-border rounded-lg p-3 space-y-2.5 bg-muted/30">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-medium text-xs sm:text-sm">P7 高级配置</h3>
            <div class="flex items-center space-x-1.5">
              <input type="checkbox" v-model="p7IncludeSigningTime" id="p7IncludeTime" class="rounded border-gray-300 text-primary focus:ring-primary h-3.5 w-3.5" />
              <label for="p7IncludeTime" class="text-xs font-medium leading-none cursor-pointer">包含签名时间</label>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-4">
            <BaseLabel class="text-xs shrink-0">模式:</BaseLabel>
            <label class="flex items-center space-x-1.5 cursor-pointer">
              <input type="radio" v-model="p7Mode" value="attached" class="accent-primary" />
              <span class="text-xs sm:text-sm">Attached (消息嵌入)</span>
            </label>
            <label class="flex items-center space-x-1.5 cursor-pointer">
              <input type="radio" v-model="p7Mode" value="detached" class="accent-primary" />
              <span class="text-xs sm:text-sm">Detached (消息分离)</span>
            </label>
          </div>

          <div class="space-y-1">
            <BaseLabel class="text-xs">证书 (可选)</BaseLabel>
            <BaseTextarea
              v-model="p7Certificate"
              placeholder="-----BEGIN CERTIFICATE-----..."
              class="font-mono text-xs"
              :rows="4"
            />
            <EncodedOutput v-if="p7Certificate" :value="p7Certificate" label="证书" kind="certificate" source-encoding="pem" collapsible />
          </div>
        </div>

        <BaseButton class="w-full flex-none" @click="doSign">生成签名</BaseButton>

        <div class="space-y-2 mt-auto">
          <EncodedOutput :value="signOutput" label="签名结果" :kind="signResultKind" source-encoding="auto" :rows="4">
            <template #actions>
              <BaseButton size="sm" variant="outline" :disabled="!signOutput || !!signError" @click="handleCopyToVerify">
                <ArrowRight class="w-4 h-4 mr-1" />去验签
              </BaseButton>
            </template>
          </EncodedOutput>
          <div v-if="signError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">
            {{ signError }}
          </div>
        </div>
      </BaseCard>

      <!-- Right: Verify -->
      <BaseCard class="p-4 overflow-y-auto flex flex-col gap-3 min-h-0 scrollbar-thin">
        <h2 class="text-base font-semibold flex items-center gap-2">
          验签区
        </h2>

        <div class="space-y-1.5">
          <BaseLabel>原始内容 <span class="text-xs text-muted-foreground font-normal">(P7 Detached 模式必填)</span></BaseLabel>
          <BaseTextarea
            v-model="verifyMessage"
            placeholder="请输入原始内容..."
            :rows="2"
          />
        </div>

        <div class="space-y-1.5">
          <BaseLabel>签名值 (Hex / Base64 / BEGIN-END)</BaseLabel>
          <EncodedInputFormat v-model="verifyEncoding" />
          <BaseTextarea
            v-model="verifySignature"
            placeholder="请输入签名值..."
            class="font-mono text-xs"
            :rows="3"
          />
        </div>

        <BaseButton class="w-full flex-none" variant="outline" @click="doVerify">验证签名</BaseButton>

        <div class="flex-1 flex flex-col gap-1.5 min-h-0">
          <BaseLabel>验证结果</BaseLabel>
          <div v-if="verifyError" role="alert" class="text-sm text-red-600 dark:text-red-400 break-all">
            {{ verifyError }}
          </div>
          <div
            v-if="verifyResult !== null"
            class="flex-1 min-h-[110px] flex flex-col items-center justify-center p-4 rounded-lg border text-base font-medium transition-colors duration-300"
            :class="verifyResult ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'"
          >
            <component :is="verifyResult ? ShieldCheck : ShieldAlert" class="w-7 h-7 mb-1.5" />
            <span>{{ verifyResult ? '验证通过 (Signature Valid)' : '验证失败 (Signature Invalid)' }}</span>

            <div class="mt-3 text-xs sm:text-sm text-center space-y-1 w-full border-t border-current/20 pt-2" v-if="verifyDetectedFormat || verifySigningTime">
              <div v-if="verifyDetectedFormat" class="flex justify-between gap-4">
                <span class="opacity-80">格式:</span>
                <span class="font-semibold">{{ verifyDetectedFormat }}</span>
              </div>
              <div v-if="verifySigningTime" class="flex justify-between gap-4">
                <span class="opacity-80">签名时间:</span>
                <span class="font-semibold">{{ verifySigningTime.toLocaleString() }}</span>
              </div>
            </div>
          </div>
          <div v-else class="flex-1 min-h-[110px] flex flex-col items-center justify-center rounded-lg border border-dashed bg-muted/30 text-muted-foreground">
            <span class="text-sm">点击"验证签名"查看结果</span>
          </div>
        </div>
      </BaseCard>
    </div>
  </div>
</template>
