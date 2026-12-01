<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Configuration & Security Tips -->
    <div class="lg:col-span-5 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <BaseCard class="p-5 space-y-4">
        <div>
          <h1 class="text-xl font-bold mb-1">{{ t('tools.password.title') }}</h1>
          <p class="text-xs text-muted-foreground">
            {{ t('tools.password.description') }}
          </p>
        </div>

        <!-- Password Length -->
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <BaseLabel>{{ t('tools.password.length') }}: {{ length }}</BaseLabel>
            <span class="text-xs text-muted-foreground">8 - 64</span>
          </div>
          <input
            v-model.number="length"
            type="range"
            min="8"
            max="64"
            step="1"
            class="w-full"
          />
        </div>

        <!-- Quantity Presets -->
        <div class="space-y-2">
          <BaseLabel>{{ t('tools.password.quantity') }}</BaseLabel>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="q in quantityPresets"
              :key="q"
              type="button"
              @click="quantity = q"
              class="px-2.5 py-1.5 text-sm font-medium rounded-md border transition-colors"
              :class="
                quantity === q
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-foreground hover:bg-accent'
              "
            >
              {{ q }}
            </button>
          </div>
        </div>

        <!-- Character Options -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label class="flex items-center gap-2 cursor-pointer select-none">
            <input
              v-model="includeUppercase"
              type="checkbox"
              class="w-4 h-4 rounded border-input"
            />
            <span class="text-sm">{{ t('tools.password.uppercase') }}</span>
          </label>

          <label class="flex items-center gap-2 cursor-pointer select-none">
            <input
              v-model="includeLowercase"
              type="checkbox"
              class="w-4 h-4 rounded border-input"
            />
            <span class="text-sm">{{ t('tools.password.lowercase') }}</span>
          </label>

          <label class="flex items-center gap-2 cursor-pointer select-none">
            <input
              v-model="includeNumbers"
              type="checkbox"
              class="w-4 h-4 rounded border-input"
            />
            <span class="text-sm">{{ t('tools.password.numbers') }}</span>
          </label>

          <label class="flex items-center gap-2 cursor-pointer select-none">
            <input
              v-model="includeSymbols"
              type="checkbox"
              class="w-4 h-4 rounded border-input"
            />
            <span class="text-sm">{{ t('tools.password.symbols') }}</span>
          </label>
        </div>

        <!-- Validation Warning -->
        <div
          v-if="!hasEnabledCharset"
          class="p-3 text-xs rounded-md border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
        >
          {{ tr('请至少选择一种字符类型', 'Please select at least one character type') }}
        </div>

        <!-- Generate Button -->
        <BaseButton @click="generatePasswords" class="w-full" :disabled="!hasEnabledCharset">
          <RefreshCw class="mr-2 h-4 w-4" /> {{ t('tools.password.generate') }}
        </BaseButton>
      </BaseCard>

      <!-- Compact Security Tips -->
      <BaseCard class="p-4 text-xs text-muted-foreground space-y-1.5">
        <p class="font-medium text-foreground">
          {{ tr('密码安全提示', 'Password Security Tips') }}
        </p>
        <ul class="list-disc list-inside space-y-1">
          <li>{{ tr('使用密码学安全随机数生成器 (CSPRNG) 本地生成，不会上传任何数据', 'Generated locally using a cryptographically secure RNG (CSPRNG); nothing leaves your browser') }}</li>
          <li>{{ tr('建议使用至少 12 个字符并包含大小写字母、数字和符号', 'Use at least 12 characters combining uppercase, lowercase, numbers, and symbols') }}</li>
          <li>{{ tr('避免使用生日、姓名等个人信息，为每个账户使用唯一密码', 'Avoid personal details and use a unique password for every account') }}</li>
        </ul>
      </BaseCard>
    </div>

    <!-- Right Column: Strength Meter & Generated Passwords -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 min-h-0 overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-2 flex-none pb-2 border-b">
        <div class="flex items-center gap-2">
          <h2 class="font-semibold text-sm">
            {{
              quantity === 1
                ? tr('生成的密码', 'Generated Password')
                : tr('生成的密码', 'Generated Passwords')
            }}
          </h2>
          <span class="px-2 py-0.5 text-xs font-mono rounded-full bg-muted text-muted-foreground">
            {{ passwords.length }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <BaseButton
            variant="outline"
            size="sm"
            :disabled="!hasEnabledCharset"
            @click="generatePasswords"
          >
            <RefreshCw class="h-3.5 w-3.5 mr-1" /> {{ tr('重新生成', 'Regenerate') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            @click="handleCopyAll"
            :disabled="passwords.length === 0"
          >
            <Clipboard class="h-3.5 w-3.5 mr-1" />
            {{ quantity === 1 ? t('common.copy') : tr('复制全部', 'Copy All') }}
          </BaseButton>
        </div>
      </div>

      <!-- Password Strength Meter Bar -->
      <div v-if="password" class="flex-none rounded-lg border bg-muted/20 p-3 space-y-2">
        <div class="flex justify-between items-center text-xs">
          <span class="text-muted-foreground font-medium">
            {{ tr('密码强度：', 'Password Strength:') }}
          </span>
          <span :class="['font-semibold', strengthTextColor]">
            {{ strengthText }}
          </span>
        </div>
        <div class="w-full bg-secondary rounded-full h-2 overflow-hidden">
          <div
            :class="['h-2 rounded-full transition-all', strengthBarColor]"
            :style="{ width: strengthPercentage + '%' }"
          ></div>
        </div>
      </div>

      <!-- Scrollable Results List -->
      <div
        v-if="passwords.length > 0"
        class="flex-1 overflow-y-auto min-h-0 space-y-2 pr-1 scrollbar-thin"
      >
        <div
          v-for="(pwd, idx) in passwords"
          :key="idx"
          class="flex items-center justify-between gap-2 px-3 py-2.5 rounded-md border bg-muted/30 hover:bg-muted/50 transition-colors"
        >
          <span
            class="font-mono break-all select-all"
            :class="quantity === 1 ? 'text-base sm:text-lg font-medium' : 'text-sm'"
          >
            {{ pwd }}
          </span>
          <BaseButton
            variant="ghost"
            size="icon"
            class="h-8 w-8 shrink-0"
            @click="handleCopySingle(pwd)"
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
        {{ tr('请至少选择一种字符类型以生成密码', 'Select at least one character type to generate passwords') }}
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { RefreshCw, Clipboard } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'

const { t, locale } = useI18n()
const { toast } = useToast()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const quantityPresets = [1, 5, 10, 20] as const
const length = ref(16)
const quantity = ref<number>(1)
const includeUppercase = ref(true)
const includeLowercase = ref(true)
const includeNumbers = ref(true)
const includeSymbols = ref(true)
const passwords = ref<string[]>([])

const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const lowercase = 'abcdefghijklmnopqrstuvwxyz'
const numbers = '0123456789'
const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?'

const password = computed(() => passwords.value[0] || '')

const enabledSets = computed(() => {
  const sets: string[] = []
  if (includeUppercase.value) sets.push(uppercase)
  if (includeLowercase.value) sets.push(lowercase)
  if (includeNumbers.value) sets.push(numbers)
  if (includeSymbols.value) sets.push(symbols)
  return sets
})

const hasEnabledCharset = computed(() => enabledSets.value.length > 0)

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

function createSinglePassword(targetLen: number, sets: string[], pool: string): string {
  const chars: string[] = []
  if (targetLen >= sets.length) {
    for (const set of sets) {
      chars.push(set[secureRandomInt(set.length)])
    }
  }
  while (chars.length < targetLen) {
    chars.push(pool[secureRandomInt(pool.length)])
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

const passwordStrength = computed(() => {
  if (!password.value) return 0

  let strength = 0
  const len = password.value.length

  if (len >= 8) strength += 20
  if (len >= 12) strength += 20
  if (len >= 16) strength += 20

  if (/[a-z]/.test(password.value)) strength += 10
  if (/[A-Z]/.test(password.value)) strength += 10
  if (/[0-9]/.test(password.value)) strength += 10
  if (/[^a-zA-Z0-9]/.test(password.value)) strength += 10

  return Math.min(strength, 100)
})

const strengthText = computed(() => {
  const s = passwordStrength.value
  if (s >= 80) return tr('非常强', 'Very Strong')
  if (s >= 60) return tr('强', 'Strong')
  if (s >= 40) return tr('中等', 'Medium')
  if (s >= 20) return tr('弱', 'Weak')
  return tr('非常弱', 'Very Weak')
})

const strengthTextColor = computed(() => {
  const s = passwordStrength.value
  if (s >= 80) return 'text-green-600 dark:text-green-400'
  if (s >= 60) return 'text-blue-600 dark:text-blue-400'
  if (s >= 40) return 'text-yellow-600 dark:text-yellow-400'
  if (s >= 20) return 'text-orange-600 dark:text-orange-400'
  return 'text-red-600 dark:text-red-400'
})

const strengthBarColor = computed(() => {
  const s = passwordStrength.value
  if (s >= 80) return 'bg-green-600 dark:bg-green-500'
  if (s >= 60) return 'bg-blue-600 dark:bg-blue-500'
  if (s >= 40) return 'bg-yellow-500'
  if (s >= 20) return 'bg-orange-500'
  return 'bg-red-500'
})

const strengthPercentage = computed(() => passwordStrength.value)

function generatePasswords() {
  const sets = enabledSets.value
  if (sets.length === 0) {
    passwords.value = []
    toast({
      title: tr('请至少选择一种字符类型', 'Please select at least one character type'),
      variant: 'warning',
    })
    return
  }

  const safeLen = Math.min(64, Math.max(8, Math.floor(Number(length.value) || 16)))
  const safeQty = Math.min(100, Math.max(1, Math.floor(Number(quantity.value) || 1)))
  const pool = sets.join('')

  const list: string[] = []
  for (let i = 0; i < safeQty; i++) {
    list.push(createSinglePassword(safeLen, sets, pool))
  }
  passwords.value = list
}

watch(
  [length, quantity, includeUppercase, includeLowercase, includeNumbers, includeSymbols],
  () => {
    if (hasEnabledCharset.value) {
      generatePasswords()
    } else {
      passwords.value = []
    }
  }
)

onMounted(() => {
  generatePasswords()
})

async function copyText(text: string) {
  if (!text) return
  try {
    const res: unknown = await copyToClipboard(text)
    if (res === false) throw new Error('Copy failed')
    toast({
      title: t('common.copied'),
      variant: 'success',
      duration: 2000,
    })
  } catch {
    toast({
      title: tr('复制失败', 'Failed to copy'),
      variant: 'destructive',
      duration: 2000,
    })
  }
}

function handleCopySingle(pwd: string) {
  copyText(pwd)
}

function handleCopyAll() {
  if (passwords.value.length === 0) return
  copyText(passwords.value.join('\n'))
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

input[type='checkbox'] {
  @apply cursor-pointer accent-primary;
}
</style>
