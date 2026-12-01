import { ref, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from '@/composables/useToast'
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  detectFormat,
  extractPemLabel,
  hexToBase64,
  isBinaryDerBytes,
  isValidBase64Text,
  pemToBase64,
  performConversion,
  type FormatType,
} from '@/utils/certificateEncodingConverter'

export type { FormatType }

export function useCertificateEncodingConverter() {
  const { t } = useI18n()
  const { toast } = useToast()

  const input = ref('')
  const output = ref('')
  const targetFormat = ref<FormatType>('BASE64')
  const errorMessage = ref('')
  const inputFileName = ref('')
  const fileExtension = ref<'cer' | 'crt' | 'der'>('crt')
  const binaryLoadedValue = ref('')
  const preservedPemLabel = ref<string | null>(null)
  let fileLoadVersion = 0

  const isFromBinaryFile = computed(() => Boolean(binaryLoadedValue.value) && input.value === binaryLoadedValue.value)

  const targetFormats: FormatType[] = ['PEM', 'BASE64', 'HEX', 'DER']

  const detectedInputFormat = computed((): FormatType => {
    if (!input.value.trim()) {
      return null
    }
    if (isFromBinaryFile.value) {
      return 'DER'
    }
    return detectFormat(input.value)
  })

  const outputFormat = computed((): FormatType => {
    if (!output.value.trim()) {
      return null
    }
    return detectFormat(output.value)
  })

  const canConvert = computed(() => {
    if (!input.value.trim() || !targetFormat.value) {
      return false
    }
    if (!detectedInputFormat.value) {
      return false
    }
    if (detectedInputFormat.value === targetFormat.value) {
      return false
    }
    return true
  })

  const conversionInfo = computed(() => {
    if (!input.value.trim()) {
      return ''
    }
    if (!detectedInputFormat.value) {
      return t('tools.certificate-encoding-converter.formatNotDetected')
    }
    if (!targetFormat.value) {
      return ''
    }
    if (detectedInputFormat.value === targetFormat.value) {
      return t('tools.certificate-encoding-converter.sameFormat')
    }
    return `${detectedInputFormat.value} → ${targetFormat.value}`
  })

  watch(input, (newValue) => {
    const trimmed = newValue.trim()
    if (!trimmed) {
      output.value = ''
      errorMessage.value = ''
      binaryLoadedValue.value = ''
      preservedPemLabel.value = null
      return
    }
    if (binaryLoadedValue.value && newValue !== binaryLoadedValue.value) {
      binaryLoadedValue.value = ''
    }
    const pemLabel = extractPemLabel(trimmed)
    if (pemLabel) {
      preservedPemLabel.value = pemLabel
    } else if (output.value && trimmed !== output.value.trim()) {
      // User replaced input manually with non-PEM text unrelated to previous conversion
      preservedPemLabel.value = null
    }
  })

  function getFormatBadgeClass(format: FormatType): string {
    const classes: Record<string, string> = {
      PEM: 'bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-200',
      BASE64: 'bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-200',
      HEX: 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-200',
      DER: 'bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-200',
    }
    return format ? classes[format] || 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200' : ''
  }

  async function handleFileLoad(file: File) {
    const currentLoad = ++fileLoadVersion
    inputFileName.value = file.name
    errorMessage.value = ''

    if (file.size === 0) {
      toast({
        title: t('tools.certificate-encoding-converter.errors.emptyFile'),
        variant: 'error',
        duration: 2000,
      })
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      errorMessage.value = '文件超过 10 MB 大小限制'
      return
    }

    try {
      const arrayBuffer = await file.arrayBuffer()
      if (currentLoad !== fileLoadVersion) return
      const bytes = new Uint8Array(arrayBuffer)

      if (isBinaryDerBytes(bytes)) {
        const base64 = arrayBufferToBase64(arrayBuffer)
        preservedPemLabel.value = null
        binaryLoadedValue.value = base64
        input.value = base64
        toast({
          title: t('tools.certificate-encoding-converter.fileLoadedAsBinary', { name: file.name }),
          variant: 'success',
          duration: 2000,
        })
        return
      }

      const text = new TextDecoder('utf-8').decode(bytes)
      if (!text.trim()) {
        toast({
          title: t('tools.certificate-encoding-converter.errors.emptyFile'),
          variant: 'error',
          duration: 2000,
        })
        return
      }

      binaryLoadedValue.value = ''
      preservedPemLabel.value = extractPemLabel(text)
      input.value = text

      const detected = detectFormat(text)
      toast({
        title: detected
          ? t('tools.certificate-encoding-converter.fileLoaded', { name: file.name })
          : t('tools.certificate-encoding-converter.fileLoadedAsText', { name: file.name }),
        variant: detected ? 'success' : 'warning',
        duration: 2000,
      })
    } catch {
      if (currentLoad === fileLoadVersion) {
        toast({
          title: t('tools.certificate-encoding-converter.errors.fileReadError'),
          variant: 'error',
          duration: 2000,
        })
      }
    }
  }

  function convert() {
    errorMessage.value = ''
    output.value = ''

    try {
      const inputValue = input.value.trim()
      if (!inputValue) {
        errorMessage.value = t('tools.certificate-encoding-converter.errors.emptyInput')
        return
      }
      if (!detectedInputFormat.value) {
        errorMessage.value = t('tools.certificate-encoding-converter.errors.formatNotDetected')
        return
      }
      if (!targetFormat.value) {
        errorMessage.value = t('tools.certificate-encoding-converter.errors.noTargetFormat')
        return
      }
      if (detectedInputFormat.value === targetFormat.value) {
        errorMessage.value = t('tools.certificate-encoding-converter.errors.sameFormat')
        return
      }

      const sourceFormat = detectedInputFormat.value
      if (sourceFormat === 'PEM') {
        preservedPemLabel.value = extractPemLabel(inputValue)
      }

      if (targetFormat.value === 'DER') {
        downloadDerFile(inputValue)
        return
      }

      const result = performConversion(inputValue, sourceFormat, targetFormat.value, preservedPemLabel.value)
      output.value = result

      toast({
        title: t('tools.certificate-encoding-converter.convertSuccess'),
        variant: 'success',
        duration: 2000,
      })
    } catch (error: any) {
      errorMessage.value = error.message || t('tools.certificate-encoding-converter.errors.conversionFailed')
    }
  }

  function clearAll() {
    fileLoadVersion++
    binaryLoadedValue.value = ''
    preservedPemLabel.value = null
    input.value = ''
    output.value = ''
    errorMessage.value = ''
    inputFileName.value = ''
    toast({
      title: t('tools.certificate-encoding-converter.cleared'),
      variant: 'success',
      duration: 2000,
    })
  }

  function downloadDerFile(inputValue: string) {
    try {
      let base64: string
      const sourceFormat = detectedInputFormat.value

      if (sourceFormat === 'PEM') {
        base64 = pemToBase64(inputValue)
      } else if (sourceFormat === 'BASE64' || sourceFormat === 'DER') {
        base64 = inputValue.replace(/\s+/g, '')
        if (!isValidBase64Text(base64)) {
          throw new Error(t('tools.certificate-encoding-converter.errors.invalidBase64'))
        }
      } else if (sourceFormat === 'HEX') {
        base64 = hexToBase64(inputValue)
      } else {
        throw new Error(t('tools.certificate-encoding-converter.errors.invalidConversion'))
      }

      const arrayBuffer = base64ToArrayBuffer(base64)
      const blob = new Blob([arrayBuffer], { type: 'application/x-x509-ca-cert' })

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = inputFileName.value
        ? inputFileName.value.replace(/\.(pem|crt|cer|csr|crl|key|pub|txt)$/i, '.der')
        : 'certificate.der'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast({
        title: t('tools.certificate-encoding-converter.downloadSuccess'),
        variant: 'success',
        duration: 2000,
      })
    } catch (error: any) {
      errorMessage.value = error.message || t('tools.certificate-encoding-converter.errors.conversionFailed')
    }
  }

  function downloadOutput() {
    if (!output.value.trim()) {
      toast({
        title: t('tools.certificate-encoding-converter.errors.emptyOutput'),
        variant: 'error',
        duration: 2000,
      })
      return
    }

    try {
      const format = outputFormat.value
      let blob: Blob
      let fileName: string
      let extension: string

      if (format === 'HEX') {
        extension = 'txt'
        blob = new Blob([output.value], { type: 'text/plain' })
      } else if (format === 'PEM') {
        extension = fileExtension.value
        blob = new Blob([output.value], { type: 'application/x-pem-file' })
      } else {
        extension = fileExtension.value
        blob = new Blob([output.value], { type: 'text/plain' })
      }

      if (inputFileName.value) {
        fileName = inputFileName.value.replace(/\.(pem|crt|cer|der|csr|crl|key|pub|txt|hex)$/i, `.${extension}`)
      } else {
        fileName = format === 'HEX' ? 'certificate.txt' : `certificate.${extension}`
      }

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName

      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast({
        title: t('tools.certificate-encoding-converter.downloadSuccess'),
        variant: 'success',
        duration: 2000,
      })
    } catch {
      toast({
        title: t('tools.certificate-encoding-converter.errors.downloadFailed'),
        variant: 'error',
        duration: 2000,
      })
    }
  }

  async function copyOutput() {
    if (!output.value.trim()) return
    try {
      await navigator.clipboard.writeText(output.value)
      toast({
        title: '已复制转换结果',
        variant: 'success',
        duration: 2000,
      })
    } catch {
      toast({
        title: '复制失败',
        variant: 'error',
        duration: 2000,
      })
    }
  }

  return {
    t,
    input,
    output,
    targetFormat,
    errorMessage,
    inputFileName,
    fileExtension,
    isFromBinaryFile,
    targetFormats,
    detectedInputFormat,
    outputFormat,
    canConvert,
    conversionInfo,
    convert,
    clearAll,
    downloadOutput,
    copyOutput,
    handleFileLoad,
    getFormatBadgeClass,
  }
}
