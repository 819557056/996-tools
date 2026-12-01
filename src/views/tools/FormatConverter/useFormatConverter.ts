import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import { convertFormat, formatInput } from './converters'
import type { FormatType, FormatOption, QuickConversion } from './types'

export function useFormatConverter() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const sourceFormat = ref<FormatType>('json')
  const targetFormat = ref<FormatType>('yaml')
  const sourceContent = ref('')
  const targetContent = ref('')
  const error = ref('')
  const autoConvertEnabled = ref(false)
  const isConverting = ref(false)

  let isSwapping = false
  let autoConvertTimer: ReturnType<typeof setTimeout> | null = null

  const formatOptions: FormatOption[] = [
    { value: 'json', label: 'JSON', description: 'JavaScript Object Notation' },
    { value: 'yaml', label: 'YAML', description: "YAML Ain't Markup Language" },
    { value: 'toml', label: 'TOML', description: "Tom's Obvious, Minimal Language" },
    { value: 'xml', label: 'XML', description: 'Extensible Markup Language' },
    { value: 'csv', label: 'CSV', description: 'Comma-Separated Values' },
    { value: 'ini', label: 'INI', description: 'Initialization File' },
    { value: 'properties', label: 'Properties', description: 'Java Properties File' }
  ]

  const quickConversions: QuickConversion[] = [
    { from: 'json', to: 'yaml', label: 'JSON → YAML' },
    { from: 'json', to: 'toml', label: 'JSON → TOML' },
    { from: 'json', to: 'xml', label: 'JSON → XML' },
    { from: 'yaml', to: 'json', label: 'YAML → JSON' },
    { from: 'yaml', to: 'toml', label: 'YAML → TOML' },
    { from: 'toml', to: 'json', label: 'TOML → JSON' },
    { from: 'toml', to: 'yaml', label: 'TOML → YAML' },
    { from: 'xml', to: 'json', label: 'XML → JSON' },
    { from: 'csv', to: 'json', label: 'CSV → JSON' },
    { from: 'json', to: 'csv', label: 'JSON → CSV' }
  ]

  const formatDescription = computed(() => {
    const descriptions: Record<FormatType, string> = {
      json: tr(
        'JSON 是最常用的数据交换格式，支持对象、数组、字符串、数字、布尔值和 null（支持 JSON5 注释与尾随逗号解析）',
        'JSON is a standard data interchange format supporting objects, arrays, strings, numbers, booleans, and null (JSON5 input supported).'
      ),
      yaml: tr(
        'YAML 是人类可读的数据序列化格式，常用于配置文件。注意：YAML 对缩进敏感',
        'YAML is a human-friendly configuration format. Note: YAML is indentation-sensitive.'
      ),
      toml: tr(
        'TOML 是极简配置文件格式，广泛用于 Rust、Python 等项目（自动忽略 null 字段并包装根数组）',
        'TOML is a minimal configuration format widely used in Rust and Python projects (nulls stripped, root arrays wrapped automatically).'
      ),
      xml: tr(
        'XML 是树形标记语言，多键根对象与数组会自动包裹在 <root> 下保证合法单根结构',
        'XML is a hierarchical markup format; multi-key objects and root arrays are wrapped in <root> automatically.'
      ),
      csv: tr(
        'CSV 是表格数据格式，嵌套对象会自动展开为点号列，数组将序列化为 JSON 字符串',
        'CSV is a tabular format; nested objects flatten into dotted columns and arrays serialize as JSON.'
      ),
      ini: tr(
        'INI 是包含节（[section]）与键值对的轻量配置文件格式',
        'INI is a lightweight configuration format with [sections] and key=value pairs.'
      ),
      properties: tr(
        'Properties 是 Java 常用配置格式，支持点号层级自动展开与还原',
        'Properties is a Java configuration format supporting automatic dot-hierarchy flattening and unflattening.'
      )
    }
    return descriptions[sourceFormat.value] || ''
  })

  function convert(opts: { silent?: boolean } = {}) {
    error.value = ''

    if (!sourceContent.value.trim()) {
      if (!opts.silent) {
        error.value = tr('请输入源数据', 'Please enter source data')
      }
      return
    }

    isConverting.value = true

    try {
      const result = convertFormat(
        sourceContent.value,
        sourceFormat.value,
        targetFormat.value
      )

      if (result.success) {
        targetContent.value = result.data
        if (!opts.silent) {
          toast({
            title: tr('转换成功', 'Converted successfully'),
            description: `${sourceFormat.value.toUpperCase()} → ${targetFormat.value.toUpperCase()}`,
            variant: 'success',
            duration: 2000
          })
        }
      } else {
        error.value = result.error || tr('转换失败', 'Conversion failed')
        targetContent.value = ''
      }
    } catch (e) {
      error.value = `${tr('转换失败', 'Conversion failed')}: ${(e as Error).message}`
      targetContent.value = ''
    } finally {
      isConverting.value = false
    }
  }

  function swapFormats() {
    isSwapping = true
    if (autoConvertTimer) {
      clearTimeout(autoConvertTimer)
      autoConvertTimer = null
    }

    const tempFormat = sourceFormat.value
    sourceFormat.value = targetFormat.value
    targetFormat.value = tempFormat

    const tempContent = sourceContent.value
    sourceContent.value = targetContent.value
    targetContent.value = tempContent
    error.value = ''

    nextTick(() => {
      isSwapping = false
    })

    toast({
      title: tr('格式与内容已交换', 'Formats & contents swapped'),
      variant: 'success',
      duration: 1500
    })
  }

  function toggleAutoConvert() {
    autoConvertEnabled.value = !autoConvertEnabled.value

    if (autoConvertEnabled.value && sourceContent.value.trim()) {
      convert({ silent: true })
    }

    toast({
      title: autoConvertEnabled.value
        ? tr('已启用自动转换', 'Auto-convert enabled')
        : tr('已禁用自动转换', 'Auto-convert disabled'),
      variant: autoConvertEnabled.value ? 'success' : 'default',
      duration: 1500
    })
  }

  function onSourceChange() {
    if (isSwapping || !autoConvertEnabled.value) return

    if (autoConvertTimer) {
      clearTimeout(autoConvertTimer)
    }

    autoConvertTimer = setTimeout(() => {
      if (!isSwapping && sourceContent.value.trim()) {
        convert({ silent: true })
      }
    }, 600)
  }

  watch([sourceFormat, targetFormat], () => {
    if (isSwapping) return
    if (autoConvertEnabled.value && sourceContent.value.trim()) {
      convert({ silent: true })
    }
  })

  onBeforeUnmount(() => {
    if (autoConvertTimer) {
      clearTimeout(autoConvertTimer)
      autoConvertTimer = null
    }
  })

  async function copyResult() {
    if (!targetContent.value) {
      toast({
        title: tr('没有可复制的内容', 'Nothing to copy'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    try {
      const res: unknown = await copyToClipboard(targetContent.value)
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

  function downloadResult() {
    if (!targetContent.value) {
      toast({
        title: tr('没有可下载的内容', 'Nothing to download'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    const blob = new Blob([targetContent.value], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
    link.href = url
    link.download = `converted_${timestamp}.${targetFormat.value}`
    link.click()

    URL.revokeObjectURL(url)

    toast({
      title: tr('下载成功', 'Download started'),
      variant: 'success',
      duration: 2000
    })
  }

  function formatSource() {
    if (!sourceContent.value.trim()) return

    error.value = ''
    const result = formatInput(sourceContent.value, sourceFormat.value)
    if (result.success) {
      sourceContent.value = result.data
      toast({
        title: tr('格式化成功', 'Formatted successfully'),
        variant: 'success',
        duration: 1500
      })
    } else {
      error.value = result.error || tr('格式化失败', 'Format failed')
    }
  }

  function formatTarget() {
    if (!targetContent.value.trim()) return

    error.value = ''
    const result = formatInput(targetContent.value, targetFormat.value)
    if (result.success) {
      targetContent.value = result.data
      toast({
        title: tr('格式化成功', 'Formatted successfully'),
        variant: 'success',
        duration: 1500
      })
    } else {
      error.value = result.error || tr('格式化失败', 'Format failed')
    }
  }

  function loadExample() {
    const examples: Record<FormatType, string> = {
      json: `{
  "name": "张三",
  "age": 30,
  "email": "zhangsan@example.com",
  "address": {
    "city": "北京",
    "country": "中国"
  },
  "hobbies": ["阅读", "编程", "旅行"],
  "isActive": true
}`,
      yaml: `name: 张三
age: 30
email: zhangsan@example.com
address:
  city: 北京
  country: 中国
hobbies:
  - 阅读
  - 编程
  - 旅行
isActive: true`,
      toml: `name = "张三"
age = 30
email = "zhangsan@example.com"
isActive = true
hobbies = ["阅读", "编程", "旅行"]

[address]
city = "北京"
country = "中国"`,
      xml: `<?xml version="1.0" encoding="UTF-8"?>
<root>
  <name>张三</name>
  <age>30</age>
  <email>zhangsan@example.com</email>
  <address>
    <city>北京</city>
    <country>中国</country>
  </address>
  <hobbies>
    <item>阅读</item>
    <item>编程</item>
    <item>旅行</item>
  </hobbies>
  <isActive>true</isActive>
</root>`,
      csv: `name,age,email,city,country
张三,30,zhangsan@example.com,北京,中国
李四,25,lisi@example.com,上海,中国
王五,35,wangwu@example.com,深圳,中国`,
      ini: `[user]
name = 张三
age = 30
email = zhangsan@example.com

[address]
city = 北京
country = 中国`,
      properties: `user.name=张三
user.age=30
user.email=zhangsan@example.com
address.city=北京
address.country=中国`
    }

    error.value = ''
    sourceContent.value = examples[sourceFormat.value] || examples.json

    if (autoConvertEnabled.value) {
      convert({ silent: true })
    }
  }

  function clear() {
    if (autoConvertTimer) {
      clearTimeout(autoConvertTimer)
      autoConvertTimer = null
    }
    sourceContent.value = ''
    targetContent.value = ''
    error.value = ''

    toast({
      title: tr('已清空', 'Cleared'),
      variant: 'default',
      duration: 1500
    })
  }

  function selectConversion(from: FormatType, to: FormatType) {
    sourceFormat.value = from
    targetFormat.value = to

    if (sourceContent.value.trim()) {
      convert({ silent: true })
    }
  }

  function canFormat(format: FormatType): boolean {
    return ['json', 'yaml', 'toml', 'xml', 'ini', 'properties'].includes(format)
  }

  function getEditorLanguage(format: FormatType): string {
    const languageMap: Record<FormatType, string> = {
      json: 'json',
      yaml: 'yaml',
      toml: 'ini',
      xml: 'xml',
      csv: 'plaintext',
      ini: 'ini',
      properties: 'ini'
    }
    return languageMap[format] || 'plaintext'
  }

  return {
    sourceFormat,
    targetFormat,
    sourceContent,
    targetContent,
    error,
    autoConvertEnabled,
    isConverting,
    formatOptions,
    formatDescription,
    quickConversions,
    convert,
    swapFormats,
    toggleAutoConvert,
    copyResult,
    downloadResult,
    formatSource,
    formatTarget,
    loadExample,
    clear,
    selectConversion,
    onSourceChange,
    canFormat,
    getEditorLanguage
  }
}
