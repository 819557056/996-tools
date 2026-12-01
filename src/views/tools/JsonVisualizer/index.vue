<template>
  <div class="min-h-[700px] lg:h-[calc(100vh-8rem)] flex flex-col lg:flex-row gap-4">
    <!-- Left Panel: JSON Input -->
    <div class="w-full lg:w-96 flex flex-col gap-4 shrink-0">
      <BaseCard class="p-4">
        <div class="space-y-3">
          <div class="flex items-center gap-2">
            <BaseLabel class="whitespace-nowrap">
              {{ t('tools.jsonVisualizer.visualizationType') }}:
            </BaseLabel>
            <BaseSelect v-model="visualizationType" class="flex-1">
              <option value="tree">{{ t('tools.jsonVisualizer.tree') }}</option>
              <option value="graph">{{ t('tools.jsonVisualizer.graph') }}</option>
              <option value="sunburst">{{ t('tools.jsonVisualizer.sunburst') }}</option>
            </BaseSelect>
          </div>

          <div class="flex gap-2">
            <BaseButton size="sm" @click="() => visualize()" class="flex-1">
              <Eye class="w-4 h-4 mr-1" /> {{ t('tools.jsonVisualizer.visualize') }}
            </BaseButton>
            <BaseButton
              size="sm"
              variant="outline"
              @click="exportImage"
              :disabled="!hasRenderedChart"
            >
              <Download class="w-4 h-4 mr-1" /> {{ t('tools.jsonVisualizer.export') }}
            </BaseButton>
          </div>

          <div class="flex gap-2">
            <BaseButton size="sm" variant="outline" @click="loadExample" class="flex-1">
              {{ tr('示例', 'Example') }}
            </BaseButton>
            <BaseButton size="sm" variant="destructive" @click="clear">
              <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
            </BaseButton>
          </div>

          <div
            v-if="error"
            class="p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
          >
            {{ error }}
          </div>
        </div>
      </BaseCard>

      <!-- JSON Input -->
      <div class="flex-1 flex flex-col gap-2 min-h-[260px] lg:min-h-0">
        <div class="flex items-center gap-2 px-1">
          <FileJson class="w-4 h-4 text-muted-foreground" />
          <span class="text-sm font-medium">{{ t('tools.jsonVisualizer.inputJson') }}</span>
        </div>
        <div class="flex-1 border rounded-md overflow-hidden shadow-sm relative">
          <div
            v-if="!inputJson"
            class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
          >
            <div class="text-muted-foreground/40 text-sm font-medium select-none flex flex-col items-center gap-2">
              <FileJson class="w-10 h-10 opacity-20" />
              <p class="text-center px-4">{{ t('tools.jsonVisualizer.inputJson') }}</p>
            </div>
          </div>
          <VueMonacoEditor
            v-model:value="inputJson"
            language="json"
            :theme="editorTheme"
            :options="editorOptions"
            class="h-full w-full"
          />
        </div>
      </div>

      <!-- Help Panel -->
      <BaseCard class="p-4">
        <div class="flex items-center gap-2 mb-2">
          <Info class="w-4 h-4" />
          <span class="text-sm font-medium">{{ t('tools.jsonVisualizer.tips') }}</span>
        </div>
        <div class="text-xs text-muted-foreground space-y-1">
          <div>
            <strong>{{ t('tools.jsonVisualizer.tree') }}:</strong>
            {{ tr('清晰展示层级展开结构', 'Clear hierarchical tree with collapsible nodes') }}
          </div>
          <div>
            <strong>{{ t('tools.jsonVisualizer.graph') }}:</strong>
            {{ tr('力导向图谱，支持自由拖拽与缩放', 'Force-directed graph with pan and zoom') }}
          </div>
          <div>
            <strong>{{ t('tools.jsonVisualizer.sunburst') }}:</strong>
            {{ tr('径向层级比例视图，点击扇区下钻聚焦', 'Radial hierarchy; click sectors to drill down') }}
          </div>
        </div>
      </BaseCard>
    </div>

    <!-- Right Panel: Visualization -->
    <div class="flex-1 flex flex-col gap-2 min-w-0 min-h-[420px] lg:min-h-0">
      <div class="flex items-center gap-2 px-1">
        <Network class="w-4 h-4 text-muted-foreground" />
        <span class="text-sm font-medium">{{ t('tools.jsonVisualizer.visualizationView') }}</span>
        <span v-if="visualizationType === 'tree'" class="text-xs text-muted-foreground">
          {{ tr('(点击节点展开/折叠)', '(Click nodes to expand/collapse)') }}
        </span>
        <span v-if="visualizationType === 'graph'" class="text-xs text-muted-foreground">
          {{ tr('(可拖拽和滚轮缩放)', '(Drag nodes & scroll to zoom)') }}
        </span>
        <span v-if="visualizationType === 'sunburst'" class="text-xs text-muted-foreground">
          {{ tr('(点击扇区聚焦/返回)', '(Click sectors to focus)') }}
        </span>
      </div>
      <div class="flex-1 border rounded-md overflow-hidden shadow-sm bg-white dark:bg-zinc-950 relative">
        <div
          v-if="!hasRenderedChart"
          class="absolute inset-0 flex items-center justify-center pointer-events-none z-10"
        >
          <div class="text-muted-foreground/40 text-base sm:text-lg font-medium select-none flex flex-col items-center gap-3 px-4 text-center">
            <Network class="w-16 h-16 opacity-20" />
            <p>
              {{
                tr(
                  '点击左侧“可视化”按钮生成交互式图表',
                  'Click Visualize on the left to render interactive chart'
                )
              }}
            </p>
          </div>
        </div>
        <div ref="chartContainer" class="w-full h-full"></div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { FileJson, Eye, Download, Trash2, Network, Info } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useJsonVisualizer } from './useJsonVisualizer'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const {
  inputJson,
  error,
  visualizationType,
  hasRenderedChart,
  visualize,
  exportImage,
  loadExample,
  clear,
  initChart,
  dispose
} = useJsonVisualizer()

const VueMonacoEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoEditor)
)

const themeStore = useThemeStore()
const { actualTheme } = storeToRefs(themeStore)

const editorTheme = computed(() => (actualTheme.value === 'dark' ? 'vs-dark' : 'vs'))

const editorOptions = {
  automaticLayout: true,
  formatOnPaste: true,
  formatOnType: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 12,
  tabSize: 2
}

const chartContainer = ref<HTMLElement | null>(null)

onMounted(() => {
  if (chartContainer.value) {
    initChart(chartContainer.value)
  }
})

onUnmounted(() => {
  dispose()
})
</script>
