<template>
  <div class="max-w-4xl">
    <BaseCard class="p-6">
      <div class="mb-6 flex flex-wrap justify-between items-start gap-4">
        <div>
          <h1 class="text-2xl font-bold mb-2">{{ t('tools.hashTextGenerator.title') }}</h1>
          <p class="text-sm text-muted-foreground">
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

      <div class="space-y-6">
        <!-- Input -->
        <div class="space-y-2">
          <BaseLabel>{{ tr('输入文本', 'Input text') }}</BaseLabel>
          <BaseTextarea
            v-model="input"
            :placeholder="tr('输入要计算摘要哈希的文本…', 'Enter text to hash…')"
            :rows="4"
            autosize
          />
        </div>

        <div class="border-t pt-4">
          <!-- Encoding Select -->
          <div class="mb-6 max-w-xs">
            <BaseLabel class="mb-2 block">{{ t('tools.hashTextGenerator.outputFormat') }}</BaseLabel>
            <BaseSelect v-model="encoding">
              <option v-for="opt in encodingOptions" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </BaseSelect>
            <p class="text-xs text-muted-foreground mt-1">
              {{ t('tools.hashTextGenerator.outputFormatDesc') }}
            </p>
          </div>

          <!-- Hashes List -->
          <div class="space-y-3">
            <div v-for="algo in algoNames" :key="algo" class="flex items-center gap-3">
              <BaseLabel class="w-28 flex-shrink-0 text-right font-mono text-xs sm:text-sm">{{ algo }}</BaseLabel>
              <div class="relative flex-1 min-w-0">
                <input
                  :value="hashes[algo]"
                  readonly
                  class="flex h-9 w-full rounded-md border border-input bg-muted/50 px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono text-ellipsis overflow-hidden whitespace-nowrap"
                  :placeholder="tr('等待输入…', 'Waiting for input…')"
                />
              </div>
              <BaseButton
                variant="outline"
                size="sm"
                type="button"
                class="flex-shrink-0 px-3"
                @click="copyToClipboard(hashes[algo])"
                :disabled="!hashes[algo]"
                :title="tr('复制结果', 'Copy hash')"
                :aria-label="`${tr('复制', 'Copy')} ${algo}`"
              >
                <Clipboard class="h-4 w-4" />
              </BaseButton>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer Info -->
      <div class="mt-6 pt-6 border-t text-xs text-muted-foreground space-y-2">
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
