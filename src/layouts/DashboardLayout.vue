<template>
  <div class="flex h-screen overflow-hidden bg-background">
    <!-- Mobile Sidebar Overlay -->
    <div
      v-if="isSidebarOpen"
      class="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
      @click="isSidebarOpen = false"
    ></div>

    <!-- Sidebar -->
    <AppSidebar
      :collapsed="isSidebarCollapsed"
      :class="[
        isSidebarOpen ? 'translate-x-0' : '-translate-x-full',
        'lg:translate-x-0',
      ]"
    />

    <!-- Main Content -->
    <div
      class="flex flex-1 flex-col min-w-0 overflow-hidden transition-all duration-300 ease-in-out"
      :class="isSidebarCollapsed ? 'lg:ml-16' : 'lg:ml-64'"
    >
      <!-- Global Search Command Palette (Single Instance) -->
      <SearchCommand />

      <!-- Top Bar -->
      <header class="border-b bg-card/80 backdrop-blur-md z-30 flex-shrink-0">
        <div class="flex h-14 items-center justify-between gap-2 px-3 sm:px-6">
          <div class="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <!-- Desktop sidebar toggle -->
            <button
              type="button"
              class="hidden lg:inline-flex hover:bg-accent hover:text-accent-foreground p-2 rounded-md transition-colors"
              @click="isSidebarCollapsed = !isSidebarCollapsed"
              :title="isSidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')"
              :aria-label="isSidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')"
            >
              <PanelLeftClose v-if="!isSidebarCollapsed" class="h-5 w-5" />
              <PanelLeft v-else class="h-5 w-5" />
            </button>

            <!-- Mobile menu toggle -->
            <button
              type="button"
              class="lg:hidden inline-flex items-center justify-center hover:bg-accent hover:text-accent-foreground p-2 rounded-md transition-colors"
              :aria-label="t('sidebar.expand')"
              @click="isSidebarOpen = !isSidebarOpen"
            >
              <Menu class="h-5 w-5" />
            </button>

            <!-- Desktop Search Bar -->
            <div class="w-full max-w-md hidden md:block">
              <button
                type="button"
                @click="openSearch"
                class="relative inline-flex h-9 w-full items-center justify-start rounded-lg border border-input bg-muted/50 px-3.5 py-2 text-sm font-normal text-muted-foreground shadow-none transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-14"
              >
                <Search class="mr-2 h-4 w-4 flex-shrink-0" />
                <span class="truncate">{{ t('search.placeholder') }}</span>
                <kbd class="pointer-events-none absolute right-1.5 top-1.5 hidden h-6 select-none items-center gap-1 rounded border bg-background px-1.5 font-mono text-[11px] font-medium text-muted-foreground sm:flex">
                  <span>{{ isMac ? '⌘' : 'Ctrl' }}</span>K
                </kbd>
              </button>
            </div>

            <!-- Mobile Search Icon -->
            <button
              type="button"
              class="md:hidden inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors"
              :aria-label="t('search.title')"
              @click="openSearch"
            >
              <Search class="h-5 w-5" />
            </button>

            <!-- Inline Breadcrumb on Desktop Tool Pages -->
            <nav
              v-if="currentTool"
              aria-label="Breadcrumb"
              class="hidden xl:flex items-center gap-1.5 text-xs text-muted-foreground ml-2 min-w-0 truncate"
            >
              <RouterLink to="/" class="hover:text-primary transition-colors flex-shrink-0">
                {{ t('nav.home') }}
              </RouterLink>
              <span>/</span>
              <RouterLink
                :to="{ path: '/', query: { category: currentTool.category } }"
                class="hover:text-primary transition-colors flex-shrink-0"
              >
                {{ currentCategoryLabel }}
              </RouterLink>
              <span>/</span>
              <span class="font-medium text-foreground truncate">{{ currentToolTitle }}</span>
            </nav>
          </div>

          <div class="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            <!-- Language Selector -->
            <LocaleSelector />

            <!-- GitHub Link -->
            <a
              :href="siteConfig.links.github"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors"
              title="GitHub"
              aria-label="GitHub"
            >
              <Github class="h-5 w-5" />
            </a>

            <!-- Tool Favorite Toggle -->
            <button
              v-if="currentTool"
              type="button"
              @click="toggleFavorite(currentTool.key)"
              class="inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors"
              :class="{ 'text-amber-500': isFavorite(currentTool.key) }"
              :title="isFavorite(currentTool.key) ? t('common.unfavorite') : t('common.favorite')"
              :aria-label="isFavorite(currentTool.key) ? t('common.unfavorite') : t('common.favorite')"
            >
              <Star class="h-5 w-5" :class="{ 'fill-current': isFavorite(currentTool.key) }" />
            </button>

            <!-- Theme Toggle -->
            <button
              type="button"
              @click="toggleTheme"
              class="inline-flex items-center justify-center rounded-md p-2 hover:bg-accent hover:text-accent-foreground transition-colors"
              :title="actualTheme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')"
              :aria-label="actualTheme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')"
            >
              <Sun v-if="actualTheme === 'dark'" class="h-5 w-5" />
              <Moon v-else class="h-5 w-5" />
            </button>

            <!-- Request a Tool -->
            <a
              :href="siteConfig.issue"
              target="_blank"
              rel="noopener noreferrer"
              :title="t('nav.requestTool')"
              class="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 bg-primary text-primary-foreground hover:bg-primary/90 h-9 px-2.5 sm:px-3"
            >
              <Gift class="h-4 w-4 sm:mr-1.5" />
              <span class="hidden sm:inline">{{ t('nav.requestTool') }}</span>
            </a>
          </div>
        </div>
      </header>

      <!-- Content Area -->
      <main ref="mainRef" class="flex-1 overflow-auto bg-background scrollbar-thin">
        <div class="py-3 px-3 sm:py-3.5 sm:px-5">
          <RouterView />
        </div>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { Menu, Gift, Sun, Moon, Search, PanelLeftClose, PanelLeft, Star, Github } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import AppSidebar from '@/components/AppSidebar.vue'
