<template>
  <div class="max-w-4xl">
    <BaseCard class="p-6">
      <div class="mb-6">
        <h1 class="text-2xl font-bold mb-2">{{ t('tools.ulid.title') }}</h1>
        <p class="text-sm text-muted-foreground">
          {{ t('tools.ulid.description') }}
        </p>
      </div>

      <div class="space-y-6">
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

        <!-- Generated ULIDs -->
        <div class="space-y-2">
          <div class="flex justify-between items-center">
            <h3 class="font-medium">
              {{ tr('生成的 ULID：', 'Generated ULIDs:') }}
            </h3>
            <BaseButton
              v-if="generatedUlids.length > 1"
              variant="outline"
              size="sm"
              @click="copyAllUlids"
            >
              <Clipboard class="h-3.5 w-3.5 mr-1" /> {{ tr('复制全部', 'Copy All') }}
            </BaseButton>
          </div>
          <div class="space-y-2">
            <div
              v-for="(item, index) in generatedUlids"
              :key="index"
              class="flex items-center gap-2"
            >
              <BaseInput :model-value="item" readonly class="font-mono" />
              <BaseButton
                variant="outline"
                size="icon"
                @click="handleCopy(item)"
                :title="t('common.copy')"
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
          <strong>{{ tr('关于 ULID：', 'About ULID:') }}</strong>
        </p>
        <p>
          {{
            tr(
              'ULID (Universally Unique Lexicographically Sortable Identifier) 是一种 128 位、可按时间字典序排序的全局唯一标识符。',
              'ULID (Universally Unique Lexicographically Sortable Identifier) is a 128-bit, timestamp-prefixed, lexicographically sortable unique identifier.'
            )
          }}
        </p>
        <p>
          <strong>{{ tr('核心特性：', 'Key Features:') }}</strong>
        </p>
        <ul class="list-disc list-inside space-y-1 ml-2">
          <li>{{ tr('128 位二进制结构，与 UUID 兼容', '128-bit compatibility with UUID') }}</li>
          <li>{{ tr('前 48 位为毫秒级时间戳，天然支持按字典序排序', '48-bit millisecond timestamp prefix for lexicographical sorting') }}</li>
          <li>{{ tr('每毫秒支持 1.21e+24 个唯一标识', '1.21e+24 unique ULIDs per millisecond') }}</li>
          <li>{{ tr('采用 Crockford Base32 编码（26 个字符），不区分大小写且剔除易混淆字符', "Crockford's Base32 encoded (26 chars), case-insensitive & human-readable") }}</li>
          <li>{{ tr('无特殊符号，URL 安全', 'URL-safe with no special characters') }}</li>
          <li>{{ tr('单调递增生成（同一毫秒内批量生成严格保序）', 'Monotonic sort order (strictly increasing within the same millisecond)') }}</li>
        </ul>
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
import BaseInput from '@/components/ui/BaseInput.vue'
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
