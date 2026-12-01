<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Input Source, Controls & About -->
    <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <div>
        <h1 class="text-xl font-bold mb-1">{{ t('tools.binary-viewer.title') }}</h1>
        <p class="text-xs text-muted-foreground">
          {{ t('tools.binary-viewer.description') }}
        </p>
      </div>

      <!-- Input Source Toggle -->
      <div class="space-y-1.5">
        <BaseLabel>{{ tr('数据来源', 'Input Source') }}</BaseLabel>
        <div class="grid grid-cols-2 rounded-md border overflow-hidden h-9">
          <button
            type="button"
            @click="inputMode = 'file'"
            class="px-3 text-xs sm:text-sm font-medium transition-colors"
            :class="
              inputMode === 'file'
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-foreground hover:bg-accent'
            "
          >
            {{ t('tools.binary-viewer.modeFile') }}
          </button>
          <button
            type="button"
            @click="inputMode = 'text'"
            class="px-3 text-xs sm:text-sm font-medium border-l transition-colors"
            :class="
              inputMode === 'text'
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-foreground hover:bg-accent'
            "
          >
            {{ t('tools.binary-viewer.modeText') }}
          </button>
        </div>
      </div>

      <!-- Input Encoding Selector (Text mode) -->
      <div v-if="inputMode === 'text'" class="space-y-1.5">
        <BaseLabel>{{ tr('输入编码', 'Input Encoding') }}</BaseLabel>
        <BaseSelect v-model="textEncoding">
          <option value="auto">{{ tr('自动识别 (Auto)', 'Auto Detect') }}</option>
          <option value="utf-8">UTF-8</option>
          <option value="hex">Hex</option>
          <option value="base64">Base64 / PEM</option>
        </BaseSelect>
      </div>

      <!-- File Dropzone or Textarea -->
      <div v-if="inputMode === 'file'">
        <input
          ref="fileInputRef"
          type="file"
          class="hidden"
          @change="handleFileChange"
        />
        <div
          class="border-2 border-dashed rounded-lg p-5 text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-2.5"
          :class="
            isDragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
          "
          @click="triggerFileInput"
          @dragover.prevent="handleDragOver"
          @dragleave="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <Upload class="h-8 w-8 text-muted-foreground shrink-0" />
          <div class="space-y-1">
            <p class="text-xs sm:text-sm font-medium text-foreground break-all">
              <template v-if="fileInput">
                {{ fileInput.name }} ({{ formatFileSize(fileInput.size) }})
              </template>
              <template v-else>
                {{ t('tools.binary-viewer.uploadHint') }}
              </template>
            </p>
            <p v-if="fileInput" class="text-xs text-muted-foreground">
              {{
                tr(
                  '按需分片加载（每页 16 KB），点击或拖拽可随时更换文件',
                  'On-demand 16 KB slice rendering; click or drop to inspect another file'
                )
              }}
            </p>
          </div>
          <BaseButton variant="outline" size="sm">
            {{ fileInput ? tr('更换文件', 'Change File') : t('tools.binary-viewer.selectFile') }}
          </BaseButton>
        </div>
      </div>

      <div v-else class="space-y-2.5">
        <BaseTextarea
          v-model="textInput"
          :placeholder="t('tools.binary-viewer.textInputPlaceholder')"
          :rows="6"
          class="font-mono text-xs resize-none"
        />
        <BaseButton class="w-full" @click="() => processInput()" :disabled="!textInput">
          <RefreshCw class="mr-2 h-4 w-4" />
          {{ t('tools.binary-viewer.process') }}
        </BaseButton>
      </div>

      <!-- Bytes Per Line & Start Offset Mini Grid -->
      <div class="grid grid-cols-2 gap-3 pt-2 border-t">
        <div class="space-y-1.5">
          <BaseLabel for="bytesPerLine" class="text-xs">
            {{ t('tools.binary-viewer.bytesPerLine') }}
          </BaseLabel>
          <BaseInput
            id="bytesPerLine"
            v-model.number="bytesPerLine"
            type="number"
            min="8"
            max="32"
            step="8"
            :placeholder="t('tools.binary-viewer.bytesPerLinePlaceholder')"
          />
        </div>

        <div class="space-y-1.5">
          <BaseLabel for="startOffset" class="text-xs">
            {{ t('tools.binary-viewer.startOffset') }}
          </BaseLabel>
          <BaseInput
            id="startOffset"
            v-model.number="startOffset"
            type="number"
            min="0"
            :placeholder="t('tools.binary-viewer.startOffsetPlaceholder')"
          />
        </div>
      </div>

      <!-- Error Banner -->
      <div
        v-if="parseError"
        class="p-2.5 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
      >
        {{ parseError }}
      </div>

      <!-- Collapsible About Notes -->
      <details class="mt-auto rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
        <summary class="cursor-pointer font-medium text-foreground select-none">
          {{ t('tools.binary-viewer.about.title') }}
        </summary>
        <div class="mt-2.5 space-y-2">
          <div>
            <p class="font-medium text-foreground mb-1">{{ t('tools.binary-viewer.about.format') }}</p>
            <ul class="list-disc list-inside space-y-0.5 ml-1">
              <li>{{ t('tools.binary-viewer.about.formatItem1') }}</li>
              <li>{{ t('tools.binary-viewer.about.formatItem2') }}</li>
              <li>{{ t('tools.binary-viewer.about.formatItem3') }}</li>
            </ul>
          </div>
          <div>
            <p class="font-medium text-foreground mb-1">{{ t('tools.binary-viewer.about.usage') }}</p>
            <ul class="list-disc list-inside space-y-0.5 ml-1">
              <li>{{ t('tools.binary-viewer.about.usageItem1') }}</li>
              <li>{{ t('tools.binary-viewer.about.usageItem2') }}</li>
              <li>{{ t('tools.binary-viewer.about.usageItem3') }}</li>
            </ul>
          </div>
        </div>
      </details>
    </BaseCard>

    <!-- Right Column: Toolbar & Hex Viewport -->
    <BaseCard class="lg:col-span-8 p-4 flex flex-col gap-3 min-h-0 overflow-hidden">
      <!-- Top Toolbar -->
      <div class="flex-none flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <h2 class="font-semibold text-sm shrink-0">
            {{ tr('十六进制视图', 'Hexadecimal View') }}
          </h2>
          <span
            v-if="hexOutput"
            class="text-xs font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded"
          >
            {{
              tr(
                `${pageByteStart.toLocaleString()} – ${pageByteEnd.toLocaleString()} / ${totalBytes.toLocaleString()} 字节 (${formatFileSize(totalBytes)})`,
                `${pageByteStart.toLocaleString()} – ${pageByteEnd.toLocaleString()} of ${totalBytes.toLocaleString()} B (${formatFileSize(totalBytes)})`
              )
            }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div v-if="hexOutput && totalPages > 1" class="flex items-center gap-1.5 mr-1">
            <BaseButton
              size="xs"
              variant="outline"
              :disabled="currentPage <= 1"
              @click="goToPage(currentPage - 1)"
            >
              <ChevronLeft class="h-3.5 w-3.5 mr-0.5" /> {{ tr('上一页', 'Prev') }}
            </BaseButton>
            <span class="font-mono text-xs px-1">
              {{ currentPage }} / {{ totalPages }}
            </span>
            <BaseButton
              size="xs"
              variant="outline"
              :disabled="currentPage >= totalPages"
              @click="goToPage(currentPage + 1)"
            >
              {{ tr('下一页', 'Next') }} <ChevronRight class="h-3.5 w-3.5 ml-0.5" />
            </BaseButton>
          </div>

          <BaseButton
            variant="outline"
            size="sm"
            @click="copyToClipboard"
            :disabled="!hexOutput"
          >
            <Clipboard class="h-3.5 w-3.5 mr-1.5" />
            {{ t('tools.binary-viewer.copy') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            @click="handleClear"
            :disabled="!hexOutput && !fileInput && !textInput"
          >
            <X class="h-3.5 w-3.5 mr-1.5" />
            {{ t('tools.binary-viewer.clear') }}
          </BaseButton>
        </div>
      </div>

      <!-- Main Hex Viewport -->
      <div
        class="flex-1 overflow-auto min-h-0 rounded-lg bg-muted/40 dark:bg-zinc-900 p-3 font-mono text-xs leading-relaxed scrollbar-thin"
      >
        <pre
          v-if="hexOutput"
          class="m-0 whitespace-pre text-foreground dark:text-zinc-300"
        >{{ hexOutput }}</pre>
        <div
          v-else
          class="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-muted-foreground font-sans gap-2"
        >
          <Upload class="h-10 w-10 opacity-40" />
          <p class="text-sm">
            {{
              tr(
                '在左侧上传文件或输入文本后，此处将显示十六进制与 ASCII 对照转储',
                'Upload a file or process text on the left to inspect its hexadecimal & ASCII dump'
              )
            }}
          </p>
        </div>
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import {
  Clipboard,
  Upload,
  X,
  RefreshCw,
  ChevronLeft,
  ChevronRight
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { useBinaryViewer } from './useBinaryViewer'

const {
  t,
  tr,
  inputMode,
  textEncoding,
  fileInput,
  textInput,
  hexOutput,
  bytesPerLine,
  startOffset,
  totalBytes,
  currentPage,
  totalPages,
  pageByteStart,
  pageByteEnd,
  parseError,
  goToPage,
  processInput,
  copyToClipboard,
  clearAll,
  formatFileSize
} = useBinaryViewer()

const fileInputRef = ref<HTMLInputElement>()
const isDragging = ref(false)

function triggerFileInput() {
  fileInputRef.value?.click()
}

async function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) {
    fileInput.value = file
    await processInput()
  }
  target.value = ''
}

function handleDragOver() {
  isDragging.value = true
}

function handleDragLeave(event: DragEvent) {
  const currentTarget = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (!currentTarget || !related || !currentTarget.contains(related)) {
    isDragging.value = false
  }
}

async function handleDrop(event: DragEvent) {
  isDragging.value = false

  const file = event.dataTransfer?.files[0]
  if (file) {
    fileInput.value = file
    await processInput()
  }
}

function handleClear() {
  clearAll()
  if (fileInputRef.value) {
    fileInputRef.value.value = ''
  }
}
</script>
