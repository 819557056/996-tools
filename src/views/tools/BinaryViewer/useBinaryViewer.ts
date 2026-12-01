import { ref, shallowRef, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import { copyToClipboard as writeClipboard } from '@/lib/utils'

export type TextInputEncoding = 'auto' | 'utf-8' | 'hex' | 'base64'

const PAGE_BYTE_SIZE = 16384 // 每页 16 KB，支持 100MB+ 大文件秒开零卡顿

export function useBinaryViewer() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  // State
  const inputMode = ref<'file' | 'text'>('file')
  const textEncoding = ref<TextInputEncoding>('auto')
  const fileInput = ref<File>()
  const textInput = ref('')
  const bytesPerLine = ref(16)
  const startOffset = ref(0)

  // 分页与字节缓存状态（shallowRef 避免深度响应式代理开销）
  const activeSourceKind = ref<'none' | 'file' | 'text'>('none')
  const textBytesCache = shallowRef<Uint8Array | null>(null)
  const pageBytesCache = shallowRef<Uint8Array | null>(null)
  const totalBytes = ref(0)
  const currentPage = ref(1)
  const pageSize = ref(PAGE_BYTE_SIZE)
  const parseError = ref('')

  const totalPages = computed(() =>
    totalBytes.value > 0 ? Math.ceil(totalBytes.value / pageSize.value) : 1
  )

  const pageByteStart = computed(() =>
    totalBytes.value > 0 ? (currentPage.value - 1) * pageSize.value : 0
  )

  const pageByteEnd = computed(() =>
    totalBytes.value > 0
      ? Math.min(totalBytes.value, pageByteStart.value + (pageBytesCache.value?.length || 0))
      : 0
  )

  function toHex(num: number, padding = 2): string {
    return Math.max(0, Math.floor(num)).toString(16).toUpperCase().padStart(padding, '0')
  }

  function isPrintableAscii(byte: number): boolean {
    return byte >= 0x20 && byte <= 0x7e
  }

  function formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
  }

  function decodeBase64OrPem(str: string): Uint8Array {
    let payload = str
    if (str.includes('-----BEGIN')) {
      const lines = str.split(/\r?\n/)
      let extracted = ''
      let inBlock = false
      for (const line of lines) {
        if (line.includes('-----BEGIN')) {
          inBlock = true
          continue
        }
        if (line.includes('-----END')) {
          inBlock = false
          continue
        }
        if (inBlock) extracted += line.trim()
      }
      if (extracted) payload = extracted
    }

    let cleaned = payload.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
    if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
      throw new Error(tr('无效的 Base64 格式', 'Invalid Base64 input'))
    }
    while (cleaned.length % 4 !== 0) {
      cleaned += '='
    }
    const binary = atob(cleaned)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }

  function decodeHexStrict(str: string): Uint8Array {
    const cleanHex = str.replace(/\s+/g, '').replace(/^0x/i, '')
    if (!cleanHex || !/^[0-9a-fA-F]+$/.test(cleanHex)) {
      throw new Error(
        tr('无效的十六进制字符串（仅支持 0-9, A-F）', 'Invalid hexadecimal string (0-9, A-F only)')
      )
    }
    if (cleanHex.length % 2 !== 0) {
      throw new Error(
        tr('十六进制字符长度必须为偶数', 'Hex string must have an even number of digits')
      )
    }
    const bytes = new Uint8Array(cleanHex.length / 2)
    for (let i = 0; i < cleanHex.length; i += 2) {
      bytes[i / 2] = parseInt(cleanHex.substring(i, i + 2), 16)
    }
    return bytes
  }

  function stringToBytes(str: string, mode: TextInputEncoding): Uint8Array {
    if (mode === 'utf-8') {
      return new TextEncoder().encode(str)
    }
    if (mode === 'hex') {
      return decodeHexStrict(str)
    }
    if (mode === 'base64') {
      return decodeBase64OrPem(str)
    }

    // Auto 识别模式：PEM -> 纯 Hex -> 标准 Base64 -> UTF-8 文本
    if (str.includes('-----BEGIN')) {
      try {
        return decodeBase64OrPem(str)
      } catch {
        // fallback
      }
    }

    const cleanStr = str.replace(/\s+/g, '')
    if (cleanStr.length > 0 && cleanStr.length % 2 === 0 && /^[0-9A-Fa-f]+$/.test(cleanStr)) {
      try {
        return decodeHexStrict(cleanStr)
      } catch {
        // fallback
      }
    }

    if (
      cleanStr.length >= 4 &&
      cleanStr.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(cleanStr)
    ) {
      try {
        return decodeBase64OrPem(cleanStr)
      } catch {
        // fallback
      }
    }

    return new TextEncoder().encode(str)
  }

  // 根据缓存的当页字节与显示参数实时生成十六进制文本，修改每行字节数/起始偏移零文件读取、零弹窗干扰
  const hexOutput = computed(() => {
    const bytes = pageBytesCache.value
    if (!bytes || bytes.length === 0) return ''

    const rawPerLine = Number(bytesPerLine.value) || 16
    const validPerLine = Math.max(8, Math.min(32, Math.floor(rawPerLine)))
    const safeStartOffset = Math.max(0, Math.floor(Number(startOffset.value) || 0))
    const pageBaseOffset = safeStartOffset + pageByteStart.value

    const lines: string[] = []
    for (let i = 0; i < bytes.length; i += validPerLine) {
      const address = pageBaseOffset + i
      let line = toHex(address, 8) + '  '

      const end = Math.min(bytes.length, i + validPerLine)
      const count = end - i

      for (let j = 0; j < validPerLine; j++) {
        if (j < count) {
          line += toHex(bytes[i + j]) + ' '
        } else {
          line += '   '
        }
      }

      line += ' '

      for (let j = 0; j < count; j++) {
        const byte = bytes[i + j]
        line += isPrintableAscii(byte) ? String.fromCharCode(byte) : '.'
      }

      lines.push(line)
    }

    return lines.join('\n')
  })

  async function loadPageSlice(page: number) {
    const clampedPage = Math.max(1, Math.min(totalPages.value, Math.floor(page) || 1))
    currentPage.value = clampedPage
    const start = (clampedPage - 1) * pageSize.value
    const end = Math.min(totalBytes.value, start + pageSize.value)

    if (activeSourceKind.value === 'file' && fileInput.value) {
      const sliceBlob = fileInput.value.slice(start, end)
      const buf = await sliceBlob.arrayBuffer()
      pageBytesCache.value = new Uint8Array(buf)
    } else if (activeSourceKind.value === 'text' && textBytesCache.value) {
      pageBytesCache.value = textBytesCache.value.subarray(start, end)
    } else {
      pageBytesCache.value = null
    }
  }

  async function goToPage(page: number) {
    if (totalBytes.value === 0) return
    try {
      await loadPageSlice(page)
    } catch (e) {
      parseError.value = (e as Error).message
    }
  }

  async function processInput(opts: { silent?: boolean } = {}) {
    parseError.value = ''
    try {
      if (inputMode.value === 'file') {
        if (!fileInput.value) return
        activeSourceKind.value = 'file'
        textBytesCache.value = null
        totalBytes.value = fileInput.value.size

        if (fileInput.value.size === 0) {
          pageBytesCache.value = new Uint8Array(0)
          currentPage.value = 1
          toast({
            title: tr('文件为空 (0 字节)', 'File is empty (0 bytes)'),
            variant: 'warning',
            duration: 2000
          })
          return
        }

        await loadPageSlice(1)
      } else {
        if (!textInput.value) return
        const bytes = stringToBytes(textInput.value, textEncoding.value)
        activeSourceKind.value = 'text'
        textBytesCache.value = bytes
        totalBytes.value = bytes.length
        await loadPageSlice(1)
      }

      if (!opts.silent && pageBytesCache.value && pageBytesCache.value.length > 0) {
        toast({
          title: t('common.success'),
          description: `${t('tools.binary-viewer.output')} (${formatFileSize(totalBytes.value)})`,
          variant: 'success',
          duration: 1800
        })
      }
    } catch (error) {
      parseError.value = (error as Error).message || 'Error processing input'
      toast({
        title: t('common.error'),
        description: parseError.value,
        variant: 'destructive',
        duration: 2500
      })
    }
  }

  // Clamp 负起始偏移，避免负地址输出，且不弹多余提示
  watch(startOffset, (val) => {
    if (typeof val === 'number' && val < 0) {
      startOffset.value = 0
    }
  })

  watch(textEncoding, () => {
    if (inputMode.value === 'text' && textInput.value) {
      processInput({ silent: true })
    }
  })

  async function copyToClipboard() {
    if (!hexOutput.value) return
    try {
      const res: unknown = await writeClipboard(hexOutput.value)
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

  function clearAll() {
    activeSourceKind.value = 'none'
    textBytesCache.value = null
    pageBytesCache.value = null
    totalBytes.value = 0
    currentPage.value = 1
    parseError.value = ''
    fileInput.value = undefined
    textInput.value = ''
    startOffset.value = 0

    toast({
      title: t('common.success'),
      description: t('tools.binary-viewer.cleared'),
      variant: 'default',
      duration: 1500
    })
  }

  return {
    t,
    tr,
    inputMode,
    textEncoding,
    fileInput,
    textInput,
    hexOutput,
    bytesPerLine,
    startOffset,
    totalBytes,
    currentPage,
    totalPages,
    pageByteStart,
    pageByteEnd,
    parseError,
    goToPage,
    processInput,
    copyToClipboard,
    clearAll,
    formatFileSize
  }
}
