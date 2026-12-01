import ini from 'ini'
import type { Converter } from '../types'

function sanitizeForIni(value: any): any {
  if (value === null || value === undefined) {
    return ''
  }

  if (Array.isArray(value)) {
    return JSON.stringify(value)
  }

  if (typeof value === 'object') {
    const out: Record<string, any> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeForIni(v)
    }
    return out
  }

  return value
}

export const iniConverter: Converter = {
  parse(input: string) {
    return ini.parse(input)
  },

  stringify(data: any, options = { whitespace: false }) {
    if (data === null || data === undefined) {
      return ''
    }

    let target: Record<string, any>
    if (Array.isArray(data)) {
      if (data.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
        target = {}
        data.forEach((item, idx) => {
          target[`item_${idx + 1}`] = sanitizeForIni(item)
        })
      } else {
        target = { items: JSON.stringify(data) }
      }
    } else if (typeof data !== 'object') {
      target = { value: String(data) }
    } else {
      target = sanitizeForIni(data)
    }

    return ini.stringify(target, {
      whitespace: options.whitespace
    })
  },

  validate(input: string): boolean {
    if (!input.trim()) return false
    try {
      ini.parse(input)
      return true
    } catch {
      return false
    }
  },

  getOptions() {
    return {
      whitespace: false
    }
  }
}
