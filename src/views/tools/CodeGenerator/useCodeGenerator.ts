import { ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import JSON5 from 'json5'

export type TargetLanguage =
  | 'typescript'
  | 'go'
  | 'java'
  | 'protobuf'
  | 'rust'
  | 'python'

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
  'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final',
  'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int',
  'interface', 'long', 'native', 'new', 'null', 'package', 'private', 'protected',
  'public', 'record', 'return', 'short', 'static', 'strictfp', 'super', 'switch',
  'synchronized', 'this', 'throw', 'throws', 'transient', 'true', 'false', 'try',
  'var', 'void', 'volatile', 'while'
])

const RUST_RAW_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'dyn', 'else', 'enum',
  'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match',
  'mod', 'move', 'mut', 'pub', 'ref', 'return', 'static', 'struct', 'trait',
  'true', 'try', 'type', 'unsafe', 'use', 'where', 'while', 'abstract', 'become',
  'box', 'do', 'final', 'macro', 'override', 'priv', 'typeof', 'unsized', 'virtual', 'yield'
])

const RUST_NON_RAW_KEYWORDS = new Set(['self', 'Self', 'super', 'crate'])

const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from',
  'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass',
  'raise', 'return', 'try', 'while', 'with', 'yield'
])

function splitIdentifierWords(raw: string): string[] {
  const cleaned = raw.replace(/[^a-zA-Z0-9]+/g, ' ')
  const withCamelSplit = cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  const words = withCamelSplit.trim().split(/\s+/).filter(Boolean)
  return words.length > 0 ? words : ['field']
}

function toPascalCase(raw: string, fallback = 'Item'): string {
  const words = splitIdentifierWords(raw)
  let out = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('')
  if (!out) out = fallback
  if (/^\d/.test(out)) out = `Type${out}`
  return out
}

function toCamelCase(raw: string): string {
  const pascal = toPascalCase(raw, 'Field')
  let out = pascal.charAt(0).toLowerCase() + pascal.slice(1)
  if (/^\d/.test(out)) out = `field${out}`
  return out
}

function toSnakeCase(raw: string): string {
  const words = splitIdentifierWords(raw)
  let out = words.map((w) => w.toLowerCase()).join('_')
  if (!out) out = 'field'
  if (/^\d/.test(out)) out = `field_${out}`
  return out
}

function mergeTwoValues(existing: any, incoming: any): any {
  if (existing === null || existing === undefined) return incoming
  if (incoming === null || incoming === undefined) return existing

  if (Array.isArray(existing) && Array.isArray(incoming)) {
    return [...existing, ...incoming]
  }

  if (
    typeof existing === 'object' &&
    !Array.isArray(existing) &&
    typeof incoming === 'object' &&
    !Array.isArray(incoming)
  ) {
    const merged: Record<string, any> = { ...existing }
    for (const [k, v] of Object.entries(incoming)) {
      merged[k] = k in merged ? mergeTwoValues(merged[k], v) : v
    }
    return merged
  }

  // 若一个是整数另一个是浮点数，保留浮点数以生成更宽泛的数值类型
  if (typeof existing === 'number' && typeof incoming === 'number') {
    return !Number.isInteger(existing) ? existing : incoming
  }

  return existing
}

// 合并数组中所有对象元素的字段，避免首元素缺失字段或为 [null] 导致丢字段/悬空类型
function mergeArrayObjects(items: any[]): {
  merged: Record<string, any> | null
  optionalKeys: Set<string>
} {
  const objectItems = items.filter(
    (it) => it !== null && typeof it === 'object' && !Array.isArray(it)
  )
  if (objectItems.length === 0) {
    return { merged: null, optionalKeys: new Set() }
  }

  const allKeys = new Set<string>()
  for (const obj of objectItems) {
    Object.keys(obj).forEach((k) => allKeys.add(k))
  }

  const merged: Record<string, any> = {}
  const optionalKeys = new Set<string>()

  for (const key of allKeys) {
    let acc: any = undefined
    for (const obj of objectItems) {
      if (!(key in obj) || obj[key] === null || obj[key] === undefined) {
        optionalKeys.add(key)
      } else {
        acc = acc === undefined ? obj[key] : mergeTwoValues(acc, obj[key])
      }
    }
    merged[key] = acc === undefined ? null : acc
  }

  return { merged, optionalKeys }
}

