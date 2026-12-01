<template>
  <div class="min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col gap-4">
    <!-- Toolbar -->
    <BaseCard class="p-4">
      <div class="flex flex-wrap gap-2 items-center">
        <BaseButton size="sm" variant="default" @click="formatJson">
          <RefreshCw class="w-4 h-4 mr-1" /> {{ t('tools.json.format') }}
        </BaseButton>

        <BaseButton size="sm" variant="outline" @click="copyJson">
          <Copy class="w-4 h-4 mr-1" /> {{ t('common.copy') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border mx-1"></div>

        <BaseButton size="sm" variant="outline" @click="foldAll">
          <Minimize2 class="w-4 h-4 mr-1" /> {{ tr('折叠', 'Fold All') }}
        </BaseButton>
        <BaseButton size="sm" variant="outline" @click="unfoldAll">
          <Maximize2 class="w-4 h-4 mr-1" /> {{ tr('展开', 'Unfold All') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border mx-1"></div>

        <BaseButton size="sm" variant="outline" @click="removeComments">
          <Eraser class="w-4 h-4 mr-1" /> {{ tr('去除注释', 'Strip Comments') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border mx-1"></div>

        <BaseButton size="sm" variant="outline" @click="minifyAndCopy">
          <Copy class="w-4 h-4 mr-1" /> {{ tr('压缩复制', 'Minify & Copy') }}
        </BaseButton>
        <BaseButton size="sm" variant="outline" @click="minifyEscapeAndCopy">
          <Code2 class="w-4 h-4 mr-1" /> {{ tr('转义复制', 'Escape & Copy') }}
        </BaseButton>
        <BaseButton size="sm" variant="outline" @click="jsonToXmlAndCopy">
          <FileCode class="w-4 h-4 mr-1" /> {{ tr('转 XML 复制', 'Copy as XML') }}
        </BaseButton>
        <BaseButton size="sm" variant="outline" @click="jsonToTsAndCopy">
          <FileType class="w-4 h-4 mr-1" /> {{ tr('转 TS 复制', 'Copy as TS') }}
        </BaseButton>

        <div class="flex-1"></div>

        <BaseButton size="sm" variant="outline" @click="loadExample">
          {{ tr('示例', 'Example') }}
        </BaseButton>
        <BaseButton size="sm" variant="destructive" @click="clear">
          <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
        </BaseButton>
      </div>

      <div
        v-if="error"
        class="mt-2 p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
      >
        {{ error }}
      </div>
    </BaseCard>

    <!-- Editor -->
    <div
      class="flex-1 border rounded-md overflow-hidden shadow-sm relative min-h-[380px] lg:min-h-0"
      @dragover.prevent
      @drop.prevent="handleDrop"
    >
      <div
        v-if="!content"
        class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
      >
        <div
          class="text-muted-foreground/40 text-lg sm:text-xl font-medium select-none flex flex-col items-center gap-2 px-4 text-center"
        >
          <FileType class="w-12 h-12 opacity-20" />
          <p>{{ tr('输入 JSON 数据，或拖拽 JSON 文件到此处', 'Paste JSON data or drag & drop a JSON file here') }}</p>
        </div>
      </div>
      <VueMonacoEditor
        v-model:value="content"
        language="json"
        :theme="editorTheme"
        :options="editorOptions"
        @mount="handleMount"
        class="h-full w-full"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  RefreshCw,
  Minimize2,
  Maximize2,
  Eraser,
  Copy,
  Code2,
  FileCode,
  FileType,
  Trash2
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useJsonFormatter } from './useJsonFormatter'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const {
  content,
  error,
  handleMount,
  formatJson,
  copyJson,
  removeComments,
  foldAll,
  unfoldAll,
  minifyAndCopy,
  minifyEscapeAndCopy,
  jsonToXmlAndCopy,
  jsonToTsAndCopy,
  loadExample,
  clear
} = useJsonFormatter()

const VueMonacoEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoEditor)
)

const themeStore = useThemeStore()
const { actualTheme } = storeToRefs(themeStore)

const editorTheme = computed(() => (actualTheme.value === 'dark' ? 'vs-dark' : 'vs'))

const editorOptions = {
  automaticLayout: true,
  formatOnPaste: false,
  formatOnType: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 14,
  tabSize: 2
}

function handleDrop(e: DragEvent) {
  const file = e.dataTransfer?.files[0]
  if (file) {
    const reader = new FileReader()
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        content.value = ev.target.result
        formatJson()
      }
    }
    reader.readAsText(file)
  }
}
</script>
