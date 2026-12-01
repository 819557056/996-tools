import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { toolsData } from '@/lib/tools-data'

function persistFavorites(items: Iterable<string>) {
  try {
    localStorage.setItem('favorites', JSON.stringify([...items]))
  } catch {
    // Ignore storage access errors
  }
}

export const useFavoritesStore = defineStore('favorites', () => {
  const favorites = ref<Set<string>>(new Set())

  try {
    const stored = localStorage.getItem('favorites')
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) {
        favorites.value = new Set(
          parsed
            .filter((key): key is string => typeof key === 'string')
            .map(key => (key === 'pkiWorkbench' ? 'csrCreate' : key === 'pdfSeal' ? 'pdfVerify' : key))
            .filter(key => Object.prototype.hasOwnProperty.call(toolsData, key)),
        )
        persistFavorites(favorites.value)
      }
    }
  } catch (e) {
    console.error('Failed to load favorites:', e)
  }

  function toggleFavorite(toolKey: string) {
    if (!Object.prototype.hasOwnProperty.call(toolsData, toolKey)) return
    const next = new Set(favorites.value)
    if (next.has(toolKey)) {
      next.delete(toolKey)
    } else {
      next.add(toolKey)
    }
    favorites.value = next
    persistFavorites(next)
  }

  function isFavorite(toolKey: string): boolean {
    return favorites.value.has(toolKey)
  }

  const favoritesList = computed(() => [...favorites.value])

  return {
    favorites,
    favoritesList,
    toggleFavorite,
    isFavorite,
  }
})
