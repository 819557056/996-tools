<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleHelp,
  ClipboardPaste,
  Copy,
  CornerUpLeft,
  Download,
  FileCode2,
  FileText,
  Focus,
  FolderOpen,
  Hexagon,
  Info,
  Layers3,
  ListTree,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Play,
  Search,
  Sparkles,
  TextCursorInput,
  Upload,
  X,
} from 'lucide-vue-next'
import { useAsn1Decoder } from '@/composables/useAsn1Decoder'
import { useAsn1Export } from '@/composables/useAsn1Export'
import { downloadBlob } from '@/utils/download'
import { INDUSTRY_OPTIONS, type IndustryType } from '@/utils/certificateOids'
import {
  ASN1_MAX_BYTES,
  definitionOptions,
  type Asn1Bookmark,
  type Asn1Encoding,
  type Asn1Node,
  type Asn1Part,
  type Asn1Result,
  type InputFormat,
} from '@/utils/asn1/types'
import { samples } from './samples'
import NodeContextMenu from './NodeContextMenu.vue'
import NodeTooltip from './NodeTooltip.vue'

interface DrillSnapshot {
  result: Asn1Result
  name: string
  selectedId: string
  expanded: string[]
  objectFilter: number | 'all'
}

const { t } = useI18n()
const decoder = useAsn1Decoder()
const exporter = useAsn1Export()
const { result, loading, error } = decoder

const text = ref('')
const mode = ref<'text' | 'file'>('text')
const format = ref<InputFormat>('auto')
const definition = ref('auto')
const industry = ref<IndustryType>('standard')
const annotations = ref(true)
const showOffsets = ref(true)
const showHoverTips = ref(true)
const compactTree = ref(false)

const sourceName = ref('')
const exampleId = ref('')
const dirty = ref(false)
const resultName = ref('')
const fileBytes = ref<Uint8Array>()
const fileInput = ref<HTMLInputElement>()
const textareaEl = ref<HTMLTextAreaElement>()
const gutterEl = ref<HTMLElement>()
const reading = ref(false)
const dragging = ref(false)

const inputOpen = ref(true)
const helpOpen = ref(false)
const focusMode = ref(false)
const detailsOpen = ref(true)

const selectedId = ref('')
const hoveredId = ref('')
const hoveredByteOffset = ref<number | null>(null)
const expanded = ref(new Set<string>())
const objectFilter = ref<number | 'all'>('all')

const query = ref('')
const filterTree = ref(true)
const matchCursor = ref(0)

const onlySelected = ref(false)
const hexPage = ref(0)
const notice = ref('')
const copyFeedback = ref('')
const fullValueMap = ref<Record<string, string>>({})
const loadingFullValue = ref(false)
const drillStack = ref<DrillSnapshot[]>([])

const treeEl = ref<HTMLElement>()
const mobilePanel = ref<'tree' | 'bytes'>('tree')
const inspectorEl = ref<HTMLElement>()
const gridEl = ref<HTMLElement>()
const hexEl = ref<HTMLElement>()

const hexColumns = ref(16)
const split = ref<number>()
const gridWidth = ref(1200)
const splitPercent = computed(() => split.value ?? 56)
const HEX_PAGE_SIZE = 4096

const nodeMenu = ref<{ node: Asn1Node; x: number; y: number }>()
const nodeTooltip = ref<{ node: Asn1Node; x: number; y: number }>()

let menuTrigger: HTMLElement | undefined
let resizeObserver: ResizeObserver | undefined
let gridObserver: ResizeObserver | undefined
let dragBounds: DOMRect | undefined
let tooltipTimer: ReturnType<typeof setTimeout> | undefined
let readVersion = 0
let parseVersion = 0
let feedbackTimer: ReturnType<typeof setTimeout> | undefined

const editorLineNumbers = computed(() => {
  const count = Math.max(4, Math.min(20000, text.value.split('\n').length))
  return Array.from({ length: count }, (_, idx) => idx + 1).join('\n')
})

function syncGutterScroll() {
  if (gutterEl.value && textareaEl.value) {
    gutterEl.value.scrollTop = textareaEl.value.scrollTop
  }
}

const nodeMap = computed(() => new Map((result.value?.nodes || []).map(node => [node.id, node])))
const selected = computed(() => nodeMap.value.get(selectedId.value))
const highlighted = computed(() => nodeMap.value.get(hoveredId.value) || selected.value)

const byteOwnerNode = computed(() => {
  if (hoveredByteOffset.value === null || !result.value) return undefined
  const off = hoveredByteOffset.value
  const candidates = result.value.nodes.filter(n => n.offset <= off && n.end > off)
  return candidates[candidates.length - 1]
})

const ancestorIds = computed(() => {
  const ids = new Set<string>()
  let parent = highlighted.value?.parent
  while (parent) {
    ids.add(parent)
    parent = nodeMap.value.get(parent)?.parent
  }
  return ids
})

const selectedSubtreeIds = computed(() => {
  const ids = new Set<string>()
  let cur: Asn1Node | undefined = selected.value
  while (cur) {
    ids.add(cur.id)
    cur = cur.parent ? nodeMap.value.get(cur.parent) : undefined
  }
  return ids
})

const byteTypes = computed(() => {
  const types = new Uint8Array(result.value?.bytes.length || 0)
  for (const node of result.value?.nodes || []) {
    types.fill(1, node.offset, node.lengthOffset)
    types.fill(2, node.lengthOffset, node.contentOffset)
  }
  return types
})

const fieldLabels: Record<string, string> = {
  tbsCertificate: '证书主体',
  certificationRequestInfo: '请求主体',
  tbsCertList: '吊销列表主体',
  version: '版本',
  serialNumber: '序列号',
  signature: '签名',
  signatureAlgorithm: '签名算法',
  algorithm: '算法',
  parameters: '参数',
  issuer: '签发者',
  subject: '使用者',
  validity: '有效期',
  notBefore: '生效时间',
  notAfter: '到期时间',
  thisUpdate: '本次更新',
  nextUpdate: '下次更新',
  subjectPublicKeyInfo: '公钥信息',
  subjectPKInfo: '公钥信息',
  subjectPublicKey: '公钥',
  extensions: '扩展项',
  crlExtensions: 'CRL 扩展',
  extnID: '扩展 OID',
  extnValue: '扩展值',
  critical: '关键标记',
  privateKey: '私钥数据',
  privateKeyAlgorithm: '密钥算法',
  attributes: '属性集合',
  contentType: '内容类型',
  encapContentInfo: '封装内容',
  certificates: '证书集合',
  signerInfos: '签名者信息',
  revokedCertificates: '已吊销证书',
  modulus: 'RSA 模数',
  publicExponent: '公钥指数',
}

const typeLabels: Record<string, string> = {
  SEQUENCE: '有序构造序列',
  SET: '集合构造类型',
  INTEGER: '整数值',
  'OBJECT IDENTIFIER': '对象标识符 (OID)',
  'BIT STRING': '比特串',
  'OCTET STRING': '八位字节串',
  UTF8String: 'UTF-8 文本',
  PrintableString: '可打印文本',
  IA5String: 'ASCII 文本',
  BMPString: 'Unicode 文本',
  UTCTime: 'UTC 时间',
  GeneralizedTime: '通用时间',
  BOOLEAN: '布尔值',
  ENUMERATED: '枚举值',
  NULL: '空值',
}

const tagClassNames = ['Universal 通用', 'Application 应用', 'Context 上下文', 'Private 私有']

function title(node: Asn1Node) {
  return annotations.value && node.field ? node.field : node.type
}

function shortType(node: Asn1Node) {
  if (node.type === 'OBJECT IDENTIFIER') return 'OID'
  if (node.type === 'OCTET STRING') return 'OCTET'
  if (node.type === 'BIT STRING') return 'BITS'
  if (node.type === 'PrintableString') return 'Printable'
  if (node.type === 'GeneralizedTime') return 'GenTime'
  return node.type
}

function hex(offset: number, width = 4) {
  return offset.toString(16).toUpperCase().padStart(width, '0')
}

function nodeCategory(node: Asn1Node): 'seq' | 'ctx' | 'oid' | 'str' | 'time' | 'num' | 'bin' {
  if (node.oid || node.type === 'OBJECT IDENTIFIER') return 'oid'
  if (node.tagClass === 2 || node.type.startsWith('[')) return 'ctx'
  if (node.type === 'SEQUENCE' || node.type === 'SET') return 'seq'
  if (node.type === 'UTCTime' || node.type === 'GeneralizedTime') return 'time'
  if (node.type.endsWith('String')) return 'str'
  if (['INTEGER', 'BOOLEAN', 'ENUMERATED', 'NULL'].includes(node.type)) return 'num'
  return 'bin'
}

function preview(node: Asn1Node) {
  if (node.oid) return node.oid
  const value = node.value.replace(/\n/g, ' ').trim()
  if (!value && node.children.length) return `(${node.children.length} 项)`
  return value.length > 92 ? `${value.slice(0, 92)}…` : value
}

