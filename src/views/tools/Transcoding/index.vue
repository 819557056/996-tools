<template>
  <div class="min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col gap-4">
    <!-- 顶部说明与快捷工具栏 -->
    <BaseCard class="p-4 flex-none">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold mb-1">{{ t('tools.transcoding.title') }}</h1>
          <p class="text-sm text-muted-foreground">
            {{ t('tools.transcoding.description') }}
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <input
            ref="fileInputRef"
            type="file"
            class="hidden"
            @change="handleFileSelect"
          />
          <BaseButton size="sm" variant="outline" @click="triggerFileUpload">
            <Upload class="w-4 h-4 mr-1" /> {{ t('common.upload') }}
          </BaseButton>
          <BaseButton
            size="sm"
            variant="outline"
            @click="swapInputOutput"
            :disabled="outputFormat === 'der'"
            :title="tr('交换输入与输出格式及内容', 'Swap input and output formats & content')"
          >
            <ArrowLeftRight class="w-4 h-4 mr-1" /> {{ tr('互换', 'Swap') }}
          </BaseButton>
          <BaseButton
            size="sm"
            variant="destructive"
            @click="clearAll"
            :disabled="!inputContent"
          >
            <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
          </BaseButton>
        </div>
      </div>
    </BaseCard>

    <!-- 主体区域 -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- 左侧：输入区 -->
      <BaseCard class="p-4 flex flex-col h-full min-h-[360px]">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div class="flex items-center gap-2">
            <BaseLabel class="mb-0 whitespace-nowrap">
              {{ tr('输入格式', 'Input Format') }}
            </BaseLabel>
            <div class="flex bg-muted p-1 rounded-md">
              <button
                type="button"
                v-for="fmt in formats"
                :key="fmt.value"
                @click="inputFormat = fmt.value"
                class="px-3 py-1 text-sm rounded-sm transition-all"
                :class="
                  inputFormat === fmt.value
                    ? 'bg-background shadow text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                "
              >
                {{ fmt.label }}
              </button>
            </div>
          </div>

          <div class="flex items-center gap-2" v-if="inputFormat === 'text'">
            <BaseLabel class="mb-0 whitespace-nowrap">{{ tr('编码', 'Encoding') }}</BaseLabel>
            <BaseSelect v-model="inputEncoding" class="w-24 h-9 text-sm">
              <option value="utf-8">UTF-8</option>
              <option value="gbk">GBK</option>
            </BaseSelect>
          </div>
        </div>

        <div
          class="relative flex-1 min-h-[220px]"
          @dragover.prevent="isDragging = true"
          @dragleave="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <BaseTextarea
            v-model="inputContent"
            class="h-full font-mono text-sm resize-none"
            :placeholder="
              inputFormat === 'base64'
                ? tr(
                    '输入标准 Base64 或 URL-safe Base64...',
                    'Paste standard Base64 or URL-safe Base64...'
                  )
                : inputFormat === 'hex'
                  ? tr('输入十六进制字符串（如 48 65 6C 6C 6F）...', 'Paste hex bytes (e.g. 48 65 6C 6C 6F)...')
                  : t('common.placeholder')
            "
          />

          <!-- 拖拽遮罩 -->
          <div
            v-if="isDragging"
            class="absolute inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center border-2 border-dashed border-primary rounded-md z-10 pointer-events-none"
          >
            <p class="text-lg font-medium text-primary">
              {{ tr('释放文件以加载内容', 'Drop file here to load') }}
            </p>
          </div>
        </div>

        <div class="mt-2 text-xs text-muted-foreground flex justify-between">
          <span>{{ tr('支持点击上传或拖拽任意文件', 'Click Upload or drag & drop a file') }}</span>
          <span>{{ inputLengthInfo }}</span>
        </div>
      </BaseCard>

      <!-- 右侧：输出区 -->
      <BaseCard class="p-4 flex flex-col h-full min-h-[360px]">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div class="flex items-center gap-2">
            <BaseLabel class="mb-0 whitespace-nowrap">
              {{ tr('输出格式', 'Output Format') }}
            </BaseLabel>
            <div class="flex bg-muted p-1 rounded-md">
              <button
                type="button"
                v-for="fmt in outputFormats"
                :key="fmt.value"
                @click="outputFormat = fmt.value"
                class="px-3 py-1 text-sm rounded-sm transition-all"
                :class="
                  outputFormat === fmt.value
                    ? 'bg-background shadow text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                "
              >
                {{ fmt.label }}
              </button>
            </div>
          </div>

          <div
            class="flex items-center gap-2"
            v-if="outputFormat === 'text' || outputFormat === 'der'"
          >
            <div class="flex items-center gap-2" v-if="outputFormat === 'text'">
              <BaseLabel class="mb-0 whitespace-nowrap">{{ tr('编码', 'Encoding') }}</BaseLabel>
              <BaseSelect v-model="outputEncoding" class="w-24 h-9 text-sm">
                <option value="utf-8">UTF-8</option>
                <option value="gbk">GBK</option>
              </BaseSelect>
            </div>
            <div v-if="outputFormat === 'der'">
              <BaseButton size="sm" @click="handleDownload" :disabled="!sourceBytes">
                <Download class="w-4 h-4 mr-1" /> {{ t('common.download') }}
              </BaseButton>
            </div>
          </div>
        </div>

        <div class="relative flex-1 min-h-[220px]">
          <BaseTextarea
            :model-value="outputContent"
            readonly
            class="h-full font-mono text-sm resize-none bg-muted/30"
            :placeholder="tr('转换结果将显示在这里...', 'Converted output will appear here...')"
          />
          <div
            v-if="error"
            class="absolute inset-0 flex items-center justify-center pointer-events-none p-4"
          >
            <div
              class="bg-destructive/15 border border-destructive/30 text-destructive p-4 rounded-md backdrop-blur-sm max-w-[90%] text-center text-sm"
            >
              {{ error }}
            </div>
          </div>
        </div>

        <div class="mt-2 flex justify-between items-center">
          <span class="text-xs text-muted-foreground">{{ outputLengthInfo }}</span>
          <div class="flex items-center gap-2">
            <BaseButton
              v-if="outputFormat === 'hex'"
              variant="outline"
              size="sm"
              @click="copyOutput(true)"
              :disabled="!outputContent || !!error"
              :title="tr('压缩复制（无空格换行）', 'Copy compact hex (no spaces/newlines)')"
            >
              <Minimize2 class="w-4 h-4 mr-1" /> {{ tr('紧凑复制', 'Compact') }}
            </BaseButton>
            <BaseButton
              variant="outline"
              size="sm"
              @click="copyOutput(false)"
              :disabled="!outputContent || outputFormat === 'der' || !!error"
              :title="
                outputFormat === 'der'
                  ? tr('二进制模式请使用下载按钮', 'Use Download for DER binary output')
                  : outputFormat === 'hex'
                    ? tr('格式化复制', 'Copy formatted hex')
                    : t('common.copy')
              "
            >
              <Clipboard class="w-4 h-4" v-if="outputFormat !== 'hex'" />
              <AlignJustify class="w-4 h-4" v-else />
              <span class="ml-1">{{ t('common.copy') }}</span>
            </BaseButton>
          </div>
        </div>
      </BaseCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import {
  Clipboard,
  Download,
  AlignJustify,
  Minimize2,
  Upload,
  ArrowLeftRight,
  Trash2
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useTranscoding } from './useTranscoding'

const {
  t,
  tr,
  formats,
  outputFormats,
  inputContent,
  inputFormat,
  inputEncoding,
  outputFormat,
  outputEncoding,
  error,
  inputLengthInfo,
  outputLengthInfo,
  outputContent,
  sourceBytes,
  handleDownload,
  copyOutput,
  swapInputOutput,
  clearAll,
  handleFileLoad
} = useTranscoding()

const isDragging = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

function triggerFileUpload() {
  fileInputRef.value?.click()
}

function readSelectedFile(file: File) {
  const reader = new FileReader()
  reader.onload = (ev) => {
    const result = ev.target?.result as ArrayBuffer
    if (result) {
      handleFileLoad(file, result)
    }
  }
  reader.readAsArrayBuffer(file)
}

function handleFileSelect(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    readSelectedFile(file)
  }
  input.value = ''
}

function handleDragLeave(e: DragEvent) {
  const currentTarget = e.currentTarget as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (!currentTarget || !related || !currentTarget.contains(related)) {
    isDragging.value = false
  }
}

function handleDrop(e: DragEvent) {
  isDragging.value = false
  const files = e.dataTransfer?.files
  if (!files || files.length === 0) return
  readSelectedFile(files[0])
}
</script>
