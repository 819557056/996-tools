import TOML from '@iarna/toml'
import type { Converter } from '../types'

function sanitizeForToml(value: any): any {
  if (value === null || value === undefined) {
    return undefined
  }

  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined)
      .map((item) => sanitizeForToml(item))
  }

  if (value instanceof Date) {
    return value
  }

  if (typeof value === 'object') {
    const out: Record<string, any> = {}
    for (const [k, v] of Object.entries(value)) {
      const cleaned = sanitizeForToml(v)
      if (cleaned !== undefined) {
        out[k] = cleaned
      }
    }
    return out
  }

  return value
}

export const tomlConverter: Converter = {
  parse(input: string) {
    return TOML.parse(input)
  },

  stringify(data: any) {
    if (data === null || data === undefined) {
      return ''
    }

    let rootObj: Record<string, any>
    if (Array.isArray(data)) {
      rootObj = { items: sanitizeForToml(data) }
    } else if (typeof data !== 'object') {
      rootObj = { value: data }
    } else {
      rootObj = sanitizeForToml(data)
    }

    return TOML.stringify(rootObj as TOML.JsonMap)
  },

  validate(input: string): boolean {
    try {
      TOML.parse(input)
      return true
    } catch {
      return false
    }
  }
}
