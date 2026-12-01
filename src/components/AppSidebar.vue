<template>
  <aside
    class="fixed inset-y-0 left-0 z-50 border-r bg-card/95 backdrop-blur transition-all duration-300 ease-in-out"
    :class="collapsed ? 'w-16' : 'w-64'"
  >
    <div class="flex h-full flex-col scrollbar-thin">
      <!-- Logo -->
      <div class="border-b h-14 px-4 flex items-center">
        <RouterLink to="/" class="flex items-center gap-2.5 min-w-0" :class="collapsed ? 'justify-center w-full' : ''">
          <div
            class="h-8 w-8 rounded-lg flex items-center justify-center bg-primary text-primary-foreground text-xs font-bold flex-shrink-0 shadow-sm"
          >
            996
          </div>
          <span v-if="!collapsed" class="font-semibold whitespace-nowrap truncate text-foreground">
            {{ t('home.title') }}
          </span>
        </RouterLink>
      </div>

      <!-- Navigation -->
      <div class="flex-1 overflow-auto p-3 scrollbar-thin" :class="collapsed ? 'px-2' : ''">
        <nav class="space-y-1.5">
          <!-- Favorites -->
          <div v-if="!collapsed || favoritesList.length > 0" class="pb-2 mb-2 border-b border-border/60">
            <h3
              v-if="!collapsed"
              class="mb-1.5 px-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
            >
              <Star class="h-3.5 w-3.5 text-amber-500" />
              {{ t('sidebar.favorites') }}
            </h3>
            <div v-if="!collapsed && favoritesList.length === 0" class="px-2 py-1 text-xs text-muted-foreground">
              {{ t('sidebar.noFavorites') }}
            </div>
            <div v-else class="space-y-0.5">
              <RouterLink
                v-for="toolKey in favoritesList"
                :key="toolKey"
                :to="toolsData[toolKey]?.path || '/'"
                class="flex items-center rounded-md py-1.5 text-sm hover:bg-accent hover:text-accent-foreground transition-colors"
                :class="[
                  isCurrentRoute(toolsData[toolKey]?.path) ? 'bg-primary/10 text-primary font-medium' : 'text-foreground/85',
                  collapsed ? 'justify-center px-2' : 'gap-2 px-2',
                ]"
                :title="collapsed ? getToolTitle(toolsData[toolKey]) : ''"
              >
                <component :is="getToolIcon(toolsData[toolKey]?.icon)" class="h-4 w-4 flex-shrink-0" />
                <span v-if="!collapsed" class="truncate flex-1">{{ getToolTitle(toolsData[toolKey]) }}</span>
              </RouterLink>
            </div>
          </div>

          <!-- Tool Categories -->
          <div v-for="category in categories" :key="category.name" class="space-y-0.5">
            <button
              v-if="!collapsed"
              type="button"
              class="flex w-full items-center justify-between px-2 py-1.5 cursor-pointer rounded-md hover:bg-accent/60 text-foreground transition-all duration-200 group select-none text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              :aria-expanded="!isCategoryCollapsed(category.name)"
              @click="toggleCategory(category.name)"
            >
              <span class="flex items-center gap-2 font-medium text-sm text-foreground/85 group-hover:text-foreground min-w-0">
                <component
                  :is="getCategoryIcon(category.name)"
                  class="h-4 w-4 flex-shrink-0 opacity-75 group-hover:opacity-100 transition-opacity text-primary"
                />
                <span class="truncate">{{ getCategoryName(category.name) }}</span>
              </span>
              <ChevronRight
                class="h-4 w-4 flex-shrink-0 text-muted-foreground/60 group-hover:text-muted-foreground transition-transform duration-200"
                :class="{ 'rotate-90': !isCategoryCollapsed(category.name) }"
              />
            </button>

            <div class="space-y-0.5" v-show="collapsed || !isCategoryCollapsed(category.name)">
              <div :class="!collapsed ? 'pl-3 border-l ml-3.5 border-border/70 space-y-0.5 my-0.5' : 'space-y-0.5 py-1 border-b border-border/40 last:border-0'">
                <RouterLink
                  v-for="tool in category.tools"
                  :key="tool.path"
                  :to="tool.path"
                  class="flex items-center rounded-md py-1.5 text-sm hover:bg-accent hover:text-accent-foreground transition-colors group"
                  :class="[
                    isCurrentRoute(tool.path)
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'text-foreground/80',
                    collapsed ? 'justify-center px-2' : 'gap-2 px-2',
                  ]"
                  :title="collapsed ? getToolTitle(tool) : ''"
                >
                  <component :is="getToolIcon(tool.icon)" class="h-4 w-4 flex-shrink-0" />
                  <span v-if="!collapsed" class="flex-1 truncate">{{ getToolTitle(tool) }}</span>
                  <span
                    v-if="!collapsed && tool.isNew"
                    class="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary flex-shrink-0"
                  >
                    {{ t('sidebar.newBadge') }}
                  </span>
                </RouterLink>
              </div>
            </div>
          </div>
        </nav>
      </div>

      <!-- Bottom Actions -->
      <div class="border-t p-3" :class="collapsed ? 'px-2' : ''">
        <button
          type="button"
          @click="toggleTheme"
          class="flex w-full items-center rounded-md px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground transition-colors"
          :class="collapsed ? 'justify-center' : 'gap-2'"
          :title="collapsed ? (actualTheme === 'dark' ? t('sidebar.lightMode') : t('sidebar.darkMode')) : ''"
        >
          <Sun v-if="actualTheme === 'dark'" class="h-4 w-4 flex-shrink-0" />
          <Moon v-else class="h-4 w-4 flex-shrink-0" />
          <span v-if="!collapsed">{{ actualTheme === 'dark' ? t('sidebar.lightMode') : t('sidebar.darkMode') }}</span>
        </button>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Sun, Moon, ChevronRight, Star } from 'lucide-vue-next'
