import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useToast } from '@/composables/useToast'
import { copyToClipboard } from '@/lib/utils'
import { downloadBlob } from '@/utils/download'
import {
  P7B_CONTAINER_OIDS,
  P7B_SAMPLE_PRESETS,
  MAX_P7B_CERTIFICATES,
  analyzeCertificateBundle,
  createP7bBundle,
  generateP7bSamplePreset,
  parseCertificatesFromFile,
  parseCertificatesFromText,
  sortCertificatesByChain,
  type P7bCertificateItem,
  type P7bContainerStandard,
  type P7bSamplePresetKey,
} from '@/utils/p7b'

export function useP7bBuilder() {
  const { locale } = useI18n()
  const router = useRouter()
  const toast = useToast()

  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const certificates = ref<P7bCertificateItem[]>([])
  const pasteInput = ref('')
  const errorMessage = ref('')
  const activePreset = ref<P7bSamplePresetKey | ''>('')
  const readingFiles = ref(false)

  // Output configuration
  const containerStandard = ref<P7bContainerStandard>('pkcs7')
  const viewEncoding = ref<'PEM' | 'BASE64' | 'HEX'>('PEM')
  const pemHeader = ref<'PKCS7' | 'CMS'>('PKCS7')
  const lineLength = ref<number>(64)
  const lineEnding = ref<'LF' | 'CRLF'>('LF')
  const filenameBase = ref('cert-bundle')

  const bundleAnalysis = computed(() => analyzeCertificateBundle(certificates.value))

  const buildState = computed(() => {
    if (!certificates.value.length) {
      return { result: null, error: '' }
    }
    try {
      const result = createP7bBundle(certificates.value, {
        standard: containerStandard.value,
        lineLength: lineLength.value,
        lineEnding: lineEnding.value,
        pemHeader: pemHeader.value,
      })
      return { result, error: '' }
    } catch (err) {
      return { result: null, error: (err as Error).message }
    }
  })

  const displayedOutput = computed(() => {
    const res = buildState.value.result
    if (!res) return ''
    if (viewEncoding.value === 'PEM') return res.pem
    if (viewEncoding.value === 'BASE64') return res.base64
    return res.hex
  })

  function mergeCertificates(incoming: P7bCertificateItem[], replace = false): {
    added: number
    skippedDuplicates: number
  } {
    const baseList = replace ? [] : [...certificates.value]
    const seen = new Set(baseList.map((item) => item.fingerprintSha256))
    let added = 0
    let skippedDuplicates = 0

    for (const item of incoming) {
      if (seen.has(item.fingerprintSha256)) {
        skippedDuplicates++
        continue
      }
      if (baseList.length >= MAX_P7B_CERTIFICATES) {
        throw new Error(
          tr(
            `证书总数超过上限（最多 ${MAX_P7B_CERTIFICATES} 张）`,
            `Maximum ${MAX_P7B_CERTIFICATES} certificates reached`
          )
        )
      }
      seen.add(item.fingerprintSha256)
      baseList.push(item)
      added++
    }

    certificates.value = baseList
    return { added, skippedDuplicates }
  }

  function addFromPaste(replace = false) {
    errorMessage.value = ''
    try {
      const parsed = parseCertificatesFromText(
        pasteInput.value,
        tr('手动输入', 'Pasted text')
      )
      const { added, skippedDuplicates } = mergeCertificates(parsed, replace)
      activePreset.value = ''
      pasteInput.value = ''
      if (added > 0) {
        const dupSuffix =
          skippedDuplicates > 0
            ? tr(`（已跳过 ${skippedDuplicates} 张重复证书）`, ` (${skippedDuplicates} duplicate skipped)`)
            : ''
        toast.success(
          tr(`已添加 ${added} 张证书${dupSuffix}`, `Added ${added} certificate(s)${dupSuffix}`)
        )
      } else if (skippedDuplicates > 0) {
        toast.info(tr('所粘贴的证书已在列表中，未重复添加', 'Certificate(s) already in bundle'))
      }
    } catch (err) {
      errorMessage.value = (err as Error).message
    }
  }

  async function importFiles(files: File[], replace = false) {
    if (!files.length || readingFiles.value) return
    errorMessage.value = ''
    if (files.length > MAX_P7B_CERTIFICATES) {
      errorMessage.value = tr(
        `一次最多选择 ${MAX_P7B_CERTIFICATES} 个文件`,
        `Select at most ${MAX_P7B_CERTIFICATES} files at once`
      )
      return
    }
    readingFiles.value = true
    try {
      const batches = await Promise.all(files.map((file) => parseCertificatesFromFile(file)))
      const allParsed = batches.flat()
      const { added, skippedDuplicates } = mergeCertificates(allParsed, replace)
      activePreset.value = ''
      if (files.length === 1 && replace) {
        const stem = files[0].name.replace(/\.[^.]+$/, '').trim()
        if (stem) filenameBase.value = stem
      }
      if (added > 0) {
        const dupSuffix =
          skippedDuplicates > 0
            ? tr(`（跳过 ${skippedDuplicates} 张重复）`, ` (${skippedDuplicates} duplicate skipped)`)
            : ''
        toast.success(
          tr(`成功导入 ${added} 张证书${dupSuffix}`, `Imported ${added} certificate(s)${dupSuffix}`)
        )
      } else if (skippedDuplicates > 0) {
        toast.info(tr('所选文件中的证书已在列表中', 'Certificate(s) already in bundle'))
      }
    } catch (err) {
      errorMessage.value = (err as Error).message
    } finally {
      readingFiles.value = false
    }
  }

  function loadPreset(presetKey: P7bSamplePresetKey) {
    errorMessage.value = ''
    try {
      const items = generateP7bSamplePreset(presetKey)
      certificates.value = items
      activePreset.value = presetKey
      filenameBase.value = presetKey
      const meta = P7B_SAMPLE_PRESETS.find((p) => p.key === presetKey)
      if (meta) {
        toast.success(
          tr(`已加载示例：${meta.label}`, `Loaded sample: ${meta.enLabel}`)
        )
      }
    } catch (err) {
      errorMessage.value = (err as Error).message
    }
  }

  function sortChain(direction: 'root-to-leaf' | 'leaf-to-root') {
    if (certificates.value.length <= 1) return
    certificates.value = sortCertificatesByChain(certificates.value, direction)
    toast.success(
      direction === 'root-to-leaf'
        ? tr('已按「根 CA → 子 CA → 用户」顺序排列', 'Sorted Root CA → Sub CA → User')
        : tr('已按「用户 → 子 CA → 根 CA」顺序排列', 'Sorted User → Sub CA → Root CA')
    )
  }

  function moveCertificate(index: number, delta: -1 | 1) {
    const target = index + delta
    if (index < 0 || index >= certificates.value.length || target < 0 || target >= certificates.value.length) {
      return
    }
    const next = [...certificates.value]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    certificates.value = next
  }

  function reorderCertificate(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= certificates.value.length ||
      toIndex >= certificates.value.length
    ) {
      return
    }
    const next = [...certificates.value]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    certificates.value = next
  }

  function removeCertificate(id: string) {
    certificates.value = certificates.value.filter((item) => item.id !== id)
    if (!certificates.value.length) {
      activePreset.value = ''
    }
  }

  function clearAll() {
    certificates.value = []
    pasteInput.value = ''
    errorMessage.value = ''
    activePreset.value = ''
    filenameBase.value = 'cert-bundle'
  }

  function sanitizedFilename(ext: string): string {
    const safe = (filenameBase.value || 'cert-bundle')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-')
      .replace(/^\.+|\.+$/g, '') || 'cert-bundle'
    return `${safe}.${ext}`
  }

  function downloadDerP7b(ext: 'p7b' | 'p7c' = 'p7b') {
    const res = buildState.value.result
    if (!res) return
    downloadBlob(
      new Blob([res.der.slice().buffer], { type: 'application/x-pkcs7-certificates' }),
      sanitizedFilename(ext)
    )
  }

  function downloadPemP7b() {
    const res = buildState.value.result
    if (!res) return
    downloadBlob(
      new Blob([res.pem], { type: 'application/x-pkcs7-certificates;charset=utf-8' }),
      sanitizedFilename('pem.p7b')
    )
  }

  function downloadFullchainPem() {
    if (!certificates.value.length) return
    const eol = lineEnding.value === 'CRLF' ? '\r\n' : '\n'
    const text = certificates.value
      .map((item) => (lineEnding.value === 'CRLF' ? item.pem.replace(/\n/g, '\r\n') : item.pem))
      .join(eol)
    downloadBlob(
      new Blob([text], { type: 'application/x-pem-file;charset=utf-8' }),
      sanitizedFilename('chain.pem')
    )
  }

  async function copyCurrentOutput() {
    if (!displayedOutput.value) return
    try {
      await copyToClipboard(displayedOutput.value)
      toast.success(tr('已复制 P7B 内容到剪贴板', 'Copied P7B output to clipboard'))
    } catch {
      toast.error(tr('复制失败，请手动全选复制', 'Copy failed'))
    }
  }

  async function copyCertPem(item: P7bCertificateItem) {
    try {
      await copyToClipboard(item.pem)
      toast.success(tr(`已复制「${item.subjectCn}」PEM`, `Copied ${item.subjectCn} PEM`))
    } catch {
      toast.error(tr('复制失败', 'Copy failed'))
    }
  }

  function inspectInViewer(item: P7bCertificateItem) {
    try {
      sessionStorage.setItem(
        '996-tools:cert-handoff',
        JSON.stringify({ pem: item.pem, ts: Date.now() })
      )
    } catch {
      // Ignore storage errors in private mode
    }
    void router.push('/tools/certificate-viewer')
  }

  return {
    tr,
    certificates,
    pasteInput,
    errorMessage,
    activePreset,
    readingFiles,
    containerStandard,
    viewEncoding,
    pemHeader,
    lineLength,
    lineEnding,
    filenameBase,
    samplePresets: P7B_SAMPLE_PRESETS,
    containerOids: P7B_CONTAINER_OIDS,
    bundleAnalysis,
    buildState,
    displayedOutput,
    addFromPaste,
    importFiles,
    loadPreset,
    sortChain,
    moveCertificate,
    reorderCertificate,
    removeCertificate,
    clearAll,
    downloadDerP7b,
    downloadPemP7b,
    downloadFullchainPem,
    copyCurrentOutput,
    copyCertPem,
    inspectInViewer,
  }
}
