<template>
  <div class="max-w-6xl mx-auto">
    <!-- 标题区域 -->
    <div class="mb-6">
      <h1 class="text-2xl font-bold mb-2">{{ t('tools.binary-viewer.title') }}</h1>
      <p class="text-sm text-muted-foreground">
        {{ t('tools.binary-viewer.description') }}
      </p>
    </div>

    <BaseCard class="p-6 space-y-5">
      <!-- 控制栏：模式切换、每行字节数、偏移量、操作按钮 -->
      <div class="flex flex-wrap items-end gap-4">
        <!-- 输入源模式切换（始终可见，无需先清空即可切换或重新加载） -->
        <div class="space-y-2">
          <BaseLabel>{{ tr('数据来源', 'Input Source') }}</BaseLabel>
          <div class="flex rounded-md border overflow-hidden h-10">
            <button
              type="button"
              @click="inputMode = 'file'"
              class="px-3.5 text-sm font-medium transition-colors"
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
              class="px-3.5 text-sm font-medium border-l transition-colors"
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

        <!-- 文本输入编码选择 -->
        <div v-if="inputMode === 'text'" class="w-40 space-y-2">
          <BaseLabel>{{ tr('输入编码', 'Input Encoding') }}</BaseLabel>
          <BaseSelect v-model="textEncoding">
            <option value="auto">{{ tr('自动识别 (Auto)', 'Auto Detect') }}</option>
            <option value="utf-8">UTF-8</option>
            <option value="hex">Hex</option>
            <option value="base64">Base64 / PEM</option>
          </BaseSelect>
        </div>

        <!-- 每行字节数 -->
        <div class="w-36 space-y-2">
          <BaseLabel for="bytesPerLine">{{ t('tools.binary-viewer.bytesPerLine') }}</BaseLabel>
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

        <!-- 起始偏移 -->
        <div class="w-40 space-y-2">
          <BaseLabel for="startOffset">{{ t('tools.binary-viewer.startOffset') }}</BaseLabel>
          <BaseInput
            id="startOffset"
            v-model.number="startOffset"
            type="number"
            min="0"
            :placeholder="t('tools.binary-viewer.startOffsetPlaceholder')"
          />
        </div>

        <div class="flex-1"></div>

        <!-- 操作按钮 -->
        <div class="flex gap-2">
          <BaseButton
            variant="outline"
            size="default"
            @click="copyToClipboard"
            :disabled="!hexOutput"
          >
            <Clipboard class="h-4 w-4 mr-2" />
            {{ t('tools.binary-viewer.copy') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="default"
            @click="handleClear"
            :disabled="!hexOutput && !fileInput && !textInput"
          >
            <X class="h-4 w-4 mr-2" />
            {{ t('tools.binary-viewer.clear') }}
          </BaseButton>
        </div>
      </div>

      <!-- 错误提示 -->
      <div
        v-if="parseError"
        class="p-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
      >
        {{ parseError }}
      </div>

      <!-- 输入面板（当已有输出时自动变为紧凑形态，随时可换文件或继续编辑文本） -->
      <div v-if="inputMode === 'file'">
        <input
          ref="fileInputRef"
          type="file"
          class="hidden"
          @change="handleFileChange"
        />
        <div
          class="border-2 border-dashed rounded-lg text-center transition-colors cursor-pointer flex flex-col items-center justify-center"
          :class="[
            isDragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50',
            hexOutput ? 'p-4 sm:flex-row sm:justify-between sm:text-left gap-3' : 'p-12 h-[320px]'
          ]"
          @click="triggerFileInput"
          @dragover.prevent="handleDragOver"
          @dragleave="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <div class="flex items-center gap-3" :class="{ 'flex-col': !hexOutput }">
            <Upload
              class="text-muted-foreground shrink-0"
              :class="hexOutput ? 'h-6 w-6' : 'h-14 w-14 mb-2'"
            />
            <div>
              <p class="text-sm font-medium text-foreground">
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
          </div>
          <BaseButton variant="outline" size="sm" :class="{ 'mt-4': !hexOutput }">
            {{ fileInput ? tr('更换文件', 'Change File') : t('tools.binary-viewer.selectFile') }}
          </BaseButton>
        </div>
      </div>

      <div v-else class="space-y-3">
        <BaseTextarea
          v-model="textInput"
          :placeholder="t('tools.binary-viewer.textInputPlaceholder')"
          :rows="hexOutput ? 5 : 10"
          class="font-mono text-xs"
        />
        <div class="flex justify-end">
          <BaseButton @click="() => processInput()" :disabled="!textInput">
            <RefreshCw class="mr-2 h-4 w-4" />
            {{ t('tools.binary-viewer.process') }}
          </BaseButton>
        </div>
      </div>

      <!-- 分页导航与十六进制输出区域 -->
      <div v-if="hexOutput" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-md border bg-muted/40 text-xs">
          <div class="font-mono text-muted-foreground">
            {{
              tr(
                `字节范围: ${pageByteStart.toLocaleString()} – ${pageByteEnd.toLocaleString()} / 共 ${totalBytes.toLocaleString()} 字节 (${formatFileSize(totalBytes)})`,
                `Bytes: ${pageByteStart.toLocaleString()} – ${pageByteEnd.toLocaleString()} of ${totalBytes.toLocaleString()} (${formatFileSize(totalBytes)})`
              )
            }}
          </div>

          <div v-if="totalPages > 1" class="flex items-center gap-2">
            <BaseButton
              size="xs"
              variant="outline"
              :disabled="currentPage <= 1"
              @click="goToPage(currentPage - 1)"
            >
              <ChevronLeft class="h-3.5 w-3.5 mr-0.5" /> {{ tr('上一页', 'Prev') }}
            </BaseButton>
            <span class="font-mono px-1">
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
        </div>

        <div class="hex-viewer">
          <pre>{{ hexOutput }}</pre>
        </div>
      </div>
    </BaseCard>

    <!-- 关于说明 -->
    <BaseCard class="mt-6 p-6">
      <div class="space-y-3 text-sm">
        <p class="font-semibold text-base">{{ t('tools.binary-viewer.about.title') }}</p>

        <div>
          <p class="font-medium mb-2">{{ t('tools.binary-viewer.about.format') }}</p>
          <ul class="list-disc list-inside space-y-1 text-muted-foreground ml-2">
            <li>{{ t('tools.binary-viewer.about.formatItem1') }}</li>
            <li>{{ t('tools.binary-viewer.about.formatItem2') }}</li>
            <li>{{ t('tools.binary-viewer.about.formatItem3') }}</li>
          </ul>
        </div>

        <div>
          <p class="font-medium mb-2">{{ t('tools.binary-viewer.about.usage') }}</p>
          <ul class="list-disc list-inside space-y-1 text-muted-foreground ml-2">
            <li>{{ t('tools.binary-viewer.about.usageItem1') }}</li>
            <li>{{ t('tools.binary-viewer.about.usageItem2') }}</li>
            <li>{{ t('tools.binary-viewer.about.usageItem3') }}</li>
          </ul>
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

<style scoped>
.hex-viewer {
  @apply bg-muted rounded-lg p-4 overflow-x-auto min-h-[300px] max-h-[600px];
}

.hex-viewer pre {
  @apply m-0 font-mono text-xs leading-relaxed whitespace-pre text-foreground;
}

:global(.dark) .hex-viewer {
  @apply bg-zinc-900;
}

:global(.dark) .hex-viewer pre {
  @apply text-zinc-300;
}
</style>
