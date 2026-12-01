<template>
  <div class="relative min-h-[calc(100vh-5rem)] space-y-10 pb-10">
    <!-- Subtle Grid Backdrop -->
    <div class="pointer-events-none absolute inset-0 -z-10 h-full w-full bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:16px_24px]">
      <div class="absolute left-0 right-0 top-0 -z-10 m-auto h-[260px] w-[260px] rounded-full bg-primary/15 blur-[100px]"></div>
    </div>

    <!-- Hero Section -->
    <section class="relative pt-4 pb-2 md:pt-8 md:pb-4 px-2">
      <div class="container relative z-10 mx-auto max-w-5xl text-center">
        <div class="inline-flex items-center rounded-full border bg-card/80 px-3.5 py-1 text-xs sm:text-sm font-medium backdrop-blur-sm mb-4 shadow-sm">
          <span class="flex h-2 w-2 rounded-full bg-primary mr-2 animate-pulse"></span>
          {{ t('home.slogan') }}
        </div>

        <h1 class="text-3xl sm:text-5xl font-bold tracking-tight mb-4 bg-gradient-to-r from-foreground to-foreground/75 bg-clip-text text-transparent">
          {{ t('home.title') }}
        </h1>

        <p class="text-base sm:text-lg text-muted-foreground mb-6 max-w-2xl mx-auto leading-relaxed">
          {{ tr('纯前端本地运行的开发者效率与国密/PKI 工具箱，零服务器上传，开箱即用。', 'Local-first developer & cryptography/PKI toolkit running entirely in your browser with zero server uploads.') }}
        </p>

        <div class="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-xl mx-auto">
          <button
            type="button"
            @click="openSearch"
            class="w-full sm:flex-1 inline-flex h-11 items-center justify-between rounded-xl border border-input bg-card px-4 text-sm text-muted-foreground shadow-sm transition-all hover:border-primary/60 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span class="flex items-center gap-2.5 truncate">
              <Search class="h-4 w-4 text-primary flex-shrink-0" />
              <span>{{ t('search.placeholder') }}</span>
            </span>
            <kbd class="hidden sm:inline-flex h-6 select-none items-center gap-1 rounded border bg-muted px-2 font-mono text-xs font-medium text-muted-foreground">
              {{ isMac ? '⌘K' : 'Ctrl K' }}
            </kbd>
          </button>
          <a
            :href="siteConfig.links.github"
            target="_blank"
            rel="noopener noreferrer"
            class="w-full sm:w-auto inline-flex h-11 items-center justify-center rounded-xl border border-input bg-card px-5 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Github class="mr-2 h-4 w-4" />
            GitHub
          </a>
        </div>
      </div>
    </section>

    <!-- Quick Stats -->
    <section class="container mx-auto px-2">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 bg-card/85 backdrop-blur-xl border rounded-2xl p-3 sm:p-4 shadow-sm max-w-4xl mx-auto">
        <div class="p-2 text-center border-r border-b md:border-b-0 border-border/50">
          <div class="text-2xl sm:text-3xl font-bold text-primary mb-0.5">{{ allToolsCount }}</div>
          <div class="text-xs sm:text-sm text-muted-foreground font-medium">{{ t('home.categories.all') }}</div>
        </div>
        <div class="p-2 text-center md:border-r border-b md:border-b-0 border-border/50">
          <div class="text-2xl sm:text-3xl font-bold text-primary mb-0.5">100%</div>
          <div class="text-xs sm:text-sm text-muted-foreground font-medium">{{ tr('免费开源', 'Free & Open Source') }}</div>
        </div>
        <div class="p-2 text-center border-r border-border/50">
          <div class="text-2xl sm:text-3xl font-bold text-primary mb-0.5">0</div>
          <div class="text-xs sm:text-sm text-muted-foreground font-medium">{{ tr('服务器上传', 'Server Uploads') }}</div>
        </div>
        <div class="p-2 text-center">
          <div class="text-2xl sm:text-3xl font-bold text-primary mb-0.5">{{ categories.length }}</div>
          <div class="text-xs sm:text-sm text-muted-foreground font-medium">{{ tr('专业分类', 'Tool Categories') }}</div>
        </div>
      </div>
    </section>

    <!-- Interactive Tool Directory -->
    <section id="directory" class="container mx-auto px-2 space-y-5">
      <!-- Category & Quick Filter Bar -->
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
          <button
            type="button"
            @click="selectTab('all')"
            :class="tabButtonClass(activeTab === 'all')"
          >
            <LayoutGrid class="h-3.5 w-3.5" />
            <span>{{ t('home.categories.all') }}</span>
            <span class="ml-1 text-[11px] opacity-75">({{ allToolsCount }})</span>
          </button>

          <button
            type="button"
            @click="selectTab('favorites')"
            :class="tabButtonClass(activeTab === 'favorites')"
          >
            <Star class="h-3.5 w-3.5" :class="{ 'fill-current text-amber-500': activeTab !== 'favorites' && favoritesList.length > 0 }" />
            <span>{{ t('home.categories.favorites') }}</span>
            <span class="ml-1 text-[11px] opacity-75">({{ favoritesList.length }})</span>
          </button>

          <button
            v-if="recentTools.length > 0"
            type="button"
            @click="selectTab('recent')"
            :class="tabButtonClass(activeTab === 'recent')"
          >
            <Clock class="h-3.5 w-3.5" />
            <span>{{ t('home.categories.recent') }}</span>
            <span class="ml-1 text-[11px] opacity-75">({{ recentTools.length }})</span>
          </button>

          <button
            v-for="cat in categories"
            :key="cat.name"
            type="button"
            @click="selectTab(cat.name)"
            :class="tabButtonClass(activeTab === cat.name)"
          >
            <component :is="getCategoryIcon(cat.name)" class="h-3.5 w-3.5" />
            <span>{{ getCategoryName(cat.name) }}</span>
            <span class="ml-1 text-[11px] opacity-75">({{ cat.tools.length }})</span>
          </button>
        </div>

        <!-- Inline Quick Filter -->
        <div class="relative w-full md:w-64 flex-shrink-0">
          <Search class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            v-model="inlineFilter"
            type="text"
            :placeholder="tr('快速筛选当前列表...', 'Filter tools...')"
            class="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            v-if="inlineFilter"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            :aria-label="t('common.clear')"
            @click="inlineFilter = ''"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <!-- Empty State -->
      <div
        v-if="displayedGroups.length === 0"
        class="rounded-2xl border border-dashed bg-card/60 py-14 px-4 text-center space-y-2"
      >
        <p class="text-sm font-medium text-foreground">
          {{
            activeTab === 'favorites' && !inlineFilter
              ? tr('还没有收藏任何工具，点击卡片右上角星标即可收藏。', 'No favorite tools yet. Click the star icon on any card to save it here.')
              : t('search.noResults')
          }}
        </p>
        <button
          v-if="activeTab !== 'all' || inlineFilter"
          type="button"
          class="text-xs text-primary underline underline-offset-4 hover:opacity-80"
          @click="activeTab = 'all'; inlineFilter = ''"
        >
          {{ tr('查看全部工具', 'Show all tools') }}
        </button>
      </div>

      <!-- Categorized / Filtered Tool Grids -->
      <div v-else class="space-y-8">
        <div v-for="group in displayedGroups" :key="group.key" class="space-y-3.5">
          <div class="flex items-center justify-between border-b border-border/60 pb-2">
            <div class="flex items-center gap-2">
              <component :is="group.icon" class="h-4 w-4 text-primary" />
              <h2 class="text-base sm:text-lg font-semibold tracking-tight text-foreground">
                {{ group.title }}
              </h2>
              <span class="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                {{ group.tools.length }}
              </span>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            <ToolCard
              v-for="tool in group.tools"
              :key="tool.key"
              :tool="tool"
              :compact="true"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- Core Highlights -->
    <section class="container mx-auto px-2 pt-4">
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="group p-5 rounded-2xl bg-card border hover:border-primary/40 transition-all">
          <div class="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center mb-3 text-primary">
            <Zap class="h-4 w-4" />
          </div>
          <h3 class="font-semibold text-base mb-1.5">{{ tr('本地极速计算', 'Local & Fast') }}</h3>
          <p class="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {{ tr('重型 PKI、ASN.1、PDF 验签与大文件摘要均运行在独立 Web Worker 中，不阻塞界面响应。', 'Heavy PKI, ASN.1, PDF verification, and file digests run inside dedicated Web Workers without blocking the UI.') }}
          </p>
        </div>

        <div class="group p-5 rounded-2xl bg-card border hover:border-primary/40 transition-all">
          <div class="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center mb-3 text-primary">
            <Shield class="h-4 w-4" />
          </div>
          <h3 class="font-semibold text-base mb-1.5">{{ tr('零上传隐私保护', 'Zero-Upload Privacy') }}</h3>
          <p class="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {{ tr('私钥、证书、配置与业务数据完全留在本地浏览器内存中处理，断网与内网环境均可安心使用。', 'Private keys, certificates, and business data stay strictly in browser memory and work offline or on intranets.') }}
          </p>
        </div>

        <div class="group p-5 rounded-2xl bg-card border hover:border-primary/40 transition-all">
          <div class="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center mb-3 text-primary">
            <Code2 class="h-4 w-4" />
          </div>
          <h3 class="font-semibold text-base mb-1.5">{{ tr('国密与国际标准兼备', 'GM & Global Standards') }}</h3>
          <p class="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {{ tr('完整覆盖 SM2 / SM3 / SM4 / 数字信封与 RSA / ECDSA / X.509 / OCSP / CRL / CMS 日常研发调试需求。', 'Covers SM2/SM3/SM4 alongside RSA/ECDSA, X.509, OCSP, CRL, CMS, JSON, and config conversion workflows.') }}
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { Github, Zap, Shield, Code2, Search, Star, Clock, LayoutGrid, X } from 'lucide-vue-next'
import { toolsData, getToolsByCategory, type Tool } from '@/lib/tools-data'
import { getCategoryIcon } from '@/lib/tool-icons'
import { siteConfig } from '@/config/site'
import { useSearchDialog } from '@/composables/useSearchDialog'
import { useFavoritesStore } from '@/stores/favorites'
import ToolCard from '@/components/ToolCard.vue'