function fieldBadge(node: Asn1Node): string {
  if (!annotations.value || !node.field) return ''
  const head = node.field.split(' ')[0]
  if (node.depth <= 3 && fieldLabels[head]) return fieldLabels[head]
  return ''
}

function guides(node: Asn1Node) {
  const path = [node]
  let parent = node.parent
  while (parent) {
    const item = nodeMap.value.get(parent)!
    path.unshift(item)
    parent = item.parent
  }
  return path.slice(1).map((item, index) => ({
    tail: index === path.length - 2,
    continues: nodeMap.value.get(item.parent!)?.children.at(-1) !== item.id,
  }))
}

const scopedNodes = computed(() => {
  if (!result.value) return []
  if (objectFilter.value === 'all') return result.value.nodes
  return result.value.nodes.filter(node => node.rootIndex === objectFilter.value)
})

const activeBookmarks = computed<Asn1Bookmark[]>(() => {
  if (!result.value) return []
  if (objectFilter.value === 'all') {
    // Show bookmarks for the active root if multiple objects exist, or all if single root
    const targetRoot = selected.value?.rootIndex ?? 0
    return result.value.bookmarks.filter(bm => bm.rootIndex === targetRoot)
  }
  return result.value.bookmarks.filter(bm => bm.rootIndex === objectFilter.value)
})

const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) return []
  const cleanOffset = term.startsWith('@') ? term.slice(1) : term
  const hexOffsetQuery = cleanOffset.startsWith('0x') ? Number.parseInt(cleanOffset.slice(2), 16) : Number.NaN

  return scopedNodes.value.filter(node => {
    if (!Number.isNaN(hexOffsetQuery) && node.offset === hexOffsetQuery) return true
    if (term.startsWith('@') && String(node.offset) === cleanOffset) return true
    const head = node.field.split(' ')[0]
    const haystack = `${node.type} ${node.field} ${node.schema} ${fieldLabels[head] || ''} ${node.value} ${node.oid} ${node.oidName} ${node.oidDescription || ''} 0x${hex(node.offset).toLowerCase()}`.toLowerCase()
    return haystack.includes(term)
  })
})

const matchingIds = computed(() => new Set(matches.value.map(node => node.id)))

const visibleNodes = computed(() => {
  if (!result.value) return []
  const list = scopedNodes.value
  if (query.value.trim() && filterTree.value) {
    const show = new Set<string>()
    for (const node of matches.value) {
      let current: Asn1Node | undefined = node
      while (current) {
        show.add(current.id)
        current = current.parent ? nodeMap.value.get(current.parent) : undefined
      }
    }
    return list.filter(node => show.has(node.id)).slice(0, 800)
  }
  const visible = new Set<string>()
  return list
    .filter(node => {
      const show = !node.parent || (visible.has(node.parent) && expanded.value.has(node.parent))
      if (show) visible.add(node.id)
      return show
    })
    .slice(0, 800)
})

const tabStopId = computed(() =>
  visibleNodes.value.some(node => node.id === selectedId.value) ? selectedId.value : visibleNodes.value[0]?.id,
)

const breadcrumb = computed(() => {
  const path: Asn1Node[] = []
  let current = selected.value
  while (current) {
    path.unshift(current)
    current = current.parent ? nodeMap.value.get(current.parent) : undefined
  }
  return path
})

const canDrillSelected = computed(() => {
  const node = selected.value
  if (!node || !result.value) return false
  if (node.parent === null && result.value.roots.length === 1) return false
  return node.contentLength >= 2
})

function canDrillNode(node: Asn1Node): boolean {
  if (!result.value) return false
  if (node.parent === null && result.value.roots.length === 1) return false
  return node.contentLength >= 2
}

const parsedSelectedTime = computed(() => {
  const node = selected.value
  if (!node || (node.type !== 'UTCTime' && node.type !== 'GeneralizedTime')) return null
  const raw = node.value.trim()
  const isoCandidate = raw.replace(/\s+UTC$/i, 'Z').replace(' ', 'T')
  const ts = Date.parse(isoCandidate)
  if (!Number.isFinite(ts)) return null
  const date = new Date(ts)
  const localText = date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const diffDays = Math.round((ts - Date.now()) / 86_400_000)
  const relText =
    diffDays === 0 ? '今天' : diffDays > 0 ? `${diffDays} 天后` : `${Math.abs(diffDays)} 天前`
  return { localText, relText, isPast: ts < Date.now() }
})

const selectedDisplayValue = computed(() => {
  const node = selected.value
  if (!node) return ''
  if (fullValueMap.value[node.id] !== undefined) return fullValueMap.value[node.id]
  return node.oid || node.value || (node.type === 'NULL' ? 'NULL' : '—')
})

const canLoadFullValue = computed(() => {
  const node = selected.value
  if (!node || fullValueMap.value[node.id] !== undefined) return false
  if (['SEQUENCE', 'SET', 'NULL'].includes(node.type)) return false
  return node.value.includes('…') || node.value.length >= 170 || node.contentLength > 120
})

const hexRange = computed(() => {
  if (onlySelected.value && selected.value) {
    return { start: selected.value.offset, end: selected.value.end }
  }
  if (objectFilter.value !== 'all' && result.value?.objects[objectFilter.value]) {
    const obj = result.value.objects[objectFilter.value]
    return { start: obj.offset, end: obj.end }
  }
  return { start: 0, end: result.value?.bytes.length || 0 }
})

const pageCount = computed(() =>
  Math.max(1, Math.ceil((hexRange.value.end - hexRange.value.start) / HEX_PAGE_SIZE)),
)

const hexColumnHeaders = computed(() =>
  Array.from({ length: hexColumns.value }, (_, idx) => hex(idx, 2)),
)

const hexRows = computed(() => {
  if (!result.value) return []
  const rows: {
    offset: number
    bytes: { value: number; offset: number; char: string }[]
  }[] = []
  const start = hexRange.value.start + Math.min(hexPage.value, pageCount.value - 1) * HEX_PAGE_SIZE
  const end = Math.min(start + HEX_PAGE_SIZE, hexRange.value.end)
  for (let pos = start; pos < end; pos += hexColumns.value) {
    const values = Array.from(result.value.bytes.slice(pos, Math.min(pos + hexColumns.value, end)))
    rows.push({
      offset: pos,
      bytes: values.map((value, index) => ({
        value,
        offset: pos + index,
        char: value >= 32 && value <= 126 ? String.fromCharCode(value) : '·',
      })),
    })
  }
  return rows
})

function bytePart(offset: number) {
  const node = highlighted.value
  if (!node || offset < node.offset || offset >= node.end) {
    return byteTypes.value[offset] === 1 ? 'base-tag' : byteTypes.value[offset] === 2 ? 'base-length' : ''
  }
  if (node.indefinite && offset >= node.end - 2) return 'eoc'
  return offset < node.lengthOffset ? 'tag' : offset < node.contentOffset ? 'length' : 'value'
}

function expandParents(node: Asn1Node) {
  let parent = node.parent
  while (parent) {
    expanded.value.add(parent)
    parent = nodeMap.value.get(parent)?.parent || null
  }
}

function expandToDepth(maxDepth: number) {
  if (!result.value) return
  expanded.value = new Set(
    scopedNodes.value.filter(node => node.children.length > 0 && node.depth < maxDepth).map(node => node.id),
  )
}

async function selectNode(node: Asn1Node, reveal = false) {
  hideTooltip()
  selectedId.value = node.id
  const baseOffset = hexRange.value.start
  hexPage.value = onlySelected.value ? 0 : Math.max(0, Math.floor((node.offset - baseOffset) / HEX_PAGE_SIZE))
  await nextTick()
  const byte = hexEl.value?.querySelector<HTMLElement>(`[data-byte="${node.offset}"]`)
  if (byte && hexEl.value) {
    const container = hexEl.value.getBoundingClientRect()
    const rect = byte.getBoundingClientRect()
    if (rect.top < container.top + 28 || rect.bottom > container.bottom - 8) {
      hexEl.value.scrollTop += rect.top - container.top - 40
    }
  }
  if (reveal) {
    expandParents(node)
    await nextTick()
    treeEl.value?.querySelector<HTMLElement>(`[data-node="${node.id}"]`)?.scrollIntoView({ block: 'nearest' })
  }
}

function jumpToBookmark(bm: Asn1Bookmark) {
  const node = nodeMap.value.get(bm.nodeId)
  if (!node) return
  if (node.children.length) expanded.value.add(node.id)
  void selectNode(node, true)
  if (mobilePanel.value === 'bytes') mobilePanel.value = 'tree'
}

function selectObjectScope(scope: number | 'all') {
  objectFilter.value = scope
  hexPage.value = 0
  if (scope !== 'all' && result.value?.objects[scope]) {
    const rootNode = nodeMap.value.get(result.value.objects[scope].rootId)
    if (rootNode) void selectNode(rootNode, true)
  }
}

