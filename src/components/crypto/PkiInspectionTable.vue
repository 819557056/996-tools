<script lang="ts">
export type State = 'passed' | 'failed' | 'parsed' | 'empty' | 'unsupported' | 'pending'
export interface InspectionCheck {
  item: string
  state: State
  lines: { label?: string; value: string; hex?: boolean }[]
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
defineProps<{ caption: string; checks: InspectionCheck[] }>()
const { locale } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const states = computed(() => ({
  passed: tr('通过', 'Passed'), failed: tr('未通过', 'Failed'), parsed: tr('已解析', 'Parsed'),
  empty: tr('无此项', 'Absent'), unsupported: tr('不支持', 'Unsupported'), pending: tr('未验证', 'Not checked'),
}))
</script>

<template>
  <table class="w-full table-fixed border-collapse text-left text-sm leading-relaxed">
    <caption class="caption-top pb-3 text-left font-semibold">{{ caption }}</caption>
    <colgroup><col class="w-[26%]" /><col class="w-[17%]" /><col /></colgroup>
    <thead class="border-b border-border">
      <tr>
        <th scope="col">{{ tr('检测项', 'Check') }}</th>
        <th scope="col">{{ tr('检测结果', 'Result') }}</th>
        <th scope="col">{{ tr('检测内容', 'Details') }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="check in checks" :key="check.item" class="border-b border-border/60 even:bg-blue-50/80 dark:even:bg-blue-950/30">
        <th scope="row" class="font-medium">{{ check.item }}</th>
        <td class="font-medium" :class="{
          'text-green-700 dark:text-green-400': check.state === 'passed',
          'text-red-700 dark:text-red-400': check.state === 'failed',
          'text-amber-800 dark:text-amber-400': check.state === 'unsupported',
          'text-muted-foreground': check.state === 'parsed' || check.state === 'empty' || check.state === 'pending',
        }">{{ states[check.state] }}</td>
        <td>
          <div v-for="(line, index) in check.lines" :key="index" class="mb-1 last:mb-0">
            <span v-if="line.label" class="mr-1 text-muted-foreground">{{ line.label }}</span>
            <code v-if="line.hex" class="block break-all text-xs leading-relaxed">{{ line.value }}</code>
            <span v-else>{{ line.value }}</span>
          </div>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
th, td { padding: 0.6rem clamp(0.25rem, 0.7vw, 0.625rem); overflow-wrap: anywhere; }
</style>
