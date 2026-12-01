import type { Converter } from '../types'

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function escapePropertiesValue(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
}

function escapePropertiesKey(key: string): string {
  return key
    .replace(/\\/g, '\\\\')
    .replace(/=/g, '\\=')
    .replace(/:/g, '\\:')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
}

function unescapePropertiesText(text: string): string {
  return text.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, seq: string) => {
    if (seq.startsWith('u') && seq.length === 5) {
      return String.fromCharCode(parseInt(seq.slice(1), 16))
    }
    switch (seq) {
      case 'n':
        return '\n'
      case 'r':
        return '\r'
      case 't':
        return '\t'
      case '\\':
        return '\\'
      case '=':
        return '='
      case ':':
        return ':'
      default:
        return seq
    }
  })
}

function findUnescapedSeparator(line: string): number {
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '=' || ch === ':') {
      return i
    }
  }
  return -1
}

// 将任意输入安全扁平化为 key.subkey 格式
function flattenObject(obj: any, prefix = ''): Record<string, string> {
  if (obj === null || obj === undefined) {
    return prefix ? { [prefix]: '' } : {}
  }

  if (typeof obj !== 'object') {
    return { [prefix || 'value']: String(obj) }
  }

  const result: Record<string, string> = {}

  if (Array.isArray(obj)) {
    const base = prefix || 'items'
    obj.forEach((item, index) => {
      const indexedKey = `${base}[${index}]`
      if (item !== null && typeof item === 'object') {
        Object.assign(result, flattenObject(item, indexedKey))
      } else {
        result[indexedKey] = item === null || item === undefined ? '' : String(item)
      }
    })
    return result
  }

  for (const [key, value] of Object.entries(obj)) {
    if (UNSAFE_KEYS.has(key)) continue
    const newKey = prefix ? `${prefix}.${key}` : key

    if (value === null || value === undefined) {
      result[newKey] = ''
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        const itemKey = `${newKey}[${index}]`
        if (item !== null && typeof item === 'object') {
          Object.assign(result, flattenObject(item, itemKey))
        } else {
          result[itemKey] = item === null || item === undefined ? '' : String(item)
        }
      })
    } else if (typeof value === 'object') {
      Object.assign(result, flattenObject(value, newKey))
    } else {
      result[newKey] = String(value)
    }
  }

  return result
}

// 将点号/数组下标分隔的键还原为嵌套对象，包含原型污染防护
function setNestedProperty(target: Record<string, any>, rawKey: string, value: string): void {
  const segments: Array<{ key: string; index?: number }> = []
  const parts = rawKey.split('.')

  for (const part of parts) {
    if (!part) continue
    const bracketMatch = part.match(/^([^\[\]]+)\[(\d+)\]$/)
    if (bracketMatch) {
      const prop = bracketMatch[1]
      const idx = parseInt(bracketMatch[2], 10)
      if (UNSAFE_KEYS.has(prop)) return
      segments.push({ key: prop, index: idx })
    } else {
      if (UNSAFE_KEYS.has(part)) return
      segments.push({ key: part })
    }
  }

  if (segments.length === 0) return

  let current: any = target
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    const isLast = i === segments.length - 1

    if (UNSAFE_KEYS.has(seg.key)) return

    if (seg.index !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(current, seg.key) || !Array.isArray(current[seg.key])) {
        current[seg.key] = []
      }
      const arr = current[seg.key] as any[]
      if (isLast) {
        arr[seg.index] = value
      } else {
        if (typeof arr[seg.index] !== 'object' || arr[seg.index] === null || Array.isArray(arr[seg.index])) {
          arr[seg.index] = {}
        }
        current = arr[seg.index]
      }
    } else if (isLast) {
      current[seg.key] = value
    } else {
      if (
        !Object.prototype.hasOwnProperty.call(current, seg.key) ||
        typeof current[seg.key] !== 'object' ||
        current[seg.key] === null ||
        Array.isArray(current[seg.key])
      ) {
        current[seg.key] = {}
      }
      current = current[seg.key]
    }
  }
}

export const propertiesConverter: Converter = {
  parse(input: string) {
    const result: Record<string, any> = {}
    const lines = input.split(/\r?\n/)

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) {
        continue
      }

      const separatorIndex = findUnescapedSeparator(trimmed)
      if (separatorIndex === -1) {
        throw new Error(
          `Invalid properties syntax at line ${i + 1}: missing '=' or ':' separator`
        )
      }

      const rawKey = trimmed.substring(0, separatorIndex).trim()
      if (!rawKey) {
        throw new Error(`Invalid properties syntax at line ${i + 1}: key cannot be empty`)
      }

      const rawValue = trimmed.substring(separatorIndex + 1).trimStart()
      const key = unescapePropertiesText(rawKey)
      const value = unescapePropertiesText(rawValue)

      setNestedProperty(result, key, value)
    }

    return result
  },

  stringify(data: any) {
    const flattened = flattenObject(data)

    const lines: string[] = []
    for (const [key, value] of Object.entries(flattened)) {
      lines.push(`${escapePropertiesKey(key)}=${escapePropertiesValue(value)}`)
    }

    lines.sort()
    return lines.join('\n')
  },

  validate(input: string): boolean {
    if (!input.trim()) return true
    try {
      this.parse(input)
      return true
    } catch {
      return false
    }
  }
}
