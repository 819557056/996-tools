import { ref, watch, computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import yaml from 'js-yaml'
import TOML from '@iarna/toml'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import { convertFormat } from '../FormatConverter/converters'
import { propertiesConverter } from '../FormatConverter/converters/propertiesConverter'
import { tomlConverter } from '../FormatConverter/converters/tomlConverter'
import type { EditorType, ValidationError, IndentationIssue } from './types'

export function useYamlTomlEditor() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const editorType = ref<EditorType>('yaml')
  const content = ref('')
  const errors = ref<ValidationError[]>([])
  const indentationIssues = ref<IndentationIssue[]>([])
  const isValid = ref(true)
  const editorRef = ref<any>(null)

  let validateTimer: ReturnType<typeof setTimeout> | null = null
  watch(content, (newContent) => {
    if (validateTimer) {
      clearTimeout(validateTimer)
    }

    validateTimer = setTimeout(() => {
      validateSyntax(newContent)
      if (editorType.value === 'yaml') {
        checkIndentation(newContent)
      } else {
        indentationIssues.value = []
      }
    }, 400)
  })

  onBeforeUnmount(() => {
    if (validateTimer) {
      clearTimeout(validateTimer)
      validateTimer = null
    }
  })

  function extractLineAndCol(e: any): { line: number; column: number; message: string } {
    const rawMsg = String(e?.reason || e?.message || 'Syntax error')
    let line = 0
    let column = 0

    // js-yaml YAMLException: mark.line / mark.column 为 0 基索引
    if (typeof e?.mark?.line === 'number') {
      line = e.mark.line + 1
      column = typeof e.mark.column === 'number' ? e.mark.column + 1 : 0
    } else if (typeof e?.line === 'number') {
      // @iarna/toml TomlError: e.line / e.col 为 0 基索引
      line = e.line + 1
      column = typeof e.col === 'number' ? e.col + 1 : 0
    } else {
      const fullMsg = String(e?.message || '')
      const lineMatch = fullMsg.match(/(?:line|row)\s+(\d+)/i)
      const colMatch = fullMsg.match(/col(?:umn)?\s+(\d+)/i)
      if (lineMatch) line = parseInt(lineMatch[1], 10)
      if (colMatch) column = parseInt(colMatch[1], 10)
    }

    return { line, column, message: rawMsg }
  }

  // 语法校验
  function validateSyntax(text: string): boolean {
    errors.value = []
    isValid.value = true

    if (!text.trim()) {
      return true
    }

    try {
      if (editorType.value === 'yaml') {
        yaml.load(text)
      } else if (editorType.value === 'toml') {
        TOML.parse(text)
      } else if (editorType.value === 'properties') {
        propertiesConverter.parse(text)
      }
      return true
    } catch (e: any) {
      isValid.value = false
      const { line, column, message } = extractLineAndCol(e)

      errors.value.push({
        line,
        column,
        message,
        severity: 'error'
      })

      return false
    }
  }

  // 缩进检测（YAML 特有：正确跳过多行块标量 | / >，兼容 2 空格和 4 空格缩进）
  function checkIndentation(text: string) {
    if (editorType.value !== 'yaml') {
      indentationIssues.value = []
      return
    }

    indentationIssues.value = []
    const lines = text.split(/\r?\n/)

    let inBlockScalar = false
    let blockBaseIndent = 0

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]
      const trimmed = line.trim()

      if (!trimmed) {
        continue
      }

      const leadingWhitespace = line.match(/^(\s*)/)?.[1] || ''
      const spaceEquivalentLen = leadingWhitespace.replace(/\t/g, '  ').length

      // 若仍在块标量内部（缩进大于定义块标量所在行的缩进），内容空白完全合法，直接跳过
      if (inBlockScalar) {
        if (spaceEquivalentLen > blockBaseIndent) {
          continue
        }
        inBlockScalar = false
      }

      if (trimmed.startsWith('#')) {
        continue
      }

      // 检查行首缩进是否包含 Tab
      if (leadingWhitespace.includes('\t')) {
        indentationIssues.value.push({
          line: index + 1,
          expected: spaceEquivalentLen,
          actual: leadingWhitespace.length,
          message: tr(
            '不应使用 Tab 缩进，请改用空格',
            'Tabs are not allowed for YAML indentation; use spaces instead'
          )
        })
      } else if (leadingWhitespace.length > 0 && leadingWhitespace.length % 2 !== 0) {
        const expected = Math.round(leadingWhitespace.length / 2) * 2
        indentationIssues.value.push({
          line: index + 1,
          expected,
          actual: leadingWhitespace.length,
          message: tr(
            `缩进建议使用偶数空格（2 或 4 的倍数），当前为 ${leadingWhitespace.length} 个空格`,
            `Odd indentation (${leadingWhitespace.length} spaces); expected an even multiple like ${expected}`
          )
        })
      }

      // 检测是否开启块标量（如 key: |, key: >-, - |2 等）
      const cleanNoComment = line.replace(/\s+#.*$/, '').trimEnd()
      if (/(?::|-)\s*[|>][+-]?\d*$/.test(cleanNoComment) || /^[|>][+-]?\d*$/.test(cleanNoComment.trim())) {
        inBlockScalar = true
        blockBaseIndent = spaceEquivalentLen
      }
    }
  }

  // 格式化（绝不调用 unflattenObject，完整保留如 app.kubernetes.io/name 的点号键！）
  function format() {
    if (!content.value.trim()) {
      toast({
        title: tr('内容为空', 'Content is empty'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    try {
      if (editorType.value === 'yaml') {
        const parsed = yaml.load(content.value)
        content.value = yaml.dump(parsed, {
          indent: 2,
          lineWidth: 120,
          noRefs: true,
          sortKeys: false
        })
      } else if (editorType.value === 'toml') {
        const parsed = TOML.parse(content.value)
        content.value = tomlConverter.stringify(parsed)
      } else if (editorType.value === 'properties') {
        const parsed = propertiesConverter.parse(content.value)
        content.value = propertiesConverter.stringify(parsed)
      }

      toast({
        title: tr('格式化成功', 'Formatted successfully'),
        variant: 'success',
        duration: 2000
      })
      errors.value = []
      indentationIssues.value = []
      isValid.value = true
    } catch (e: any) {
      validateSyntax(content.value)
      toast({
        title: tr('格式化失败', 'Format failed'),
        description: e.message,
        variant: 'destructive',
        duration: 3000
      })
    }
  }

  function validate() {
    const isValidSyntax = validateSyntax(content.value)

    if (editorType.value === 'yaml') {
      checkIndentation(content.value)
    } else {
      indentationIssues.value = []
    }

    if (isValidSyntax && indentationIssues.value.length === 0) {
      toast({
        title: tr('验证通过', 'Validation passed'),
        description: tr(
          `${editorType.value.toUpperCase()} 格式正确`,
          `Valid ${editorType.value.toUpperCase()} syntax`
        ),
        variant: 'success',
        duration: 2000
      })
    } else if (isValidSyntax && indentationIssues.value.length > 0) {
      toast({
        title: tr('语法正确，但有缩进提示', 'Valid syntax with indentation warnings'),
        description: tr(
          `发现 ${indentationIssues.value.length} 处缩进问题`,
          `Found ${indentationIssues.value.length} indentation warning(s)`
        ),
        variant: 'warning',
        duration: 3000
      })
    } else {
      toast({
        title: tr('验证失败', 'Validation failed'),
        description: errors.value[0]?.message || tr('格式错误', 'Invalid syntax'),
        variant: 'destructive',
        duration: 3000
      })
    }
  }

  function convertToJson(opts: { silent?: boolean } = {}) {
    if (!content.value.trim()) {
      if (!opts.silent) {
        toast({
          title: tr('内容为空', 'Content is empty'),
          variant: 'warning',
          duration: 2000
        })
      }
      return ''
    }

    try {
      const result = convertFormat(content.value, editorType.value, 'json')
      if (result.success) {
        if (!opts.silent) {
          toast({
            title: tr('转换成功', 'Converted successfully'),
            description: `${editorType.value.toUpperCase()} → JSON`,
            variant: 'success',
            duration: 2000
          })
        }
        return result.data
      } else {
        if (!opts.silent) {
          toast({
            title: tr('转换失败', 'Conversion failed'),
            description: result.error,
            variant: 'destructive',
            duration: 3000
          })
        }
        return ''
      }
    } catch (e: any) {
      if (!opts.silent) {
        toast({
          title: tr('转换失败', 'Conversion failed'),
          description: e.message,
          variant: 'destructive',
          duration: 3000
        })
      }
      return ''
    }
  }

  function importFromJson(jsonText: string) {
    if (!jsonText.trim()) {
      toast({
        title: tr('JSON 内容为空', 'JSON input is empty'),
        variant: 'warning',
        duration: 2000
      })
      return false
    }

    try {
      const result = convertFormat(jsonText, 'json', editorType.value)
      if (result.success) {
        content.value = result.data
        validateSyntax(content.value)
        if (editorType.value === 'yaml') {
          checkIndentation(content.value)
        }
        toast({
          title: tr('导入成功', 'Imported successfully'),
          description: `JSON → ${editorType.value.toUpperCase()}`,
          variant: 'success',
          duration: 2000
        })
        return true
      } else {
        toast({
          title: tr('导入失败', 'Import failed'),
          description: result.error,
          variant: 'destructive',
          duration: 3000
        })
        return false
      }
    } catch (e: any) {
      toast({
        title: tr('导入失败', 'Import failed'),
        description: e.message,
        variant: 'destructive',
        duration: 3000
      })
      return false
    }
  }

  // 切换编辑器类型（即使当前存在语法错误也允许切换模式，不锁死用户）
  function switchEditorType(type: EditorType) {
    if (type === editorType.value) return

    if (content.value.trim()) {
      const result = convertFormat(content.value, editorType.value, type)
      if (result.success) {
        editorType.value = type
        content.value = result.data
        errors.value = []
        indentationIssues.value = []
        isValid.value = true
        toast({
          title: tr('格式已自动转换', 'Format converted'),
          variant: 'success',
          duration: 1500
        })
      } else {
        editorType.value = type
        validateSyntax(content.value)
        if (type === 'yaml') {
          checkIndentation(content.value)
        } else {
          indentationIssues.value = []
        }
        toast({
          title: tr(
            `已切换至 ${type.toUpperCase()} 模式`,
            `Switched to ${type.toUpperCase()} mode`
          ),
          description: tr(
            '原内容包含语法错误或无法自动转换，已保留原文本',
            'Kept raw text because current content could not be auto-converted'
          ),
          variant: 'warning',
          duration: 2500
        })
      }
    } else {
      editorType.value = type
      errors.value = []
      indentationIssues.value = []
      isValid.value = true
    }
  }

  // 修复缩进（保留点号键，不调用 unflattenObject）
  function fixIndentation() {
    if (editorType.value !== 'yaml' || !content.value.trim()) {
      return
    }

    try {
      const parsed = yaml.load(content.value)
      content.value = yaml.dump(parsed, {
        indent: 2,
        lineWidth: 120,
        noRefs: true,
        sortKeys: false
      })

      indentationIssues.value = []
      errors.value = []
      isValid.value = true
      toast({
        title: tr('缩进已修复', 'Indentation fixed'),
        variant: 'success',
        duration: 2000
      })
    } catch {
      toast({
        title: tr('修复失败', 'Failed to fix indentation'),
        description: tr('请先修复语法错误', 'Please fix syntax errors first'),
        variant: 'destructive',
        duration: 3000
      })
    }
  }

  function loadExample() {
    const examples: Record<EditorType, string> = {
      yaml: `# Kubernetes Pod example
apiVersion: v1
kind: Pod
metadata:
  name: nginx-pod
  labels:
    app.kubernetes.io/name: nginx
    environment: production
spec:
  containers:
    - name: nginx
      image: nginx:1.25
      ports:
        - containerPort: 80
          protocol: TCP
      resources:
        requests:
          memory: "64Mi"
          cpu: "250m"
        limits:
          memory: "128Mi"
          cpu: "500m"`,
      toml: `# Rust Cargo.toml example
[package]
name = "my-project"
version = "0.1.0"
edition = "2021"
authors = ["Your Name <you@example.com>"]
description = "A demo project"

[dependencies]
serde = { version = "1.0", features = ["derive"] }
tokio = { version = "1.0", features = ["full"] }
axum = "0.7"

[[bin]]
name = "server"
path = "src/main.rs"

[profile.release]
opt-level = 3
lto = true`,
      properties: `# Spring Boot application.properties
server.port=8080
server.address=0.0.0.0
server.servlet.context-path=/api

spring.datasource.url=jdbc:mysql://localhost:3306/mydb
spring.datasource.username=root
spring.datasource.password=password123

logging.level.root=INFO
logging.level.com.example=DEBUG

app.name=My Application
app.version=1.0.0`
    }

    content.value = examples[editorType.value]
    validateSyntax(content.value)
    if (editorType.value === 'yaml') {
      checkIndentation(content.value)
    } else {
      indentationIssues.value = []
    }
  }

  async function copy() {
    if (!content.value.trim()) {
      toast({
        title: tr('内容为空', 'Content is empty'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    try {
      const res: unknown = await copyToClipboard(content.value)
      if (res === false) throw new Error('Copy failed')
      toast({
        title: t('common.copied'),
        variant: 'success',
        duration: 2000
      })
    } catch {
      toast({
        title: tr('复制失败', 'Failed to copy'),
        variant: 'destructive',
        duration: 2000
      })
    }
  }

  function clear() {
    if (validateTimer) {
      clearTimeout(validateTimer)
      validateTimer = null
    }
    content.value = ''
    errors.value = []
    indentationIssues.value = []
    isValid.value = true
    toast({
      title: tr('已清空', 'Cleared'),
      variant: 'default',
      duration: 1500
    })
  }

  function download() {
    if (!content.value.trim()) {
      toast({
        title: tr('内容为空', 'Content is empty'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    const blob = new Blob([content.value], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
    const extensionMap: Record<EditorType, string> = {
      yaml: 'yaml',
      toml: 'toml',
      properties: 'properties'
    }
    link.href = url
    link.download = `config_${timestamp}.${extensionMap[editorType.value]}`
    link.click()

    URL.revokeObjectURL(url)
    toast({
      title: tr('下载成功', 'Download started'),
      variant: 'success',
      duration: 2000
    })
  }

  function handleMount(editor: any) {
    editorRef.value = editor
  }

  const stats = computed(() => {
    const lines = content.value ? content.value.split('\n').length : 0
    const chars = content.value.length
    const words = content.value.trim() ? content.value.trim().split(/\s+/).length : 0

    return { lines, chars, words }
  })

  return {
    editorType,
    content,
    errors,
    indentationIssues,
    isValid,
    stats,
    editorRef,
    validateSyntax,
    checkIndentation,
    format,
    validate,
    convertToJson,
    importFromJson,
    switchEditorType,
    fixIndentation,
    loadExample,
    copy,
    clear,
    download,
    handleMount
  }
}
