import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import JSON5 from 'json5'

export interface DiffStats {
  added: number
  removed: number
  modified: number
}

function sortKeysDeep(value: any): any {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep)
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, any> = {}
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortKeysDeep(value[key])
    }
    return sorted
  }
  return value
}

export function useJsonDiff() {
  const { locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const leftJson = ref('')
  const rightJson = ref('')
  const leftError = ref('')
  const rightError = ref('')
  const diffStats = ref<DiffStats>({ added: 0, removed: 0, modified: 0 })
  const showDiffView = ref(false)
  const normalizeKeys = ref(false)
  const hasCompared = ref(false)

  function validateAndParse(jsonString: string): any {
    if (!jsonString.trim()) {
      throw new Error(tr('JSON 数据为空', 'JSON input is empty'))
    }
    try {
      return JSON5.parse(jsonString)
    } catch (e) {
      const msg = (e as Error).message
      throw new Error(`${tr('JSON 解析错误', 'JSON parse error')}: ${msg}`)
    }
  }

  const diffLeftText = computed(() => {
    if (!leftJson.value.trim()) return ''
    try {
      const parsed = JSON5.parse(leftJson.value)
      const normalized = normalizeKeys.value ? sortKeysDeep(parsed) : parsed
      return JSON.stringify(normalized, null, 2)
    } catch {
      return leftJson.value
    }
  })

  const diffRightText = computed(() => {
    if (!rightJson.value.trim()) return ''
    try {
      const parsed = JSON5.parse(rightJson.value)
      const normalized = normalizeKeys.value ? sortKeysDeep(parsed) : parsed
      return JSON.stringify(normalized, null, 2)
    } catch {
      return rightJson.value
    }
  })

  function formatJson(side: 'left' | 'right') {
    const jsonRef = side === 'left' ? leftJson : rightJson
    const errorRef = side === 'left' ? leftError : rightError

    errorRef.value = ''
    try {
      const parsed = validateAndParse(jsonRef.value)
      const output = normalizeKeys.value ? sortKeysDeep(parsed) : parsed
      jsonRef.value = JSON.stringify(output, null, 2)
      toast({
        title: tr('格式化成功', 'Formatted successfully'),
        variant: 'success',
        duration: 2000
      })
    } catch (e) {
      errorRef.value = (e as Error).message
    }
  }

  function validateBoth() {
    leftError.value = ''
    rightError.value = ''

    try {
      validateAndParse(leftJson.value)
    } catch (e) {
      leftError.value = (e as Error).message
    }

    try {
      validateAndParse(rightJson.value)
    } catch (e) {
      rightError.value = (e as Error).message
    }

    return !leftError.value && !rightError.value
  }

  function computeDiffStats(left: any, right: any): DiffStats {
    const stats: DiffStats = { added: 0, removed: 0, modified: 0 }

    if (
      left === null ||
      right === null ||
      typeof left !== 'object' ||
      typeof right !== 'object'
    ) {
      if (!Object.is(left, right)) {
        stats.modified++
      }
      return stats
    }

    if (Array.isArray(left) !== Array.isArray(right)) {
      stats.modified++
      return stats
    }

    if (Array.isArray(left) && Array.isArray(right)) {
      const maxLen = Math.max(left.length, right.length)
      for (let i = 0; i < maxLen; i++) {
        if (i >= left.length) {
          stats.added++
        } else if (i >= right.length) {
          stats.removed++
        } else {
          const childStats = computeDiffStats(left[i], right[i])
          stats.added += childStats.added
          stats.removed += childStats.removed
          stats.modified += childStats.modified
        }
      }
      return stats
    }

    const leftKeys = new Set(Object.keys(left))
    const rightKeys = new Set(Object.keys(right))
    const allKeys = new Set([...leftKeys, ...rightKeys])

    for (const key of allKeys) {
      if (!leftKeys.has(key)) {
        stats.added++
      } else if (!rightKeys.has(key)) {
        stats.removed++
      } else {
        const childStats = computeDiffStats(left[key], right[key])
        stats.added += childStats.added
        stats.removed += childStats.removed
        stats.modified += childStats.modified
      }
    }

    return stats
  }

  function calculateDiff(opts: { silent?: boolean } = {}) {
    if (!validateBoth()) {
      if (!opts.silent) {
        toast({
          title: tr('请确保两侧 JSON 均有效', 'Please ensure both JSON inputs are valid'),
          variant: 'destructive',
          duration: 2000
        })
      }
      return
    }

    try {
      const leftObj = validateAndParse(leftJson.value)
      const rightObj = validateAndParse(rightJson.value)

      const stats = computeDiffStats(leftObj, rightObj)
      diffStats.value = stats
      hasCompared.value = true
      showDiffView.value = true

      if (!opts.silent) {
        toast({
          title: tr(
            `对比完成：${stats.added} 新增，${stats.modified} 修改，${stats.removed} 删除`,
            `Diff complete: +${stats.added} added, ~${stats.modified} modified, -${stats.removed} removed`
          ),
          variant: 'success',
          duration: 2500
        })
      }
    } catch (e) {
      if (!opts.silent) {
        toast({ title: (e as Error).message, variant: 'destructive', duration: 2000 })
      }
    }
  }

  function toggleViewMode() {
    if (!showDiffView.value) {
      calculateDiff()
    } else {
      showDiffView.value = false
    }
  }

  function toggleNormalizeKeys() {
    normalizeKeys.value = !normalizeKeys.value
    if (leftJson.value.trim() && rightJson.value.trim() && validateBoth()) {
      calculateDiff({ silent: true })
    }
    toast({
      title: normalizeKeys.value
        ? tr('已开启键序规范化对比', 'Normalized key order enabled')
        : tr('已恢复原始键序对比', 'Original key order restored'),
      variant: 'default',
      duration: 1500
    })
  }

  function swapSides() {
    const temp = leftJson.value
    leftJson.value = rightJson.value
    rightJson.value = temp

    const tempErr = leftError.value
    leftError.value = rightError.value
    rightError.value = tempErr

    if (showDiffView.value && leftJson.value.trim() && rightJson.value.trim()) {
      calculateDiff({ silent: true })
    }

    toast({
      title: tr('已交换两侧内容', 'Swapped left and right JSON'),
      variant: 'success',
      duration: 1500
    })
  }

  function copyToRight() {
    rightJson.value = leftJson.value
    rightError.value = ''
    if (showDiffView.value && leftJson.value.trim()) {
      calculateDiff({ silent: true })
    }
    toast({
      title: tr('已复制到右侧', 'Copied left JSON to right'),
      variant: 'success',
      duration: 1500
    })
  }

  function copyToLeft() {
    leftJson.value = rightJson.value
    leftError.value = ''
    if (showDiffView.value && rightJson.value.trim()) {
      calculateDiff({ silent: true })
    }
    toast({
      title: tr('已复制到左侧', 'Copied right JSON to left'),
      variant: 'success',
      duration: 1500
    })
  }

  function loadExample() {
    leftJson.value = `{
  "name": "John Doe",
  "age": 30,
  "email": "john@example.com",
  "address": {
    "city": "New York",
    "country": "USA"
  },
  "hobbies": ["reading", "coding"],
  "isActive": true
}`

    rightJson.value = `{
  "age": 31,
  "name": "John Doe",
  "email": "john.doe@example.com",
  "address": {
    "country": "USA",
    "city": "Los Angeles",
    "zipCode": "90001"
  },
  "hobbies": ["reading", "gaming", "coding"],
  "isActive": true,
  "lastLogin": "2024-01-15"
}`

    leftError.value = ''
    rightError.value = ''

    calculateDiff()
  }

  function clear() {
    leftJson.value = ''
    rightJson.value = ''
    leftError.value = ''
    rightError.value = ''
    diffStats.value = { added: 0, removed: 0, modified: 0 }
    hasCompared.value = false
    showDiffView.value = false
  }

  return {
    leftJson,
    rightJson,
    diffLeftText,
    diffRightText,
    leftError,
    rightError,
    diffStats,
    hasCompared,
    showDiffView,
    normalizeKeys,
    formatJson,
    calculateDiff,
    toggleViewMode,
    toggleNormalizeKeys,
    swapSides,
    copyToRight,
    copyToLeft,
    loadExample,
    clear
  }
}
