import { ref, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@/composables/useToast'
import {
  setCertHandoffPem,
  consumeCertHandoffPem,
} from '../CertificateGmCheck/useCertificateGmCheck'
import {
  parseCertificate,
  parseCertificateFromFile,
  formatDistinguishedName,
  type CertificateInfo,
  type CertificateExtensionField,
  type CertificateDnEntry,
} from '@/utils/certificateViewer'
import { INDUSTRY_OPTIONS, type IndustryType } from '@/utils/certificateOids'

export type DetailCategory = 'basic' | 'extension' | 'fingerprint'
export type DetailViewMode = 'parsed' | 'asn1' | 'hex'

export interface DetailItem {
  id: string
  label: string
  oid?: string
  description?: string
  category: DetailCategory
  critical?: boolean
  previewValue: string
  fullValue: string
  fields?: CertificateExtensionField[]
  asn1Tree?: string
  rawHex?: string
  hexDump?: string
  byteLength?: number
}

function formatDnEntriesText(entries: CertificateDnEntry[]): string {
  return entries
    .map((entry) => {
      const key = entry.shortName ? `${entry.shortName} (${entry.oid})` : entry.label !== entry.oid ? `${entry.label} (${entry.oid})` : entry.oid
      return `${key} = ${entry.value}`
    })
    .join('\n')
}

function buildDnFields(entries: CertificateDnEntry[]): CertificateExtensionField[] {
  return entries.map((entry) => ({
    label: entry.shortName
      ? `${entry.label} [${entry.oid}]`
      : entry.label !== entry.oid
        ? `${entry.label} [${entry.oid}]`
        : entry.oid,
    value: entry.value,
    mono: !entry.shortName && entry.label === entry.oid,
  }))
}

const SAMPLE_SM2_CERT_PEM = `-----BEGIN CERTIFICATE-----
MIICeDCCAh+gAwIBAgIUIOJDvYWS0Fu4zAGFh/Gny6yQon8wCgYIKoEcz1UBg3Uw
QDEUMBIGA1UEAwwLU00yLVRlc3QtQ0ExDTALBgNVBAsMBHRlc3QxDDAKBgNVBAsM
A3hjZjELMAkGA1UEBhMCY24wHhcNMjYxMDI5MDM0ODQ0WhcNMjcxMDI5MDM0ODQ0
WjB5MRIwEAYDVQQDDAlsb2NhbGhvc3QxIDAeBgNVBAoMF+a1i+ivleWFrOWPuCzn
oJTlj5Er57uEMRIwEAYDVQQLDAnlvIDlj5Hpg6gxCzAJBgNVBAYTAkNOMQ8wDQYD
VQQIDAbmtZnmsZ8xDzANBgNVBAcMBuadreW3njBZMBMGByqGSM49AgEGCCqBHM9V
AYItA0IABKXPl7ntmdm9CEJjXF6fM0RSjhOWgS9vof8PyzyxyZNl/f+EigJTa8TJ
m5Ln3qGv+8sM0Sr4oM2c7GoSFnLciCqjgb0wgbowDAYDVR0TAQH/BAIwADAOBgNV
HQ8BAf8EBAMCB4AwHQYDVR0OBBYEFCtNrw3ZIt6bh0hD4EiYXe4NY8fHMB8GA1Ud
IwQYMBaAFNUZZJHy/HTAj7rh/rLsIoMyInjyMB0GA1UdJQQWMBQGCCsGAQUFBwMB
BggrBgEFBQcDAjA7BgNVHREENDAygglsb2NhbGhvc3SCDSouZXhhbXBsZS5jb22H
BH8AAAGHEAAAAAAAAAAAAAAAAAAAAAEwCgYIKoEcz1UBg3UDRwAwRAIgfq0n36rE
gGbIKE3ecsW30O/g2bLwhSzFTmEN2aFWpD8CIH3VrVVXNpUxmFVfFi97hAn1OVFA
ZMKePoICY3glevBm
-----END CERTIFICATE-----`

export function useCertificateViewer() {
  const { toast } = useToast()
  const router = useRouter()
  let uploadVersion = 0

  // State
  const input = ref('')
  const inputMode = ref<'text' | 'file'>('text')
  const showInput = ref(false)
  const certificateInfo = ref<CertificateInfo | null>(null)
  const errorMessage = ref('')
  const activeTab = ref<'general' | 'details' | 'raw'>('general')
  const fileName = ref('')
  const selectedDetailId = ref<string>('')
  const detailViewMode = ref<DetailViewMode>('parsed')
  const detailFilter = ref<'all' | 'basic' | 'extension'>('all')
  const detailSearch = ref('')
  const selectedIndustry = ref<IndustryType>('standard')

  const tabs: Array<{ label: string; value: 'general' | 'details' | 'raw' }> = [
    { label: '常规', value: 'general' },
    { label: '详细信息', value: 'details' },
    { label: '原始数据', value: 'raw' },
  ]

  // Validity computed
  const validityStatus = computed<'valid' | 'expired' | 'not-yet-valid' | null>(() => {
    if (!certificateInfo.value) return null
    const now = Date.now()
    const from = new Date(certificateInfo.value.validFrom).getTime()
    const to = new Date(certificateInfo.value.validTo).getTime()
    if (now < from) return 'not-yet-valid'
    if (now > to) return 'expired'
    return 'valid'
  })

  const isValidCert = computed(() => validityStatus.value === 'valid')

  const validityHint = computed(() => {
    if (!certificateInfo.value || !validityStatus.value) return ''
    const now = Date.now()
    const dayMs = 86400000
    if (validityStatus.value === 'not-yet-valid') {
      const days = Math.ceil((new Date(certificateInfo.value.validFrom).getTime() - now) / dayMs)
      return `尚未生效（${days} 天后生效）`
    }
    if (validityStatus.value === 'expired') {
      const days = Math.floor((now - new Date(certificateInfo.value.validTo).getTime()) / dayMs)
      return days > 0 ? `已过期 ${days} 天` : '已于今日过期'
    }
    const days = Math.ceil((new Date(certificateInfo.value.validTo).getTime() - now) / dayMs)
    return `剩余 ${days} 天`
  })

  const isSM2 = computed(() => {
    return Boolean(
      certificateInfo.value?.publicKey.algorithm.includes('SM2') ||
        certificateInfo.value?.signatureAlgorithm.includes('SM')
    )
  })

  const detailItems = computed<DetailItem[]>(() => {
    if (!certificateInfo.value) return []
    const info = certificateInfo.value
    const items: DetailItem[] = []

    items.push({
      id: 'basic-version',
      label: '版本',
      category: 'basic',
      previewValue: info.version,
      fullValue: info.version,
      fields: [{ label: 'X.509 版本', value: info.version }],
    })

    items.push({
      id: 'basic-serial',
      label: '序列号',
      category: 'basic',
      previewValue: info.serialNumber,
      fullValue: info.serialNumber,
      fields: [{ label: '序列号 (Hex)', value: info.serialNumber, mono: true }],
    })

    items.push({
      id: 'basic-sig-alg',
      label: '签名算法',
      oid: info.signatureAlgorithmOid || undefined,
      category: 'basic',
      previewValue: info.signatureAlgorithm,
      fullValue: info.signatureAlgorithmOid
        ? `${info.signatureAlgorithm} (${info.signatureAlgorithmOid})`
        : info.signatureAlgorithm,
      fields: [
        { label: '算法名称', value: info.signatureAlgorithm },
        ...(info.signatureAlgorithmOid
          ? [{ label: '算法 OID', value: info.signatureAlgorithmOid, mono: true }]
          : []),
      ],
    })

    items.push({
      id: 'basic-issuer',
      label: '颁发者',
      category: 'basic',
      previewValue: formatDistinguishedName(info.issuer) || '-',
      fullValue: info.issuerEntries.length
        ? formatDnEntriesText(info.issuerEntries)
        : formatDistinguishedName(info.issuer),
      fields: info.issuerEntries.length ? buildDnFields(info.issuerEntries) : undefined,
    })

    items.push({
      id: 'basic-valid-from',
      label: '有效期开始',
      category: 'basic',
      previewValue: formatDate(info.validFrom),
      fullValue: `${formatDate(info.validFrom)}\nISO (UTC): ${info.validFrom}`,
      fields: [
        { label: '本地时间', value: formatDate(info.validFrom) },
        { label: 'UTC (ISO 8601)', value: info.validFrom, mono: true },
      ],
    })

    items.push({
      id: 'basic-valid-to',
      label: '有效期结束',
      category: 'basic',
      previewValue: formatDate(info.validTo),
      fullValue: `${formatDate(info.validTo)}\nISO (UTC): ${info.validTo}`,
      fields: [
        { label: '本地时间', value: formatDate(info.validTo) },
        { label: 'UTC (ISO 8601)', value: info.validTo, mono: true },
      ],
    })

    items.push({
      id: 'basic-subject',
      label: '使用者',
      category: 'basic',
      previewValue: formatDistinguishedName(info.subject) || '-',
      fullValue: info.subjectEntries.length
        ? formatDnEntriesText(info.subjectEntries)
        : formatDistinguishedName(info.subject),
      fields: info.subjectEntries.length ? buildDnFields(info.subjectEntries) : undefined,
    })

    const pubFields: CertificateExtensionField[] = [
      { label: '公钥算法', value: info.publicKey.algorithm },
      ...(info.publicKey.algorithmOid ? [{ label: '算法 OID', value: info.publicKey.algorithmOid, mono: true }] : []),
      { label: '密钥长度', value: info.publicKey.size },
      ...(info.publicKey.curve ? [{ label: '椭圆曲线', value: info.publicKey.curve }] : []),
      ...(info.publicKey.curveOid ? [{ label: '曲线 OID', value: info.publicKey.curveOid, mono: true }] : []),
      ...(info.publicKey.exponent ? [{ label: '公钥指数 (Exponent)', value: info.publicKey.exponent, mono: true }] : []),
      ...(info.publicKey.modulus ? [{ label: '模数 (Modulus)', value: info.publicKey.modulus, mono: true }] : []),
      ...(info.publicKey.publicKey ? [{ label: '公钥数据 (Hex)', value: info.publicKey.publicKey, mono: true }] : []),
    ]

    const pubFullLines = pubFields.map((f) => `${f.label}: ${f.value}`).join('\n')

    items.push({
      id: 'basic-public-key',
      label: '公钥',
      oid: info.publicKey.algorithmOid,
      category: 'basic',
      previewValue: `${info.publicKey.algorithm} (${info.publicKey.size})`,
      fullValue: pubFullLines,
      fields: pubFields,
      rawHex: info.publicKey.modulus || info.publicKey.publicKey,
    })

    // Extensions
    info.extensions.forEach((ext, index) => {
      items.push({
        id: `ext-${index}-${ext.oid}`,
        label: ext.name,
        oid: ext.oid,
        description: ext.description,
        category: 'extension',
        critical: ext.critical,
        previewValue: ext.summary || ext.value.replace(/\s+/g, ' ').slice(0, 80),
        fullValue: ext.value,
        fields: ext.fields,
        asn1Tree: ext.asn1Tree,
        rawHex: ext.rawHex,
        hexDump: ext.hexDump,
        byteLength: ext.byteLength,
      })
    })

    if (info.signatureHex) {
      items.push({
        id: 'basic-signature-value',
        label: '签名值',
        category: 'basic',
        previewValue: info.signatureHex.slice(0, 64) + (info.signatureHex.length > 64 ? '...' : ''),
        fullValue: info.signatureHex,
        fields: [{ label: '签名值 (Hex)', value: info.signatureHex, mono: true }],
        rawHex: info.signatureHex,
      })
    }

    // Fingerprints
    items.push({
      id: 'fp-sha256',
      label: '指纹 (SHA-256)',
      category: 'fingerprint',
      previewValue: info.fingerprints.sha256,
      fullValue: info.fingerprints.sha256,
      fields: [{ label: 'SHA-256', value: info.fingerprints.sha256, mono: true }],
      rawHex: info.fingerprints.sha256,
    })

    items.push({
      id: 'fp-sha1',
      label: '指纹 (SHA-1)',
      category: 'fingerprint',
      previewValue: info.fingerprints.sha1,
      fullValue: info.fingerprints.sha1,
      fields: [{ label: 'SHA-1', value: info.fingerprints.sha1, mono: true }],
      rawHex: info.fingerprints.sha1,
    })

    items.push({
      id: 'fp-md5',
      label: '指纹 (MD5)',
      category: 'fingerprint',
      previewValue: info.fingerprints.md5,
      fullValue: info.fingerprints.md5,
      fields: [{ label: 'MD5', value: info.fingerprints.md5, mono: true }],
      rawHex: info.fingerprints.md5,
    })

    return items
  })

  const extensionCount = computed(() =>
    detailItems.value.filter((item) => item.category === 'extension').length
  )

  const filteredDetailItems = computed(() => {
    const keyword = detailSearch.value.trim().toLowerCase()
    return detailItems.value.filter((item) => {
      if (detailFilter.value === 'basic' && item.category === 'extension') return false
      if (detailFilter.value === 'extension' && item.category !== 'extension') return false
      if (!keyword) return true
      const haystack = [item.label, item.oid || '', item.description || '', item.previewValue, item.fullValue]
        .join(' ')
        .toLowerCase()
      return haystack.includes(keyword)
    })
  })

  const selectedDetail = computed<DetailItem | null>(() => {
    const list = filteredDetailItems.value
    if (!list.length) return null
    return list.find((item) => item.id === selectedDetailId.value) || list[0]
  })

  const activeDetailCopyContent = computed(() => {
    const item = selectedDetail.value
    if (!item) return ''
    if (detailViewMode.value === 'asn1' && item.asn1Tree) return item.asn1Tree
    if (detailViewMode.value === 'hex') return item.hexDump || item.rawHex || item.fullValue
    return item.fullValue
  })

  const quickHighlights = computed(() => {
    if (!certificateInfo.value) return []
    const targets = ['2.5.29.17', '2.5.29.15', '2.5.29.37', '2.5.29.19']
    return targets
      .map((oid) => certificateInfo.value?.extensions.find((ext) => ext.oid === oid))
      .filter((ext): ext is NonNullable<typeof ext> => Boolean(ext))
  })

  function selectDetail(item: DetailItem) {
    selectedDetailId.value = item.id
  }

  // Ensure detailViewMode stays valid when switching items
  watch(selectedDetail, (item) => {
    if (!item) return
    if (detailViewMode.value === 'asn1' && !item.asn1Tree) {
      detailViewMode.value = 'parsed'
    } else if (detailViewMode.value === 'hex' && !item.rawHex && !item.hexDump) {
      detailViewMode.value = 'parsed'
    }
  })

  // Auto-select first item when certificate changes
  watch(detailItems, (items) => {
    if (!items.length) {
      selectedDetailId.value = ''
      return
    }
    if (!items.some((i) => i.id === selectedDetailId.value)) {
      selectedDetailId.value = items[0].id
      detailViewMode.value = 'parsed'
    }
  })

  // Live re-parse when switching industry template
  watch(selectedIndustry, (industry) => {
    if (!certificateInfo.value?.raw.pem) return
    try {
      certificateInfo.value = parseCertificate(certificateInfo.value.raw.pem, industry)
    } catch {
      // Keep current parsed certificate if re-parse fails
    }
  })

  // Functions
  const parseCert = () => {
    uploadVersion++
    errorMessage.value = ''
    certificateInfo.value = null
    try {
      if (!input.value.trim()) throw new Error('请输入内容')
      certificateInfo.value = parseCertificate(input.value.trim(), selectedIndustry.value)
      showInput.value = false
      toast({ title: '解析成功', variant: 'success' })
    } catch (e: any) {
      errorMessage.value = e.message
      toast({ title: '解析失败', description: e.message, variant: 'error' })
    }
  }

  const loadSampleCert = () => {
    uploadVersion++
    inputMode.value = 'text'
    fileName.value = ''
    input.value = SAMPLE_SM2_CERT_PEM
    parseCert()
  }

  const handleFileUpload = async (file: File) => {
    if (!file) return
    const currentVersion = ++uploadVersion
    errorMessage.value = ''
    if (file.size > 5 * 1024 * 1024) {
      const msg = '证书文件大小不能超过 5 MB'
      errorMessage.value = msg
      toast({ title: '文件过大', description: msg, variant: 'error' })
      return
    }
    fileName.value = file.name
    try {
      const parsed = await parseCertificateFromFile(file, selectedIndustry.value)
      if (currentVersion !== uploadVersion) return
      certificateInfo.value = parsed
      showInput.value = false
      toast({ title: '文件解析成功', variant: 'success' })
    } catch (e: any) {
      if (currentVersion !== uploadVersion) return
      errorMessage.value = e.message
      toast({ title: '解析失败', description: e.message, variant: 'error' })
    }
  }

  const clearAll = () => {
    uploadVersion++
    input.value = ''
    certificateInfo.value = null
    fileName.value = ''
    errorMessage.value = ''
    selectedDetailId.value = ''
    detailSearch.value = ''
    detailFilter.value = 'all'
    detailViewMode.value = 'parsed'
    showInput.value = true
  }

  const copyText = async (text: string, label: string) => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast({ title: '已复制', description: label, variant: 'success' })
    } catch {
      toast({ title: '复制失败', description: '无法访问剪贴板', variant: 'error' })
    }
  }

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  }

  const openInGmChecker = () => {
    if (!certificateInfo.value?.raw.pem) return
    setCertHandoffPem(certificateInfo.value.raw.pem)
    void router.push('/tools/certificate-gm-check')
  }

  onMounted(() => {
    const handoffPem = consumeCertHandoffPem()
    if (handoffPem) {
      inputMode.value = 'text'
      fileName.value = ''
      input.value = handoffPem
      try {
        certificateInfo.value = parseCertificate(handoffPem, selectedIndustry.value)
        showInput.value = false
      } catch (e: any) {
        errorMessage.value = e?.message || String(e)
      }
    }
  })

  return {
    input,
    inputMode,
    showInput,
    certificateInfo,
    errorMessage,
    activeTab,
    fileName,
    selectedDetail,
    selectedDetailId,
    detailViewMode,
    detailFilter,
    detailSearch,
    tabs,
    validityStatus,
    validityHint,
    isValidCert,
    isSM2,
    detailItems,
    filteredDetailItems,
    extensionCount,
    activeDetailCopyContent,
    quickHighlights,
    selectDetail,
    parseCert,
    loadSampleCert,
    handleFileUpload,
    clearAll,
    copyText,
    formatDate,
    openInGmChecker,
    selectedIndustry,
    industryOptions: INDUSTRY_OPTIONS,
  }
}
