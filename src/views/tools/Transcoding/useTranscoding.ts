import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'

export type Format = 'text' | 'base64' | 'hex'
export type OutputFormat = Format | 'der'
export type Encoding = 'utf-8' | 'gbk'

// 使用原生 TextDecoder('gbk') 惰性预计算 Unicode -> GBK 字节映射表（O(1) 码点查找）
let cachedGbkMap: Map<string, number> | null = null

function getGbkEncodeMap(): Map<string, number> {
  if (cachedGbkMap) return cachedGbkMap

  const map = new Map<string, number>()
  const decoder = new TextDecoder('gbk')

  // 欧元符号在 GBK 中映射为单字节 0x80
  map.set('€', 0x80)

  // GBK 双字节区：首字节 0x81..0xFE (126 个)，尾字节 0x40..0xFE 且排除 0x7F (190 个)
  const totalPairs = 126 * 190
  const buf = new Uint8Array(totalPairs * 3)
  const codes = new Uint16Array(totalPairs)
  let idx = 0

  for (let b1 = 0x81; b1 <= 0xfe; b1++) {
    for (let b2 = 0x40; b2 <= 0xfe; b2++) {
      if (b2 === 0x7f) continue
      const offset = idx * 3
      buf[offset] = b1
      buf[offset + 1] = b2
      buf[offset + 2] = 0x00 // ASCII NUL 分隔，重置解码器状态
      codes[idx] = (b1 << 8) | b2
      idx++
    }
  }

  const decodedParts = decoder.decode(buf).split('\u0000')
  for (let i = 0; i < totalPairs; i++) {
    const ch = decodedParts[i]
    if (ch && ch !== '\ufffd' && !map.has(ch)) {
      map.set(ch, codes[i])
    }
  }

  cachedGbkMap = map
  return map
}

function encodeGbk(text: string, onUnsupportedChar: (ch: string) => Error): Uint8Array {
  const map = getGbkEncodeMap()
  const out: number[] = []

  // 按 Unicode 码点迭代，正确处理代理对字符
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (cp <= 0x7f) {
      out.push(cp)
    } else {
      const encoded = map.get(ch)
      if (encoded === undefined) {
        throw onUnsupportedChar(ch)
      }
      if (encoded <= 0xff) {
        out.push(encoded)
      } else {
        out.push((encoded >> 8) & 0xff, encoded & 0xff)
      }
    }
  }

  return new Uint8Array(out)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binaryString = ''
  const chunkSize = 8192
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binaryString += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binaryString)
}

function decodeBase64Flexible(raw: string, invalidMsg: string): Uint8Array {
  // 支持标准 Base64 与 URL-safe Base64（自动补齐 '='）
  let cleaned = raw.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!cleaned) return new Uint8Array(0)

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1) {
    throw new Error(invalidMsg)
  }

  while (cleaned.length % 4 !== 0) {
    cleaned += '='
  }

  const binaryString = atob(cleaned)
  const bytes = new Uint8Array(binaryString.length)
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes
}

