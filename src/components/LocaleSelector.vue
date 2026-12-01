<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { setLocale } from '@/plugins/i18n'

const { locale, t } = useI18n()

function changeLocale(event: Event) {
  const target = event.target as HTMLSelectElement
  setLocale(target.value)
}
</script>

<template>
  <select
    :value="locale"
    :aria-label="t('nav.language')"
    @change="changeLocale"
    class="h-9 rounded-md border border-input bg-background px-2.5 py-1 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 cursor-pointer hover:bg-accent transition-colors"
  >
    <option value="zh">中文</option>
    <option value="en">English</option>
  </select>
</template>
