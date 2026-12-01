<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Configuration & About -->
    <div class="lg:col-span-5 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <BaseCard class="p-5 space-y-4">
        <div>
          <h1 class="text-xl font-bold mb-1">{{ t('tools.ulid.title') }}</h1>
          <p class="text-xs text-muted-foreground">
            {{ t('tools.ulid.description') }}
          </p>
        </div>

        <!-- Quantity Selection -->
        <div class="space-y-2">
          <BaseLabel>{{ t('tools.ulid.quantity') }}: {{ quantity }}</BaseLabel>
          <BaseSelect v-model.number="quantity">
            <option v-for="num in 20" :key="num" :value="num">{{ num }}</option>
          </BaseSelect>
        </div>

        <!-- Generate Button -->
        <BaseButton @click="generateUlids" class="w-full">
          <RefreshCw class="mr-2 h-4 w-4" /> {{ t('tools.ulid.generate') }}
        </BaseButton>
      </BaseCard>

      <!-- Compact About ULID Notes -->
      <BaseCard class="p-4 text-xs text-muted-foreground space-y-1.5">
        <p class="font-medium text-foreground">
          {{ tr('关于 ULID', 'About ULID') }}
        </p>
        <p>
          {{
            tr(
              'ULID (Universally Unique Lexicographically Sortable Identifier) 是一种 128 位、可按时间字典序排序的全局唯一标识符。',
              'ULID (Universally Unique Lexicographically Sortable Identifier) is a 128-bit, timestamp-prefixed, lexicographically sortable unique identifier.'
            )
          }}
        </p>
        <p class="font-medium text-foreground pt-1">
          {{ tr('核心特性：', 'Key Features:') }}
        </p>
        <ul class="list-disc list-inside space-y-1 ml-1">
          <li>{{ tr('128 位二进制结构，与 UUID 兼容', '128-bit compatibility with UUID') }}</li>
          <li>{{ tr('前 48 位为毫秒级时间戳，天然支持按字典序排序', '48-bit millisecond timestamp prefix for lexicographical sorting') }}</li>
          <li>{{ tr('每毫秒支持 1.21e+24 个唯一标识', '1.21e+24 unique ULIDs per millisecond') }}</li>
          <li>{{ tr('采用 Crockford Base32 编码（26 个字符），不区分大小写且剔除易混淆字符', "Crockford's Base32 encoded (26 chars), case-insensitive & human-readable") }}</li>
          <li>{{ tr('无特殊符号，URL 安全', 'URL-safe with no special characters') }}</li>
          <li>{{ tr('单调递增生成（同一毫秒内批量生成严格保序）', 'Monotonic sort order (strictly increasing within the same millisecond)') }}</li>
        </ul>
      </BaseCard>
    </div>

    <!-- Right Column: Generated Output -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 min-h-0 overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-2 flex-none pb-2 border-b">
        <div class="flex items-center gap-2">
          <h2 class="font-semibold text-sm">
            {{ tr('生成的 ULID', 'Generated ULIDs') }}
          </h2>
          <span class="px-2 py-0.5 text-xs font-mono rounded-full bg-muted text-muted-foreground">
            {{ generatedUlids.length }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <BaseButton variant="outline" size="sm" @click="generateUlids">
            <RefreshCw class="h-3.5 w-3.5 mr-1" /> {{ tr('重新生成', 'Regenerate') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            :disabled="generatedUlids.length === 0"
            @click="copyAllUlids"
          >
            <Clipboard class="h-3.5 w-3.5 mr-1" /> {{ tr('复制全部', 'Copy All') }}
          </BaseButton>
        </div>
      </div>

      <div
        v-if="generatedUlids.length > 0"
        class="flex-1 overflow-y-auto min-h-0 space-y-2 pr-1 scrollbar-thin"
      >
        <div
          v-for="(item, index) in generatedUlids"
          :key="index"
          class="flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-muted/30 hover:bg-muted/50 transition-colors"
        >
          <span class="font-mono text-sm break-all select-all">{{ item }}</span>
          <BaseButton
            variant="ghost"
            size="icon"
            class="h-8 w-8 shrink-0"
            @click="handleCopy(item)"
            :title="t('common.copy')"
          >
            <Clipboard class="h-4 w-4" />
          </BaseButton>
        </div>
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { monotonicFactory } from 'ulid'
import { RefreshCw, Clipboard } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'

const { t, locale } = useI18n()
const { toast } = useToast()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const generateMonotonicUlid = monotonicFactory()

const quantity = ref(5)
const generatedUlids = ref<string[]>([])

function generateUlids() {
  try {
    const safeQty = Math.min(100, Math.max(1, Math.floor(Number(quantity.value) || 5)))
    const batch: string[] = []
    for (let i = 0; i < safeQty; i++) {
      batch.push(generateMonotonicUlid())
    }
    generatedUlids.value = batch
  } catch (error) {
    toast({
      title: tr('生成 ULID 时出错', 'Failed to generate ULID'),
      description: (error as Error).message,
      variant: 'destructive'
    })
  }
}

watch(quantity, () => {
  generateUlids()
})

onMounted(() => {
  generateUlids()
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

function copyAllUlids() {
  if (generatedUlids.value.length === 0) return
  copyText(
    generatedUlids.value.join('\n'),
    tr(
      `已复制全部 ${generatedUlids.value.length} 个 ULID`,
      `Copied all ${generatedUlids.value.length} ULIDs`
    )
  )
}
</script>
