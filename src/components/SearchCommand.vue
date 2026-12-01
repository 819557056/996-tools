<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-150"
      leave-active-class="transition-opacity duration-150"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isSearchOpen"
        class="fixed inset-0 z-[100] bg-black/50 backdrop-blur-sm"
        @click="close"
      >
        <div class="fixed inset-0 overflow-y-auto">
          <div class="flex min-h-full items-start justify-center p-4 pt-[10vh] sm:pt-[14vh]">
            <div
              role="dialog"
              aria-modal="true"
              :aria-label="t('search.title')"
              class="relative w-full max-w-2xl rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden"
              @click.stop
            >
              <!-- Search Input -->
              <div class="flex items-center border-b px-4">
                <Search class="h-5 w-5 text-muted-foreground flex-shrink-0" />
                <input
                  ref="searchInputRef"
                  v-model="searchQuery"
                  type="text"
                  :placeholder="t('search.placeholder')"
                  class="flex-1 bg-transparent py-3.5 px-3 text-base outline-none placeholder:text-muted-foreground"
                  @keydown.down.prevent="selectNext"
                  @keydown.up.prevent="selectPrevious"
                  @keydown.enter.prevent="navigateToSelected"
                  @keydown.esc.prevent="close"
                />
                <button
                  v-if="searchQuery"
                  type="button"
                  class="mr-2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  :aria-label="t('common.clear')"
                  @click="searchQuery = ''; searchInputRef?.focus()"
                >
                  <X class="h-4 w-4" />
                </button>
                <kbd class="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
                  ESC
                </kbd>
              </div>

              <!-- Search Results -->
              <div ref="listContainerRef" class="max-h-[420px] overflow-y-auto p-2 scrollbar-thin">
                <div v-if="filteredTools.length === 0" class="py-10 text-center text-sm text-muted-foreground">
                  {{ t('search.noResults') }}
                </div>

                <div v-else class="space-y-1">
                  <div
                    v-for="(tool, index) in filteredTools"
                    :key="tool.path"
                    :ref="el => setItemRef(el, index)"
                    :class="[
                      'flex items-center gap-3 rounded-lg px-3 py-2.5 cursor-pointer transition-colors',
                      selectedIndex === index
                        ? 'bg-accent text-accent-foreground'
                        : 'hover:bg-accent/50',
                    ]"
                    @click="navigateToTool(tool)"
                    @mouseenter="selectedIndex = index"
                  >
                    <div class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <component :is="getToolIcon(tool.icon)" class="h-4 w-4" />
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="flex items-center gap-2">
                        <span class="font-medium truncate text-sm">{{ getToolTitle(tool) }}</span>
                        <Star
                          v-if="isFavorite(tool.key)"
                          class="h-3.5 w-3.5 fill-amber-500 text-amber-500 flex-shrink-0"
                        />
                        <Clock
                          v-else-if="!searchQuery.trim() && recentSet.has(tool.key)"
                          class="h-3.5 w-3.5 text-muted-foreground flex-shrink-0"
                        />
                        <Badge v-if="tool.isNew" variant="secondary" class="text-[10px] px-1.5 py-0">
                          {{ t('sidebar.newBadge') }}
                        </Badge>
                      </div>
                      <div class="text-xs text-muted-foreground truncate mt-0.5">
                        <span class="text-primary/80 mr-1.5">[{{ getCategoryLabel(tool.category) }}]</span>
                        {{ getToolDescription(tool) }}
                      </div>
                    </div>
                    <div class="hidden sm:flex items-center gap-1 flex-shrink-0">
                      <kbd class="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
                        ↵
                      </kbd>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Footer Hint -->
              <div class="border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-4">
                    <span class="flex items-center gap-1">
                      <kbd class="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium">
                        ↑↓
                      </kbd>
                      {{ t('search.navigate') }}
                    </span>
                    <span class="flex items-center gap-1">
                      <kbd class="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium">
                        ↵
                      </kbd>
                      {{ t('search.select') }}
                    </span>
                  </div>
                  <span>{{ filteredTools.length }} {{ t('search.results') }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted, type ComponentPublicInstance } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Search, Star, Clock, X } from 'lucide-vue-next'