const { t, te, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { openSearch, recentTools } = useSearchDialog()
const favoritesStore = useFavoritesStore()
const { favoritesList } = storeToRefs(favoritesStore)

const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)
const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)

const categories = computed(() => getToolsByCategory())
const allToolsCount = computed(() => Object.keys(toolsData).length)

const activeTab = ref<string>((route.query.category as string) || 'all')
const inlineFilter = ref('')

watch(
  () => route.query.category,
  (cat) => {
    if (typeof cat === 'string' && cat) {
      activeTab.value = cat
    } else if (!cat && activeTab.value !== 'favorites' && activeTab.value !== 'recent') {
      activeTab.value = 'all'
    }
  },
)

function selectTab(tab: string) {
  activeTab.value = tab
  if (route.query.category) {
    router.replace({ path: '/', query: {} })
  }
}

function getCategoryName(categoryKey: string): string {
  const key = `sidebar.categories.${categoryKey}`
  return te(key) ? t(key) : categoryKey
}

function matchesFilter(tool: Tool, query: string): boolean {
  if (!query) return true
  const titleKey = `${tool.i18nKey}.title`
  const descKey = `${tool.i18nKey}.description`
  const title = (te(titleKey) ? t(titleKey) : tool.label).toLowerCase()
  const desc = (te(descKey) ? t(descKey) : tool.description).toLowerCase()
  return (
    title.includes(query) ||
    desc.includes(query) ||
    tool.label.toLowerCase().includes(query) ||
    tool.description.toLowerCase().includes(query) ||
    tool.path.toLowerCase().includes(query) ||
    tool.badges.some(b => b.toLowerCase().includes(query))
  )
}

