import { ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import JSON5 from 'json5'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function sanitizeXmlTag(rawKey: string): string {
  // 支持合法的 Unicode 字母数字（如中文键名），并防止以数字、连字符或点号开头
  let tag = rawKey.replace(/[^\p{L}\p{N}_.-]/gu, '_')
  if (!tag || /^[\d.-]/.test(tag) || /^xml/i.test(tag)) {
    tag = `_${tag}`
  }
  return tag
}

export function useJsonFormatter() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const content = ref('')
  const error = ref('')
  const editorRef = shallowRef<any>(null)

  function handleMount(editor: any) {
    editorRef.value = editor
    editor.onDidPaste((e: any) => {
      const model = editor.getModel?.()
      if (!model || !e?.range) return

      const fullRange = model.getFullModelRange()
      const beforePaste = model.getValueInRange({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: e.range.startLineNumber,
        endColumn: e.range.startColumn
      })
      const afterPaste = model.getValueInRange({
        startLineNumber: e.range.endLineNumber,
        startColumn: e.range.endColumn,
        endLineNumber: fullRange.endLineNumber,
        endColumn: fullRange.endColumn
      })

      // 仅在粘贴前编辑器为空白时自动格式化，防止局部粘贴时误删注释或导致光标跳动
      const wasEmptyBeforePaste = !beforePaste.trim() && !afterPaste.trim()
      if (!wasEmptyBeforePaste) return

      setTimeout(() => {
        // 若粘贴的是带注释的 JSON5，保留原样除非用户手动点击“格式化/去除注释”
        if (/^\s*\/\/|\/\*|\n\s*\/\//.test(content.value)) return
        try {
          const parsed = validateAndParse()
          content.value = JSON.stringify(parsed, null, 2)
          error.value = ''
        } catch {
          // 粘贴非 JSON 片段时静默忽略
        }
      }, 60)
    })
  }

  function validateAndParse() {
    if (!content.value.trim()) {
      throw new Error(tr('请输入 JSON 数据', 'Please enter JSON data'))
    }
    try {
      return JSON5.parse(content.value)
    } catch (e) {
      const msg = (e as Error).message
      throw new Error(msg)
    }
  }

  function formatJson() {
    error.value = ''
    try {
      const parsed = validateAndParse()
      content.value = JSON.stringify(parsed, null, 2)
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function removeComments() {
    formatJson()
  }

  function foldAll() {
    editorRef.value?.getAction('editor.foldAll')?.run()
  }

  function unfoldAll() {
    editorRef.value?.getAction('editor.unfoldAll')?.run()
  }

  async function copyText(text: string, successMessage: string) {
    try {
      const res: unknown = await copyToClipboard(text)
      if (res === false) throw new Error('Copy failed')
      toast({ title: successMessage, variant: 'success', duration: 2000 })
    } catch {
      toast({
        title: tr('复制失败', 'Failed to copy'),
        variant: 'destructive',
        duration: 2000
      })
    }
  }

  function copyJson() {
    if (!content.value.trim()) {
      toast({
        title: tr('没有可复制的内容', 'Nothing to copy'),
        variant: 'warning',
        duration: 2000
      })
      return
    }
    copyText(content.value, t('common.copied'))
  }

  function minifyAndCopy() {
    error.value = ''
    try {
      const parsed = validateAndParse()
      const minified = JSON.stringify(parsed)
      copyText(minified, tr('JSON 压缩并复制成功', 'Minified JSON copied'))
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function minifyEscapeAndCopy() {
    error.value = ''
    try {
      const parsed = validateAndParse()
      const minified = JSON.stringify(parsed)
      const escaped = JSON.stringify(minified)
      copyText(escaped, tr('压缩并转义复制成功', 'Minified & escaped JSON copied'))
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function toXml(obj: any, indent = 0): string {
    const spaces = '  '.repeat(indent)
    if (obj === null || obj === undefined) return ''

    if (typeof obj !== 'object') {
      return `${spaces}${escapeXml(String(obj))}`
    }

    let xml = ''

    if (Array.isArray(obj)) {
      obj.forEach((item) => {
        if (item === null || item === undefined) {
          xml += `${spaces}<item />\n`
        } else if (typeof item === 'object') {
          const inner = toXml(item, indent + 1)
          xml += inner
            ? `${spaces}<item>\n${inner}\n${spaces}</item>\n`
            : `${spaces}<item />\n`
        } else {
          xml += `${spaces}<item>${escapeXml(String(item))}</item>\n`
        }
      })
    } else {
      Object.keys(obj).forEach((key) => {
        const value = obj[key]
        const keyTag = sanitizeXmlTag(key)

        if (value === null || value === undefined) {
          xml += `${spaces}<${keyTag} />\n`
        } else if (Array.isArray(value)) {
          if (value.length === 0) {
            xml += `${spaces}<${keyTag} />\n`
          } else {
            value.forEach((item) => {
              if (item === null || item === undefined) {
                xml += `${spaces}<${keyTag} />\n`
              } else if (typeof item === 'object') {
                const inner = toXml(item, indent + 1)
                xml += inner
                  ? `${spaces}<${keyTag}>\n${inner}\n${spaces}</${keyTag}>\n`
                  : `${spaces}<${keyTag} />\n`
              } else {
                xml += `${spaces}<${keyTag}>${escapeXml(String(item))}</${keyTag}>\n`
              }
            })
          }
        } else if (typeof value === 'object') {
          const inner = toXml(value, indent + 1)
          xml += inner
            ? `${spaces}<${keyTag}>\n${inner}\n${spaces}</${keyTag}>\n`
            : `${spaces}<${keyTag} />\n`
        } else {
          xml += `${spaces}<${keyTag}>${escapeXml(String(value))}</${keyTag}>\n`
        }
      })
    }

    return xml.trimEnd()
  }

  function jsonToXmlAndCopy() {
    error.value = ''
    try {
      const parsed = validateAndParse()
      const body = toXml(parsed, 1)
      const xml = body
        ? `<?xml version="1.0" encoding="UTF-8"?>\n<root>\n${body}\n</root>`
        : `<?xml version="1.0" encoding="UTF-8"?>\n<root />`
      copyText(xml, tr('转 XML 并复制成功', 'Converted to XML and copied'))
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function generateInterfaces(obj: any, rootName = 'RootObject'): string {
    const interfaces: Record<string, string> = {}

    function capitalize(s: string) {
      const cleaned = s.replace(/[^a-zA-Z0-9_$]/g, '_')
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    }

    function formatPropKey(k: string): string {
      return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k)
    }

    function traverse(currentObj: any, name: string) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let interfaceBody = `export interface ${name} {\n`

      Object.keys(currentObj).forEach((key) => {
        const value = currentObj[key]
        let typeStr = 'any'

        if (value === null || value === undefined) {
          typeStr = 'any'
        } else if (Array.isArray(value)) {
          const firstNonNull = value.find((item) => item !== null && item !== undefined)
          if (firstNonNull === undefined) {
            typeStr = 'any[]'
          } else if (typeof firstNonNull === 'object' && !Array.isArray(firstNonNull)) {
            const childName = name + capitalize(key) + 'Item'
            traverse(firstNonNull, childName)
            typeStr = `${childName}[]`
          } else {
            typeStr = `${typeof firstNonNull}[]`
          }
        } else if (typeof value === 'object') {
          const childName = name + capitalize(key)
          traverse(value, childName)
          typeStr = childName
        } else {
          typeStr = typeof value
        }

        interfaceBody += `  ${formatPropKey(key)}: ${typeStr};\n`
      })

      interfaceBody += '}\n\n'
      interfaces[name] = interfaceBody
    }

    if (Array.isArray(obj)) {
      const firstObj = obj.find(
        (i) => typeof i === 'object' && i !== null && !Array.isArray(i)
      )
      if (firstObj) {
        traverse(firstObj, rootName)
        return (
          Object.values(interfaces).reverse().join('') +
          `export type ${rootName}List = ${rootName}[];\n`
        )
      }
      const firstPrim = obj.find((i) => i !== null && i !== undefined)
      return `export type ${rootName} = ${firstPrim !== undefined ? typeof firstPrim : 'any'}[];\n`
    } else if (typeof obj === 'object' && obj !== null) {
      traverse(obj, rootName)
      return Object.values(interfaces).reverse().join('')
    }

    return `export type ${rootName} = ${obj === null ? 'null' : typeof obj};\n`
  }

  function jsonToTsAndCopy() {
    error.value = ''
    try {
      const parsed = validateAndParse()
      const ts = generateInterfaces(parsed)
      copyText(ts, tr('转 TypeScript 并复制成功', 'Converted to TypeScript and copied'))
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function loadExample() {
    content.value = `{
  "name": "John Doe",
  "age": 30,
  // JSON5 comment example
  "email": "john@example.com",
  "address": {
    "street": "123 Main St",
    "city": "New York",
    "country": "USA"
  },
  "hobbies": [
    "reading",
    "gaming",
    "coding"
  ],
  "isActive": true
}`
    formatJson()
  }

  function clear() {
    content.value = ''
    error.value = ''
  }

  return {
    content,
    error,
    handleMount,
    formatJson,
    copyJson,
    removeComments,
    foldAll,
    unfoldAll,
    minifyAndCopy,
    minifyEscapeAndCopy,
    jsonToXmlAndCopy,
    jsonToTsAndCopy,
    loadExample,
    clear
  }
}
