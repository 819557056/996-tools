<template>
  <div class="min-h-[600px] lg:h-[calc(100vh-8rem)] flex flex-col gap-4">
    <!-- Toolbar -->
    <BaseCard class="p-4">
      <div class="flex flex-wrap gap-2 items-center">
        <!-- View Mode Switcher -->
        <div class="flex rounded-md border overflow-hidden">
          <button
            type="button"
            @click="showDiffView = false"
            class="px-3 py-1.5 text-xs font-medium flex items-center gap-1 transition-colors"
            :class="
              !showDiffView
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-foreground hover:bg-accent'
            "
          >
            <Edit3 class="w-3.5 h-3.5" />
            {{ tr('编辑模式', 'Edit Mode') }}
          </button>
          <button
            type="button"
            @click="() => calculateDiff()"
            class="px-3 py-1.5 text-xs font-medium flex items-center gap-1 border-l transition-colors"
            :class="
              showDiffView
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-foreground hover:bg-accent'
            "
          >
            <GitCompare class="w-3.5 h-3.5" />
            {{ tr('对比视图', 'Diff View') }}
          </button>
        </div>

        <BaseButton size="sm" @click="() => calculateDiff()">
          <GitCompare class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.compare') }}
        </BaseButton>

        <BaseButton
          size="sm"
          variant="outline"
          @click="toggleNormalizeKeys"
          :class="{ 'border-primary text-primary bg-primary/5': normalizeKeys }"
          :title="
            tr(
              '递归按字母序排列对象键名并统一缩进，仅对比语义差异',
              'Sort object keys recursively and format before diffing so key order differences are ignored'
            )
          "
        >
          <ArrowDownAZ class="w-4 h-4 mr-1" />
          {{ tr('规范化对比', 'Normalize Keys') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border"></div>

        <BaseButton size="sm" variant="outline" @click="formatJson('left')">
          <AlignLeft class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.formatLeft') }}
        </BaseButton>

        <BaseButton size="sm" variant="outline" @click="formatJson('right')">
          <AlignRight class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.formatRight') }}
        </BaseButton>

        <div class="hidden sm:block w-px h-6 bg-border"></div>

        <BaseButton size="sm" variant="outline" @click="swapSides">
          <ArrowLeftRight class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.swap') }}
        </BaseButton>

        <BaseButton size="sm" variant="outline" @click="copyToRight">
          <ArrowRight class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.copyToRight') }}
        </BaseButton>

        <BaseButton size="sm" variant="outline" @click="copyToLeft">
          <ArrowLeft class="w-4 h-4 mr-1" /> {{ t('tools.jsonDiff.copyToLeft') }}
        </BaseButton>

        <div class="flex-1"></div>

        <!-- Diff Stats -->
        <div v-if="hasCompared" class="flex items-center gap-3 text-xs">
          <div
            class="flex items-center gap-1 text-green-600 dark:text-green-400"
            :title="t('tools.jsonDiff.added')"
          >
            <Plus class="w-3 h-3" />
            <span>{{ t('tools.jsonDiff.added') }} {{ diffStats.added }}</span>
          </div>
          <div
            class="flex items-center gap-1 text-yellow-600 dark:text-yellow-400"
            :title="t('tools.jsonDiff.modified')"
          >
            <Pencil class="w-3 h-3" />
            <span>{{ t('tools.jsonDiff.modified') }} {{ diffStats.modified }}</span>
          </div>
          <div
            class="flex items-center gap-1 text-red-600 dark:text-red-400"
            :title="t('tools.jsonDiff.removed')"
          >
            <Minus class="w-3 h-3" />
            <span>{{ t('tools.jsonDiff.removed') }} {{ diffStats.removed }}</span>
          </div>
        </div>

        <BaseButton size="sm" variant="outline" @click="loadExample">
          {{ tr('示例', 'Example') }}
        </BaseButton>

        <BaseButton size="sm" variant="destructive" @click="clear">
          <Trash2 class="w-4 h-4 mr-1" /> {{ t('common.clear') }}
        </BaseButton>
      </div>

      <div v-if="leftError || rightError" class="mt-3 space-y-2">
        <div
          v-if="leftError"
          class="p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
        >
          <span class="font-medium">{{ tr('左侧错误:', 'Left Error:') }}</span> {{ leftError }}
        </div>
        <div
          v-if="rightError"
          class="p-2 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800"
        >
          <span class="font-medium">{{ tr('右侧错误:', 'Right Error:') }}</span> {{ rightError }}
        </div>
      </div>
    </BaseCard>

    <!-- Diff View -->
    <div
      v-if="showDiffView && leftJson && rightJson"
      class="flex-1 border rounded-md overflow-hidden shadow-sm flex flex-col min-h-[380px] lg:min-h-0"
    >
      <div class="bg-muted px-3 py-1.5 border-b flex items-center justify-between text-xs">
        <span class="text-muted-foreground">
          {{
            normalizeKeys
              ? tr('对比视图（已按字母序规范化对象键名）', 'Diff View (keys sorted alphabetically)')
              : tr('对比视图（只读，点击返回编辑可继续修改）', 'Diff View (read-only; switch to Edit Mode to modify)')
          }}
        </span>
        <BaseButton size="xs" variant="outline" @click="showDiffView = false">
          <Edit3 class="w-3 h-3 mr-1" /> {{ tr('返回编辑', 'Back to Edit') }}
        </BaseButton>
      </div>
      <div class="flex-1 min-h-0">
        <VueMonacoDiffEditor
          :original="diffLeftText"
          :modified="diffRightText"
          language="json"
          :theme="editorTheme"
          :options="diffEditorOptions"
          class="h-full w-full"
        />
      </div>
    </div>

    <!-- Side by Side Editors -->
    <div v-else class="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
      <!-- Left JSON -->
      <div class="flex flex-col gap-2 min-h-[300px] lg:min-h-0">
        <div class="flex items-center gap-2 px-1">
          <FileJson class="w-4 h-4 text-muted-foreground" />
          <span class="text-sm font-medium">{{ t('tools.jsonDiff.leftJson') }}</span>
        </div>
        <div class="flex-1 border rounded-md overflow-hidden shadow-sm relative">
          <div
            v-if="!leftJson"
            class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
          >
            <div class="text-muted-foreground/40 text-sm font-medium select-none flex flex-col items-center gap-2">
              <FileJson class="w-10 h-10 opacity-20" />
              <p>{{ t('tools.jsonDiff.leftJson') }}</p>
            </div>
          </div>
          <VueMonacoEditor
            v-model:value="leftJson"
            language="json"
            :theme="editorTheme"
            :options="editorOptions"
            class="h-full w-full"
          />
        </div>
      </div>

      <!-- Right JSON -->
      <div class="flex flex-col gap-2 min-h-[300px] lg:min-h-0">
        <div class="flex items-center gap-2 px-1">
          <FileJson class="w-4 h-4 text-muted-foreground" />
          <span class="text-sm font-medium">{{ t('tools.jsonDiff.rightJson') }}</span>
        </div>
        <div class="flex-1 border rounded-md overflow-hidden shadow-sm relative">
          <div
            v-if="!rightJson"
            class="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-background/50 backdrop-blur-[1px]"
          >
            <div class="text-muted-foreground/40 text-sm font-medium select-none flex flex-col items-center gap-2">
              <FileJson class="w-10 h-10 opacity-20" />
              <p>{{ t('tools.jsonDiff.rightJson') }}</p>
            </div>
          </div>
          <VueMonacoEditor
            v-model:value="rightJson"
            language="json"
            :theme="editorTheme"
            :options="editorOptions"
            class="h-full w-full"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  GitCompare,
  ArrowLeftRight,
  ArrowLeft,
  ArrowRight,
  AlignLeft,
  AlignRight,
  FileJson,
  Trash2,
  Plus,
  Minus,
  Pencil,
  Edit3,
  ArrowDownAZ
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useJsonDiff } from './useJsonDiff'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

const { t, locale } = useI18n()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const {
  leftJson,
  rightJson,
  diffLeftText,
  diffRightText,
  leftError,
  rightError,
  diffStats,
  hasCompared,
  showDiffView,
  normalizeKeys,
  formatJson,
  calculateDiff,
  toggleNormalizeKeys,
  swapSides,
  copyToRight,
  copyToLeft,
  loadExample,
  clear
} = useJsonDiff()

const VueMonacoEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoEditor)
)
const VueMonacoDiffEditor = defineAsyncComponent(() =>
  import('@guolao/vue-monaco-editor').then((m) => m.VueMonacoDiffEditor)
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

const diffEditorOptions = {
  automaticLayout: true,
  renderSideBySide: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 13,
  readOnly: true,
  enableSplitViewResizing: true
}
</script>
