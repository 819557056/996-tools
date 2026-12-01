import { XMLParser, XMLBuilder, XMLValidator } from 'fast-xml-parser'
import type { Converter } from '../types'

function ensureSingleXmlRoot(data: any): Record<string, any> {
  if (data === null || data === undefined) {
    return { root: '' }
  }

  if (Array.isArray(data)) {
    return { root: { item: data } }
  }

  if (typeof data !== 'object') {
    return { root: data }
  }

  // 移除解析时可能携带的 ?xml 声明节点，避免重复输出声明头
  const cleaned: Record<string, any> = {}
  for (const [key, value] of Object.entries(data)) {
    if (key !== '?xml') {
      cleaned[key] = value
    }
  }

  const elementKeys = Object.keys(cleaned).filter((k) => !k.startsWith('@_'))
  if (elementKeys.length === 0) {
    return { root: cleaned }
  }

  // 多根节点或唯一键是数组（XMLBuilder 会展开成多个同名顶层标签）时包裹在 <root> 下
  if (elementKeys.length > 1 || Array.isArray(cleaned[elementKeys[0]])) {
    return { root: cleaned }
  }

  return cleaned
}

export const xmlConverter: Converter = {
  parse(input: string) {
    const validation = XMLValidator.validate(input)
    if (validation !== true) {
      const err = validation.err
      throw new Error(
        err ? `${err.msg} (line ${err.line}, col ${err.col})` : 'Invalid XML syntax'
      )
    }

    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      textNodeName: '#text',
      parseAttributeValue: true,
      parseTagValue: true,
      trimValues: true
    })
    const parsed = parser.parse(input)
    if (parsed && typeof parsed === 'object' && '?xml' in parsed) {
      const copy = { ...parsed }
      delete copy['?xml']
      return copy
    }
    return parsed
  },

  stringify(data: any, options = { format: true, indentBy: '  ' }) {
    const builder = new XMLBuilder({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      textNodeName: '#text',
      format: options.format,
      indentBy: options.indentBy,
      suppressEmptyNode: true
    })

    const normalized = ensureSingleXmlRoot(data)
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    xml += builder.build(normalized)
    return xml.trimEnd()
  },

  validate(input: string): boolean {
    if (!input.trim()) return false
    return XMLValidator.validate(input) === true
  },

  getOptions() {
    return {
      format: true,
      indentBy: '  '
    }
  }
}