import { toolsData, getToolsByCategory, type Tool } from '@/lib/tools-data'
import { getToolIcon, getCategoryIcon } from '@/lib/tool-icons'
import { useFavoritesStore } from '@/stores/favorites'
import { useThemeStore } from '@/stores/theme'
import { storeToRefs } from 'pinia'

defineProps<{
  collapsed?: boolean
}>()

const { t, te } = useI18n()
const route = useRoute()
const favoritesStore = useFavoritesStore()
const themeStore = useThemeStore()

const { favoritesList } = storeToRefs(favoritesStore)
const { actualTheme } = storeToRefs(themeStore)
const { toggleTheme } = themeStore

function getToolTitle(tool?: Tool): string {
  if (!tool) return ''
  const key = `${tool.i18nKey}.title`
  return te(key) ? t(key) : tool.label
}

function isCurrentRoute(path?: string) {
  return !!path && route.path === path
}

function getCategoryName(categoryKey: string) {
  const key = `sidebar.categories.${categoryKey}`
  return te(key) ? t(key) : categoryKey
}

const categories = computed(() => getToolsByCategory())
const collapsedCategories = ref<Set<string>>(new Set())

function toggleCategory(categoryName: string) {
  const newSet = new Set(collapsedCategories.value)
  if (newSet.has(categoryName)) {
    newSet.delete(categoryName)
  } else {
    newSet.add(categoryName)
  }
  collapsedCategories.value = newSet
}

function isCategoryCollapsed(categoryName: string) {
  return collapsedCategories.value.has(categoryName)
}

watch(
  () => route.path,
  (path) => {
    const tool = Object.values(toolsData).find(item => item.path === path)
    if (tool && tool.category) {
      const newSet = new Set(collapsedCategories.value)
      if (newSet.has(tool.category)) {
        newSet.delete(tool.category)
        collapsedCategories.value = newSet
      }
    }
  },
  { immediate: true },
)
</script>
