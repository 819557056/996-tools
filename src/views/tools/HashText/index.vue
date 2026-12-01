<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Input, Encoding & Security Notes -->
    <BaseCard class="lg:col-span-5 p-5 flex flex-col gap-4 min-h-0 overflow-y-auto scrollbar-thin">
      <div class="flex flex-wrap justify-between items-start gap-3 flex-none">
        <div>
          <h1 class="text-xl font-bold mb-1">{{ t('tools.hashTextGenerator.title') }}</h1>
          <p class="text-xs text-muted-foreground">
            {{ t('tools.hashTextGenerator.description') }}
          </p>
        </div>
        <BaseButton
          variant="outline"
          size="sm"
          type="button"
          :disabled="!input"
          @click="clearInput"
        >
          <X class="h-4 w-4 mr-1.5" />{{ tr('清空', 'Clear') }}
        </BaseButton>
      </div>

      <!-- Input Textarea -->
      <div class="flex-1 flex flex-col gap-2 min-h-[180px]">
        <BaseLabel>{{ tr('输入文本', 'Input text') }}</BaseLabel>
        <BaseTextarea
          v-model="input"
          :placeholder="tr('输入要计算摘要哈希的文本…', 'Enter text to hash…')"
          class="flex-1 min-h-[160px] resize-none"
        />
      </div>

      <!-- Output Encoding Selector -->
      <div class="space-y-1.5 flex-none border-t pt-3">
        <BaseLabel class="block">{{ t('tools.hashTextGenerator.outputFormat') }}</BaseLabel>
        <BaseSelect v-model="encoding">
          <option v-for="opt in encodingOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </BaseSelect>
        <p class="text-xs text-muted-foreground">
          {{ t('tools.hashTextGenerator.outputFormatDesc') }}
        </p>
      </div>

      <!-- Compact Footer Security & FIPS-202 vs Keccak Note -->
      <div class="pt-3 border-t text-xs text-muted-foreground space-y-1.5 flex-none">
        <p>
          <strong>{{ t('tools.hashTextGenerator.supportedAlgos') }}</strong> {{ algoNames.join(', ') }}
        </p>
        <p>
          {{ tr('注：SHA3-256 与 SHA3-512 严格遵循 NIST FIPS 202 (0x06 填充) 标准；以太坊等早期生态使用的 0x01 填充变体单独列为 Keccak-512。', 'Note: SHA3-256 and SHA3-512 strictly follow NIST FIPS 202 (0x06 domain padding); the pre-standard 0x01 Keccak variant is listed separately as Keccak-512.') }}
        </p>
        <p class="text-orange-600 dark:text-orange-400">
          <strong>{{ t('tools.hashTextGenerator.securityNote') }}</strong> {{ t('tools.hashTextGenerator.securityWarning') }}
        </p>
      </div>
    </BaseCard>

    <!-- Right Column: All 10 Hash Digests -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 min-h-0 overflow-hidden">
      <div class="flex items-center justify-between gap-2 flex-none pb-2 border-b">
        <h2 class="font-semibold text-sm">
          {{ tr('哈希计算结果', 'Hash Digests') }}
        </h2>
        <span class="px-2.5 py-0.5 text-xs font-mono rounded-full bg-muted text-muted-foreground">
          {{ encoding }}
        </span>
      </div>

      <div class="flex-1 overflow-y-auto min-h-0 space-y-2.5 pr-1 scrollbar-thin">
        <div v-for="algo in algoNames" :key="algo" class="flex items-center gap-2.5">
          <BaseLabel class="w-24 sm:w-28 flex-shrink-0 text-right font-mono text-xs sm:text-sm">
            {{ algo }}
          </BaseLabel>
          <div class="relative flex-1 min-w-0">
            <input
              :value="hashes[algo]"
              readonly
              class="flex h-9 w-full rounded-md border border-input bg-muted/50 px-3 py-1 text-xs sm:text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono text-ellipsis overflow-hidden whitespace-nowrap"
              :placeholder="tr('等待输入…', 'Waiting for input…')"
            />
          </div>
          <BaseButton
            variant="outline"
            size="sm"
            type="button"
            class="flex-shrink-0 px-2.5"
            @click="copyToClipboard(hashes[algo])"
            :disabled="!hashes[algo]"
            :title="tr('复制结果', 'Copy hash')"
            :aria-label="`${tr('复制', 'Copy')} ${algo}`"
          >
            <Clipboard class="h-4 w-4" />
          </BaseButton>
        </div>
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Clipboard, X } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useHashText } from './useHashText'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const {
  input,
  encoding,
  algoNames,
  hashes,
  clearInput,
  copyToClipboard,
} = useHashText()

const encodingOptions = computed(() => [
  { label: tr('十六进制 Hex (Base 16)', 'Hexadecimal (base 16)'), value: 'Hex' },
  { label: tr('二进制 Binary (Base 2)', 'Binary (base 2)'), value: 'Bin' },
  { label: tr('Base64 标准编码', 'Base64 (base 64)'), value: 'Base64' },
  { label: tr('Base64URL (URL 安全)', 'Base64url (url safe)'), value: 'Base64url' },
])
</script>
