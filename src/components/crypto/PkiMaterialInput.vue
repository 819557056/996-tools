<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { fromBER, Integer, OctetString, Sequence } from 'asn1js'
import { Upload } from 'lucide-vue-next'
import { decodeMaterial, encodeSm2KeyDer, formatMaterial, type InputEncoding } from '@/utils/crypto/material-format'
const props = withDefaults(defineProps<{
  label: string
  header: string
  hint?: string
  multiple?: boolean
  optional?: boolean
  fileAccept?: string
  multiDrop?: (files: File[]) => void | Promise<void>
}>(), { multiple: false, optional: false })
const model = defineModel<string>({ required: true })
const reading = defineModel<boolean>('reading', { default: false })
const emit = defineEmits<{ imported: [] }>()
const { locale } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const error = ref(''), encoding = ref<InputEncoding>('auto')
const importedFilename = ref('')
const dragging = ref(false)
const fileInput = ref<HTMLInputElement>()
let importVersion = 0
watch(model, value => {
  importVersion++
  reading.value = false
  if (!value) importedFilename.value = ''
  if (value || !props.fileAccept) error.value = ''
}, { flush: 'sync' })
onBeforeUnmount(() => { importVersion++; reading.value = false; dragging.value = false })
function asPem(bytes: Uint8Array, header = props.header): string {
  if (props.header === 'PRIVATE KEY') {
    if (bytes.length === 32) {
      bytes = encodeSm2KeyDer(bytes, 'sm2-private')
      header = 'PRIVATE KEY'
    } else {
      const parsed = fromBER(bytes)
      if (parsed.offset === bytes.length && parsed.result instanceof Sequence) {
        const values = parsed.result.valueBlock.value
        if (values.length === 2 && values[0] instanceof Sequence && values[1] instanceof OctetString) header = 'ENCRYPTED PRIVATE KEY'
        else if (values.length === 9 && values.every(value => value instanceof Integer)) header = 'RSA PRIVATE KEY'
        else if (values[0] instanceof Integer && values[1] instanceof OctetString) header = 'EC PRIVATE KEY'
      }
    }
  } else if (props.header === 'PUBLIC KEY' && bytes.length === 65 && bytes[0] === 4) {
    bytes = encodeSm2KeyDer(bytes, 'sm2-public')
    header = 'PUBLIC KEY'
  }
  return formatMaterial(bytes, { encoding: 'base64', header, lineLength: 64 })
}
function normalizeText(text: string, selectedEncoding: InputEncoding): string {
  if (text.trim().startsWith('-----BEGIN ') && (selectedEncoding === 'auto' || selectedEncoding === 'pem')) {
    const pattern = /-----BEGIN ([A-Z0-9]+(?:[ -][A-Z0-9]+)*)-----[\s\S]*?-----END \1-----/g
    const blocks = Array.from(text.matchAll(pattern))
    if (!blocks.length || text.replace(pattern, '').trim() || !props.multiple && blocks.length !== 1) throw new Error(tr('PEM 头尾不匹配或包含多余内容', 'Mismatched PEM headers or unexpected extra content'))
    if (blocks.length > 16) throw new Error(tr('最多 16 张证书', 'At most 16 certificates'))
    return blocks.map(block => {
      if (props.multiple && block[1] !== props.header) throw new Error(tr('证书包只能包含 CERTIFICATE', 'A certificate bundle must contain CERTIFICATE blocks'))
      return asPem(decodeMaterial(block[0], 'pem'), block[1])
    }).join('\n')
  }
  return asPem(decodeMaterial(text, selectedEncoding))
}
function normalize() {
  importVersion++
  reading.value = false
  if (!model.value.trim()) return
  try {
    model.value = normalizeText(model.value, encoding.value)
    encoding.value = 'auto'; error.value = ''
  } catch (reason) { error.value = (reason as Error).message }
}
function read(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  return importFiles(files)
}
function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files') || !!event.dataTransfer?.files?.length
}
function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  const zone = event.currentTarget as HTMLElement
  if (zone.closest('fieldset:disabled')) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    dragging.value = false
    return
  }
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dragging.value = true
}
function onDragLeave(event: DragEvent) {
  const zone = event.currentTarget as HTMLElement
  const related = event.relatedTarget as Node | null
  if (!related || !zone.contains(related)) dragging.value = false
}
function drop(event: DragEvent) {
  if (!hasFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  dragging.value = false
  const zone = event.currentTarget as HTMLElement
  if (zone.closest('fieldset:disabled')) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (!props.multiple && files.length > 1 && props.multiDrop) {
    void props.multiDrop(files)
    return
  }
  void importFiles(files)
}
function openPicker() {
  if (!fileInput.value?.closest('fieldset:disabled')) fileInput.value?.click()
}
function setImported(value: string, filename: string) {
  model.value = value
  encoding.value = 'auto'
  error.value = ''
  importedFilename.value = filename
}
async function importFiles(files: File[]) {
  if (!files.length) return
  error.value = ''
  const version = ++importVersion, selectedEncoding = props.fileAccept ? 'auto' : encoding.value
  reading.value = true
  try {
    if (!props.multiple && files.length > 1) throw new Error(tr('请一次选择一个文件', 'Choose one file at a time'))
    if (files.length > 16 || files.some(file => file.size > 20 * 1024 * 1024)) throw new Error(tr('最多 16 个文件，每个不超过 20 MB', 'At most 16 files, 20 MB each'))
    if (files.some(file => file.size === 0)) throw new Error(tr('文件内容不能为空', 'Files must not be empty'))
    if (!props.multiple && files.length === 1 && props.multiDrop) {
      const probeBytes = new Uint8Array(await files[0].arrayBuffer())
      if (version !== importVersion) return
      let probeText = ''
      try { probeText = new TextDecoder('utf-8', { fatal: true }).decode(probeBytes).trim() } catch { /* Binary DER. */ }
      if ((probeText.match(/-----BEGIN [A-Z0-9]+(?:[ -][A-Z0-9]+)*-----/g)?.length ?? 0) > 1) {
        reading.value = false
        await props.multiDrop(files)
        return
      }
    }
    const texts = await Promise.all(files.map(async file => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let text = ''
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim() } catch { /* Binary DER. */ }
      if (text.startsWith('-----BEGIN ') || text && /^[A-Za-z0-9+/=\s]+$/.test(text)) return normalizeText(text, text.startsWith('-----BEGIN ') ? 'pem' : selectedEncoding)
      return asPem(bytes)
    }))
    if (version !== importVersion) return
    if (props.multiple && (texts.join('\n').match(/-----BEGIN CERTIFICATE-----/g)?.length ?? 0) > 16) throw new Error(tr('最多 16 张证书', 'At most 16 certificates'))
    model.value = texts.join('\n'); encoding.value = 'auto'
    importedFilename.value = files.map(file => file.name).join(', ')
    reading.value = false
    emit('imported')
  } catch (reason) {
    if (version === importVersion) {
      reading.value = false
      if (props.fileAccept) {
        model.value = ''
        importedFilename.value = ''
      }
      error.value = props.fileAccept ? `${files[0].name} · ${(reason as Error).message}` : (reason as Error).message
    }
  }
}
defineExpose({ importFiles, openPicker, setImported })
</script>
<template>
  <div class="space-y-2 min-w-0 rounded-lg transition-colors" :class="!fileAccept && dragging ? 'ring-2 ring-primary/40 bg-primary/5' : ''"
    @dragenter.capture="onDragOver" @dragover.capture="onDragOver" @dragleave="onDragLeave" @drop.capture="drop">
    <label v-if="fileAccept"
      class="group relative mb-3 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-4 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
      :class="dragging ? 'border-primary bg-primary/10' : 'border-muted-foreground/35 bg-muted/20 hover:border-primary/60 hover:bg-muted/40'">
      <Upload aria-hidden="true" class="pointer-events-none size-5 transition-colors" :class="dragging ? 'text-primary' : 'text-muted-foreground group-hover:text-primary'" />
      <span class="pointer-events-none text-sm font-medium text-foreground break-words">
        {{ dragging ? tr('松开鼠标导入 ' + label + ' 文件', 'Drop ' + label + ' file here') : tr('点击选择或拖拽 ' + label + ' 文件到此处', 'Click to choose or drag ' + label + ' file here') }}
      </span>
      <span v-if="reading" class="pointer-events-none text-xs text-muted-foreground break-words">{{ tr('正在读取文件…', 'Reading file…') }}</span>
      <span v-else-if="importedFilename" class="pointer-events-none max-w-full rounded bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary break-all">{{ importedFilename }}</span>
      <span v-else class="pointer-events-none text-xs text-muted-foreground break-words">{{ tr('支持格式：', 'Formats: ') + fileAccept.split(',').join(' · ') + (multiple ? tr('（可多选）', ' (multiple)') : '') }}</span>
      <input ref="fileInput" type="file" :accept="fileAccept" :multiple="multiple"
        :aria-label="tr('选择 ' + label + ' 文件', 'Choose ' + label + ' file')"
        class="absolute inset-0 h-full w-full cursor-pointer opacity-0" @change="read" />
    </label>
    <label class="block space-y-2 text-sm font-medium">
      <span>{{ label }} <span v-if="optional" class="font-normal text-muted-foreground">({{ tr('可选', 'optional') }})</span></span>
      <textarea v-model="model" rows="4" autocomplete="off" spellcheck="false" class="tool-input font-mono text-xs transition-colors"
        :class="dragging ? 'border-primary bg-primary/5' : ''"
        :placeholder="hint || (fileAccept ? tr('粘贴 PEM / Base64 / Hex，或直接拖入文件', 'Paste PEM / Base64 / Hex, or drop a file here') : tr('PEM / Base64 / Hex（支持拖入文件）', 'PEM / Base64 / Hex (or drop a file)'))"
        @input="error = ''; importedFilename = ''" />
    </label>
    <div class="flex flex-wrap gap-2 items-center text-xs">
      <label v-if="!fileAccept" class="cursor-pointer text-primary underline underline-offset-4">{{ tr('从文件导入', 'Import file') }}<input ref="fileInput" type="file" class="sr-only" :multiple="multiple" :aria-label="tr('导入', 'Import') + ' ' + label" @change="read" /></label>
      <select v-model="encoding" :aria-label="label + ' ' + tr('输入格式', 'input encoding')" class="rounded border bg-background p-1"><option value="auto">{{ tr('自动识别', 'Auto') }}</option><option value="hex">Hex</option><option value="base64">Base64</option><option value="pem">PEM</option></select>
      <button type="button" class="text-primary underline underline-offset-4" @click="normalize">{{ tr('按所选格式转为 PEM', 'Normalize selected format to PEM') }}</button>
    </div>
    <p v-if="error" role="alert" class="text-xs text-destructive">{{ error }}</p>
  </div>
</template>