async function stepMatch(delta: number) {
  if (!matches.value.length) return
  matchCursor.value = (matchCursor.value + delta + matches.value.length) % matches.value.length
  const target = matches.value[matchCursor.value]
  if (target) await selectNode(target, true)
}

function hideTooltip() {
  clearTimeout(tooltipTimer)
  nodeTooltip.value = undefined
  hoveredId.value = ''
}

function hoverNode(node: Asn1Node, event: MouseEvent) {
  clearTimeout(tooltipTimer)
  nodeTooltip.value = undefined
  if (nodeMenu.value) return
  hoveredId.value = node.id
  if (!showHoverTips.value) return
  tooltipTimer = setTimeout(() => {
    nodeTooltip.value = { node, x: event.clientX, y: event.clientY }
  }, 360)
}

function selectByte(offset: number) {
  const candidates = scopedNodes.value.filter(node => node.offset <= offset && node.end > offset)
  const node = candidates[candidates.length - 1]
  if (node) void selectNode(node, true)
}

function toggleNode(node: Asn1Node) {
  if (!node.children.length) return
  const next = new Set(expanded.value)
  if (next.has(node.id)) next.delete(node.id)
  else next.add(node.id)
  expanded.value = next
}

async function onRowClick(node: Asn1Node) {
  closeNodeMenu(false)
  await selectNode(node, false)
}

async function openNodeMenu(node: Asn1Node, event: MouseEvent | KeyboardEvent) {
  event.preventDefault()
  event.stopPropagation()
  hideTooltip()
  menuTrigger = event.currentTarget as HTMLElement
  const rect = menuTrigger.getBoundingClientRect()
  await selectNode(node)
  nodeMenu.value = undefined
  await nextTick()
  const pointer = event instanceof MouseEvent && (event.clientX || event.clientY)
  nodeMenu.value = {
    node,
    x: pointer ? event.clientX : rect.left + 24,
    y: pointer ? event.clientY + 5 : rect.bottom + 4,
  }
}

function closeNodeMenu(restore = false) {
  nodeMenu.value = undefined
  if (restore) menuTrigger?.focus({ preventScroll: true })
}

function startResize(event: PointerEvent) {
  closeNodeMenu()
  hideTooltip()
  dragBounds = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function moveResize(event: PointerEvent) {
  if (dragBounds) {
    split.value = Math.max(32, Math.min(76, ((event.clientX - dragBounds.left) / dragBounds.width) * 100))
  }
}

function endResize() {
  dragBounds = undefined
}

function partHex(part: 'tag' | 'length') {
  if (!selected.value || !result.value) return ''
  const node = selected.value
  return Array.from(
    result.value.bytes.slice(
      part === 'tag' ? node.offset : node.lengthOffset,
      part === 'tag' ? node.lengthOffset : node.contentOffset,
    ),
    byte => hex(byte, 2),
  ).join(' ')
}

function inferPemLabel(node: Asn1Node): string {
  const rootObj = result.value?.objects[node.rootIndex]
  if (node.parent === null && rootObj?.pemType) return rootObj.pemType
  const hint = `${node.schema} ${node.field} ${rootObj?.definition || ''}`
  if (/SubjectPublicKeyInfo|public key info/i.test(hint)) return 'PUBLIC KEY'
  if (/CertificationRequest|CSR/i.test(hint)) return 'CERTIFICATE REQUEST'
  if (/CertificateList|revocation list/i.test(hint)) return 'X509 CRL'
  if (/EncryptedPrivateKeyInfo/i.test(hint)) return 'ENCRYPTED PRIVATE KEY'
  if (/RSAPrivateKey/i.test(hint)) return 'RSA PRIVATE KEY'
  if (/PrivateKeyInfo|private key/i.test(hint)) return 'PRIVATE KEY'
  if (/ContentInfo|SignedData|CMS|PKCS#7/i.test(hint)) return 'PKCS7'
  if (/Certificate/i.test(hint)) return 'CERTIFICATE'
  return 'ASN1 DATA'
}

async function treeKey(event: KeyboardEvent, node: Asn1Node) {
  if (event.key === 'Enter' || event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    await openNodeMenu(node, event)
    return
  }
  const index = visibleNodes.value.findIndex(item => item.id === node.id)
  let next: Asn1Node | undefined
  switch (event.key) {
    case 'ArrowDown':
      next = visibleNodes.value[index + 1]
      break
    case 'ArrowUp':
      next = visibleNodes.value[index - 1]
      break
    case 'Home':
      next = visibleNodes.value[0]
      break
    case 'End':
      next = visibleNodes.value[visibleNodes.value.length - 1]
      break
    case 'ArrowRight':
      if (node.children.length && !expanded.value.has(node.id)) toggleNode(node)
      else if (node.children.length) next = nodeMap.value.get(node.children[0])
      break
    case 'ArrowLeft':
      if (expanded.value.has(node.id)) toggleNode(node)
      else next = node.parent ? nodeMap.value.get(node.parent) : undefined
      break
    case ' ':
      toggleNode(node)
      break
    default:
      return
  }
  event.preventDefault()
  if (next) {
    await selectNode(next)
    await nextTick()
    treeEl.value?.querySelector<HTMLElement>(`[data-node="${next.id}"]`)?.focus()
  }
}

async function parse(keepInputState = false) {
  const currentParse = ++parseVersion
  closeNodeMenu()
  hideTooltip()
  drillStack.value = []
  fullValueMap.value = {}
  objectFilter.value = 'all'
  const name = sourceName.value || (mode.value === 'text' ? '文本输入' : '本地文件')
  const input = text.value
  const bytes = fileBytes.value
  const inputMode = mode.value
  const inputFormat = format.value
  const data = await decoder.decode({
    text: mode.value === 'text' ? text.value : undefined,
    bytes: mode.value === 'file' ? fileBytes.value : undefined,
    format: format.value,
    definition: definition.value,
    industry: industry.value,
  })
  if (!data || currentParse !== parseVersion) return
  resultName.value = name
  dirty.value =
    text.value !== input || fileBytes.value !== bytes || mode.value !== inputMode || format.value !== inputFormat
  query.value = ''
  matchCursor.value = 0
  if (!keepInputState) inputOpen.value = dirty.value
  expanded.value = new Set(
    data.nodes.filter(node => data.nodes.length <= 500 || node.depth < 3).map(node => node.id),
  )
  const initial = data.nodes[0]
  if (initial) {
    expandParents(initial)
    void selectNode(initial)
  }
}

async function drillIntoNode(targetNode?: Asn1Node, preferredPart: 'node' | 'value' = 'value') {
  const node = targetNode || selected.value
  if (!node || !result.value) return
  const currentParse = ++parseVersion
  closeNodeMenu(false)
  hideTooltip()

  const prevSnapshot: DrillSnapshot = {
    result: result.value,
    name: resultName.value,
    selectedId: selectedId.value,
    expanded: [...expanded.value],
    objectFilter: objectFilter.value,
  }

  const rawBytes = result.value.bytes
  const valueEnd = node.end - (node.indefinite ? 2 : 0)
  const candidates: { bytes: Uint8Array; suffix: string }[] = []

  if (preferredPart === 'value' && !node.constructed && valueEnd > node.contentOffset) {
    if (node.type === 'BIT STRING' && node.unusedBits === 0 && valueEnd > node.contentOffset + 1) {
      candidates.push({
        bytes: rawBytes.slice(node.contentOffset + 1, valueEnd),
        suffix: `${node.field || node.type} (BIT STRING 内容)`,
      })
    }
    candidates.push({
      bytes: rawBytes.slice(node.contentOffset, valueEnd),
      suffix: `${node.field || node.type} (Value 字节)`,
    })
  }
  candidates.push({
    bytes: rawBytes.slice(node.offset, node.end),
    suffix: `${node.field || node.type} (@0x${hex(node.offset)})`,
  })

  for (const candidate of candidates) {
    if (!candidate.bytes.length) continue
    const subResult = await decoder.decode(
      {
        bytes: candidate.bytes,
        format: 'auto',
        definition: 'auto',
        industry: industry.value,
      },
      { commitResult: false },
    )
    if (currentParse !== parseVersion) return
    if (subResult && (subResult.nodes.length > 1 || candidate === candidates[candidates.length - 1])) {
      result.value = subResult
      drillStack.value = [...drillStack.value, prevSnapshot]
      error.value = ''
      notice.value = ''
      fullValueMap.value = {}
      objectFilter.value = 'all'
      query.value = ''
      resultName.value = candidate.suffix
      expanded.value = new Set(subResult.nodes.map(item => item.id))
      if (subResult.nodes[0]) void selectNode(subResult.nodes[0])
      showFeedback(`已提取并解析 ${candidate.suffix}`)
      return
    }
  }

  if (currentParse !== parseVersion) return
  error.value = ''
  notice.value = '该节点内部字节不是有效的独立 ASN.1 TLV 编码。'
}

function restoreDrill(index: number) {
  const snap = drillStack.value[index]
  if (!snap) return
  parseVersion++
  decoder.stop()
  drillStack.value = drillStack.value.slice(0, index)
  result.value = snap.result
  resultName.value = snap.name
  objectFilter.value = snap.objectFilter
  fullValueMap.value = {}
  error.value = ''
  query.value = ''
  expanded.value = new Set(snap.expanded)
  const restoredNode = snap.result.nodes.find(n => n.id === snap.selectedId) || snap.result.nodes[0]
  if (restoredNode) void selectNode(restoredNode, true)
}

async function loadFullSelectedValue() {
  const node = selected.value
  if (!node || !result.value || loadingFullValue.value) return
  loadingFullValue.value = true
  try {
    const full = await exporter.exportText({
      action: 'export',
      bytes: result.value.bytes,
      offset: node.offset,
      part: 'value',
      encoding: 'readable',
    })
    fullValueMap.value = { ...fullValueMap.value, [node.id]: full }
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '无法加载完整节点内容。'
  } finally {
    loadingFullValue.value = false
  }
}

async function pasteFromClipboard() {
  try {
    const clip = await navigator.clipboard.readText()
    if (!clip.trim()) {
      notice.value = '剪贴板中没有文本内容。'
      return
    }
    mode.value = 'text'
    text.value = clip
    format.value = 'auto'
    exampleId.value = ''
    sourceName.value = '剪贴板数据'
    inputOpen.value = true
    await parse()
  } catch {
    notice.value = '无法读取剪贴板，请使用 Ctrl+V 手动粘贴。'
  }
}

async function loadExample(id: string) {
  const sample = samples.find(item => item.id === id)
  if (!sample) return
  readVersion++
  reading.value = false
  mode.value = 'text'
  text.value = sample.text
  format.value = 'auto'
  definition.value = 'auto'
  sourceName.value = sample.name
  fileBytes.value = undefined
  exampleId.value = id
  await parse()
}

async function readFile(file?: File, autoParse = true) {
  if (!file) return
  const version = ++readVersion
  reading.value = false
  if (file.size > ASN1_MAX_BYTES) {
    error.value = '文件超过 2 MB，请选择较小的 ASN.1 文件。'
    return
  }
  reading.value = true
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (version !== readVersion) return
    mode.value = 'file'
    fileBytes.value = bytes
    sourceName.value = file.name
    exampleId.value = ''
    dirty.value = true
    error.value = ''
    if (autoParse) await parse()
    else inputOpen.value = true
  } catch {
    if (version === readVersion) error.value = '无法读取文件，请重新选择。'
  } finally {
    if (version === readVersion) reading.value = false
  }
}

function onWorkbenchDragLeave(event: DragEvent) {
  const container = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (!container || !related || !container.contains(related)) {
    dragging.value = false
  }
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void readFile(file, true)
}

function clear() {
  closeNodeMenu()
  hideTooltip()
  readVersion++
  parseVersion++
  decoder.clear()
  drillStack.value = []
  fullValueMap.value = {}
  text.value = ''
  fileBytes.value = undefined
  sourceName.value = ''
  exampleId.value = ''
  resultName.value = ''
  notice.value = ''
  selectedId.value = ''
  query.value = ''
  dirty.value = false
  reading.value = false
  inputOpen.value = true
  if (fileInput.value) fileInput.value.value = ''
}

function showFeedback(message: string) {
  copyFeedback.value = message
  notice.value = ''
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => {
    copyFeedback.value = ''
  }, 2500)
}

