<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0">
    <BaseCard class="flex-1 min-h-0 p-4 md:p-5 flex flex-col gap-3.5 overflow-y-auto scrollbar-thin">
      <!-- 标题区域 -->
      <div class="flex flex-wrap items-baseline justify-between gap-2 flex-none">
        <h1 class="text-xl font-bold">{{ t('tools.certificate-encoding-converter.title') }}</h1>
        <p class="text-xs sm:text-sm text-muted-foreground">
          {{ t('tools.certificate-encoding-converter.description') }}
        </p>
      </div>

      <!-- 主要内容区域 - 使用三栏布局 -->
      <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-5">
        <!-- 左侧：输入区域 -->
        <div class="flex flex-col gap-2 min-h-0">
          <div class="flex justify-between items-center gap-2 flex-none">
            <BaseLabel>{{ t('tools.certificate-encoding-converter.input') }}</BaseLabel>
            <div class="flex items-center gap-2">
              <span
                v-if="detectedInputFormat"
                class="px-2.5 py-0.5 text-xs font-medium rounded-md"
                :class="getFormatBadgeClass(detectedInputFormat)"
              >
                {{ detectedInputFormat }}
              </span>
              <BaseButton size="sm" variant="outline" type="button" @click="triggerFilePicker">
                <Upload class="w-3.5 h-3.5 mr-1.5" />选择文件
              </BaseButton>
              <input
                ref="fileInputRef"
                type="file"
                accept=".pem,.crt,.cer,.der,.csr,.crl,.key,.pub,.p7b,.txt"
                class="hidden"
                @change="onFileSelect"
              />
            </div>
          </div>

          <!-- 文件拖拽区 -->
          <div
            class="relative flex-1 flex flex-col min-h-[220px] border-2 border-dashed rounded-lg transition-colors"
            :class="isDragging ? 'border-primary bg-primary/5' : 'border-border'"
            @dragover="handleDragOver"
            @dragleave="handleDragLeave"
            @drop="handleDrop"
          >
            <div v-if="!input" class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-muted-foreground z-10 p-4 text-center">
              <svg class="w-10 h-10 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p class="text-sm font-medium">{{ t('tools.certificate-encoding-converter.dropHint') }}</p>
              <p class="text-xs mt-1">{{ t('tools.certificate-encoding-converter.dropHintSub') }}</p>
            </div>
            <BaseTextarea
              v-model="input"
              :placeholder="t('tools.certificate-encoding-converter.inputPlaceholder')"
              :rows="14"
              class="relative z-20 flex-1 min-h-[220px] font-mono text-xs"
            />
          </div>

          <div v-if="inputFileName" class="flex-none flex items-center gap-2 p-2 rounded-md bg-muted text-xs">
            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
            <span class="truncate">{{ inputFileName }}</span>
          </div>
        </div>

        <!-- 中间：转换选项 -->
        <div class="flex flex-col gap-2.5 overflow-y-auto min-h-0 scrollbar-thin">
          <div>
            <BaseLabel class="mb-2 block">{{ t('tools.certificate-encoding-converter.targetFormat') }}</BaseLabel>

            <div class="grid grid-cols-2 lg:grid-cols-1 gap-2">
              <label
                v-for="format in targetFormats"
                :key="format ?? 'auto'"
                class="flex items-center justify-between px-3.5 py-2.5 rounded-lg border cursor-pointer transition-all hover:shadow-sm"
                :class="targetFormat === format ? 'border-primary bg-primary/5 shadow-sm' : 'border-border hover:border-primary/50'"
              >
                <div class="flex items-center space-x-2.5">
                  <input
                    type="radio"
                    :value="format"
                    v-model="targetFormat"
                    class="w-4 h-4 accent-primary"
                  />
                  <span class="text-sm font-medium">{{ format }}</span>
                </div>
                <span
                  v-if="targetFormat === format"
                  class="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary"
                >
                  {{ t('tools.certificate-encoding-converter.selected') }}
                </span>
              </label>
            </div>
          </div>

          <!-- 转换信息提示 -->
          <div v-if="conversionInfo" class="px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
            <div class="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300">
              <svg class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>{{ conversionInfo }}</span>
            </div>
          </div>

          <BaseButton
            @click="convert"
            :disabled="!canConvert"
            class="w-full"
          >
            <svg v-if="targetFormat !== 'DER'" class="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
            </svg>
            <svg v-else class="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            {{ targetFormat === 'DER' ?
               t('tools.certificate-encoding-converter.downloadDer') :
               t('tools.certificate-encoding-converter.convert') }}
          </BaseButton>

          <!-- 分隔线 -->
          <div class="flex items-center my-1">
            <div class="flex-1 border-t border-border"></div>
            <span class="px-3 text-xs text-muted-foreground">{{ t('tools.certificate-encoding-converter.downloadSection') }}</span>
            <div class="flex-1 border-t border-border"></div>
          </div>

          <!-- 文件扩展名选择 -->
          <div class="space-y-1.5">
            <BaseLabel class="text-xs">{{ t('tools.certificate-encoding-converter.fileExtension') }}</BaseLabel>
            <div class="flex gap-2">
              <label
                v-for="ext in ['crt', 'cer', 'der']"
                :key="ext"
                class="flex-1 flex items-center justify-center px-3 py-1.5 rounded-md border cursor-pointer transition-colors text-xs sm:text-sm"
                :class="fileExtension === ext ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-accent'"
              >
                <input
                  type="radio"
                  :value="ext"
                  v-model="fileExtension"
                  class="sr-only"
                />
                <span>.{{ ext }}</span>
              </label>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <BaseButton
              @click="downloadOutput"
              :disabled="!output"
              variant="outline"
              class="w-full"
            >
              <svg class="w-4 h-4 mr-1.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span class="truncate">{{ t('tools.certificate-encoding-converter.downloadOutput') }}</span>
            </BaseButton>

            <BaseButton
              @click="clearAll"
              :disabled="!input && !output"
              variant="outline"
              class="w-full"
            >
              <svg class="w-4 h-4 mr-1.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              <span class="truncate">{{ t('tools.certificate-encoding-converter.clearAll') }}</span>
            </BaseButton>
          </div>

          <div v-if="errorMessage" role="alert" class="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800">
            <div class="flex items-start gap-2">
              <svg class="w-4 h-4 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div class="text-xs">
                <p class="font-semibold text-red-600 dark:text-red-400">{{ t('tools.certificate-encoding-converter.error') }}</p>
                <p class="text-red-600 dark:text-red-400 mt-0.5 break-all">{{ errorMessage }}</p>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧：输出区域 -->
        <div class="flex flex-col gap-2 min-h-0">
          <div class="flex justify-between items-center gap-2 flex-none">
            <BaseLabel>{{ t('tools.certificate-encoding-converter.output') }}</BaseLabel>
            <div class="flex items-center gap-2">
              <span
                v-if="outputFormat"
                class="px-2.5 py-0.5 text-xs font-medium rounded-md"
                :class="getFormatBadgeClass(outputFormat)"
              >
                {{ outputFormat }}
              </span>
              <BaseButton
                size="sm"
                variant="outline"
                type="button"
                :disabled="!output"
                @click="copyOutput"
              >
                <Copy class="w-3.5 h-3.5 mr-1.5" />复制结果
              </BaseButton>
            </div>
          </div>
          <BaseTextarea
            v-model="output"
            :placeholder="t('tools.certificate-encoding-converter.outputPlaceholder')"
            :rows="14"
            readonly
            class="flex-1 min-h-[220px] font-mono text-xs"
          />
        </div>
      </div>
    </BaseCard>

    <!-- 底部折叠说明 -->
    <details class="flex-none rounded-lg border bg-card px-4 py-2.5 text-sm text-muted-foreground">
      <summary class="cursor-pointer font-medium text-foreground select-none">
        {{ t('tools.certificate-encoding-converter.about.title') }}
      </summary>
      <div class="mt-3 pt-3 border-t grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-48 overflow-y-auto text-xs scrollbar-thin">
        <div>
          <strong class="text-foreground">{{ t('tools.certificate-encoding-converter.about.pemTitle') }}</strong>
          <p class="mt-1">{{ t('tools.certificate-encoding-converter.about.pemDescription') }}</p>
        </div>

        <div>
          <strong class="text-foreground">{{ t('tools.certificate-encoding-converter.about.base64Title') }}</strong>
          <p class="mt-1">{{ t('tools.certificate-encoding-converter.about.base64Description') }}</p>
        </div>

        <div>
          <strong class="text-foreground">{{ t('tools.certificate-encoding-converter.about.derTitle') }}</strong>
          <p class="mt-1">{{ t('tools.certificate-encoding-converter.about.derDescription') }}</p>
        </div>

        <div>
          <strong class="text-foreground">{{ t('tools.certificate-encoding-converter.about.hexTitle') }}</strong>
          <p class="mt-1">{{ t('tools.certificate-encoding-converter.about.hexDescription') }}</p>
        </div>

        <div class="md:col-span-2">
          <strong class="text-foreground">{{ t('tools.certificate-encoding-converter.about.usage') }}</strong>
          <ul class="mt-1 ml-5 list-disc space-y-0.5">
            <li>{{ t('tools.certificate-encoding-converter.about.usageItem1') }}</li>
            <li>{{ t('tools.certificate-encoding-converter.about.usageItem2') }}</li>
            <li>{{ t('tools.certificate-encoding-converter.about.usageItem3') }}</li>
            <li>{{ t('tools.certificate-encoding-converter.about.usageItem4') }}</li>
          </ul>
        </div>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { Copy, Upload } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import { useCertificateEncodingConverter } from './useCertificateEncodingConverter'

