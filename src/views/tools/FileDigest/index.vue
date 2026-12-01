<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { Upload, X, Hash, CheckCircle2, XCircle } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import EncodedOutput from '@/components/crypto/EncodedOutput.vue'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement>()
const dragging = ref(false)
const busy = ref(false)
const progress = ref(0)
const error = ref('')
const result = ref<Record<string, string> | null>(null)
const expectedHash = ref('')
let worker: Worker | undefined

function hexToBase64(hex: string): string {
  const clean = hex.replace(/\s+/g, '')
  if (!clean || clean.length % 2 !== 0) return ''
  const bytes = new Uint8Array(clean.length / 2)
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16)
  }
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function isAlgorithmMatch(hexValue: string): boolean {
  const raw = expectedHash.value.trim()
  if (!raw || !hexValue) return false
  const compactHex = raw.replace(/[\s:-]/g, '').toLowerCase()
  if (compactHex === hexValue.toLowerCase()) return true
  const b64 = hexToBase64(hexValue)
  if (!b64) return false
  const compactRaw = raw.replace(/\s+/g, '')
  return compactRaw === b64 || (compactRaw.length >= 16 && compactRaw.replace(/=+$/, '') === b64.replace(/=+$/, ''))
}

const matchedAlgorithms = computed(() => {
  if (!result.value || !expectedHash.value.trim()) return []
  return Object.entries(result.value)
    .filter(([, value]) => isAlgorithmMatch(value))
    .map(([algorithm]) => algorithm)
})

function cancel() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}

function setFile(nextFile: File | null) {
  cancel()
  file.value = nextFile
  result.value = null
  progress.value = 0
  error.value = ''
}

function select(event: Event) {
  const inputEl = event.target as HTMLInputElement
  const selected = inputEl.files?.[0] ?? null
  inputEl.value = ''
  setFile(selected)
}