async function copyPart(part: Asn1Part, encoding: Asn1Encoding, explicitNode?: Asn1Node) {
  const node = explicitNode || nodeMenu.value?.node || selected.value
  if (!node || !result.value || exporter.busy.value) return
  const bytes = result.value.bytes
  closeNodeMenu(true)
  try {
    const output = await exporter.exportText({
      action: 'export',
      bytes,
      offset: node.offset,
      part,
      encoding,
      pemLabel: encoding === 'pem' ? inferPemLabel(node) : undefined,
    })
    await navigator.clipboard.writeText(output)
    const partLabel = { node: '完整节点', tag: 'Tag', length: 'Length', value: 'Value' }[part]
    const encLabel = {
      hex: 'Hex',
      'hex-compact': '连续 Hex',
      base64: 'Base64',
      base64url: 'Base64URL',
      pem: 'PEM',
      readable: '可读值',
      tree: '结构树',
    }[encoding]
    showFeedback(`已复制${partLabel} · ${encLabel}`)
  } catch (err) {
    notice.value = err instanceof Error ? `复制失败：${err.message}` : '复制失败，可尝试下载节点数据。'
  }
}

async function copyActiveRootPem() {
  if (!result.value) return
  const rootIndex = objectFilter.value === 'all' ? selected.value?.rootIndex ?? 0 : objectFilter.value
  const rootObj = result.value.objects[rootIndex]
  const rootNode = rootObj ? nodeMap.value.get(rootObj.rootId) : result.value.nodes[0]
  if (rootNode) await copyPart('node', 'pem', rootNode)
}

async function copyActiveRootTree() {
  if (!result.value) return
  const rootIndex = objectFilter.value === 'all' ? selected.value?.rootIndex ?? 0 : objectFilter.value
  const rootObj = result.value.objects[rootIndex]
  const rootNode = rootObj ? nodeMap.value.get(rootObj.rootId) : result.value.nodes[0]
  if (rootNode) await copyPart('node', 'tree', rootNode)
}