function uniqueFieldName(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}${suffix++}`
  }
  used.add(candidate)
  return candidate
}

export function useCodeGenerator() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const inputJson = ref('')
  const outputCode = ref('')
  const error = ref('')
  const selectedLanguage = ref<TargetLanguage>('typescript')
  const rootTypeName = ref('RootObject')
  const editorRef = shallowRef<any>(null)

  function handleMount(editor: any) {
    editorRef.value = editor
  }

  function validateAndParse() {
    if (!inputJson.value.trim()) {
      throw new Error(tr('请输入 JSON 数据', 'Please enter JSON data'))
    }
    try {
      return JSON5.parse(inputJson.value)
    } catch (e) {
      throw new Error((e as Error).message)
    }
  }

  // TypeScript Interface 生成
  function generateTypeScript(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const interfaces: Record<string, string> = {}

    function resolveTsType(value: any, key: string, parentName: string): string {
      if (value === null || value === undefined) return 'any'

      if (Array.isArray(value)) {
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) return 'any[]'

        const { merged, optionalKeys } = mergeArrayObjects(nonNull)
        if (merged) {
          const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
          traverse(merged, childName, optionalKeys)
          return `${childName}[]`
        }

        const innerType = resolveTsType(nonNull[0], key, parentName)
        return innerType.includes(' | ') ? `(${innerType})[]` : `${innerType}[]`
      }

      if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        return childName
      }

      return typeof value
    }

    function traverse(
      currentObj: any,
      name: string,
      optionalKeys: Set<string> = new Set()
    ) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let body = `export interface ${name} {\n`
      for (const key of Object.keys(currentObj)) {
        const val = currentObj[key]
        const tsType = resolveTsType(val, key, name)
        const propKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)
          ? key
          : JSON.stringify(key)
        const optMark = optionalKeys.has(key) ? '?' : ''
        body += `  ${propKey}${optMark}: ${tsType};\n`
      }
      body += '}\n\n'
      interfaces[name] = body
    }

    if (Array.isArray(obj)) {
      const { merged, optionalKeys } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, rootName, optionalKeys)
        return (
          Object.values(interfaces).reverse().join('') +
          `export type ${rootName}List = ${rootName}[];\n`
        )
      }
      const arrType = resolveTsType(obj, 'Item', rootName)
      return (
        Object.values(interfaces).reverse().join('') +
        `export type ${rootName} = ${arrType};\n`
      )
    }

    if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
      return Object.values(interfaces).reverse().join('')
    }

    return `export type ${rootName} = ${obj === null ? 'null' : typeof obj};\n`
  }

  // Go Struct 生成
  function generateGo(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const structs: Record<string, string> = {}

    function getGoType(value: any, key: string, parentName: string): string {
      if (value === null || value === undefined) return 'interface{}'

      if (Array.isArray(value)) {
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) return '[]interface{}'

        const { merged } = mergeArrayObjects(nonNull)
        if (merged) {
          const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
          traverse(merged, childName)
          return `[]${childName}`
        }

        return `[]${getGoType(nonNull[0], key, parentName)}`
      }

      if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        return childName
      }

      switch (typeof value) {
        case 'string':
          return 'string'
        case 'number':
          return Number.isInteger(value) ? 'int64' : 'float64'
        case 'boolean':
          return 'bool'
        default:
          return 'interface{}'
      }
    }

    function traverse(currentObj: any, name: string) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let structBody = `type ${name} struct {\n`
      const usedFields = new Set<string>()

      Object.keys(currentObj).forEach((key) => {
        const value = currentObj[key]
        const goType = getGoType(value, key, name)
        const fieldName = uniqueFieldName(toPascalCase(key, 'Field'), usedFields)
        const escapedJsonKey = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        structBody += `\t${fieldName} ${goType} \`json:"${escapedJsonKey}"\`\n`
      })

      structBody += '}\n\n'
      structs[name] = structBody
    }

    if (Array.isArray(obj)) {
      const { merged } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, rootName)
        return (
          Object.values(structs).reverse().join('') +
          `type ${rootName}List []${rootName}\n`
        )
      }
      const sliceType = getGoType(obj, 'Item', rootName)
      return (
        Object.values(structs).reverse().join('') +
        `type ${rootName} ${sliceType}\n`
      )
    }

    if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
      return Object.values(structs).reverse().join('')
    }

    return `type ${rootName} ${getGoType(obj, 'Value', rootName)}\n`
  }

  // Java Class 生成
  function generateJava(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const classes: Record<string, string> = {}
    let usesList = false

    function safeJavaFieldName(rawKey: string, used: Set<string>): string {
      let candidate = toCamelCase(rawKey)
      if (JAVA_KEYWORDS.has(candidate)) {
        candidate = `${candidate}Field`
      }
      return uniqueFieldName(candidate, used)
    }

    function getJavaType(value: any, key: string, parentName: string): string {
      if (value === null || value === undefined) return 'Object'

      if (Array.isArray(value)) {
        usesList = true
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) return 'List<Object>'

        const { merged } = mergeArrayObjects(nonNull)
        if (merged) {
          const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
          traverse(merged, childName)
          return `List<${childName}>`
        }

        return `List<${getJavaType(nonNull[0], key, parentName)}>`
      }

      if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        return childName
      }

      switch (typeof value) {
        case 'string':
          return 'String'
        case 'number':
          return Number.isInteger(value) ? 'Integer' : 'Double'
        case 'boolean':
          return 'Boolean'
        default:
          return 'Object'
      }
    }

    function traverse(currentObj: any, name: string) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let classBody = `public class ${name} {\n`
      const usedFields = new Set<string>()
      const fieldEntries: Array<{ javaType: string; fieldName: string }> = []

      Object.keys(currentObj).forEach((key) => {
        const value = currentObj[key]
        const javaType = getJavaType(value, key, name)
        const fieldName = safeJavaFieldName(key, usedFields)
        fieldEntries.push({ javaType, fieldName })
        classBody += `    private ${javaType} ${fieldName};\n`
      })

      if (fieldEntries.length > 0) {
        classBody += '\n'
      }

      fieldEntries.forEach(({ javaType, fieldName }) => {
        const methodSuffix = fieldName.charAt(0).toUpperCase() + fieldName.slice(1)
        classBody += `    public ${javaType} get${methodSuffix}() {\n`
        classBody += `        return ${fieldName};\n`
        classBody += `    }\n\n`

        classBody += `    public void set${methodSuffix}(${javaType} ${fieldName}) {\n`
        classBody += `        this.${fieldName} = ${fieldName};\n`
        classBody += `    }\n\n`
      })

      classBody += '}\n\n'
      classes[name] = classBody
    }

    if (Array.isArray(obj)) {
      const { merged } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, rootName)
      } else {
        traverse({ items: obj }, rootName)
      }
    } else if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
    } else {
      traverse({ value: obj }, rootName)
    }

    const header = usesList ? 'import java.util.List;\n\n' : ''
    return header + Object.values(classes).reverse().join('')
  }

  // Protobuf 生成（支持嵌套二维数组自动包裹 message，避免非法的 repeated repeated）
  function generateProtobuf(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const messages: Record<string, string> = {}

    function getProtoScalarOrMessage(value: any, key: string, parentName: string): string {
      if (value === null || value === undefined) return 'string'

      if (Array.isArray(value)) {
        const wrapperName = `${parentName}${toPascalCase(key, 'List')}List`
        const fieldSpec = getProtoFieldType(value, 'items', wrapperName)
        messages[wrapperName] = `message ${wrapperName} {\n    ${fieldSpec} items = 1;\n}\n\n`
        return wrapperName
      }

      if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        return childName
      }

      switch (typeof value) {
        case 'string':
          return 'string'
        case 'number':
          return Number.isInteger(value) ? 'int64' : 'double'
        case 'boolean':
          return 'bool'
        default:
          return 'string'
      }
    }

    function getProtoFieldType(value: any, key: string, parentName: string): string {
      if (Array.isArray(value)) {
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) return 'repeated string'

        const { merged } = mergeArrayObjects(nonNull)
        if (merged) {
          const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
          traverse(merged, childName)
          return `repeated ${childName}`
        }

        const elemType = getProtoScalarOrMessage(nonNull[0], key, parentName)
        return `repeated ${elemType}`
      }

      return getProtoScalarOrMessage(value, key, parentName)
    }

    function traverse(currentObj: any, name: string) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let messageBody = `message ${name} {\n`
      let fieldNumber = 1
      const usedFields = new Set<string>()

      Object.keys(currentObj).forEach((key) => {
        const value = currentObj[key]
        const protoType = getProtoFieldType(value, key, name)
        const fieldName = uniqueFieldName(toSnakeCase(key), usedFields)
        messageBody += `    ${protoType} ${fieldName} = ${fieldNumber};\n`
        fieldNumber++
      })

      messageBody += '}\n\n'
      messages[name] = messageBody
    }

    let result = 'syntax = "proto3";\n\n'

    if (Array.isArray(obj)) {
      const { merged } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, `${rootName}Item`)
        messages[rootName] = `message ${rootName} {\n    repeated ${rootName}Item items = 1;\n}\n\n`
      } else {
        traverse({ items: obj }, rootName)
      }
    } else if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
    } else {
      traverse({ value: obj }, rootName)
    }

    result += Object.values(messages).reverse().join('')
    return result
  }

  // Rust Struct 生成
  function generateRust(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const structs: Record<string, string> = {}

    function safeRustField(
      rawKey: string,
      used: Set<string>
    ): { rustIdent: string; bareName: string } {
      let bare = toSnakeCase(rawKey)
      if (RUST_NON_RAW_KEYWORDS.has(bare)) {
        bare = `${bare}_field`
      }
      bare = uniqueFieldName(bare, used)
      const rustIdent = RUST_RAW_KEYWORDS.has(bare) ? `r#${bare}` : bare
      return { rustIdent, bareName: bare }
    }

    function getRustType(
      value: any,
      key: string,
      parentName: string,
      isOptional = false
    ): string {
      let baseType: string
      if (value === null || value === undefined) {
        return 'Option<serde_json::Value>'
      } else if (Array.isArray(value)) {
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) {
          baseType = 'Vec<serde_json::Value>'
        } else {
          const { merged, optionalKeys } = mergeArrayObjects(nonNull)
          if (merged) {
            const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
            traverse(merged, childName, optionalKeys)
            baseType = `Vec<${childName}>`
          } else {
            baseType = `Vec<${getRustType(nonNull[0], key, parentName)}>`
          }
        }
      } else if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        baseType = childName
      } else {
        switch (typeof value) {
          case 'string':
            baseType = 'String'
            break
          case 'number':
            baseType = Number.isInteger(value) ? 'i64' : 'f64'
            break
          case 'boolean':
            baseType = 'bool'
            break
          default:
            baseType = 'serde_json::Value'
        }
      }

      return isOptional && !baseType.startsWith('Option<')
        ? `Option<${baseType}>`
        : baseType
    }

    function traverse(
      currentObj: any,
      name: string,
      optionalKeys: Set<string> = new Set()
    ) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let structBody = `#[derive(Debug, Clone, Serialize, Deserialize)]\n`
      structBody += `pub struct ${name} {\n`
      const usedFields = new Set<string>()

      Object.keys(currentObj).forEach((key) => {
        const value = currentObj[key]
        const rustType = getRustType(value, key, name, optionalKeys.has(key))
        const { rustIdent, bareName } = safeRustField(key, usedFields)
        if (bareName !== key || rustIdent.startsWith('r#')) {
          const escaped = key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
          structBody += `    #[serde(rename = "${escaped}")]\n`
        }
        structBody += `    pub ${rustIdent}: ${rustType},\n`
      })

      structBody += '}\n\n'
      structs[name] = structBody
    }

    const header = 'use serde::{Deserialize, Serialize};\n\n'

    if (Array.isArray(obj)) {
      const { merged, optionalKeys } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, rootName, optionalKeys)
        return (
          header +
          Object.values(structs).reverse().join('') +
          `pub type ${rootName}List = Vec<${rootName}>;\n`
        )
      }
      const vecType = getRustType(obj, 'Item', rootName)
      return (
        header +
        Object.values(structs).reverse().join('') +
        `pub type ${rootName} = ${vecType};\n`
      )
    }

    if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
      return header + Object.values(structs).reverse().join('')
    }

    return `pub type ${rootName} = ${getRustType(obj, 'Value', rootName)};\n`
  }

  // Python Dataclass 生成
  function generatePython(obj: any, rawRootName = 'RootObject'): string {
    const rootName = toPascalCase(rawRootName, 'RootObject')
    const classes: Record<string, string> = {}
    let usesOptional = false

    function safePyField(rawKey: string, used: Set<string>): string {
      let name = toSnakeCase(rawKey)
      if (PYTHON_KEYWORDS.has(name)) {
        name = `${name}_`
      }
      return uniqueFieldName(name, used)
    }

    function getPythonType(
      value: any,
      key: string,
      parentName: string,
      isOptional = false
    ): string {
      let base: string
      if (value === null || value === undefined) {
        usesOptional = true
        return 'Optional[Any]'
      } else if (Array.isArray(value)) {
        const nonNull = value.filter((v) => v !== null && v !== undefined)
        if (nonNull.length === 0) {
          base = 'List[Any]'
        } else {
          const { merged, optionalKeys } = mergeArrayObjects(nonNull)
          if (merged) {
            const childName = `${parentName}${toPascalCase(key, 'Item')}Item`
            traverse(merged, childName, optionalKeys)
            base = `List[${childName}]`
          } else {
            base = `List[${getPythonType(nonNull[0], key, parentName)}]`
          }
        }
      } else if (typeof value === 'object') {
        const childName = `${parentName}${toPascalCase(key, 'Sub')}`
        traverse(value, childName)
        base = childName
      } else {
        switch (typeof value) {
          case 'string':
            base = 'str'
            break
          case 'number':
            base = Number.isInteger(value) ? 'int' : 'float'
            break
          case 'boolean':
            base = 'bool'
            break
          default:
            base = 'Any'
        }
      }

      if (isOptional && !base.startsWith('Optional[')) {
        usesOptional = true
        return `Optional[${base}]`
      }
      return base
    }

    function traverse(
      currentObj: any,
      name: string,
      optionalKeys: Set<string> = new Set()
    ) {
      if (typeof currentObj !== 'object' || currentObj === null || Array.isArray(currentObj)) {
        return
      }

      let classBody = `@dataclass\nclass ${name}:\n`
      const keys = Object.keys(currentObj)

      if (keys.length === 0) {
        classBody += '    pass\n\n'
        classes[name] = classBody
        return
      }

      const usedFields = new Set<string>()
      const requiredLines: string[] = []
      const optionalLines: string[] = []

      keys.forEach((key) => {
        const value = currentObj[key]
        const isOpt = optionalKeys.has(key) || value === null || value === undefined
        const pyType = getPythonType(value, key, name, isOpt)
        const fieldName = safePyField(key, usedFields)
        if (isOpt) {
          optionalLines.push(`    ${fieldName}: ${pyType} = None\n`)
        } else {
          requiredLines.push(`    ${fieldName}: ${pyType}\n`)
        }
      })

      classBody += [...requiredLines, ...optionalLines].join('') + '\n'
      classes[name] = classBody
    }

    if (Array.isArray(obj)) {
      const { merged, optionalKeys } = mergeArrayObjects(obj)
      if (merged) {
        traverse(merged, rootName, optionalKeys)
      } else {
        const listType = getPythonType(obj, 'Item', rootName)
        const imports = usesOptional
          ? 'from typing import List, Any, Optional\n\n'
          : 'from typing import List, Any\n\n'
        return imports + `${rootName} = ${listType}\n`
      }
    } else if (obj !== null && typeof obj === 'object') {
      traverse(obj, rootName)
    } else {
      const primType = getPythonType(obj, 'Value', rootName)
      return `${rootName} = ${primType}\n`
    }

    const typingImports = usesOptional ? 'List, Any, Optional' : 'List, Any'
    const header = `from dataclasses import dataclass\nfrom typing import ${typingImports}\n\n`
    return header + Object.values(classes).reverse().join('')
  }

  function generate() {
    if (!inputJson.value.trim()) {
      outputCode.value = ''
      error.value = ''
      return
    }

    error.value = ''
    try {
      const parsed = validateAndParse()
      const typeName = rootTypeName.value.trim() || 'RootObject'

      switch (selectedLanguage.value) {
        case 'typescript':
          outputCode.value = generateTypeScript(parsed, typeName)
          break
        case 'go':
          outputCode.value = generateGo(parsed, typeName)
          break
        case 'java':
          outputCode.value = generateJava(parsed, typeName)
          break
        case 'protobuf':
          outputCode.value = generateProtobuf(parsed, typeName)
          break
        case 'rust':
          outputCode.value = generateRust(parsed, typeName)
          break
        case 'python':
          outputCode.value = generatePython(parsed, typeName)
          break
      }
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  async function copyOutput() {
    if (!outputCode.value) {
      toast({
        title: tr('没有可复制的内容', 'Nothing to copy'),
        variant: 'warning',
        duration: 2000
      })
      return
    }
    try {
      const res: unknown = await copyToClipboard(outputCode.value)
      if (res === false) throw new Error('Copy failed')
      toast({ title: t('common.copied'), variant: 'success', duration: 2000 })
    } catch {
      toast({
        title: tr('复制失败', 'Failed to copy'),
        variant: 'destructive',
        duration: 2000
      })
    }
  }

  function loadExample() {
    inputJson.value = `{
  "id": 1,
  "user_name": "John Doe",
  "email": "john@example.com",
  "age": 30,
  "isActive": true,
  "roles": ["admin", "user"],
  "profile": {
    "avatar": "https://example.com/avatar.jpg",
    "bio": "Software Engineer"
  },
  "posts": [
    {
      "id": 1,
      "title": "Hello World",
      "views": 100
    },
    {
      "id": 2,
      "title": "Second Post",
      "tags": ["vue", "ts"]
    }
  ]
}`
    generate()
  }

  function clear() {
    inputJson.value = ''
    outputCode.value = ''
    error.value = ''
  }

  return {
    inputJson,
    outputCode,
    error,
    selectedLanguage,
    rootTypeName,
    handleMount,
    generate,
    copyOutput,
    loadExample,
    clear
  }
}
