import Papa from 'papaparse'
import type { Converter } from '../types'

function flattenRowForCsv(row: any, prefix = ''): Record<string, any> {
  if (row === null || row === undefined) {
    return { [prefix || 'value']: '' }
  }

  if (typeof row !== 'object' || Array.isArray(row)) {
    return {
      [prefix || 'value']: typeof row === 'object' ? JSON.stringify(row) : row
    }
  }

  const out: Record<string, any> = {}
  for (const [key, val] of Object.entries(row)) {
    const colKey = prefix ? `${prefix}.${key}` : key
    if (val === null || val === undefined) {
      out[colKey] = ''
    } else if (Array.isArray(val)) {
      out[colKey] = JSON.stringify(val)
    } else if (typeof val === 'object') {
      if (Object.keys(val).length === 0) {
        out[colKey] = '{}'
      } else {
        Object.assign(out, flattenRowForCsv(val, colKey))
      }
    } else {
      out[colKey] = val
    }
  }
  return out
}

export const csvConverter: Converter = {
  parse(input: string) {
    const result = Papa.parse(input, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      transformHeader: (header) => header.trim()
    })

    if (result.errors.length > 0) {
      throw new Error(`CSV parse error: ${result.errors[0].message}`)
    }

    return result.data
  },

  stringify(data: any, options = { header: true, delimiter: ',' }) {
    if (data === null || data === undefined) {
      return ''
    }

    const rawRows = Array.isArray(data) ? data : [data]
    if (rawRows.length === 0) {
      return ''
    }

    const normalizedRows = rawRows.map((row) => flattenRowForCsv(row))
    const allColumns = Array.from(
      new Set(normalizedRows.flatMap((r) => Object.keys(r)))
    )

    return Papa.unparse(normalizedRows, {
      header: options.header,
      delimiter: options.delimiter,
      columns: allColumns,
      newline: '\n',
      quotes: true
    })
  },

  validate(input: string): boolean {
    if (!input.trim()) return false
    try {
      const result = Papa.parse(input, { preview: 5 })
      return result.errors.length === 0
    } catch {
      return false
    }
  },

  getOptions() {
    return {
      header: true,
      delimiter: ','
    }
  }
}