function clear() {
  setFile(null)
  expectedHash.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

function onDragOver(event: DragEvent) {
  event.preventDefault()
  if (!busy.value) dragging.value = true
}

function onDragLeave(event: DragEvent) {
  const zone = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (!zone || !related || !zone.contains(related)) {
    dragging.value = false
  }
}

function onDrop(event: DragEvent) {
  event.preventDefault()
  dragging.value = false
  if (busy.value) return
  const dropped = event.dataTransfer?.files?.[0] ?? null
  if (dropped) setFile(dropped)
}

function calculate() {
  if (!file.value) return
  cancel()
  result.value = null
  error.value = ''
  progress.value = 0
  busy.value = true
  worker = new Worker(new URL('../../../workers/file-digest.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    progress.value = data.progress ?? progress.value
    if (data.result) {
      result.value = data.result
      cancel()
    }
    if (data.error) {
      error.value = data.error
      cancel()
    }
  }
  worker.onerror = () => {
    error.value = t('localTools.failed')
    cancel()
  }
  worker.postMessage(file.value)
}

onBeforeUnmount(cancel)
</script>

<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Card: File Dropzone & Controls -->
    <BaseCard class="lg:col-span-5 p-5 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <div class="space-y-1 flex-none">
        <h1 class="text-xl font-bold leading-tight">{{ t('tools.fileDigest.title') }}</h1>
        <p class="text-xs sm:text-sm text-muted-foreground">{{ t('localTools.localDigest') }}</p>
      </div>

      <label
        class="group relative flex-1 min-h-[160px] flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
        :class="dragging ? 'border-primary bg-primary/10' : 'border-muted-foreground/35 bg-muted/20 hover:border-primary/60 hover:bg-muted/40'"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <Upload class="pointer-events-none size-7 transition-colors" :class="dragging ? 'text-primary' : 'text-muted-foreground group-hover:text-primary'" />
        <span class="pointer-events-none text-sm font-medium text-foreground">
          {{ dragging ? tr('松开鼠标选择文件', 'Drop file here') : tr('点击选择文件，或将文件拖放到此处计算摘要', 'Click to choose a file, or drag and drop here') }}
        </span>
        <span v-if="file" class="pointer-events-none rounded bg-primary/10 px-2.5 py-0.5 font-mono text-xs text-primary break-all">
          {{ file.name }} · {{ file.size.toLocaleString() }} bytes
        </span>
        <span v-else class="pointer-events-none text-xs text-muted-foreground">
          {{ tr('支持任意大小本地文件流式分块计算（MD5 / SHA-1 / SHA-256 / SM3）', 'Streaming local chunk digest (MD5 / SHA-1 / SHA-256 / SM3)') }}
        </span>
        <input
          ref="fileInput"
          type="file"
          :disabled="busy"
          :aria-label="t('localTools.document')"
          class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          @change="select"
        />
      </label>

      <div class="flex flex-wrap gap-2 flex-none">
        <BaseButton :disabled="!file || busy" @click="calculate">{{ t('localTools.startDigest') }}</BaseButton>
        <BaseButton v-if="busy" type="button" variant="outline" @click="cancel">{{ t('localTools.cancel') }}</BaseButton>
        <BaseButton v-else-if="file || result || expectedHash" type="button" variant="ghost" @click="clear">
          <X class="w-4 h-4 mr-1" />{{ tr('清空', 'Clear') }}
        </BaseButton>
      </div>

      <div v-if="busy" role="status" class="space-y-1 text-sm flex-none">
        <progress :value="progress" max="100" class="w-full" />
        <span>{{ progress }}%</span>
      </div>

      <p v-if="error" role="alert" class="text-sm text-destructive break-all flex-none">{{ error }}</p>

      <!-- Expected Hash Check -->
      <div class="space-y-2 pt-3 border-t border-border flex-none">
        <div class="flex items-center justify-between gap-2">
          <label for="expected-hash-input" class="text-xs sm:text-sm font-medium text-foreground">
            {{ tr('校验值比对（可选）', 'Expected Hash Check (Optional)') }}
          </label>
          <span
            v-if="expectedHash.trim() && result"
            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
            :class="
              matchedAlgorithms.length
                ? 'bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300'
                : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
            "
          >
            <CheckCircle2 v-if="matchedAlgorithms.length" class="w-3.5 h-3.5" />
            <XCircle v-else class="w-3.5 h-3.5" />
            {{
              matchedAlgorithms.length
                ? tr(`一致 (${matchedAlgorithms.join(', ')})`, `Matched (${matchedAlgorithms.join(', ')})`)
                : tr('摘要不匹配', 'Hash mismatch')
            }}
          </span>
        </div>
        <div class="relative">
          <input
            id="expected-hash-input"
            v-model="expectedHash"
            type="text"
            :placeholder="tr('粘贴预期的 Hex 或 Base64 摘要值进行即时比对…', 'Paste expected Hex or Base64 hash to compare…')"
            class="tool-input w-full pr-8 font-mono text-xs"
          />
          <button
            v-if="expectedHash"
            type="button"
            :aria-label="tr('清除校验值', 'Clear expected hash')"
            class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            @click="expectedHash = ''"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </BaseCard>

    <!-- Right Card: Digest Results -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 overflow-y-auto min-h-0 scrollbar-thin">
      <div class="flex flex-wrap items-center justify-between gap-2 flex-none">
        <h2 class="text-base font-semibold">{{ tr('计算结果', 'Digest Results') }}</h2>
        <span v-if="file" class="text-xs font-mono text-muted-foreground truncate max-w-xs">
          {{ file.name }}
        </span>
      </div>

      <div
        v-if="!result"
        class="flex-1 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-muted-foreground min-h-[220px]"
      >
        <Hash class="size-9 opacity-45" />
        <p class="text-sm font-medium text-foreground/80">
          {{ tr('尚未计算文件摘要', 'No digest calculated yet') }}
        </p>
        <p class="text-xs max-w-md">
          {{ tr('在左侧选择或拖放文件并点击开始计算，将同时输出 MD5、SHA-1、SHA-256 与国密 SM3 摘要值。', 'Choose or drop a file on the left and start digest calculation to compute MD5, SHA-1, SHA-256, and SM3.') }}
        </p>
      </div>

      <div v-else class="space-y-3">
        <div
          v-for="(value, algorithm) in result"
          :key="algorithm"
          class="rounded-lg transition-all"
          :class="
            isAlgorithmMatch(value)
              ? 'ring-2 ring-green-500/80 bg-green-50/50 dark:bg-green-950/25 p-2.5'
              : ''
          "
        >
          <div v-if="isAlgorithmMatch(value)" class="flex items-center gap-1.5 text-xs font-semibold text-green-700 dark:text-green-300 mb-1.5">
            <CheckCircle2 class="w-3.5 h-3.5" />
            <span>{{ tr('与预期校验值完全一致', 'Matches expected hash') }}</span>
          </div>
          <EncodedOutput
            :label="algorithm"
            :value="value"
            source-encoding="hex"
            kind="binary"
          />
        </div>
      </div>
    </BaseCard>
  </div>
</template>
