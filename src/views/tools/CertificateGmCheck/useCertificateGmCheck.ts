import { ref, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '@/composables/useToast'
import {
  checkCertificateGmAsync,
  checkCertificateGmFromFile,
  generateGmSampleCertificate,
  GM_PROFILE_OPTIONS,
  GM_CATEGORY_LABELS,
  GM_SAMPLE_PRESET_LIST,
  type GmStandardVersion,
  type GmCertProfileInput,
  type GmCheckReport,
  type GmCheckItem,
  type GmCheckStatus,
  type GmCheckCategory,
  type GmSamplePreset,
} from '@/utils/certificateGmCheck'
import { type CertificateDnEntry } from '@/utils/certificateViewer'

function formatEntriesActualOrder(entries: CertificateDnEntry[]): string {
  return entries.map((e) => `${e.shortName || e.label}=${e.value}`).join(', ')
}

export const CERT_HANDOFF_STORAGE_KEY = '996-tools:cert-handoff'

export function setCertHandoffPem(pem: string) {
  try {
    sessionStorage.setItem(
      CERT_HANDOFF_STORAGE_KEY,
      JSON.stringify({ pem, ts: Date.now() })
    )
  } catch {
    // Ignore storage errors in private mode
  }
}

export function consumeCertHandoffPem(): string | null {
  try {
    const raw = sessionStorage.getItem(CERT_HANDOFF_STORAGE_KEY)
    if (!raw) return null
    sessionStorage.removeItem(CERT_HANDOFF_STORAGE_KEY)
    const parsed = JSON.parse(raw)
    if (parsed?.pem && typeof parsed.pem === 'string' && Date.now() - Number(parsed.ts || 0) < 60000) {
      return parsed.pem
    }
  } catch {
    // Ignore malformed handoff payload
  }
  return null
}

export function useCertificateGmCheck() {
  const { toast } = useToast()
  const router = useRouter()
  let taskVersion = 0

  const input = ref('')
  const inputMode = ref<'text' | 'file'>('text')
  const fileName = ref('')
  const uploadedFile = ref<File | null>(null)

  const standardVersion = ref<GmStandardVersion>('2023')
  const selectedProfile = ref<GmCertProfileInput>('auto')
  const showIssuerPanel = ref(false)
  const issuerInput = ref('')
  const sm2UserId = ref('1234567812345678')

  const report = ref<GmCheckReport | null>(null)
  const errorMessage = ref('')
  const isChecking = ref(false)

  const statusFilter = ref<'all' | GmCheckStatus>('all')
  const searchQuery = ref('')
  const selectedItemId = ref<string>('')

  const filteredItems = computed<GmCheckItem[]>(() => {
    if (!report.value) return []
    const kw = searchQuery.value.trim().toLowerCase()
    return report.value.items.filter((item) => {
      if (statusFilter.value !== 'all' && item.status !== statusFilter.value) return false
      if (!kw) return true
      const hay = [
        item.title,
        item.field,
        item.clause,
        item.expected,
        item.actual,
        item.message,
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(kw)
    })
  })

  const groupedItems = computed(() => {
    const order: GmCheckCategory[] = [
      'structure',
      'basic',
      'subject-structure',
      'required-ext',
      'criticality',
      'optional-ext',
      'chain-crypto',
    ]
    return order
      .map((cat) => ({
        category: cat,
        label: GM_CATEGORY_LABELS[cat],
        items: filteredItems.value.filter((i) => i.category === cat),
      }))
      .filter((g) => g.items.length > 0)
  })

  const selectedItem = computed<GmCheckItem | null>(() => {
    const list = filteredItems.value
    if (!list.length) return null
    return list.find((i) => i.id === selectedItemId.value) || list[0]
  })

  watch(filteredItems, (list) => {
    if (!list.length) {
      selectedItemId.value = ''
      return
    }
    if (!list.some((i) => i.id === selectedItemId.value)) {
      const firstIssue = list.find((i) => i.status === 'fail' || i.status === 'warn')
      selectedItemId.value = (firstIssue || list[0]).id
    }
  })

  async function runCheck(silent = false) {
    const currentTask = ++taskVersion
    errorMessage.value = ''

    const hasFile = inputMode.value === 'file' && uploadedFile.value
    const hasText = input.value.trim().length > 0
    const fallbackPem = report.value?.certificateInfo.raw.pem || ''

    if (!hasFile && !hasText && !fallbackPem) {
      if (!silent) {
        errorMessage.value = '请先粘贴证书内容或上传证书文件'
      }
      return
    }

    isChecking.value = true
    try {
      const opts = {
        standardVersion: standardVersion.value,
        profile: selectedProfile.value,
        issuerInput: issuerInput.value.trim() || undefined,
        userId: sm2UserId.value.trim() || '1234567812345678',
      }
      const res = hasFile
        ? await checkCertificateGmFromFile(uploadedFile.value!, opts)
        : await checkCertificateGmAsync(hasText ? input.value.trim() : fallbackPem, opts)

      if (currentTask !== taskVersion) return
      report.value = res
      if (!silent) {
        toast({
          title: '国密检测完成',
          description: `${res.profileLabel} · 符合 ${res.counts.pass} 项 / 不符合 ${res.counts.fail} 项`,
          variant: res.counts.fail > 0 ? 'warning' : 'success',
        })
      }
    } catch (e: any) {
      if (currentTask !== taskVersion) return
      report.value = null
      errorMessage.value = e?.message || String(e)
      if (!silent) {
        toast({ title: '检测失败', description: errorMessage.value, variant: 'error' })
      }
    } finally {
      if (currentTask === taskVersion) {
        isChecking.value = false
      }
    }
  }

  // 切换规范版本或检测类型时自动实时重检
  watch([standardVersion, selectedProfile], () => {
    if (report.value || input.value.trim() || uploadedFile.value) {
      void runCheck(true)
    }
  })

  async function handleFileUpload(file: File) {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      const msg = '证书文件大小不能超过 5 MB'
      errorMessage.value = msg
      toast({ title: '文件过大', description: msg, variant: 'error' })
      return
    }
    uploadedFile.value = file
    fileName.value = file.name
    inputMode.value = 'file'
    await runCheck(false)
  }

  async function handleIssuerFileUpload(file: File) {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: '签发者证书文件超过 5 MB', variant: 'error' })
      return
    }
    try {
      const buf = await file.arrayBuffer()
      const bytes = new Uint8Array(buf)
      if (bytes.length > 0 && bytes[0] === 0x30) {
        const b64 = btoa(String.fromCharCode(...bytes))
        const lines = b64.match(/.{1,64}/g)?.join('\n') || b64
        issuerInput.value = `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----`
      } else {
        issuerInput.value = new TextDecoder('utf-8').decode(bytes)
      }
      showIssuerPanel.value = true
      if (report.value || input.value.trim() || uploadedFile.value) {
        await runCheck(false)
      }
    } catch (e: any) {
      toast({ title: '读取签发者证书失败', description: e?.message, variant: 'error' })
    }
  }

  async function loadSample(presetKey: GmSamplePreset['key']) {
    const sample = generateGmSampleCertificate(presetKey)
    inputMode.value = 'text'
    uploadedFile.value = null
    fileName.value = ''
    input.value = sample.certPem
    issuerInput.value = sample.issuerPem || ''
    showIssuerPanel.value = Boolean(sample.issuerPem)
    selectedProfile.value = sample.profile
    statusFilter.value = 'all'
    searchQuery.value = ''
    await runCheck(true)
    toast({ title: '已加载示例证书', description: sample.label, variant: 'success' })
  }

  function clearAll() {
    taskVersion++
    input.value = ''
    uploadedFile.value = null
    fileName.value = ''
    issuerInput.value = ''
    report.value = null
    errorMessage.value = ''
    statusFilter.value = 'all'
    searchQuery.value = ''
    selectedItemId.value = ''
  }

  function selectProfileFromMatrix(profile: GmCertProfileInput) {
    selectedProfile.value = profile
  }

  function openInCertificateViewer() {
    if (!report.value?.certificateInfo.raw.pem) return
    setCertHandoffPem(report.value.certificateInfo.raw.pem)
    void router.push('/tools/certificate-viewer')
  }

  function buildMarkdownReport(): string {
    if (!report.value) return ''
    const r = report.value
    const info = r.certificateInfo
    const statusMap: Record<GmCheckStatus, string> = {
      pass: '符合',
      warn: '告警/建议',
      fail: '不符合',
      optional: '可选未含',
      info: '提示',
    }
    const verdictText =
      r.overallStatus === 'compliant'
        ? '符合规范'
        : r.overallStatus === 'warning'
          ? '基本符合（存在建议项）'
          : '不符合规范'

    const lines: string[] = [
      `# 国密数字证书合规检测报告 (GM/T 0015-${r.standardVersion})`,
      '',
      `- **检测结论**：${verdictText}`,
      `- **检测模板**：${r.profileLabel}（${r.tableRef}）`,
      `- **证书主体**：${formatEntriesActualOrder(info.subjectEntries) || '-'}`,
      `- **证书颁发者**：${formatEntriesActualOrder(info.issuerEntries) || '-'}`,
      `- **序列号 (Hex)**：\`${info.serialNumber}\``,
      `- **签名 / 公钥算法**：${info.signatureAlgorithm} / ${info.publicKey.algorithm} (${info.publicKey.size})`,
      `- **统计摘要**：符合 ${r.counts.pass} 项 · 告警 ${r.counts.warn} 项 · 不符合 ${r.counts.fail} 项 · 可选未含 ${r.counts.optional} 项`,
      '',
      '## 逐项检测明细',
      '',
      '| 状态 | 检测项 | 标准条款 | 字段 / OID | 实测值 | 结论说明 |',
      '| --- | --- | --- | --- | --- | --- |',
    ]

    for (const item of r.items) {
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
      lines.push(
        `| ${statusMap[item.status]} | ${esc(item.title)} | ${esc(item.clause)} | \`${esc(item.field)}\` | ${esc(item.actual)} | ${esc(item.message)} |`
      )
    }

    return lines.join('\n')
  }

  async function copyMarkdownReport() {
    const md = buildMarkdownReport()
    if (!md) return
    try {
      await navigator.clipboard.writeText(md)
      toast({ title: '已复制 Markdown 检测报告', variant: 'success' })
    } catch {
      toast({ title: '复制失败', description: '无法访问剪贴板', variant: 'error' })
    }
  }

  onMounted(() => {
    const handoffPem = consumeCertHandoffPem()
    if (handoffPem) {
      inputMode.value = 'text'
      input.value = handoffPem
      void runCheck(true)
    }
  })

  return {
    input,
    inputMode,
    fileName,
    standardVersion,
    selectedProfile,
    showIssuerPanel,
    issuerInput,
    sm2UserId,
    report,
    errorMessage,
    isChecking,
    statusFilter,
    searchQuery,
    selectedItemId,
    selectedItem,
    filteredItems,
    groupedItems,
    profileOptions: GM_PROFILE_OPTIONS,
    samplePresets: GM_SAMPLE_PRESET_LIST,
    runCheck,
    handleFileUpload,
    handleIssuerFileUpload,
    loadSample,
    clearAll,
    selectProfileFromMatrix,
    openInCertificateViewer,
    copyMarkdownReport,
  }
}