interface ToolGroup {
  key: string
  title: string
  icon: Component
  tools: Tool[]
}

const displayedGroups = computed<ToolGroup[]>(() => {
  const q = inlineFilter.value.toLowerCase().trim()

  if (activeTab.value === 'favorites') {
    const tools = favoritesList.value
      .map(key => toolsData[key])
      .filter((tool): tool is Tool => !!tool && matchesFilter(tool, q))
    return tools.length
      ? [{ key: 'favorites', title: t('home.categories.favorites'), icon: Star, tools }]
      : []
  }

  if (activeTab.value === 'recent') {
    const tools = recentTools.value.filter(tool => matchesFilter(tool, q))
    return tools.length
      ? [{ key: 'recent', title: t('home.categories.recent'), icon: Clock, tools }]
      : []
  }

  if (activeTab.value !== 'all') {
    const found = categories.value.find(c => c.name === activeTab.value)
    if (!found) return []
    const tools = found.tools.filter(tool => matchesFilter(tool, q))
    return tools.length
      ? [{ key: found.name, title: getCategoryName(found.name), icon: getCategoryIcon(found.name), tools }]
      : []
  }

  // 'all' tab: show Favorites/Recent quick row if not filtering, followed by all categories
  const groups: ToolGroup[] = []
  if (!q && favoritesList.value.length > 0) {
    const favTools = favoritesList.value.map(key => toolsData[key]).filter(Boolean)
    if (favTools.length) {
      groups.push({ key: 'favorites-pinned', title: t('home.categories.favorites'), icon: Star, tools: favTools })
    }
  }

  for (const cat of categories.value) {
    const tools = cat.tools.filter(tool => matchesFilter(tool, q))
    if (tools.length > 0) {
      groups.push({
        key: cat.name,
        title: getCategoryName(cat.name),
        icon: getCategoryIcon(cat.name),
        tools,
      })
    }
  }
  return groups
})

function tabButtonClass(active: boolean): string {
  return [
    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors border',
    active
      ? 'bg-primary text-primary-foreground border-primary shadow-sm'
      : 'bg-card text-muted-foreground border-border hover:bg-accent hover:text-accent-foreground',
  ].join(' ')
}
</script>
