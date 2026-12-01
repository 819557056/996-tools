<template>
  <div class="min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col gap-4">
    <!-- 工具栏 -->
    <BaseCard class="p-4">
      <div class="flex flex-wrap gap-3 items-center">
        <!-- 格式选择 -->
        <div class="flex items-center gap-2">
          <BaseLabel class="text-sm whitespace-nowrap">{{ tr('源格式', 'From') }}</BaseLabel>
          <BaseSelect v-model="sourceFormat" class="w-32">
            <option v-for="opt in formatOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </BaseSelect>
        </div>

        <button
          type="button"
          @click="swapFormats"
          class="p-2 hover:bg-accent rounded transition-colors"
          :title="tr('交换源格式与目标格式', 'Swap formats and contents')"
        >
          <ArrowLeftRight class="w-4 h-4" />
        </button>

        <div class="flex items-center gap-2">
          <BaseLabel class="text-sm whitespace-nowrap">{{ tr('目标格式', 'To') }}</BaseLabel>
          <BaseSelect v-model="targetFormat" class="w-32">
            <option v-for="opt in formatOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </BaseSelect>
        </div>

        <div class="hidden sm:block w-px h-6 bg-border"></div>

        <!-- 操作按钮 -->
        <BaseButton @click="() => convert()" size="sm" variant="default">
          <RefreshCw class="w-4 h-4 mr-1" :class="{ 'animate-spin': isConverting }" />
          {{ tr('转换', 'Convert') }}
        </BaseButton>

        <BaseButton @click="toggleAutoConvert" size="sm" variant="outline">
          <Zap class="w-4 h-4 mr-1" :class="{ 'text-yellow-500': autoConvertEnabled }" />
          {{ autoConvertEnabled ? tr('自动转换', 'Auto: ON') : tr('手动转换', 'Auto: OFF') }}
        </BaseButton>

        <BaseButton @click="copyResult" size="sm" variant="outline">
          <Copy class="w-4 h-4 mr-1" /> {{ tr('复制结果', 'Copy Result') }}
        </BaseButton>

        <BaseButton @click="downloadResult" size="sm" variant="outline">
          <Download class="w-4 h-4 mr-1" /> {{ t('common.download') }}
        </BaseButton>

        <div class="flex-1"></div>

        <BaseButton @click="loadExample" size="sm" variant="outline">
          {{ tr('示例', 'Example') }}
        </BaseButton>

        <BaseButton @click="clear" size="sm" variant="destructive">
          <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
        </BaseButton>
      </div>

      <!-- 错误提示 -->
      <div
        v-if="error"
        class="mt-2 p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
      >
        {{ error }}
      </div>

      <!-- 格式说明 -->
      <div
        v-if="formatDescription && !error"
        class="mt-2 p-2 text-xs text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 rounded border border-blue-200 dark:border-blue-800"
      >
        <strong>{{ tr('提示：', 'Tip: ') }}</strong>{{ formatDescription }}
      </div>
    </BaseCard>

    <!-- 双编辑器布局 -->
    <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- 源编辑器 -->
      <div class="border rounded-md overflow-hidden shadow-sm flex flex-col min-h-[300px] lg:min-h-0">
        <div class="bg-muted px-3 py-2 border-b flex items-center justify-between">
          <span class="text-sm font-medium">
            {{ tr('源数据', 'Source') }} ({{ sourceFormat.toUpperCase() }})
          </span>
          <BaseButton
            @click="formatSource"
            size="xs"
            variant="ghost"
            v-if="canFormat(sourceFormat)"
          >
            <Wand2 class="w-3 h-3 mr-1" /> {{ tr('格式化', 'Format') }}
          </BaseButton>
        </div>
        <div class="flex-1 min-h-0">
          <VueMonacoEditor
            v-model:value="sourceContent"
            :language="getEditorLanguage(sourceFormat)"
            :theme="editorTheme"
            :options="editorOptions"
            class="h-full"
            @change="onSourceChange"
          />
        </div>
      </div>

      <!-- 目标编辑器 -->
      <div class="border rounded-md overflow-hidden shadow-sm flex flex-col min-h-[300px] lg:min-h-0">
        <div class="bg-muted px-3 py-2 border-b flex items-center justify-between">
          <span class="text-sm font-medium">
            {{ tr('转换结果', 'Output') }} ({{ targetFormat.toUpperCase() }})
          </span>
          <div class="flex gap-1">
            <BaseButton
              @click="formatTarget"
              size="xs"
              variant="ghost"
              v-if="canFormat(targetFormat)"
            >
              <Wand2 class="w-3 h-3 mr-1" /> {{ tr('格式化', 'Format') }}
            </BaseButton>
          </div>
        </div>
        <div class="flex-1 min-h-0">
          <VueMonacoEditor
            v-model:value="targetContent"
            :language="getEditorLanguage(targetFormat)"
            :theme="editorTheme"
            :options="{ ...editorOptions, readOnly: false }"
            class="h-full"
          />
        </div>
      </div>
    </div>

    <!-- 转换矩阵快捷方式 -->
    <BaseCard class="p-3">
      <div class="text-xs text-muted-foreground mb-2">
        {{ tr('快速转换：', 'Quick Presets:') }}
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          v-for="conversion in quickConversions"
          :key="`${conversion.from}-${conversion.to}`"
          @click="selectConversion(conversion.from, conversion.to)"
          class="px-3 py-1 text-xs rounded border hover:bg-accent transition-colors"
          :class="{
            'bg-primary text-primary-foreground border-primary':
              sourceFormat === conversion.from && targetFormat === conversion.to
          }"
        >
          {{ conversion.label }}
        </button>
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  RefreshCw,
  ArrowLeftRight,
  Copy,
  Download,
  Trash2,
  Zap,
  Wand2
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useFormatConverter } from './useFormatConverter'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const VueMonacoEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoEditor)
)

const themeStore = useThemeStore()
const { actualTheme } = storeToRefs(themeStore)

const editorTheme = computed(() => (actualTheme.value === 'dark' ? 'vs-dark' : 'vs'))

const {
  sourceFormat,
  targetFormat,
  sourceContent,
  targetContent,
  error,
  autoConvertEnabled,
  isConverting,
  formatOptions,
  formatDescription,
  quickConversions,
  convert,
  swapFormats,
  toggleAutoConvert,
  copyResult,
  downloadResult,
  formatSource,
  formatTarget,
  loadExample,
  clear,
  selectConversion,
  onSourceChange,
  canFormat,
  getEditorLanguage
} = useFormatConverter()

const editorOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 13,
  tabSize: 2,
  wordWrap: 'on',
  lineNumbers: 'on',
  renderWhitespace: 'selection',
  folding: true
}
</script>
