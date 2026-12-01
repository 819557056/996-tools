import { ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useStorage } from '@vueuse/core'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import JSON5 from 'json5'
import jmespath from 'jmespath'
import { JSONPath } from 'jsonpath-plus'

export type QueryEngine = 'jmespath' | 'jsonpath'

const DEFAULT_SAMPLES: Record<QueryEngine, string> = {
  jsonpath: '$.store.book[?(@.price < 10)].title',
  jmespath: 'store.book[?price < `10`].title'
}

const EQUIVALENT_QUERIES: Array<{ jsonpath: string; jmespath: string }> = [
  { jsonpath: DEFAULT_SAMPLES.jsonpath, jmespath: DEFAULT_SAMPLES.jmespath },
  { jsonpath: '$.store.book[*].title', jmespath: 'store.book[*].title' },
  { jsonpath: '$.store.book[?(@.price < 10)]', jmespath: 'store.book[?price < `10`]' },
  { jsonpath: '$.store.book[0].author', jmespath: 'store.book[0].author' }
]

export function useJsonQuery() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const inputJson = ref('')
  const queryExpression = ref('')
  const resultJson = ref('')
  const error = ref('')
  const queryEngine = ref<QueryEngine>('jsonpath')
  const editorRef = shallowRef<any>(null)

  // 持久化查询历史
  const queryHistory = useStorage<Array<{ expression: string; engine: QueryEngine }>>(
    '996-tools:json-query-history',
    []
  )
  const maxHistorySize = 20

  // 切换查询引擎时，若当前表达式是另一引擎的默认示例表达式则同步切换
  watch(queryEngine, (newEngine, oldEngine) => {
    const trimmed = queryExpression.value.trim()
    if (!trimmed) return

    const matched = EQUIVALENT_QUERIES.find((pair) => pair[oldEngine] === trimmed)
    if (matched) {
      queryExpression.value = matched[newEngine]
      if (inputJson.value.trim()) {
        executeQuery({ silent: true })
      }
    }
  })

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
      const msg = (e as Error).message
      throw new Error(`${tr('JSON 解析错误', 'JSON parse error')}: ${msg}`)
    }
  }

  function executeQuery(opts: { silent?: boolean } = {}) {
    error.value = ''

    if (!queryExpression.value.trim()) {
      error.value = tr('请输入查询表达式', 'Please enter a query expression')
      return
    }

    try {
      const parsed = validateAndParse()
      let result: any

      if (queryEngine.value === 'jmespath') {
        result = jmespath.search(parsed, queryExpression.value)
      } else {
        result = JSONPath({ path: queryExpression.value, json: parsed })
      }

      // 防止 result === undefined 时 JSON.stringify 返回 undefined 导致 Monaco 残留旧内容
      resultJson.value = result === undefined ? 'null' : JSON.stringify(result, null, 2)

      addToHistory(queryExpression.value, queryEngine.value)

      if (!opts.silent) {
        toast({
          title: tr('查询成功', 'Query executed'),
          variant: 'success',
          duration: 2000
        })
      }
    } catch (e) {
      error.value = (e as Error).message
      resultJson.value = ''
    }
  }

  function addToHistory(expression: string, engine: QueryEngine) {
    queryHistory.value = queryHistory.value.filter(
      (h) => !(h.expression === expression && h.engine === engine)
    )

    queryHistory.value.unshift({ expression, engine })

    if (queryHistory.value.length > maxHistorySize) {
      queryHistory.value = queryHistory.value.slice(0, maxHistorySize)
    }
  }

  function loadFromHistory(item: { expression: string; engine: QueryEngine }) {
    queryEngine.value = item.engine
    queryExpression.value = item.expression
    if (inputJson.value.trim()) {
      executeQuery()
    }
  }

  function clearHistory() {
    queryHistory.value = []
    toast({
      title: tr('历史记录已清空', 'Query history cleared'),
      variant: 'success',
      duration: 2000
    })
  }

  async function copyResult() {
    if (!resultJson.value) {
      toast({
        title: tr('没有可复制的内容', 'Nothing to copy'),
        variant: 'warning',
        duration: 2000
      })
      return
    }
    try {
      const res: unknown = await copyToClipboard(resultJson.value)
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
  "store": {
    "book": [
      {
        "category": "reference",
        "author": "Nigel Rees",
        "title": "Sayings of the Century",
        "price": 8.95
      },
      {
        "category": "fiction",
        "author": "Evelyn Waugh",
        "title": "Sword of Honour",
        "price": 12.99
      },
      {
        "category": "fiction",
        "author": "Herman Melville",
        "title": "Moby Dick",
        "isbn": "0-553-21311-3",
        "price": 8.99
      }
    ],
    "bicycle": {
      "color": "red",
      "price": 19.95
    }
  },
  "expensive": 10
}`

    queryExpression.value = DEFAULT_SAMPLES[queryEngine.value]
    executeQuery()
  }

  function clear() {
    inputJson.value = ''
    queryExpression.value = ''
    resultJson.value = ''
    error.value = ''
  }

  function getExamples() {
    if (queryEngine.value === 'jsonpath') {
      return [
        { label: tr('所有书籍标题', 'All book titles'), query: '$.store.book[*].title' },
        { label: tr('价格 < 10 的书', 'Books < 10'), query: '$.store.book[?(@.price < 10)]' },
        { label: tr('第一本书作者', 'First author'), query: '$.store.book[0].author' },
        { label: tr('所有价格', 'All prices'), query: '$..price' },
        { label: tr('最后一本书', 'Last book'), query: '$.store.book[-1:]' }
      ]
    }
    return [
      { label: tr('所有书籍标题', 'All book titles'), query: 'store.book[*].title' },
      { label: tr('价格 < 10 的书', 'Books < 10'), query: 'store.book[?price < `10`]' },
      { label: tr('第一本书作者', 'First author'), query: 'store.book[0].author' },
      { label: tr('书籍数量', 'Book count'), query: 'length(store.book)' },
      { label: tr('按价格排序', 'Sort by price'), query: 'sort_by(store.book, &price)' }
    ]
  }

  function loadExampleQuery(query: string) {
    queryExpression.value = query
    if (inputJson.value.trim()) {
      executeQuery()
    }
  }

  return {
    inputJson,
    queryExpression,
    resultJson,
    error,
    queryEngine,
    queryHistory,
    handleMount,
    executeQuery,
    loadFromHistory,
    clearHistory,
    copyResult,
    loadExample,
    clear,
    getExamples,
    loadExampleQuery
  }
}