import LocaleSelector from '@/components/LocaleSelector.vue'
import SearchCommand from '@/components/SearchCommand.vue'
import { useSearchDialog } from '@/composables/useSearchDialog'
import { useThemeStore } from '@/stores/theme'
import { useFavoritesStore } from '@/stores/favorites'
import { getToolByPath } from '@/lib/tools-data'
import { siteConfig } from '@/config/site'

const { t, te, locale } = useI18n()
const route = useRoute()
const themeStore = useThemeStore()
const favoritesStore = useFavoritesStore()
const { actualTheme } = storeToRefs(themeStore)
const { toggleTheme } = themeStore
const { toggleFavorite, isFavorite } = favoritesStore
const { openSearch } = useSearchDialog()

const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)

const currentTool = computed(() => getToolByPath(route.path))
const currentToolTitle = computed(() => {
  if (!currentTool.value) return ''
  const key = `${currentTool.value.i18nKey}.title`
  return te(key) ? t(key) : currentTool.value.label
})
const currentCategoryLabel = computed(() => {
  if (!currentTool.value) return ''
  const key = `sidebar.categories.${currentTool.value.category}`
  return te(key) ? t(key) : currentTool.value.category
})

const mainRef = ref<HTMLElement | null>(null)
const isSidebarOpen = ref(false)
const isSidebarCollapsed = ref(false)

watch(
  () => route.fullPath,
  () => {
    isSidebarOpen.value = false
    mainRef.value?.scrollTo({ top: 0 })
  },
)

watch(locale, () => {
  const appTitle = t('home.title')
  if (currentTool.value && typeof document !== 'undefined') {
    document.title = `${currentToolTitle.value} - ${appTitle}`
  } else if (typeof document !== 'undefined') {
    document.title = `${appTitle} - ${t('home.slogan')}`
  }
})
</script>
