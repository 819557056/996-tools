<template>
  <div class="min-h-[700px] lg:h-[calc(100vh-8rem)] flex flex-col lg:flex-row gap-4">
    <!-- Main Content -->
    <div class="flex-1 flex flex-col gap-4 min-w-0">
      <!-- Toolbar -->
      <BaseCard class="p-4">
        <div class="flex flex-wrap gap-3 items-center mb-3">
          <div class="flex items-center gap-2">
            <BaseLabel class="whitespace-nowrap">{{ t('tools.jsonQuery.queryEngine') }}:</BaseLabel>
            <BaseSelect v-model="queryEngine" class="w-32">
              <option value="jsonpath">JSONPath</option>
              <option value="jmespath">JMESPath</option>
            </BaseSelect>
          </div>

          <div class="flex-1 min-w-[220px] flex items-center gap-2">
            <BaseLabel class="whitespace-nowrap hidden sm:inline">
              {{ t('tools.jsonQuery.queryExpression') }}:
            </BaseLabel>
            <BaseInput
              v-model="queryExpression"
              :placeholder="
                queryEngine === 'jsonpath'
                  ? tr('例如 $.store.book[*].title', 'e.g. $.store.book[*].title')
                  : tr('例如 store.book[*].title', 'e.g. store.book[*].title')
              "
              class="flex-1 font-mono"
              @keydown.enter="() => executeQuery()"
            />
          </div>

          <BaseButton size="sm" @click="() => executeQuery()">
            <Search class="w-4 h-4 mr-1" /> {{ t('tools.jsonQuery.query') }}
          </BaseButton>

          <BaseButton size="sm" variant="outline" @click="copyResult">
            <Copy class="w-4 h-4 mr-1" /> {{ t('common.copy') }}
          </BaseButton>

          <BaseButton size="sm" variant="outline" @click="loadExample">
            {{ tr('示例', 'Example') }}
          </BaseButton>

          <BaseButton size="sm" variant="destructive" @click="clear">
            <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
          </BaseButton>
        </div>

        <!-- Example Queries -->
        <div class="flex flex-wrap gap-2 items-center">
          <span class="text-xs text-muted-foreground">{{ t('tools.jsonQuery.examples') }}:</span>
          <button
            type="button"
            v-for="example in getExamples()"
            :key="example.query"
            @click="loadExampleQuery(example.query)"
            class="text-xs px-2 py-1 rounded bg-primary/10 hover:bg-primary/20 text-primary transition-colors"
          >
            {{ example.label }}
          </button>
        </div>

        <div
          v-if="error"
          class="mt-3 p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
        >
          {{ error }}
        </div>
      </BaseCard>

      <!-- Editors Grid -->
      <div class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
        <!-- Input JSON -->
        <div class="flex flex-col gap-2 min-h-[280px] lg:min-h-0">
          <div class="flex items-center gap-2 px-1">
            <Database class="w-4 h-4 text-muted-foreground" />
            <span class="text-sm font-medium">{{ t('tools.jsonQuery.inputJson') }}</span>
          </div>
          <div class="flex-1 border rounded-md overflow-hidden shadow-sm relative">
            <div
              v-if="!inputJson"
              class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
            >
              <div class="text-muted-foreground/40 text-sm font-medium select-none flex flex-col items-center gap-2">
                <Database class="w-10 h-10 opacity-20" />
                <p>{{ t('tools.jsonQuery.inputJson') }}</p>
              </div>
            </div>
            <VueMonacoEditor
              v-model:value="inputJson"
              language="json"
              :theme="editorTheme"
              :options="editorOptions"
              @mount="handleMount"
              class="h-full w-full"
            />
          </div>
        </div>

        <!-- Query Result -->
        <div class="flex flex-col gap-2 min-h-[280px] lg:min-h-0">
          <div class="flex items-center gap-2 px-1">
            <FileOutput class="w-4 h-4 text-muted-foreground" />
            <span class="text-sm font-medium">{{ t('tools.jsonQuery.result') }}</span>
          </div>
          <div class="flex-1 border rounded-md overflow-hidden shadow-sm relative">
            <div
              v-if="!resultJson"
              class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
            >
              <div class="text-muted-foreground/40 text-sm font-medium select-none flex flex-col items-center gap-2">
                <FileOutput class="w-10 h-10 opacity-20" />
                <p>{{ tr('查询结果将显示在这里', 'Query result will appear here') }}</p>
              </div>
            </div>
            <VueMonacoEditor
              v-model:value="resultJson"
              language="json"
              :theme="editorTheme"
              :options="{ ...editorOptions, readOnly: true }"
              class="h-full w-full"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- History & Help Sidebar -->
    <div class="w-full lg:w-72 flex flex-col sm:flex-row lg:flex-col gap-4">
      <BaseCard class="p-4 flex-1 flex flex-col min-h-[180px]">
        <div class="flex items-center justify-between mb-3">
          <div class="flex items-center gap-2">
            <History class="w-4 h-4" />
            <span class="text-sm font-medium">{{ t('tools.jsonQuery.history') }}</span>
          </div>
          <button
            type="button"
            v-if="queryHistory.length > 0"
            @click="clearHistory"
            class="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {{ t('tools.jsonQuery.clearHistory') }}
          </button>
        </div>

        <div
          v-if="queryHistory.length === 0"
          class="flex-1 flex items-center justify-center text-xs text-muted-foreground"
        >
          {{ tr('暂无历史记录', 'No query history yet') }}
        </div>

        <div v-else class="flex-1 max-h-60 lg:max-h-none overflow-y-auto space-y-2">
          <button
            type="button"
            v-for="(item, index) in queryHistory"
            :key="index"
            @click="loadFromHistory(item)"
            class="w-full text-left p-2 rounded border border-border hover:bg-accent transition-colors group"
          >
            <div class="text-[11px] font-semibold text-primary mb-0.5">
              {{ item.engine.toUpperCase() }}
            </div>
            <div class="text-xs font-mono text-muted-foreground break-all line-clamp-2 group-hover:text-foreground transition-colors">
              {{ item.expression }}
            </div>
          </button>
        </div>
      </BaseCard>

      <!-- Query Help -->
      <BaseCard class="p-4 sm:w-64 lg:w-auto">
        <div class="flex items-center gap-2 mb-3">
          <HelpCircle class="w-4 h-4" />
          <span class="text-sm font-medium">{{ t('tools.jsonQuery.syntax') }}</span>
        </div>
        <div class="text-xs text-muted-foreground space-y-2">
          <div v-if="queryEngine === 'jsonpath'">
            <div class="font-medium mb-1">JSONPath:</div>
            <div class="space-y-1 font-mono">
              <div>$ - {{ tr('根节点', 'Root object') }}</div>
              <div>@ - {{ tr('当前节点', 'Current node') }}</div>
              <div>. - {{ tr('子节点', 'Child property') }}</div>
              <div>.. - {{ tr('递归查找', 'Recursive descent') }}</div>
              <div>* - {{ tr('通配符', 'Wildcard') }}</div>
              <div>[n] - {{ tr('数组索引', 'Array index') }}</div>
              <div>[?(@.x)] - {{ tr('条件过滤', 'Filter expression') }}</div>
            </div>
          </div>
          <div v-else>
            <div class="font-medium mb-1">JMESPath:</div>
            <div class="space-y-1 font-mono">
              <div>foo.bar - {{ tr('访问属性', 'Nested field') }}</div>
              <div>foo[0] - {{ tr('数组索引', 'Index access') }}</div>
              <div>foo[*] - {{ tr('展开数组', 'Wildcard projection') }}</div>
              <div>[?x &gt; `5`] - {{ tr('条件过滤', 'Filter projection') }}</div>
              <div>length() - {{ tr('内置函数', 'Length function') }}</div>
              <div>sort_by() - {{ tr('字段排序', 'Sort function') }}</div>
            </div>
          </div>
        </div>
      </BaseCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Search,
  Copy,
  Trash2,
  Database,
  FileOutput,
  History,
  HelpCircle
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useJsonQuery } from './useJsonQuery'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const {
  inputJson,
  queryExpression,
  resultJson,
  error,
  queryEngine,
  queryHistory,
  handleMount,
  executeQuery,
  loadFromHistory,
  clearHistory,
  copyResult,
  loadExample,
  clear,
  getExamples,
  loadExampleQuery
} = useJsonQuery()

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
  fontSize: 13,
  tabSize: 2
}
</script>
