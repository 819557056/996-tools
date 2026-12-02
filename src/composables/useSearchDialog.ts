import { ref, computed } from 'vue'
import { toolsData } from '@/lib/tools-data'

const RECENT_STORAGE_KEY = 'recent_tools'
const MAX_RECENT_TOOLS = 8

const isSearchOpen = ref(false)
const recentToolKeys = ref<string[]>(loadRecentTools())

function loadRecentTools(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((key): key is string => typeof key === 'string' && Object.prototype.hasOwnProperty.call(toolsData, key))
      .slice(0, MAX_RECENT_TOOLS)
  } catch {
    return []
  }
}

function saveRecentTools(keys: string[]) {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(keys))
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function recordRecentTool(toolKey: string) {
  if (!Object.prototype.hasOwnProperty.call(toolsData, toolKey)) return
  const next = [toolKey, ...recentToolKeys.value.filter(key => key !== toolKey)].slice(0, MAX_RECENT_TOOLS)
  recentToolKeys.value = next
  saveRecentTools(next)
}

export function useSearchDialog() {
  function openSearch() {
    isSearchOpen.value = true
  }

  function closeSearch() {
    isSearchOpen.value = false
  }

  function toggleSearch() {
    isSearchOpen.value = !isSearchOpen.value
  }

  const recentTools = computed(() =>
    recentToolKeys.value.map(key => toolsData[key]).filter(Boolean),
  )

  return {
    isSearchOpen,
    recentToolKeys,
    recentTools,
    openSearch,
    closeSearch,
    toggleSearch,
    recordRecentTool,
  }
}
