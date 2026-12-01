<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { Upload, X } from 'lucide-vue-next'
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
let worker: Worker | undefined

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
  <BaseCard class="p-4 md:p-6 space-y-5 min-w-0">
    <h1 class="text-2xl font-bold">{{ t('tools.fileDigest.title') }}</h1>
    <p class="text-sm text-muted-foreground">{{ t('localTools.localDigest') }}</p>

    <label
      class="group relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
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

    <div class="flex flex-wrap gap-2">
      <BaseButton :disabled="!file || busy" @click="calculate">{{ t('localTools.startDigest') }}</BaseButton>
      <BaseButton v-if="busy" type="button" variant="outline" @click="cancel">{{ t('localTools.cancel') }}</BaseButton>
      <BaseButton v-else-if="file || result" type="button" variant="ghost" @click="clear">
        <X class="w-4 h-4 mr-1" />{{ tr('清空', 'Clear') }}
      </BaseButton>
    </div>

    <div v-if="busy" role="status" class="space-y-1 text-sm">
      <progress :value="progress" max="100" class="w-full" />
      <span>{{ progress }}%</span>
    </div>

    <p v-if="error" role="alert" class="text-sm text-destructive break-all">{{ error }}</p>

    <EncodedOutput
      v-for="(value, algorithm) in result"
      :key="algorithm"
      :label="algorithm"
      :value="value"
      source-encoding="hex"
      kind="binary"
    />
  </BaseCard>
</template>
