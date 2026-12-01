import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Papa from 'papaparse'
import JSZip from 'jszip'
import { useToast } from '@/composables/useToast'
import { copyToClipboard as writeClipboard } from '@/lib/utils'
import type { CsvData, SplitOptions, ColumnSelection, SqlOptions } from './types'

export function useCsvAdvanced() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const csvContent = ref('')
  const csvData = ref<CsvData>({ headers: [], rows: [] })
  const isParsed = ref(false)
  const parseError = ref('')
  const lastParsedContent = ref('')
  const lastRawHeadersKey = ref('')

  // 操作面板共享状态（clear / 重新解析时同步清理或刷新）
  const splitResults = ref<string[]>([])
  const selectedColumns = ref<string[]>([])
  const extractResult = ref('')
  const sqlResult = ref('')

  const stats = computed(() => ({
    rows: csvData.value.rows.length,
    columns: csvData.value.headers.length,
    size: new TextEncoder().encode(csvContent.value).length
  }))

  // 解析 CSV
  function parseCsv(opts: { silent?: boolean } = {}): boolean {
    parseError.value = ''

    if (!csvContent.value.trim()) {
      parseError.value = tr('请输入 CSV 数据', 'Please enter CSV data')
      isParsed.value = false
      return false
    }

    try {
      const result = Papa.parse(csvContent.value, {
        header: true,
        skipEmptyLines: true,
        dynamicTyping: false,
        transformHeader: (header) => header.trim()
      })

      if (result.errors.length > 0) {
        parseError.value = `${tr('解析错误', 'Parse error')}: ${result.errors[0].message}`
        return false
      }

      const parsedHeaders = result.meta.fields || []
      const newHeadersKey = parsedHeaders.join('\0')
      const headersChanged = newHeadersKey !== lastRawHeadersKey.value

      csvData.value = {
        headers: [...parsedHeaders],
        rows: result.data as Record<string, any>[]
      }

      lastParsedContent.value = csvContent.value
      lastRawHeadersKey.value = newHeadersKey
      isParsed.value = true

      if (headersChanged) {
        selectedColumns.value = [...parsedHeaders]
        extractResult.value = ''
        splitResults.value = []
        sqlResult.value = ''
      } else {
        selectedColumns.value = selectedColumns.value.filter((col) => parsedHeaders.includes(col))
      }

      if (!opts.silent) {
        toast({
          title: tr('解析成功', 'Parsed successfully'),
          description: tr(
            `${csvData.value.rows.length} 行 × ${csvData.value.headers.length} 列`,
            `${csvData.value.rows.length} rows × ${csvData.value.headers.length} columns`
          ),
          variant: 'success',
          duration: 2000
        })
      }

      return true
    } catch (e: any) {
      parseError.value = `${tr('解析失败', 'Parse failed')}: ${e.message}`
      return false
    }
  }

  // 确保数据已同步解析，但不覆盖用户对当前 CSV 已拖拽重排的列顺序，也不重复弹解析提示
  function ensureParsed(): boolean {
    if (isParsed.value && csvContent.value === lastParsedContent.value) {
      return true
    }
    return parseCsv({ silent: true })
  }

  // CSV 分割
  function splitCsv(options: SplitOptions): string[] {
    const rawVal = Number(options.value)
    if (!Number.isFinite(rawVal) || rawVal < 1) {
      const msg =
        options.type === 'lines'
          ? tr('每个文件行数必须大于等于 1', 'Rows per file must be at least 1')
          : tr('每个文件大小必须大于等于 1 KB', 'Size per file must be at least 1 KB')
      parseError.value = msg
      toast({
        title: tr('参数无效', 'Invalid parameter'),
        description: msg,
        variant: 'destructive',
        duration: 2500
      })
      return []
    }

    if (!ensureParsed()) {
      return []
    }

    const files: string[] = []
    const { rows, headers } = csvData.value
    const encoder = new TextEncoder()
    const byteLen = (str: string) => encoder.encode(str).length

    if (rows.length === 0) {
      if (headers.length > 0) {
        files.push(Papa.unparse({ fields: headers, data: [] }, { header: true }))
      }
    } else if (options.type === 'lines') {
      const chunkSize = Math.max(1, Math.floor(rawVal))
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize)
        const csv = Papa.unparse(chunk, {
          header: true,
          columns: headers
        })
        files.push(csv)
      }
    } else {
      const maxSize = rawVal * 1024
      const headerOnly = Papa.unparse({ fields: headers, data: [] }, { header: true }) + '\n'
      const headerByteSize = byteLen(headerOnly)
      let currentChunk: Record<string, any>[] = []
      let currentSize = headerByteSize

      rows.forEach((row) => {
        const orderedValues = headers.map((h) => row[h] ?? '')
        const rowCsv = Papa.unparse([orderedValues], { header: false }) + '\n'
        const rowSize = byteLen(rowCsv)

        if (currentSize + rowSize > maxSize && currentChunk.length > 0) {
          const csv = Papa.unparse(currentChunk, {
            header: true,
            columns: headers
          })
          files.push(csv)
          currentChunk = []
          currentSize = headerByteSize
        }

        currentChunk.push(row)
        currentSize += rowSize
      })

      if (currentChunk.length > 0) {
        const csv = Papa.unparse(currentChunk, {
          header: true,
          columns: headers
        })
        files.push(csv)
      }
    }

    toast({
      title: tr('分割完成', 'Split complete'),
      description: tr(`生成了 ${files.length} 个文件`, `Generated ${files.length} file(s)`),
      variant: 'success',
      duration: 2000
    })

    return files
  }

  // 列提取与重排
  function extractColumns(selections: ColumnSelection[]): string {
    if (!ensureParsed()) {
      return ''
    }

    if (selections.length === 0) {
      toast({
        title: tr('请至少选择一列', 'Please select at least one column'),
        variant: 'warning',
        duration: 2000
      })
      return ''
    }

    const sorted = [...selections].sort((a, b) => a.order - b.order)
    const newHeaders = sorted.map((s) => s.newName || s.column)

    const extracted = csvData.value.rows.map((row) => {
      const newRow: Record<string, any> = {}
      sorted.forEach((sel, idx) => {
        newRow[newHeaders[idx]] = row[sel.column] ?? ''
      })
      return newRow
    })

    const result =
      extracted.length > 0
        ? Papa.unparse(extracted, {
            header: true,
            columns: newHeaders
          })
        : Papa.unparse({ fields: newHeaders, data: [] }, { header: true })

    toast({
      title: tr('列提取成功', 'Columns extracted'),
      description: tr(`提取了 ${newHeaders.length} 列`, `Extracted ${newHeaders.length} column(s)`),
      variant: 'success',
      duration: 2000
    })

    return result
  }

  function quoteSqlIdentifier(identifier: string): string {
    return identifier
      .split('.')
      .map((part) => `"${part.trim().replace(/"/g, '""')}"`)
      .join('.')
  }

  // CSV 转 SQL Insert
  function csvToSqlInsert(options: SqlOptions): string {
    const rawBatch = Number(options.batchSize)
    if (!Number.isFinite(rawBatch) || rawBatch < 1) {
      const msg = tr('批量插入大小必须大于等于 1', 'Batch size must be at least 1')
      parseError.value = msg
      toast({
        title: tr('参数无效', 'Invalid parameter'),
        description: msg,
        variant: 'destructive',
        duration: 2500
      })
      return ''
    }

    const safeTableName = (options.tableName || '').trim()
    if (!safeTableName) {
      const msg = tr('请输入有效的表名', 'Please enter a valid table name')
      parseError.value = msg
      toast({
        title: tr('表名不能为空', 'Table name is required'),
        description: msg,
        variant: 'destructive',
        duration: 2500
      })
      return ''
    }

    if (!ensureParsed()) {
      return ''
    }

    const batchSize = Math.max(1, Math.floor(rawBatch))
    const columns =
      options.includeColumns.length > 0 ? options.includeColumns : csvData.value.headers

    if (columns.length === 0) {
      return ''
    }

    const quotedTable = quoteSqlIdentifier(safeTableName)
    const quotedColumns = columns.map((col) => `"${String(col).replace(/"/g, '""')}"`).join(', ')

    const formatSqlValue = (value: unknown): string => {
      if (value === null || value === undefined || value === '') {
        return 'NULL'
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value)
      }
      return `'${String(value).replace(/'/g, "''")}'`
    }

    const sqlStatements: string[] = []

    for (let i = 0; i < csvData.value.rows.length; i += batchSize) {
      const batch = csvData.value.rows.slice(i, i + batchSize)

      if (batchSize === 1) {
        batch.forEach((row) => {
          const values = columns.map((col) => formatSqlValue(row[col])).join(', ')
          sqlStatements.push(`INSERT INTO ${quotedTable} (${quotedColumns}) VALUES (${values});`)
        })
      } else {
        const valuesList = batch
          .map((row) => {
            const values = columns.map((col) => formatSqlValue(row[col])).join(', ')
            return `(${values})`
          })
          .join(',\n  ')

        sqlStatements.push(
          `INSERT INTO ${quotedTable} (${quotedColumns})\nVALUES\n  ${valuesList};`
        )
      }
    }

    const result = sqlStatements.join('\n\n')

    toast({
      title: tr('SQL 生成成功', 'SQL generated'),
      description: tr(
        `生成了 ${sqlStatements.length} 条 SQL 语句`,
        `Generated ${sqlStatements.length} SQL statement(s)`
      ),
      variant: 'success',
      duration: 2000
    })

    return result
  }

  // 下载分割后的文件（打包为 ZIP）
  async function downloadSplitFiles(files: string[]) {
    try {
      const zip = new JSZip()

      files.forEach((content, index) => {
        zip.file(`part_${index + 1}.csv`, content)
      })

      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
      })

      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
      link.download = `csv_split_${timestamp}.zip`
      link.click()
      URL.revokeObjectURL(link.href)

      toast({
        title: tr('下载成功', 'Download started'),
        description: tr(
          `已将 ${files.length} 个文件打包为 ZIP`,
          `Packaged ${files.length} file(s) into ZIP`
        ),
        variant: 'success',
        duration: 2000
      })
    } catch (error) {
      toast({
        title: tr('下载失败', 'Download failed'),
        description: (error as Error).message,
        variant: 'destructive',
        duration: 3000
      })
    }
  }

  // 下载单个文件
  function downloadFile(content: string, filename: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    URL.revokeObjectURL(link.href)

    toast({
      title: tr('下载成功', 'Download started'),
      variant: 'success',
      duration: 2000
    })
  }

  // 复制到剪贴板
  async function copyToClipboard(text: string) {
    if (!text) return
    try {
      const res: unknown = await writeClipboard(text)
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

  // 加载示例
  function loadExample() {
    csvContent.value = `id,name,age,email,city,salary
1,张三,30,zhangsan@example.com,北京,8000
2,李四,25,lisi@example.com,上海,7500
3,王五,35,wangwu@example.com,深圳,9000
4,赵六,28,zhaoliu@example.com,广州,7800
5,钱七,32,qianqi@example.com,杭州,8500
6,孙八,29,sunba@example.com,成都,7200
7,周九,31,zhoujiu@example.com,武汉,7600
8,吴十,27,wushi@example.com,西安,7300
9,郑一,33,zhengyi@example.com,南京,8200
10,冯二,26,fenger@example.com,重庆,7400`

    parseCsv()
  }

  // 读取文件内容（优先严格 UTF-8 解码，失败则回退 GBK 兼容中文 Excel CSV）
  async function readFile(file: File): Promise<string> {
    const buffer = await file.arrayBuffer()
    try {
      const utf8Decoder = new TextDecoder('utf-8', { fatal: true })
      return utf8Decoder.decode(buffer).replace(/^\uFEFF/, '')
    } catch {
      const gbkDecoder = new TextDecoder('gbk')
      return gbkDecoder.decode(buffer)
    }
  }

  // 处理文件上传
  async function handleFileUpload(file: File) {
    const validTypes = ['.csv', 'text/csv', 'application/vnd.ms-excel', 'text/plain']
    const fileName = file.name.toLowerCase()
    const fileType = file.type

    if (!fileName.endsWith('.csv') && !validTypes.includes(fileType)) {
      toast({
        title: tr('文件类型错误', 'Invalid file type'),
        description: tr('请上传 CSV 文件', 'Please upload a CSV file'),
        variant: 'destructive',
        duration: 3000
      })
      return
    }

    const maxSize = 10 * 1024 * 1024
    if (file.size > maxSize) {
      toast({
        title: tr('文件过大', 'File too large'),
        description: tr('文件大小不能超过 10MB', 'File size cannot exceed 10MB'),
        variant: 'destructive',
        duration: 3000
      })
      return
    }

    try {
      const content = await readFile(file)
      csvContent.value = content

      toast({
        title: tr('文件加载成功', 'File loaded'),
        description: file.name,
        variant: 'success',
        duration: 2000
      })

      parseCsv({ silent: true })
    } catch (error) {
      toast({
        title: tr('文件读取失败', 'Failed to read file'),
        description: (error as Error).message,
        variant: 'destructive',
        duration: 3000
      })
    }
  }

  // 处理拖拽上传
  function handleDrop(event: DragEvent) {
    event.preventDefault()
    event.stopPropagation()

    const files = event.dataTransfer?.files
    if (files && files.length > 0) {
      handleFileUpload(files[0])
    }

    return false
  }

  // 处理文件选择
  function handleFileSelect(event: Event) {
    const input = event.target as HTMLInputElement
    const files = input.files
    if (files && files.length > 0) {
      handleFileUpload(files[0])
    }
    input.value = ''
  }

  // 清空所有输入与衍生结果
  function clear() {
    csvContent.value = ''
    csvData.value = { headers: [], rows: [] }
    isParsed.value = false
    parseError.value = ''
    lastParsedContent.value = ''
    lastRawHeadersKey.value = ''
    splitResults.value = []
    selectedColumns.value = []
    extractResult.value = ''
    sqlResult.value = ''

    toast({
      title: tr('已清空', 'Cleared'),
      variant: 'default',
      duration: 1500
    })
  }

  return {
    csvContent,
    csvData,
    isParsed,
    parseError,
    stats,
    splitResults,
    selectedColumns,
    extractResult,
    sqlResult,
    parseCsv,
    splitCsv,
    extractColumns,
    csvToSqlInsert,
    downloadSplitFiles,
    downloadFile,
    copyToClipboard,
    loadExample,
    clear,
    handleDrop,
    handleFileSelect
  }
}