import { toolsData, type Tool } from '@/lib/tools-data'
import { getToolIcon } from '@/lib/tool-icons'
import { useSearchDialog } from '@/composables/useSearchDialog'
import { useFavoritesStore } from '@/stores/favorites'
import Badge from './ui/Badge.vue'

const { t, te } = useI18n()
const router = useRouter()
const { isSearchOpen, recentToolKeys, openSearch, closeSearch, toggleSearch } = useSearchDialog()
const favoritesStore = useFavoritesStore()
const { isFavorite, favoritesList } = favoritesStore

const searchQuery = ref('')
const selectedIndex = ref(0)
const searchInputRef = ref<HTMLInputElement>()
const listContainerRef = ref<HTMLElement>()
const itemRefs = ref<(HTMLElement | null)[]>([])

function setItemRef(el: Element | ComponentPublicInstance | null, index: number) {
  itemRefs.value[index] = el instanceof HTMLElement ? el : null
}

const recentSet = computed(() => new Set(recentToolKeys.value))

function getToolTitle(tool: Tool): string {
  const key = `${tool.i18nKey}.title`
  return te(key) ? t(key) : tool.label
}

function getToolDescription(tool: Tool): string {
  const key = `${tool.i18nKey}.description`
  return te(key) ? t(key) : tool.description
}

function getCategoryLabel(category: string): string {
  const key = `sidebar.categories.${category}`
  return te(key) ? t(key) : category
}

const filteredTools = computed(() => {
  const query = searchQuery.value.toLowerCase().trim()
  const allTools = Object.values(toolsData)

  if (!query) {
    // Prioritize Favorites & Recently used tools at the top when query is empty
    const prioritizedKeys = [...new Set([...favoritesList, ...recentToolKeys.value])]
    const prioritized = prioritizedKeys.map(k => toolsData[k]).filter(Boolean)
    const prioritizedSet = new Set(prioritized.map(item => item.key))
    const rest = allTools.filter(item => !prioritizedSet.has(item.key))
    return [...prioritized, ...rest]
  }

  return allTools.filter((tool) => {
    const title = getToolTitle(tool).toLowerCase()
    const desc = getToolDescription(tool).toLowerCase()
    const cat = getCategoryLabel(tool.category).toLowerCase()
    return (
      tool.label.toLowerCase().includes(query) ||
      title.includes(query) ||
      tool.description.toLowerCase().includes(query) ||
      desc.includes(query) ||
      cat.includes(query) ||
      tool.category.toLowerCase().includes(query) ||
      tool.path.toLowerCase().includes(query) ||
      tool.badges.some(badge => badge.toLowerCase().includes(query))
    )
  })
})

watch(searchQuery, () => {
  selectedIndex.value = 0
})

watch(selectedIndex, (idx) => {
  nextTick(() => {
    itemRefs.value[idx]?.scrollIntoView({ block: 'nearest' })
  })
})

watch(isSearchOpen, (openState) => {
  if (openState) {
    selectedIndex.value = 0
    nextTick(() => {
      searchInputRef.value?.focus()
    })
  } else {
    searchQuery.value = ''
    selectedIndex.value = 0
  }
})

const open = () => openSearch()
const close = () => closeSearch()

const selectNext = () => {
  if (filteredTools.value.length === 0) return
  selectedIndex.value = (selectedIndex.value + 1) % filteredTools.value.length
}

const selectPrevious = () => {
  if (filteredTools.value.length === 0) return
  selectedIndex.value = (selectedIndex.value - 1 + filteredTools.value.length) % filteredTools.value.length
}

const navigateToSelected = () => {
  if (filteredTools.value.length > 0) {
    navigateToTool(filteredTools.value[selectedIndex.value])
  }
}

const navigateToTool = (tool: Tool) => {
  router.push(tool.path)
  close()
}

const handleKeydown = (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    toggleSearch()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

defineExpose({
  open,
  close,
})
</script>