export function useTranscoding() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const formats = computed<{ label: string; value: Format }[]>(() => [
    { label: tr('原文', 'Text'), value: 'text' },
    { label: 'Base64', value: 'base64' },
    { label: 'Hex', value: 'hex' }
  ])

  const outputFormats = computed<{ label: string; value: OutputFormat }[]>(() => [
    { label: tr('原文', 'Text'), value: 'text' },
    { label: 'Base64', value: 'base64' },
    { label: 'Hex', value: 'hex' },
    { label: 'DER', value: 'der' }
  ])

  const inputContent = ref('')
  const inputFormat = ref<Format>('text')
  const inputEncoding = ref<Encoding>('utf-8')

  const outputFormat = ref<OutputFormat>('base64')
  const outputEncoding = ref<Encoding>('utf-8')

  // 纯计算派生，绝不在 computed 中直接修改外部 ref
  const decodeResult = computed<{ bytes: Uint8Array | null; error: string }>(() => {
    if (!inputContent.value) {
      return { bytes: null, error: '' }
    }

    try {
      if (inputFormat.value === 'text') {
        if (inputEncoding.value === 'gbk') {
          const bytes = encodeGbk(
            inputContent.value,
            (ch) =>
              new Error(
                tr(
                  `字符 "${ch}" 超出 GBK 字符集范围`,
                  `Character "${ch}" cannot be encoded in GBK`
                )
              )
          )
          return { bytes, error: '' }
        }
        return { bytes: new TextEncoder().encode(inputContent.value), error: '' }
      }

      if (inputFormat.value === 'base64') {
        const bytes = decodeBase64Flexible(
          inputContent.value,
          tr('无效的 Base64 / Base64URL 字符串', 'Invalid Base64 / Base64URL input')
        )
        return { bytes, error: '' }
      }

      if (inputFormat.value === 'hex') {
        const hex = inputContent.value.replace(/\s+/g, '').replace(/^0x/i, '')
        if (!/^[0-9a-fA-F]*$/.test(hex)) {
          throw new Error(
            tr(
              'Hex 输入仅允许包含 0-9、a-f、A-F 字符',
              'Hex input may only contain hexadecimal digits (0-9, A-F)'
            )
          )
        }
        if (hex.length % 2 !== 0) {
          throw new Error(
            tr('Hex 有效字符长度必须为偶数', 'Hex input must have an even number of digits')
          )
        }
        const bytes = new Uint8Array(hex.length / 2)
        for (let i = 0; i < hex.length; i += 2) {
          bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
        }
        return { bytes, error: '' }
      }
    } catch (e) {
      return {
        bytes: null,
        error: `${tr('输入解析错误', 'Input decode error')}: ${(e as Error).message}`
      }
    }

    return { bytes: null, error: '' }
  })

  const conversionState = computed<{ output: string; error: string }>(() => {
    if (decodeResult.value.error) {
      return { output: '', error: decodeResult.value.error }
    }

    const bytes = decodeResult.value.bytes
    if (!bytes) {
      return { output: '', error: '' }
    }

    try {
      if (outputFormat.value === 'text') {
        if (outputEncoding.value === 'gbk') {
          return { output: new TextDecoder('gbk').decode(bytes), error: '' }
        }
        return { output: new TextDecoder('utf-8').decode(bytes), error: '' }
      }

      if (outputFormat.value === 'base64') {
        return { output: bytesToBase64(bytes), error: '' }
      }

      if (outputFormat.value === 'hex') {
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase())
        let result = ''
        for (let i = 0; i < hex.length; i++) {
          result += hex[i]
          if ((i + 1) % 16 === 0) {
            result += '\n'
          } else if (i < hex.length - 1) {
            result += ' '
          }
        }
        return { output: result.trim(), error: '' }
      }

      if (outputFormat.value === 'der') {
        return {
          output: tr(
            `[二进制数据 ${bytes.length} 字节] 请点击右上角“下载”按钮保存文件`,
            `[Binary data: ${bytes.length} bytes] Click the Download button above to save`
          ),
          error: ''
        }
      }
    } catch (e) {
      return {
        output: '',
        error: `${tr('输出转换错误', 'Output encode error')}: ${(e as Error).message}`
      }
    }

    return { output: '', error: '' }
  })

  const sourceBytes = computed(() => decodeResult.value.bytes)
  const outputContent = computed(() => conversionState.value.output)
  const error = computed(() => conversionState.value.error)

  const inputLengthInfo = computed(() => {
    const byteCount = sourceBytes.value ? sourceBytes.value.length : 0
    return tr(
      `字符: ${inputContent.value.length} · 字节: ${byteCount}`,
      `Chars: ${inputContent.value.length} · Bytes: ${byteCount}`
    )
  })

  const outputLengthInfo = computed(() => {
    if (outputFormat.value === 'der') {
      return sourceBytes.value
        ? tr(`字节: ${sourceBytes.value.length}`, `Bytes: ${sourceBytes.value.length}`)
        : ''
    }
    return tr(`长度: ${outputContent.value.length}`, `Length: ${outputContent.value.length}`)
  })

  function handleDownload() {
    if (!sourceBytes.value) return

    const copyBuf = new Uint8Array(sourceBytes.value)
    const blob = new Blob([copyBuf], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'output.der'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  async function copyOutput(minify = false) {
    if (!outputContent.value || outputFormat.value === 'der' || error.value) return

    let textToCopy = outputContent.value
    if (outputFormat.value === 'hex' && minify) {
      textToCopy = textToCopy.replace(/[\s\n]+/g, '')
    }

    try {
      const res: unknown = await copyToClipboard(textToCopy)
      if (res === false) throw new Error('Copy failed')
      toast({
        title: t('common.copied'),
        description:
          outputFormat.value === 'hex'
            ? minify
              ? tr('已压缩复制（无空格换行）', 'Copied compact hex')
              : tr('已按分组格式复制', 'Copied formatted hex')
            : undefined,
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

  function swapInputOutput() {
    if (outputFormat.value === 'der') {
      toast({
        title: tr('DER 二进制输出无法直接交换为文本输入', 'Cannot swap binary DER mode into input'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    const prevInFmt = inputFormat.value
    const prevInEnc = inputEncoding.value
    const nextInFmt = outputFormat.value
    const nextInEnc = outputEncoding.value
    const nextInputText = !error.value && outputContent.value ? outputContent.value : ''

    inputFormat.value = nextInFmt
    inputEncoding.value = nextInEnc
    outputFormat.value = prevInFmt
    outputEncoding.value = prevInEnc
    if (nextInputText) {
      inputContent.value = nextInputText
    }
  }

  function clearAll() {
    inputContent.value = ''
  }

  function handleFileLoad(file: File, result: ArrayBuffer) {
    const bytes = new Uint8Array(result)
    inputContent.value = bytesToBase64(bytes)
    inputFormat.value = 'base64'

    toast({
      title: tr('文件已加载', 'File loaded'),
      description: tr(
        `已加载 ${file.name} (${bytes.length} 字节)，已自动切换为 Base64 输入`,
        `Loaded ${file.name} (${bytes.length} bytes) as Base64 input`
      ),
      variant: 'success',
      duration: 2500
    })
  }

  return {
    t,
    tr,
    formats,
    outputFormats,
    inputContent,
    inputFormat,
    inputEncoding,
    outputFormat,
    outputEncoding,
    error,
    inputLengthInfo,
    outputLengthInfo,
    outputContent,
    sourceBytes,
    handleDownload,
    copyOutput,
    swapInputOutput,
    clearAll,
    handleFileLoad
  }
}