function downloadNode(all = false) {
  if (!result.value) return
  closeNodeMenu(true)
  if (all) {
    if (objectFilter.value !== 'all' && result.value.objects[objectFilter.value]) {
      const obj = result.value.objects[objectFilter.value]
      const slice = result.value.bytes.slice(obj.offset, obj.end)
      downloadBlob(
        new Blob([slice.buffer as ArrayBuffer], { type: 'application/octet-stream' }),
        `object-${obj.index + 1}.der`,
      )
      return
    }
    const base = (resultName.value || 'decoded-data').replace(/\.[^.]+$/, '')
    downloadBlob(
      new Blob([result.value.bytes.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' }),
      `${base}.der`,
    )
    return
  }
  if (!selected.value) return
  const bytes = result.value.bytes.slice(selected.value.offset, selected.value.end)
  downloadBlob(
    new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' }),
    `node-0x${hex(selected.value.offset)}.der`,
  )
}

function exitFocus(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (nodeMenu.value) closeNodeMenu(true)
    else focusMode.value = false
  }
}

watch([text, format, mode], () => {
  if (result.value) dirty.value = true
})

watch(query, () => {
  matchCursor.value = 0
  hideTooltip()
})

watch(focusMode, hideTooltip)

watch(onlySelected, () => {
  const base = hexRange.value.start
  hexPage.value = onlySelected.value ? 0 : Math.max(0, Math.floor(((selected.value?.offset || 0) - base) / HEX_PAGE_SIZE))
})

watch(inspectorEl, element => {
  resizeObserver?.disconnect()
  if (!element) return
  resizeObserver = new ResizeObserver(entries => {
    const width = entries[0].contentRect.width
    if (width > 0) hexColumns.value = width < 330 ? 8 : 16
  })
  resizeObserver.observe(element)
})

watch(gridEl, element => {
  gridObserver?.disconnect()
  if (!element) return
  gridObserver = new ResizeObserver(entries => {
    gridWidth.value = entries[0].contentRect.width
  })
  gridObserver.observe(element)
})

onMounted(() => {
  void loadExample('rsa')
  document.addEventListener('keydown', exitFocus)
  window.addEventListener('resize', hideTooltip)
  window.addEventListener('scroll', hideTooltip, true)
})

onBeforeUnmount(() => {
  readVersion++
  parseVersion++
  clearTimeout(feedbackTimer)
  hideTooltip()
  resizeObserver?.disconnect()
  gridObserver?.disconnect()
  document.removeEventListener('keydown', exitFocus)
  window.removeEventListener('resize', hideTooltip)
  window.removeEventListener('scroll', hideTooltip, true)
})
</script>

<template>
  <div
    class="asn-workbench"
    :class="{ 'asn-focus': focusMode, 'is-dragging': dragging }"
    :style="{
      '--asn-tree-size': `${splitPercent}%`,
      '--asn-hex-size': `${100 - splitPercent}%`,
    }"
    @dragover.prevent="dragging = true"
    @dragleave="onWorkbenchDragLeave"
    @drop.prevent="onDrop"
  >
    <!-- 顶部标题栏 -->
    <header class="asn-heading">
      <div class="asn-heading-copy">
        <div class="asn-title-line">
          <span class="asn-app-icon"><Braces /></span>
          <div>
            <h1>{{ t('tools.certificate-parser.title') }}</h1>
            <p>解析证书、CSR、CRL、CMS 签名与任意 DER / BER 数据，联动检视结构树与原始 TLV 字节。</p>
          </div>
        </div>
      </div>
      <div class="asn-header-actions">
        <span class="asn-local-badge"><LockKeyhole /> 纯本地离线解析</span>
        <button
          type="button"
          class="asn-button asn-ghost-btn"
          :aria-expanded="helpOpen"
          @click="helpOpen = !helpOpen"
        >
          <CircleHelp /> 使用指南
        </button>
        <button v-if="focusMode" type="button" class="asn-button" @click="focusMode = false">
          <Minimize2 /> 退出专注
        </button>
      </div>
    </header>

    <!-- 使用说明横幅 -->
    <div v-if="helpOpen" class="asn-help">
      <Info class="asn-help-icon" />
      <div class="asn-help-content">
        <strong>结构树 · 节点详情 · 十六进制双向联动</strong>
        <p>
          支持粘贴 <code>PEM</code>（自动兼容带说明文本或多证书链）、<code>Base64 / Base64URL</code>、<code>HEX</code>（支持空格、冒号 <code>30:82</code>、<code>0x</code> 前缀），或直接拖放二进制 <code>DER / BER / CRT / CER / CSR / CRL / P7B</code> 文件。
        </p>
        <div class="asn-help-tips">
          <span><b>单击节点</b> 定位字节并查看详情</span>
          <span><b>双击父节点</b> 展开 / 收起分支</span>
          <span><b>右键 / ⋯ / Enter</b> 复制分片、导出 PEM 或提取内嵌节点</span>
          <span><b>单击字节</b> 反向定位最深层节点</span>
        </div>
        <small>注：RFC 结构定义与国密 / 行业 OID 映射用于辅助阅读，结构解码不代表已完成密码学验签或信任链验证。</small>
      </div>
      <button class="asn-icon-button" aria-label="关闭使用说明" @click="helpOpen = false"><X /></button>
    </div>

    <!-- 数据输入区（支持收起后的快捷切换条） -->
    <section
      class="asn-input-panel"
      aria-label="ASN.1 数据输入"
      :class="{ dragging, 'input-collapsed': !inputOpen }"
    >
      <div class="asn-input-toolbar">
        <div class="asn-tabs" role="tablist" aria-label="输入方式">
          <button
            type="button"
            role="tab"
            :aria-selected="mode === 'text'"
            :class="{ active: mode === 'text' }"
            @click="mode = 'text'; inputOpen = true"
          >
            <TextCursorInput /> 文本输入
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="mode === 'file'"
            :class="{ active: mode === 'file' }"
            @click="mode = 'file'; inputOpen = true"
          >
            <FolderOpen /> 本地文件
          </button>
        </div>

        <!-- 收起状态下的快捷示例与操作 -->
        <div v-if="!inputOpen" class="asn-collapsed-quick">
          <div class="asn-collapsed-samples">
            <span class="asn-muted-label">示例:</span>
            <button
              v-for="sample in samples"
              :key="sample.id"
              type="button"
              class="asn-chip-btn"
              :class="{ active: exampleId === sample.id }"
              :disabled="loading"
              @click="loadExample(sample.id)"
            >
              {{ sample.label }}
            </button>
          </div>
        </div>

        <div class="asn-input-options">
          <button
            type="button"
            class="asn-mini-btn"
            title="从剪贴板粘贴并立即解析"
            :disabled="loading"
            @click="pasteFromClipboard"
          >
            <ClipboardPaste /> 粘贴解析
          </button>
          <template v-if="inputOpen">
            <label for="asn-input-format" class="asn-opt-label">输入编码</label>
            <select id="asn-input-format" v-model="format" class="asn-select">
              <option value="auto">自动识别</option>
              <option value="pem">PEM 封装</option>
              <option value="base64">Base64 / URL</option>
              <option value="hex">HEX 十六进制</option>
            </select>
          </template>
          <button
            type="button"
            class="asn-mini-btn"
            :aria-label="inputOpen ? '收起输入区' : '展开输入区'"
            :aria-expanded="inputOpen"
            @click="inputOpen = !inputOpen"
          >
            <span>{{ inputOpen ? '收起' : '编辑输入' }}</span>
            <ChevronDown :class="{ rotated: inputOpen }" />
          </button>
        </div>
      </div>

      <div v-show="inputOpen" class="asn-input-body">
        <div v-if="mode === 'text'" class="asn-editor">
          <pre ref="gutterEl" class="asn-editor-gutter" aria-hidden="true">{{ editorLineNumbers }}</pre>
          <textarea
            ref="textareaEl"
            v-model="text"
            aria-label="ASN.1 数据"
            spellcheck="false"
            rows="4"
            placeholder="粘贴 PEM（支持证书链）、Base64 / Base64URL 或 HEX（支持空格、冒号、0x 格式），也可直接将文件拖放到此处…"
            @input="exampleId = ''; sourceName = '文本输入'"
            @scroll="syncGutterScroll"
            @keydown.ctrl.enter.prevent="parse()"
            @keydown.meta.enter.prevent="parse()"
          />
          <span v-if="exampleId" class="asn-example-mark"><Sparkles /> 内置示例</span>
        </div>

        <button v-else type="button" class="asn-dropzone" @click="fileInput?.click()">
          <span class="asn-dropzone-icon"><Upload /></span>
          <span class="asn-dropzone-copy">
            <strong>{{ reading ? '正在读取文件…' : fileBytes ? sourceName : '点击选择本地文件，或拖放到页面任意位置' }}</strong>
            <small>
              {{
                fileBytes
                  ? `${fileBytes.length.toLocaleString()} 字节 · 点击可更换其他文件`
                  : '支持 .cer / .crt / .pem / .der / .csr / .crl / .p7b / .p7c / .key / .asn1 · 最大 2 MB'
              }}
            </small>
          </span>
          <span class="asn-file-browse">选择文件</span>
        </button>

        <input
          ref="fileInput"
          type="file"
          class="asn-hidden-input"
          aria-label="选择 ASN.1 文件"
          @change="readFile(($event.target as HTMLInputElement).files?.[0])"
        />
      </div>

      <footer v-show="inputOpen" class="asn-input-footer">
        <div class="asn-examples">
          <span class="asn-muted-label">快速示例</span>
          <button
            v-for="sample in samples"
            :key="sample.id"
            type="button"
            class="asn-chip-btn"
            :class="{ active: exampleId === sample.id }"
            :disabled="loading"
            @click="loadExample(sample.id)"
          >
            {{ sample.label }}
          </button>
        </div>
        <div class="asn-parse-actions">
          <button
            type="button"
            class="asn-button asn-ghost-btn"
            :disabled="loading || (!text && !fileBytes && !result)"
            @click="clear"
          >
            清空
          </button>
          <button v-if="loading" type="button" class="asn-button" @click="parseVersion++; decoder.stop()">
            <X /> 停止
          </button>
          <button
            type="button"
            class="asn-button asn-primary"
            :disabled="loading || reading || (mode === 'text' ? !text.trim() : !fileBytes)"
            @click="parse()"
          >
            <LoaderCircle v-if="loading" class="asn-spin" />
            <Play v-else />
            {{ loading ? '正在解析…' : '解析结构' }}
            <kbd v-if="!loading">Ctrl ↵</kbd>
          </button>
        </div>
      </footer>
    </section>

    <!-- 错误与提示通知 -->
    <div v-if="error" class="asn-alert asn-alert-error" role="alert">
      <Info />
      <div>
        <strong>数据未能完成解析</strong>
        <p>{{ error }}</p>
        <small>
          请检查输入是否完整，或尝试手动指定输入编码格式。{{
            result ? '下方仍保留上一次成功解析的结果。' : ''
          }}
        </small>
      </div>
    </div>

    <div v-if="notice" class="asn-alert asn-alert-notice" role="status">
      <Info />
      <span>{{ notice }}</span>
      <button class="asn-icon-button" aria-label="关闭提示" @click="notice = ''"><X /></button>
    </div>

    <!-- 解析结果主工作台 -->
    <section v-if="result" class="asn-result" aria-label="ASN.1 解析结果">
      <!-- 子节点独立提取面包屑栏 -->
      <div v-if="drillStack.length" class="asn-drill-bar">
        <div class="asn-drill-info">
          <Focus />
          <span>当前正在独立检视子结构：<strong>{{ resultName }}</strong></span>
          <small>（共下钻 {{ drillStack.length }} 层）</small>
        </div>
        <div class="asn-drill-actions">
          <button type="button" class="asn-mini-btn" @click="restoreDrill(drillStack.length - 1)">
            <CornerUpLeft /> 返回上一层 ({{ drillStack[drillStack.length - 1].name || '父结构' }})
          </button>
          <button v-if="drillStack.length > 1" type="button" class="asn-mini-btn" @click="restoreDrill(0)">
            返回顶层文档
          </button>
        </div>
      </div>

      <!-- 文档概览与导出栏 -->
      <div class="asn-document-bar">
        <div class="asn-document-name">
          <FileCode2 class="asn-doc-icon" />
          <strong>{{ resultName || 'ASN.1 数据' }}</strong>
          <span class="asn-badge asn-badge-mono">{{ result.format }}</span>
          <span class="asn-badge asn-badge-accent">{{ result.definition }}</span>
          <span v-if="result.hasIndefinite" class="asn-badge asn-badge-amber">BER 不定长</span>
          <span v-if="result.ignoredNote" class="asn-badge" :title="result.ignoredNote">已过滤外围文本</span>
        </div>

        <div class="asn-document-meta">
          <span v-if="dirty" class="asn-dirty-pill">输入已修改 · 点击解析更新</span>
          <template v-else>
            <span class="asn-decoded-pill"><Check /> 已解码</span>
            <span class="asn-stat-text">{{ result.bytes.length.toLocaleString() }} B</span>
            <span class="asn-stat-text">{{ result.nodes.length }} 节点</span>
          </template>

          <div class="asn-doc-actions">
            <button
              type="button"
              class="asn-mini-btn"
              title="复制当前对象为 PEM 格式"
              :disabled="exporter.busy.value"
              @click="copyActiveRootPem"
            >
              <Copy /> PEM
            </button>
            <button
              type="button"
              class="asn-mini-btn"
              title="复制完整可读结构树文本"
              :disabled="exporter.busy.value"
              @click="copyActiveRootTree"
            >
              <ListTree /> 结构树
            </button>
            <button
              type="button"
              class="asn-mini-btn"
              title="下载原始 DER 二进制文件"
              @click="downloadNode(true)"
            >
              <Download /> DER
            </button>
            <button
              type="button"
              class="asn-icon-button"
              :aria-label="focusMode ? '退出专注模式' : '进入专注模式'"
              :title="focusMode ? '退出全屏专注模式 (Esc)' : '全屏专注模式'"
              @click="focusMode = !focusMode"
            >
              <Minimize2 v-if="focusMode" />
              <Maximize2 v-else />
            </button>
          </div>
        </div>
      </div>

      <!-- 多顶层对象切换栏（如证书链、多 PEM 块） -->
      <div v-if="result.objects.length > 1" class="asn-objects-bar" role="tablist" aria-label="顶层 ASN.1 对象列表">
        <span class="asn-bar-label">对象链 ({{ result.objects.length }})</span>
        <button
          type="button"
          class="asn-obj-pill"
          :class="{ active: objectFilter === 'all' }"
          @click="selectObjectScope('all')"
        >
          全部合并视图
        </button>
        <button
          v-for="obj in result.objects"
          :key="obj.index"
          type="button"
          class="asn-obj-pill"
          :class="{ active: objectFilter === obj.index }"
          @click="selectObjectScope(obj.index)"
        >
          <span class="asn-obj-idx">#{{ obj.index + 1 }}</span>
          <strong>{{ obj.label }}</strong>
          <small v-if="obj.summary">{{ obj.summary }}</small>
          <small class="asn-obj-size">{{ obj.byteLength }}B</small>
        </button>
      </div>

      <!-- 关键字段与扩展快捷定位书签栏 -->
      <div v-if="activeBookmarks.length" class="asn-bookmarks-bar" aria-label="结构快捷定位">
        <span class="asn-bar-label"><Bookmark /> 快捷定位</span>
        <div class="asn-bookmarks-scroll">
          <button
            v-for="bm in activeBookmarks"
            :key="bm.id"
            type="button"
            class="asn-bookmark-chip"
            :class="[bm.kind, { active: selectedSubtreeIds.has(bm.nodeId), critical: bm.critical }]"
            @click="jumpToBookmark(bm)"
          >
            <span>{{ bm.label }}</span>
            <small v-if="bm.detail">{{ bm.detail }}</small>
          </button>
        </div>
      </div>

      <!-- 搜索、结构定义与字典工具栏 -->
      <div class="asn-result-controls">
        <div class="asn-search-box">
          <Search class="asn-search-icon" />
          <input
            v-model="query"
            aria-label="搜索节点"
            placeholder="搜索字段名、类型、OID、中文释义、偏移 (如 0x0025 或 @37) 或节点值…"
            @keydown.enter.exact.prevent="stepMatch(1)"
            @keydown.shift.enter.prevent="stepMatch(-1)"
          />
          <template v-if="query.trim()">
            <span class="asn-match-count" :class="{ empty: !matches.length }">
              {{ matches.length ? `${matchCursor + 1} / ${matches.length}` : '无匹配' }}
            </span>
            <button
              type="button"
              class="asn-icon-button asn-step-btn"
              title="上一个匹配 (Shift+Enter)"
              :disabled="!matches.length"
              @click="stepMatch(-1)"
            >
              <ChevronUp />
            </button>
            <button
              type="button"
              class="asn-icon-button asn-step-btn"
              title="下一个匹配 (Enter)"
              :disabled="!matches.length"
              @click="stepMatch(1)"
            >
              <ChevronDown />
            </button>
            <label class="asn-check asn-filter-check" title="仅显示匹配节点及其祖先路径">
              <input v-model="filterTree" type="checkbox" /> 过滤树
            </label>
            <button class="asn-icon-button asn-step-btn" aria-label="清除搜索" @click="query = ''">
              <X />
            </button>
          </template>
        </div>

        <div class="asn-schema-controls">
          <div class="asn-control-group">
            <label for="asn-definition">结构定义</label>
            <select id="asn-definition" v-model="definition" class="asn-select" :disabled="loading" @change="parse(true)">
              <option v-for="option in definitionOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
          <div class="asn-control-group">
            <label for="asn-industry">OID 字典</label>
            <select id="asn-industry" v-model="industry" class="asn-select" :disabled="loading" @change="parse(true)">
              <option v-for="opt in INDUSTRY_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </div>
        </div>
      </div>

      <!-- 窄屏切换标签 -->
      <div class="asn-mobile-tabs" role="tablist" aria-label="结果面板">
        <button role="tab" :aria-selected="mobilePanel === 'tree'" @click="mobilePanel = 'tree'">
          <Layers3 /> 结构树
        </button>
        <button role="tab" :aria-selected="mobilePanel === 'bytes'" @click="mobilePanel = 'bytes'">
          <Hexagon /> 节点详情与 Hex
        </button>
      </div>

      <!-- 主分栏：左侧结构树 + 可调分隔条 + 右侧详情与 Hex -->
      <div ref="gridEl" class="asn-analysis-grid">
        <!-- 左侧：ASN.1 结构树 -->
        <section
          class="asn-tree-pane"
          :class="{ 'mobile-hidden': mobilePanel !== 'tree', 'is-compact': compactTree }"
          aria-label="结构树面板"
        >
          <header class="asn-pane-heading">
            <h2>
              <Layers3 />
              <span>ASN.1 结构树</span>
              <small class="asn-pane-count">{{ visibleNodes.length }} / {{ scopedNodes.length }}</small>
            </h2>
            <div class="asn-pane-tools">
              <label class="asn-check" title="显示 RFC 字段名称与中文语义标签">
                <input v-model="annotations" type="checkbox" /> 语义标注
              </label>
              <label class="asn-check" title="在行尾显示字节偏移与长度">
                <input v-model="showOffsets" type="checkbox" /> 偏移
              </label>
              <label class="asn-check asn-hide-narrow" title="鼠标悬停时弹出浮动指标卡片">
                <input v-model="showHoverTips" type="checkbox" /> 悬浮卡
              </label>
              <label class="asn-check asn-hide-narrow" title="切换高密度紧凑行高">
                <input v-model="compactTree" type="checkbox" /> 紧凑
              </label>
              <span class="asn-tool-sep" />
              <button
                type="button"
                class="asn-mini-text-btn"
                title="展开前 3 层结构"
                @click="expandToDepth(3)"
              >
                3层
              </button>
              <button
                type="button"
                class="asn-icon-button"
                aria-label="展开全部节点"
                title="展开全部节点"
                @click="expanded = new Set(scopedNodes.map(node => node.id))"
              >
                <ChevronsUpDown />
              </button>
              <button
                type="button"
                class="asn-icon-button"
                aria-label="收起全部节点"
                title="收起全部节点"
                @click="query = ''; expanded = new Set()"
              >
                <ChevronsDownUp />
              </button>
            </div>
          </header>

          <div ref="treeEl" class="asn-tree-scroll" role="tree" aria-label="ASN.1 结构树" @scroll="hideTooltip">
            <div
              v-for="node in visibleNodes"
              :key="node.id"
              :data-node="node.id"
              role="treeitem"
              :aria-level="node.depth + 1"
              :aria-selected="selectedId === node.id"
              :aria-expanded="node.children.length ? expanded.has(node.id) || (!!query && filterTree) : undefined"
              :tabindex="tabStopId === node.id ? 0 : -1"
              :aria-label="`${title(node)}，${shortType(node)}，偏移 ${node.offset}`"
              :aria-describedby="nodeTooltip?.node.id === node.id ? 'asn-node-tooltip' : undefined"
              class="asn-tree-row"
              :class="{
                selected: selectedId === node.id,
                'search-match': matchingIds.has(node.id),
                'active-match': matches[matchCursor]?.id === node.id,
                ancestor: ancestorIds.has(node.id),
                'byte-hovered': byteOwnerNode?.id === node.id,
              }"
              @click="onRowClick(node)"
              @dblclick="toggleNode(node)"
              @contextmenu.prevent="openNodeMenu(node, $event)"
              @mouseenter="hoverNode(node, $event)"
              @mouseleave="hideTooltip"
              @keydown="treeKey($event, node)"
            >
              <div class="asn-node-main">
                <span class="asn-tree-guides" aria-hidden="true">
                  <i v-for="(guide, index) in guides(node)" :key="index" :class="guide" />
                </span>
                <button
                  v-if="node.children.length"
                  type="button"
                  class="asn-node-toggle"
                  tabindex="-1"
                  :aria-label="`${expanded.has(node.id) ? '收起' : '展开'} ${title(node)}`"
                  @click.stop="hideTooltip(); toggleNode(node)"
                >
                  <span class="asn-expand-marker" :class="{ open: expanded.has(node.id) || (!!query && filterTree) }" />
                </button>
                <span v-else class="asn-node-toggle asn-leaf-dot"><i /></span>

                <div class="asn-node-copy">
                  <strong v-if="annotations && node.field" class="asn-field-name">{{ node.field }}</strong>
                  <span v-if="fieldBadge(node)" class="asn-field-cn">{{ fieldBadge(node) }}</span>
                  <span
                    v-if="annotations && node.schema && node.schema !== node.type"
                    class="asn-node-schema"
                  >
                    {{ node.schema }}
                  </span>
                  <span
                    v-if="annotations && node.definitionMismatch"
                    class="asn-mismatch-flag"
                    title="未匹配预期结构定义"
                  >
                    ?
                  </span>
                  <span class="asn-type-pill" :class="`cat-${nodeCategory(node)}`">{{ shortType(node) }}</span>
                  <span v-if="node.encapsulated" class="asn-encap-pill" title="内嵌封装的 ASN.1 结构">内嵌</span>
                  <span v-if="node.oidName" class="asn-oid-pill">{{ node.oidName }}</span>
                  <span class="asn-node-preview" :class="`val-${nodeCategory(node)}`">{{ preview(node) }}</span>
                </div>
              </div>

              <div class="asn-node-side">
                <span v-if="showOffsets" class="asn-offset-tag">
                  0x{{ hex(node.offset) }} · {{ node.header }}+{{ node.indefinite ? '∞' : node.contentLength }}B
                </span>
                <button
                  type="button"
                  class="asn-row-menu-btn"
                  tabindex="-1"
                  aria-label="节点复制与导出菜单"
                  title="节点操作菜单 (右键)"
                  @click.stop="openNodeMenu(node, $event)"
                >
                  <MoreHorizontal />
                </button>
              </div>
            </div>

            <div v-if="!visibleNodes.length" class="asn-no-match">
              <Search />
              <strong>未找到匹配的 ASN.1 节点</strong>
              <p>可尝试搜索字段名、OID 编号、中文名称或偏移地址（如 0x0025）。</p>
              <button type="button" class="asn-button asn-ghost-btn" @click="query = ''">清除搜索条件</button>
            </div>
            <p v-if="visibleNodes.length === 800" class="asn-tree-limit">
              当前已渲染前 800 个可见节点，请通过上方搜索或折叠分支缩小范围。
            </p>
          </div>

          <footer class="asn-tree-footer">
            <span><span class="asn-node-dot" /> {{ result.definition }}</span>
            <span>单击定位 · 双击展开 · 方向键导航 · 右键复制</span>
          </footer>
        </section>

        <!-- 可拖拽宽度调节条 -->
        <div
          class="asn-divider"
          role="separator"
          aria-label="调整结构树与右侧面板宽度"
          aria-orientation="vertical"
          :aria-valuenow="Math.round(splitPercent)"
          :aria-valuemin="32"
          :aria-valuemax="76"
          tabindex="0"
          title="拖动调整左右面板比例，双击恢复默认宽度"
          @pointerdown.prevent="startResize"
          @pointermove="moveResize"
          @pointerup="endResize"
          @pointercancel="endResize"
          @lostpointercapture="endResize"
          @dblclick="split = undefined"
          @keydown.left.prevent="split = Math.max(32, splitPercent - 3)"
          @keydown.right.prevent="split = Math.min(76, splitPercent + 3)"
        >
          <span />
        </div>

        <!-- 右侧：选中节点检查器 + Hex / ASCII 双向联动面板 -->
        <section
          v-if="selected"
          ref="inspectorEl"
          class="asn-inspector"
          :class="{ 'mobile-hidden': mobilePanel !== 'bytes' }"
          aria-label="节点详情与十六进制视图"
        >
          <!-- 上半部分：选中节点详情检查器 -->
          <div class="asn-detail-card" :class="{ collapsed: !detailsOpen }">
            <header class="asn-pane-heading asn-detail-heading">
              <h2>
                <Braces />
                <span>节点检查器</span>
                <span class="asn-tag-hex-badge">Tag 0x{{ partHex('tag') }}</span>
              </h2>
              <div class="asn-pane-tools">
                <button
                  v-if="canDrillSelected"
                  type="button"
                  class="asn-mini-btn asn-drill-trigger"
                  title="将该节点的内部字节作为独立 ASN.1 结构重新解析"
                  @click="drillIntoNode(selected, 'value')"
                >
                  <Focus /> 提取解析
                </button>
                <button
                  type="button"
                  class="asn-mini-btn"
                  aria-haspopup="menu"
                  :disabled="exporter.busy.value"
                  title="打开复制与导出菜单"
                  @click="openNodeMenu(selected, $event)"
                >
                  <Copy /> 复制 / 导出
                </button>
                <button
                  type="button"
                  class="asn-icon-button"
                  :aria-expanded="detailsOpen"
                  :aria-label="detailsOpen ? '收起节点详情' : '展开节点详情'"
                  :title="detailsOpen ? '收起详情以扩大 Hex 区域' : '展开选中节点详情'"
                  @click="detailsOpen = !detailsOpen"
                >
                  <ChevronUp v-if="detailsOpen" />
                  <ChevronDown v-else />
                </button>
              </div>
            </header>

            <div v-if="detailsOpen" class="asn-node-detail">
              <!-- 路径面包屑 -->
              <nav class="asn-node-path" aria-label="节点层级路径">
                <template v-for="(node, index) in breadcrumb" :key="node.id">
                  <ChevronRight v-if="index" />
                  <button
                    type="button"
                    :class="{ current: index === breadcrumb.length - 1 }"
                    :title="title(node)"
                    @click="selectNode(node, true)"
                  >
                    {{ index === 0 ? node.schema || 'Root' : title(node) }}
                  </button>
                </template>
              </nav>

              <!-- 类型与标签属性 -->
              <div class="asn-selected-meta-row">
                <span class="asn-type-pill" :class="`cat-${nodeCategory(selected)}`">{{ selected.type }}</span>
                <span class="asn-meta-tag">{{ tagClassNames[selected.tagClass] || `Class ${selected.tagClass}` }} #{{ selected.tagNumber }}</span>
                <span class="asn-meta-tag">{{ selected.constructed ? 'Constructed 构造' : 'Primitive 基本' }}</span>
                <span v-if="selected.encapsulated" class="asn-encap-pill">内嵌 ASN.1</span>
                <span v-if="selected.unusedBits !== undefined" class="asn-meta-tag">
                  未用位: {{ selected.unusedBits }} bit
                </span>
                <span class="asn-selected-desc">
                  {{ fieldLabels[selected.field.split(' ')[0]] || typeLabels[selected.type] || '' }}
                </span>
              </div>

              <!-- 偏移与 TLV 快捷复制条 -->
              <div class="asn-tlv-strip">
                <div class="asn-metric-chip" title="起始字节偏移至结束偏移">
                  <span>范围</span>
                  <code>0x{{ hex(selected.offset) }}–0x{{ hex(Math.max(selected.offset, selected.end - 1)) }}</code>
                  <small>({{ selected.offset }}..{{ selected.end }})</small>
                </div>
                <button type="button" title="点击复制 Tag 原始字节 Hex" @click="copyPart('tag', 'hex', selected)">
                  <span class="tag">T</span>
                  <code>{{ partHex('tag') }}</code>
                  <small>{{ selected.header - (selected.contentOffset - selected.lengthOffset) }}B</small>
                </button>
                <button type="button" title="点击复制 Length 原始字节 Hex" @click="copyPart('length', 'hex', selected)">
                  <span class="length">L</span>
                  <code>{{ partHex('length') }}</code>
                  <small>{{ selected.contentOffset - selected.lengthOffset }}B</small>
                </button>
                <button type="button" title="点击复制 Value 内容字节 Hex" @click="copyPart('value', 'hex', selected)">
                  <span class="value">V</span>
                  <code>{{ selected.indefinite ? '不定长' : `${selected.contentLength} B` }}</code>
                  <Copy />
                </button>
              </div>

              <!-- 解码值展示框 -->
              <div class="asn-value-box">
                <div class="asn-value-head">
                  <span>
                    解码内容
                    <strong v-if="selected.oidName" class="asn-value-oid-title">· {{ selected.oidName }}</strong>
                  </span>
                  <div class="asn-value-actions">
                    <button
                      v-if="canLoadFullValue"
                      type="button"
                      class="asn-link-btn"
                      :disabled="loadingFullValue"
                      @click="loadFullSelectedValue"
                    >
                      {{ loadingFullValue ? '加载中…' : '展开完整值' }}
                    </button>
                    <button
                      v-if="!['SEQUENCE', 'SET'].includes(selected.type)"
                      type="button"
                      class="asn-link-btn"
                      @click="copyPart('value', 'readable', selected)"
                    >
                      复制值
                    </button>
                    <button type="button" class="asn-link-btn" @click="copyPart('node', 'base64', selected)">
                      复制 Base64
                    </button>
                  </div>
                </div>
                <p v-if="selected.oidDescription && selected.oidDescription !== selected.oidName" class="asn-oid-explain">
                  {{ selected.oidDescription }}
                </p>
                <div v-if="parsedSelectedTime" class="asn-time-parsed">
                  <span>本地时间：<b>{{ parsedSelectedTime.localText }}</b></span>
                  <span class="asn-time-rel" :class="{ past: parsedSelectedTime.isPast }">
                    {{ parsedSelectedTime.relText }}
                  </span>
                </div>
                <pre class="asn-value-code">{{ selectedDisplayValue }}</pre>
              </div>
            </div>
          </div>

          <!-- 下半部分：十六进制与 ASCII 联动视图 -->
          <div class="asn-hex-section">
            <header class="asn-pane-heading asn-hex-heading">
              <h2><Hexagon /> <span>Hex &amp; ASCII</span></h2>
              <div class="asn-hex-toolbar-right">
                <label class="asn-check">
                  <input v-model="onlySelected" type="checkbox" /> 仅看选中节点
                </label>
                <div class="asn-hex-legend" aria-label="TLV 着色图例">
                  <span class="tag"><i></i>Tag</span>
                  <span class="length"><i></i>Len</span>
                  <span class="value"><i></i>Val</span>
                </div>
              </div>
            </header>

            <!-- 列头 -->
            <div class="asn-hex-col-header" :style="{ '--hex-columns': hexColumns }" aria-hidden="true">
              <span class="asn-hex-offset">OFFSET</span>
              <div class="asn-hex-bytes">
                <span
                  v-for="(col, idx) in hexColumnHeaders"
                  :key="col"
                  :class="{ 'mid-gap': hexColumns === 16 && idx === 7 }"
                >
                  {{ col }}
                </span>
              </div>
              <span class="asn-hex-ascii-head">ASCII</span>
            </div>

            <div
              ref="hexEl"
              class="asn-hex-scroll"
              aria-label="十六进制与 ASCII 数据"
              @mouseleave="hoveredByteOffset = null"
            >
              <div class="asn-hex-table" :style="{ '--hex-columns': hexColumns }">
                <div v-for="row in hexRows" :key="row.offset" class="asn-hex-row">
                  <span class="asn-hex-offset">{{ hex(row.offset, 6) }}</span>
                  <div class="asn-hex-bytes">
                    <button
                      v-for="(byte, idx) in row.bytes"
                      :key="byte.offset"
                      :data-byte="byte.offset"
                      type="button"
                      class="asn-byte"
                      :class="[
                        bytePart(byte.offset),
                        {
                          'mid-gap': hexColumns === 16 && idx === 7,
                          'is-hovered': hoveredByteOffset === byte.offset,
                        },
                      ]"
                      :aria-label="`偏移 0x${hex(byte.offset)}，字节 ${hex(byte.value, 2)}`"
                      @mouseenter="hoveredByteOffset = byte.offset"
                      @click="selectByte(byte.offset)"
                      @contextmenu.prevent="selectByte(byte.offset); selected && openNodeMenu(selected, $event)"
                    >
                      {{ hex(byte.value, 2) }}
                    </button>
                  </div>
                  <div class="asn-hex-ascii">
                    <span
                      v-for="byte in row.bytes"
                      :key="byte.offset"
                      class="asn-ascii-char"
                      :class="[
                        bytePart(byte.offset),
                        { 'is-hovered': hoveredByteOffset === byte.offset },
                      ]"
                      @mouseenter="hoveredByteOffset = byte.offset"
                      @click="selectByte(byte.offset)"
                    >{{ byte.char }}</span>
                  </div>
                </div>
              </div>
            </div>

            <footer class="asn-hex-footer">
              <span v-if="hoveredByteOffset !== null && result" class="asn-hover-byte-info">
                偏移 <b>0x{{ hex(hoveredByteOffset) }}</b> ({{ hoveredByteOffset }}) · 字节
                <b>0x{{ hex(result.bytes[hoveredByteOffset], 2) }}</b>
                <template v-if="byteOwnerNode">
                  · {{ byteOwnerNode.field || byteOwnerNode.type }}
                </template>
              </span>
              <span v-else>
                {{
                  hexRows[0]
                    ? `0x${hex(hexRows[0].offset)} — 0x${hex(hexRows[hexRows.length - 1].bytes.slice(-1)[0].offset)}`
                    : '无字节数据'
                }}
              </span>

              <div v-if="pageCount > 1" class="asn-hex-pager">
                <button
                  type="button"
                  class="asn-icon-button"
                  aria-label="上一页字节"
                  :disabled="hexPage <= 0"
                  @click="hexPage--"
                >
                  <ArrowLeft />
                </button>
                <span>{{ hexPage + 1 }} / {{ pageCount }}</span>
                <button
                  type="button"
                  class="asn-icon-button"
                  aria-label="下一页字节"
                  :disabled="hexPage >= pageCount - 1"
                  @click="hexPage++"
                >
                  <ArrowRight />
                </button>
              </div>
            </footer>
          </div>
        </section>
      </div>

      <footer class="asn-status-bar">
        <span><LockKeyhole /> 所有解码与导出均在浏览器本地 Worker 沙箱内完成，不上传任何字节</span>
        <span>
          语义匹配：{{ result.definition }}
          <span class="asn-status-time">耗时 {{ result.elapsed }} ms</span>
        </span>
      </footer>
    </section>

    <!-- 空状态引导页 -->
    <section v-else-if="!loading" class="asn-empty">
      <span class="asn-empty-icon"><FileText /></span>
      <h2>从一段编码数据，透视完整 ASN.1 结构</h2>
      <p>
        粘贴 PEM、Base64、HEX 文本，或拖放证书 / 密钥 / 签名文件到此处。<br />
        支持 X.509 证书、国密 SM2、CSR、CRL、CMS / PKCS#7 以及任意通用 DER / BER 结构。
      </p>
      <div class="asn-empty-actions">
        <button type="button" class="asn-button asn-primary" @click="loadExample('rsa')">
          <Play /> 加载 X.509 证书示例
        </button>
        <button type="button" class="asn-button" @click="loadExample('sm2')">
          加载国密 SM2 证书
        </button>
      </div>
    </section>

    <!-- 节点上下文菜单与悬浮提示 -->
    <NodeContextMenu
      v-if="nodeMenu"
      :key="nodeMenu.node.id + ':' + nodeMenu.x + ':' + nodeMenu.y"
      :node="nodeMenu.node"
      :x="nodeMenu.x"
      :y="nodeMenu.y"
      :can-drill="canDrillNode(nodeMenu.node)"
      @close="closeNodeMenu"
      @copy="copyPart"
      @download="downloadNode()"
      @drill="part => nodeMenu && drillIntoNode(nodeMenu.node, part)"
    />
    <NodeTooltip
      v-if="nodeTooltip && !nodeMenu"
      id="asn-node-tooltip"
      :node="nodeTooltip.node"
      :x="nodeTooltip.x"
      :y="nodeTooltip.y"
    />

    <!-- 复制与导出全局轻提示 -->
    <div v-if="copyFeedback || exporter.busy.value" class="asn-copy-feedback" role="status">
      <LoaderCircle v-if="exporter.busy.value" class="asn-spin" />
      <Check v-else />
      {{ exporter.busy.value ? '正在从原始字节生成导出内容…' : copyFeedback }}
    </div>

    <footer class="asn-credit">
      底层解码核心基于
      <a href="https://github.com/lapo-luchini/asn1js" target="_blank" rel="noopener noreferrer">
        ASN.1 JavaScript decoder
      </a>
      <span>
        by Lapo Luchini ·
        <a href="/licenses/lapo-asn1js.txt" target="_blank" rel="noopener noreferrer">ISC License</a>
      </span>
    </footer>
  </div>
</template>

<style scoped src="./style.css"></style>
