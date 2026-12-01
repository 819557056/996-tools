<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy, Check, X } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useToast } from '@/composables/useToast'
import { oidEntries } from '@/lib/oid-data'

const { t, locale } = useI18n()
const toast = useToast()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

const query = ref('')
const category = ref('')
const copiedOid = ref('')
let copyTimer: ReturnType<typeof setTimeout> | undefined

const categories = [...new Set(oidEntries.map((item) => item.category))]

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  return oidEntries.filter(
    (item) =>
      (!category.value || item.category === category.value) &&
      (!q || [item.oid, item.name, item.description, item.category].join(' ').toLowerCase().includes(q)),
  )
})

const parent = computed(() => {
  const q = query.value.trim()
  if (!/^\d+(\.\d+)+$/.test(q) || oidEntries.some((item) => item.oid === q)) return null
  return oidEntries
    .filter((item) => q.startsWith(item.oid + '.'))
    .sort((a, b) => b.oid.length - a.oid.length)[0]
})

function clearFilters() {
  query.value = ''
  category.value = ''
}

async function copyOid(oid: string) {
  try {
    await navigator.clipboard.writeText(oid)
    copiedOid.value = oid
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copiedOid.value = ''
    }, 1500)
    toast.success(tr(`已复制 OID: ${oid}`, `Copied OID: ${oid}`))
  } catch {
    toast.error(tr('复制失败', 'Copy failed'))
  }
}
</script>

<template>
  <BaseCard class="w-full lg:h-[calc(100vh-5.75rem)] p-4 md:p-5 flex flex-col gap-3.5 min-h-0 min-w-0">
    <div class="flex flex-wrap items-baseline justify-between gap-2 flex-none">
      <h1 class="text-xl font-bold leading-tight">{{ t('tools.oidExplorer.title') }}</h1>
      <p class="text-xs sm:text-sm text-muted-foreground">{{ t('localTools.local') }} · {{ matches.length }} / {{ oidEntries.length }}</p>
    </div>

    <div class="flex flex-wrap gap-3 items-center flex-none">
      <div class="relative flex-1 min-w-48">
        <input
          v-model="query"
          :aria-label="t('localTools.searchOid')"
          :placeholder="t('localTools.searchOid')"
          class="tool-input w-full pr-8"
        />
        <button
          v-if="query"
          type="button"
          :aria-label="tr('清除搜索词', 'Clear search')"
          class="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          @click="query = ''"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
      <select v-model="category" :aria-label="t('localTools.allCategories')" class="tool-input md:!w-72">
        <option value="">{{ t('localTools.allCategories') }}</option>
        <option v-for="item in categories" :key="item" :value="item">{{ item }}</option>
      </select>
      <BaseButton
        v-if="query || category"
        type="button"
        variant="outline"
        size="sm"
        @click="clearFilters"
      >
        <X class="w-4 h-4 mr-1" />{{ tr('重置筛选', 'Clear') }}
      </BaseButton>
    </div>

    <p v-if="parent" class="text-sm rounded border px-3 py-2 bg-muted/30 flex-none">
      {{ t('localTools.oidMissing') }} {{ t('localTools.oidParent') }}:
      <button type="button" class="text-primary underline font-medium" @click="query = parent.oid">
        {{ parent.oid }} · {{ parent.name }}
      </button>
    </p>

    <div class="flex-1 overflow-auto min-h-0 border rounded-lg scrollbar-thin">
      <table class="w-full text-left text-sm">
        <thead class="sticky top-0 bg-card z-10 shadow-sm">
          <tr class="border-b">
            <th class="p-3 whitespace-nowrap">{{ tr('对象标识符 (OID)', 'OID') }}</th>
            <th class="p-3 whitespace-nowrap">{{ tr('标准名称', 'Name') }}</th>
            <th class="p-3 whitespace-nowrap">{{ tr('所属分类', 'Category') }}</th>
            <th class="p-3">{{ tr('用途说明', 'Description') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in matches" :key="item.oid" class="border-b last:border-b-0 hover:bg-muted/30 transition-colors">
            <td class="p-3 font-mono whitespace-nowrap">
              <div class="inline-flex items-center gap-1.5">
                <span class="select-all">{{ item.oid }}</span>
                <button
                  type="button"
                  class="p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                  :title="tr('点击复制 OID', 'Copy OID')"
                  :aria-label="tr('复制 ', 'Copy ') + item.oid"
                  @click="copyOid(item.oid)"
                >
                  <Check v-if="copiedOid === item.oid" class="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                  <Copy v-else class="w-3.5 h-3.5" />
                </button>
              </div>
            </td>
            <td class="p-3 font-medium">{{ item.name }}</td>
            <td class="p-3">
              <span class="inline-block px-2 py-0.5 text-xs rounded-full bg-muted text-muted-foreground whitespace-nowrap">
                {{ item.category }}
              </span>
            </td>
            <td class="p-3 text-muted-foreground">{{ item.description }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!matches.length" class="p-6 text-center text-sm text-muted-foreground">{{ t('localTools.empty') }}</p>
    </div>
  </BaseCard>
</template>
