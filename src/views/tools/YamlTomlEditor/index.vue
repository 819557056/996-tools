<template>
  <div class="min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col gap-4">
    <!-- 工具栏 -->
    <BaseCard class="p-4">
      <div class="flex flex-wrap gap-3 items-center">
        <!-- 编辑器类型切换 -->
        <div class="flex items-center gap-2">
          <BaseLabel class="text-sm">{{ tr('格式', 'Format') }}</BaseLabel>
          <div class="flex rounded-md border overflow-hidden">
            <button
              type="button"
              @click="switchEditorType('yaml')"
              class="px-4 py-1.5 text-sm font-medium transition-colors"
              :class="
                editorType === 'yaml'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-background text-foreground hover:bg-accent'
              "
            >
              YAML
            </button>
            <button
              type="button"
              @click="switchEditorType('toml')"
              class="px-4 py-1.5 text-sm font-medium border-l transition-colors"
              :class="
                editorType === 'toml'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-background text-foreground hover:bg-accent'
              "
            >
              TOML
            </button>
            <button
              type="button"
              @click="switchEditorType('properties')"
              class="px-3 py-1.5 text-sm font-medium border-l transition-colors"
              :class="
                editorType === 'properties'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-background text-foreground hover:bg-accent'
              "
            >
              Properties
            </button>
          </div>
        </div>

        <div class="hidden sm:block w-px h-6 bg-border"></div>

        <!-- 操作按钮 -->
        <BaseButton @click="format" size="sm" variant="default">
          <Wand2 class="w-4 h-4 mr-1" /> {{ tr('格式化', 'Format') }}
        </BaseButton>

        <BaseButton @click="validate" size="sm" variant="outline">
          <CheckCircle2 class="w-4 h-4 mr-1" /> {{ tr('验证', 'Validate') }}
        </BaseButton>

        <BaseButton
          v-if="editorType === 'yaml' && indentationIssues.length > 0"
          @click="fixIndentation"
          size="sm"
          variant="outline"
        >
          <Wrench class="w-4 h-4 mr-1" /> {{ tr('修复缩进', 'Fix Indent') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border"></div>

        <BaseButton @click="openConvertDialog" size="sm" variant="outline">
          <ArrowRightLeft class="w-4 h-4 mr-1" /> {{ tr('JSON 互转', 'JSON Bridge') }}
        </BaseButton>

        <BaseButton @click="copy" size="sm" variant="outline">
          <Copy class="w-4 h-4 mr-1" /> {{ t('common.copy') }}
        </BaseButton>

        <BaseButton @click="download" size="sm" variant="outline">
          <Download class="w-4 h-4 mr-1" /> {{ t('common.download') }}
        </BaseButton>

        <div class="flex-1"></div>

        <!-- 状态指示器 -->
        <div class="flex items-center gap-2 text-sm">
          <div
            class="flex items-center gap-1.5"
            :class="
              isValid
                ? 'text-green-600 dark:text-green-400'
                : 'text-red-600 dark:text-red-400'
            "
          >
            <div
              class="w-2 h-2 rounded-full"
              :class="isValid ? 'bg-green-500' : 'bg-red-500'"
            ></div>
            <span>{{ isValid ? tr('有效', 'Valid') : tr('无效', 'Invalid') }}</span>
          </div>
        </div>

        <BaseButton @click="loadExample" size="sm" variant="outline">
          {{ tr('示例', 'Example') }}
        </BaseButton>

        <BaseButton @click="clear" size="sm" variant="destructive">
          <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
        </BaseButton>
      </div>

      <!-- 错误提示 -->
      <div v-if="errors.length > 0" class="mt-3 space-y-1">
        <div
          v-for="(error, idx) in errors.slice(0, 3)"
          :key="idx"
          class="p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800 flex items-start gap-2"
        >
          <AlertCircle class="w-4 h-4 flex-shrink-0 mt-0.5" />
          <div>
            <span v-if="error.line" class="font-medium">
              {{ tr(`第 ${error.line} 行: `, `Line ${error.line}: `) }}
            </span>
            <span>{{ error.message }}</span>
          </div>
        </div>
        <div v-if="errors.length > 3" class="text-xs text-muted-foreground pl-6">
          {{ tr(`还有 ${errors.length - 3} 个错误...`, `${errors.length - 3} more error(s)...`) }}
        </div>
      </div>

      <!-- 缩进警告 -->
      <div
        v-if="editorType === 'yaml' && indentationIssues.length > 0 && errors.length === 0"
        class="mt-3"
      >
        <div
          class="p-2 text-xs text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-900/20 rounded border border-yellow-200 dark:border-yellow-800 flex items-start gap-2"
        >
          <AlertTriangle class="w-4 h-4 flex-shrink-0 mt-0.5" />
          <div>
            <span class="font-medium">
              {{
                tr(
                  `发现 ${indentationIssues.length} 处缩进问题`,
                  `Found ${indentationIssues.length} indentation warning(s)`
                )
              }}
            </span>
            <div class="mt-1 space-y-0.5">
              <div
                v-for="(issue, idx) in indentationIssues.slice(0, 2)"
                :key="idx"
                class="text-[11px]"
              >
                {{ tr(`第 ${issue.line} 行: `, `Line ${issue.line}: `) }}{{ issue.message }}
              </div>
            </div>
            <button
              type="button"
              @click="fixIndentation"
              class="mt-1 text-yellow-800 dark:text-yellow-200 underline hover:no-underline"
            >
              {{ tr('点击自动修复', 'Auto-fix indentation') }}
            </button>
          </div>
        </div>
      </div>

      <!-- YAML 提示 -->
      <div
        v-if="editorType === 'yaml' && errors.length === 0 && indentationIssues.length === 0"
        class="mt-2 p-2 text-xs text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 rounded border border-blue-200 dark:border-blue-800"
      >
        <strong>{{ tr('YAML 提示：', 'YAML Tip: ') }}</strong>
        {{
          tr(
            '使用空格缩进（勿用 Tab），冒号后需留空格；支持完整保留 Kubernetes 等点号键名',
            'Indent with spaces (no Tabs) and keep a space after colons; dotted keys like Kubernetes labels are preserved intact.'
          )
        }}
      </div>
    </BaseCard>

    <!-- 编辑器 -->
    <div class="flex-1 border rounded-md overflow-hidden shadow-sm flex flex-col min-h-[360px] lg:min-h-0">
      <div class="bg-muted px-3 py-2 border-b flex items-center justify-between">
        <span class="text-sm font-medium">
          {{ editorType.toUpperCase() }} {{ tr('编辑器', 'Editor') }}
        </span>
        <div class="flex items-center gap-4 text-xs text-muted-foreground">
          <span>{{ stats.lines }} {{ tr('行', 'lines') }}</span>
          <span>{{ stats.chars }} {{ tr('字符', 'chars') }}</span>
          <span>{{ stats.words }} {{ tr('词', 'words') }}</span>
        </div>
      </div>
      <div class="flex-1 min-h-0">
        <VueMonacoEditor
          v-model:value="content"
          :language="editorType === 'yaml' ? 'yaml' : 'ini'"
          :theme="editorTheme"
          :options="editorOptions"
          class="h-full"
          @mount="handleMount"
        />
      </div>
    </div>

    <!-- 转换对话框 -->
    <div
      v-if="showConvertDialog"
      class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      @click.self="showConvertDialog = false"
    >
      <BaseCard class="w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div class="p-4 border-b flex items-center justify-between">
          <h3 class="text-lg font-semibold">
            {{ tr('与 JSON 互转', 'Convert To / From JSON') }}
          </h3>
          <button
            type="button"
            @click="showConvertDialog = false"
            class="p-1 hover:bg-accent rounded"
            :aria-label="t('common.close')"
          >
            <X class="w-5 h-5" />
          </button>
        </div>
        <div class="flex-1 overflow-auto p-4">
          <div class="space-y-4">
            <div>
              <BaseLabel class="mb-2">{{ tr('导出为 JSON', 'JSON Output') }}</BaseLabel>
              <textarea
                :value="jsonOutput"
                readonly
                :placeholder="
                  tr(
                    '当前编辑器为空或存在语法错误，暂无 JSON 输出',
                    'Editor is empty or has syntax errors; no JSON output yet'
                  )
                "
                class="w-full h-56 p-3 text-sm font-mono border rounded-md bg-muted text-foreground"
              ></textarea>
            </div>
            <div class="flex gap-2">
              <BaseButton
                @click="copyJsonOutput"
                size="sm"
                class="flex-1"
                :disabled="!jsonOutput"
              >
                <Copy class="w-4 h-4 mr-1" /> {{ tr('复制 JSON', 'Copy JSON') }}
              </BaseButton>
              <BaseButton
                @click="downloadJson"
                size="sm"
                variant="outline"
                class="flex-1"
                :disabled="!jsonOutput"
              >
                <Download class="w-4 h-4 mr-1" /> {{ tr('下载 JSON', 'Download JSON') }}
              </BaseButton>
            </div>
            <div class="pt-3 border-t">
              <BaseLabel class="mb-2">
                {{
                  tr(
                    `从 JSON 导入为 ${editorType.toUpperCase()}`,
                    `Import JSON into ${editorType.toUpperCase()}`
                  )
                }}
              </BaseLabel>
              <textarea
                v-model="jsonInput"
                :placeholder="tr('在此粘贴 JSON 内容...', 'Paste JSON content here...')"
                class="w-full h-32 p-3 text-sm font-mono border rounded-md bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              ></textarea>
              <BaseButton @click="importJson" size="sm" class="mt-2">
                <Upload class="w-4 h-4 mr-1" /> {{ tr('导入到编辑器', 'Import to Editor') }}
              </BaseButton>
            </div>
          </div>
        </div>
      </BaseCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, ref, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Wand2,
  CheckCircle2,
  Wrench,
  ArrowRightLeft,
  Copy,
  Download,
  Trash2,
  AlertCircle,
  AlertTriangle,
  X,
  Upload
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import { useYamlTomlEditor } from './useYamlTomlEditor'
import { useThemeStore } from '@/stores/theme'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const VueMonacoEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoEditor)
)

