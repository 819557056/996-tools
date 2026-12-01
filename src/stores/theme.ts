import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type Theme = 'light' | 'dark' | 'system'

const VALID_THEMES: Theme[] = ['light', 'dark', 'system']

function readStoredTheme(): Theme {
  try {
    const raw = localStorage.getItem('theme')
    if (raw && VALID_THEMES.includes(raw as Theme)) {
      return raw as Theme
    }
  } catch {
    // Ignore storage access errors
  }
  return 'system'
}

export const useThemeStore = defineStore('theme', () => {
  const theme = ref<Theme>(readStoredTheme())
  const actualTheme = ref<'light' | 'dark'>('light')

  const mediaQuery =
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null

  function updateActualTheme() {
    if (theme.value === 'system') {
      actualTheme.value = mediaQuery?.matches ? 'dark' : 'light'
    } else {
      actualTheme.value = theme.value
    }

    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', actualTheme.value === 'dark')
    }
  }

  mediaQuery?.addEventListener('change', updateActualTheme)

  watch(
    theme,
    (newTheme) => {
      try {
        localStorage.setItem('theme', newTheme)
      } catch {
        // Ignore storage write errors
      }
      updateActualTheme()
    },
    { immediate: true },
  )

  function setTheme(newTheme: Theme) {
    if (VALID_THEMES.includes(newTheme)) {
      theme.value = newTheme
    }
  }

  function toggleTheme() {
    theme.value = actualTheme.value === 'light' ? 'dark' : 'light'
  }

  return {
    theme,
    actualTheme,
    setTheme,
    toggleTheme,
  }
})