const {
  t,
  input,
  output,
  targetFormat,
  errorMessage,
  inputFileName,
  fileExtension,
  targetFormats,
  detectedInputFormat,
  outputFormat,
  canConvert,
  conversionInfo,
  convert,
  clearAll,
  downloadOutput,
  copyOutput,
  handleFileLoad,
  getFormatBadgeClass,
} = useCertificateEncodingConverter()

const isDragging = ref(false)
const fileInputRef = ref<HTMLInputElement>()

function triggerFilePicker() {
  fileInputRef.value?.click()
}

async function onFileSelect(e: Event) {
  const inputEl = e.target as HTMLInputElement
  const file = inputEl.files?.[0]
  inputEl.value = ''
  if (file) {
    await handleFileLoad(file)
  }
}

function handleDragOver(e: DragEvent) {
  e.preventDefault()
  isDragging.value = true
}

function handleDragLeave(e: DragEvent) {
  e.preventDefault()
  const zone = e.currentTarget as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (!zone || !related || !zone.contains(related)) {
    isDragging.value = false
  }
}

async function handleDrop(e: DragEvent) {
  e.preventDefault()
  isDragging.value = false

  const files = e.dataTransfer?.files
  if (!files || files.length === 0) {
    return
  }

  await handleFileLoad(files[0])
}
</script>