const themeStore = useThemeStore()
const { actualTheme } = storeToRefs(themeStore)
const { toast } = useToast()

const editorTheme = computed(() => (actualTheme.value === 'dark' ? 'vs-dark' : 'vs'))

const {
  editorType,
  content,
  errors,
  indentationIssues,
  isValid,
  stats,
  format,
  validate,
  convertToJson,
  importFromJson,
  switchEditorType,
  fixIndentation,
  loadExample,
  copy,
  clear,
  download,
  handleMount
} = useYamlTomlEditor()

const editorOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 13,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: 'on',
  lineNumbers: 'on',
  renderWhitespace: 'boundary',
  folding: true,
  detectIndentation: false
}

// 转换对话框
const showConvertDialog = ref(false)
const jsonInput = ref('')
const jsonOutput = ref('')

function openConvertDialog() {
  jsonOutput.value = convertToJson({ silent: true })
  jsonInput.value = ''
  showConvertDialog.value = true
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && showConvertDialog.value) {
    showConvertDialog.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})

async function copyJsonOutput() {
  if (!jsonOutput.value) return
  try {
    const res: unknown = await copyToClipboard(jsonOutput.value)
    if (res === false) throw new Error('Copy failed')
    toast({ title: t('common.copied'), variant: 'success', duration: 2000 })
  } catch {
    toast({
      title: tr('复制失败', 'Failed to copy'),
      variant: 'destructive',
      duration: 2000
    })
  }
}

function downloadJson() {
  if (!jsonOutput.value) return
  const blob = new Blob([jsonOutput.value], { type: 'application/json;charset=utf-8' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
  link.href = url
  link.download = `converted_${timestamp}.json`
  link.click()
  URL.revokeObjectURL(url)
}

function importJson() {
  if (!jsonInput.value.trim()) {
    toast({
      title: tr('JSON 内容为空', 'JSON input is empty'),
      variant: 'warning',
      duration: 2000
    })
    return
  }
  const ok = importFromJson(jsonInput.value)
  if (ok) {
    showConvertDialog.value = false
  }
}
</script>
