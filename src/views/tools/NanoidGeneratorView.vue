<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Configuration & About -->
    <div class="lg:col-span-5 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <BaseCard class="p-5 space-y-4">
        <div>
          <h1 class="text-xl font-bold mb-1">{{ t('tools.nanoid.title') }}</h1>
          <p class="text-xs text-muted-foreground">
            {{ t('tools.nanoid.description') }}
          </p>
        </div>

        <!-- Length Selection -->
        <div class="space-y-2">
          <div class="flex justify-between items-center">
            <BaseLabel>{{ t('tools.nanoid.length') }}: {{ length }}</BaseLabel>
            <span class="text-xs text-muted-foreground">4 - 64</span>
          </div>
          <input
            v-model.number="length"
            type="range"
            min="4"
            max="64"
            step="1"
            class="w-full"
          />
        </div>

        <!-- Alphabet Selection -->
        <div class="space-y-2">
          <BaseLabel>{{ t('tools.nanoid.alphabet') }}</BaseLabel>
          <BaseSelect v-model="alphabetType">
            <option value="default">
              {{ tr('默认 URL 安全 (A-Za-z0-9_-)', 'URL-safe Default (A-Za-z0-9_-)') }}
            </option>
            <option value="numbers">{{ tr('仅数字 (0-9)', 'Numbers Only (0-9)') }}</option>
            <option value="lowercase">{{ tr('小写字母 (a-z)', 'Lowercase (a-z)') }}</option>
            <option value="uppercase">{{ tr('大写字母 (A-Z)', 'Uppercase (A-Z)') }}</option>
            <option value="alphanumeric">
              {{ tr('字母与数字 (A-Za-z0-9)', 'Alphanumeric (A-Za-z0-9)') }}
            </option>
            <option value="hex">{{ tr('十六进制 (0-9a-f)', 'Hexadecimal (0-9a-f)') }}</option>
            <option value="custom">{{ tr('自定义字符集', 'Custom Alphabet') }}</option>
          </BaseSelect>
        </div>

        <!-- Custom Alphabet -->
        <div v-if="alphabetType === 'custom'" class="space-y-2">
          <div class="flex items-center justify-between">
            <BaseLabel>{{ tr('自定义字符集', 'Custom Alphabet') }}</BaseLabel>
            <span class="text-xs text-muted-foreground">
              {{
                tr(
                  `${uniqueAlphabetChars.length} 个唯一字符`,
                  `${uniqueAlphabetChars.length} unique symbols`
                )
              }}
            </span>
          </div>
          <BaseInput
            v-model="customAlphabetInput"
            :placeholder="tr('请输入至少 2 个不同字符...', 'Enter at least 2 distinct characters...')"
            :error="!!alphabetValidationError"
          />
          <p v-if="alphabetValidationError" class="text-xs text-destructive">
            {{ alphabetValidationError }}
          </p>
          <p v-else class="text-xs text-muted-foreground">
            {{
              tr(
                '支持任意 Unicode 字符（自动按码点去重抽样，例如 0123456789ABCDEF）',
                'Supports any Unicode characters (code-point safe CSPRNG sampling, e.g. 0123456789ABCDEF)'
              )
            }}
          </p>
        </div>

        <!-- Quantity Selection -->
        <div class="space-y-2">
          <BaseLabel>{{ t('tools.nanoid.quantity') }}: {{ quantity }}</BaseLabel>
          <BaseSelect v-model.number="quantity">
            <option v-for="num in 20" :key="num" :value="num">{{ num }}</option>
          </BaseSelect>
        </div>

        <!-- Generate Button -->
        <BaseButton
          @click="generateIds"
          class="w-full"
          :disabled="!!alphabetValidationError"
        >
          <RefreshCw class="mr-2 h-4 w-4" /> {{ t('tools.nanoid.generate') }}
        </BaseButton>
      </BaseCard>

      <!-- Compact About Nano ID Notes -->
      <BaseCard class="p-4 text-xs text-muted-foreground space-y-1.5">
        <p class="font-medium text-foreground">{{ tr('关于 Nano ID', 'About Nano ID') }}</p>
        <p>
          {{
            tr(
              'Nano ID 是一个小巧、密码学安全、URL 友好的唯一字符串 ID 生成器。',
              'Nano ID is a tiny, cryptographically secure, URL-friendly unique string ID generator.'
            )
          }}
        </p>
        <p>
          {{
            tr(
              '默认字符集包含 64 个字符（A-Za-z0-9_-），21 位长度即可达到与 UUID v4 相当的抗碰撞强度，且体积更紧凑。',
              'With the default 64-character alphabet (A-Za-z0-9_-), a 21-character Nano ID achieves collision resistance comparable to UUID v4 in a shorter string.'
            )
          }}
        </p>
      </BaseCard>
    </div>

    <!-- Right Column: Generated Output -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 min-h-0 overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-2 flex-none pb-2 border-b">
        <div class="flex items-center gap-2">
          <h2 class="font-semibold text-sm">
            {{ tr('生成的 ID', 'Generated IDs') }}
          </h2>
          <span class="px-2 py-0.5 text-xs font-mono rounded-full bg-muted text-muted-foreground">
            {{ generatedIds.length }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <BaseButton
            variant="outline"
            size="sm"
            :disabled="!!alphabetValidationError"
            @click="generateIds"
          >
            <RefreshCw class="h-3.5 w-3.5 mr-1" /> {{ tr('重新生成', 'Regenerate') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            :disabled="generatedIds.length === 0"
            @click="copyAllIds"
          >
            <Clipboard class="h-3.5 w-3.5 mr-1" /> {{ tr('复制全部', 'Copy All') }}
          </BaseButton>
        </div>
      </div>

      <div
        v-if="generatedIds.length > 0"
        class="flex-1 overflow-y-auto min-h-0 space-y-2 pr-1 scrollbar-thin"
      >
        <div
          v-for="(id, index) in generatedIds"
          :key="index"
          class="flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-muted/30 hover:bg-muted/50 transition-colors"
        >
          <span class="font-mono text-sm break-all select-all">{{ id }}</span>
          <BaseButton
            variant="ghost"
            size="icon"
            class="h-8 w-8 shrink-0"
            @click="handleCopy(id)"
            :title="t('common.copy')"
          >
            <Clipboard class="h-4 w-4" />
          </BaseButton>
        </div>
      </div>

      <div
        v-else
        class="flex-1 flex items-center justify-center text-sm text-muted-foreground py-12"
      >
        {{ tr('请输入有效的自定义字符集后生成 ID', 'Enter a valid custom alphabet to generate IDs') }}
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { numbers, lowercase, uppercase } from 'nanoid-dictionary'
import { RefreshCw, Clipboard } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'

const { t, locale } = useI18n()
const { toast } = useToast()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const DEFAULT_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'

const length = ref(21)
const quantity = ref(5)
const alphabetType = ref('default')
const customAlphabetInput = ref('0123456789ABCDEF')
const generatedIds = ref<string[]>([])

const rawAlphabetString = computed(() => {
  switch (alphabetType.value) {
    case 'numbers':
      return numbers
    case 'lowercase':
      return lowercase
    case 'uppercase':
      return uppercase
    case 'alphanumeric':
      return uppercase + lowercase + numbers
    case 'hex':
      return '0123456789abcdef'
    case 'custom':
      return customAlphabetInput.value
    case 'default':
    default:
      return DEFAULT_ALPHABET
  }
})

// 按完整 Unicode 码点拆分并去重，杜绝代理对截断且不静默回退默认字符集
const uniqueAlphabetChars = computed(() =>
  Array.from(new Set(Array.from(rawAlphabetString.value)))
)

const alphabetValidationError = computed(() => {
  if (alphabetType.value !== 'custom') return ''
  if (Array.from(customAlphabetInput.value).length === 0) {
    return tr('自定义字符集不能为空', 'Custom alphabet cannot be empty')
  }
  if (uniqueAlphabetChars.value.length < 2) {
    return tr(
      '自定义字符集需至少包含 2 个不同字符',
      'Custom alphabet must contain at least 2 distinct characters'
    )
  }
  return ''
})

function secureRandomInt(max: number): number {
  if (max <= 1) return 0
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / max) * max
  let val = 0
  do {
    crypto.getRandomValues(buf)
    val = buf[0]
  } while (val >= limit)
  return val % max
}

function generateCodePointSafeId(symbols: string[], size: number): string {
  const out: string[] = []
  const count = symbols.length
  for (let i = 0; i < size; i++) {
    out.push(symbols[secureRandomInt(count)])
  }
  return out.join('')
}

function generateIds() {
  if (alphabetValidationError.value) {
    generatedIds.value = []
    return
  }

  const symbols = uniqueAlphabetChars.value
  if (symbols.length < 2) {
    generatedIds.value = []
    return
  }

  const safeLen = Math.min(64, Math.max(4, Math.floor(Number(length.value) || 21)))
  const safeQty = Math.min(100, Math.max(1, Math.floor(Number(quantity.value) || 5)))

  const batch: string[] = []
  for (let i = 0; i < safeQty; i++) {
    batch.push(generateCodePointSafeId(symbols, safeLen))
  }
  generatedIds.value = batch
}

watch([length, quantity, alphabetType, customAlphabetInput], () => {
  generateIds()
})

onMounted(() => {
  generateIds()
})

async function copyText(text: string, description?: string) {
  if (!text) return
  try {
    const res: unknown = await copyToClipboard(text)
    if (res === false) throw new Error('Copy failed')
    toast({
      title: t('common.copied'),
      description,
      variant: 'success',
      duration: 2000
    })
  } catch {
    toast({
      title: tr('复制失败', 'Failed to copy'),
      variant: 'destructive',
      duration: 2000
    })
  }
}

function handleCopy(id: string) {
  copyText(id)
}

function copyAllIds() {
  if (generatedIds.value.length === 0) return
  copyText(
    generatedIds.value.join('\n'),
    tr(
      `已复制全部 ${generatedIds.value.length} 个 Nano ID`,
      `Copied all ${generatedIds.value.length} Nano IDs`
    )
  )
}
</script>

<style scoped>
input[type='range'] {
  @apply h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700;
}

input[type='range']::-webkit-slider-thumb {
  @apply appearance-none w-4 h-4 bg-primary rounded-full cursor-pointer;
}

input[type='range']::-moz-range-thumb {
  @apply w-4 h-4 bg-primary rounded-full cursor-pointer border-0;
}
</style>
