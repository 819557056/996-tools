import { createI18n } from 'vue-i18n'
import messages from '@intlify/unplugin-vue-i18n/messages'

function getBrowserLocale(): string {
  if (typeof navigator === 'undefined' || !navigator.language) {
    return 'zh'
  }
  return navigator.language.split('-')[0]
}

function getStoredLocale(): string | null {
  try {
    return localStorage.getItem('locale')
  } catch {
    return null
  }
}

function setStoredLocale(locale: string): void {
  try {
    localStorage.setItem('locale', locale)
  } catch {
    // Ignore storage write errors
  }
}

function syncDocumentLang(locale: string): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
  }
}

function getInitialLocale(): string {
  const stored = getStoredLocale()
  if (stored && ['en', 'zh'].includes(stored)) {
    syncDocumentLang(stored)
    return stored
  }
  const browser = getBrowserLocale()
  if (['en', 'zh'].includes(browser)) {
    syncDocumentLang(browser)
    return browser
  }
  syncDocumentLang('zh')
  return 'zh'
}

export const i18n = createI18n({
  legacy: false,
  locale: getInitialLocale(),
  fallbackLocale: 'en',
  messages,
  globalInjection: true,
})

export function setLocale(locale: string): void {
  if (!['en', 'zh'].includes(locale)) return
  i18n.global.locale.value = locale
  setStoredLocale(locale)
  syncDocumentLang(locale)
}

export function translate(key: string): string {
  const hasKey = i18n.global.te(key)
  return hasKey ? i18n.global.t(key) : key
}

export default i18n
