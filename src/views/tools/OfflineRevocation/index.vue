<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Download, Search, ShieldCheck, Upload, X } from 'lucide-vue-next'
import BaseButton from '@/components/ui/BaseButton.vue'
import PkiMaterialInput from '@/components/crypto/PkiMaterialInput.vue'
import EncodedOutput from '@/components/crypto/EncodedOutput.vue'
import CrlInspectionTable from '@/components/crypto/CrlInspectionTable.vue'
import { decodeMaterial } from '@/utils/crypto/material-format'
import { downloadBlob } from '@/utils/download'
import type { RevocationArtifact, RevocationInput, RevocationResult } from '@/utils/pki/revocation'

const MAX_CRL_FILE_BYTES = 100 * 1024 * 1024

const props = defineProps<{ signatureOnly?: boolean }>()
const { locale, t } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const initial = (mode: RevocationInput['mode'] = props.signatureOnly ? 'crl-verify' : 'request-create'): RevocationInput => ({
  mode, target: '', issuer: '', responder: '', privateKey: '', password: '', request: '', response: '', crl: '',
  hashAlgorithm: 'SHA-256', nonce: true, status: 'good',
  thisUpdate: new Date(Date.now() - 60000).toISOString(),
  nextUpdate: new Date(Date.now() + 86400000).toISOString(),
  revocationTime: new Date(Date.now() - 3600000).toISOString(),
  reason: 0, userId: '1234567812345678', certificateUserId: '1234567812345678',
})
const form = reactive(initial())
const crlBinaryBytes = shallowRef<Uint8Array | undefined>()
const busy = ref(false), error = ref('')
const result = shallowRef<RevocationResult>()
const epoch = ref(0)
let worker: Worker | undefined, version = 0, dropVersion = 0

const crlInput = ref<InstanceType<typeof PkiMaterialInput>>()
const issuerInput = ref<InstanceType<typeof PkiMaterialInput>>()
const targetInput = ref<InstanceType<typeof PkiMaterialInput>>()
const panelDragging = ref(false)
const modes = [
  ['request-create', '制作 OCSP 请求', 'Create OCSP request'],
  ['request-inspect', '解析 OCSP 请求', 'Inspect OCSP request'],
  ['response-create', '构造离线测试响应', 'Create offline test response'],
  ['response-verify', '解析并校验 OCSP 响应', 'Inspect and verify OCSP response'],
  ['crl-inspect', '解析并校验 CRL', 'Inspect and verify CRL'],
]
const needRequest = computed(() => ['request-inspect', 'response-create', 'response-verify'].includes(form.mode))
const needTarget = computed(() => ['request-create', 'response-verify', 'crl-inspect'].includes(form.mode))
const needResponder = computed(() => ['response-create', 'response-verify'].includes(form.mode))
const crlMode = computed(() => form.mode === 'crl-inspect' || form.mode === 'crl-verify')
const hasCrlInput = computed(() => Boolean(crlBinaryBytes.value?.length || form.crl.trim()))

const crlPage = ref(0), pageSize = 25
const crlSearch = ref('')
const totalRevokedCount = computed(() => Number(result.value?.details?.revokedCount ?? result.value?.crlEntries?.length ?? 0))
const loadedEntries = computed(() => result.value?.crlEntries ?? [])
const filteredEntries = computed(() => {
  const list = loadedEntries.value
  const q = crlSearch.value.trim().toLowerCase().replace(/[\s:]/g, '')
  if (!q) return list
  return list.filter(entry => entry.serial.toLowerCase().includes(q))
})
const entryCount = computed(() => filteredEntries.value.length)
const pageEntries = computed(() => filteredEntries.value.slice(crlPage.value * pageSize, (crlPage.value + 1) * pageSize))
watch([result, crlSearch], () => { crlPage.value = 0 })

const readingCrl = ref(false), readingIssuer = ref(false), readingTarget = ref(false)
const readingFiles = computed(() => readingCrl.value || readingIssuer.value || readingTarget.value)
const actionLabel = computed(() => crlMode.value ? (form.issuer.trim() ? tr('解析并验签', 'Inspect and verify') : tr('解析 CRL', 'Inspect CRL')) : tr('运行', 'Run'))

function cancel() { version++; worker?.terminate(); worker = undefined; busy.value = false }
function reset(mode?: RevocationInput['mode']) {
  dropVersion++; panelDragging.value = false; cancel(); epoch.value++
  Object.assign(form, initial(mode))
  crlBinaryBytes.value = undefined
  crlSearch.value = ''
  error.value = ''; result.value = undefined
}
function clear() { reset(crlMode.value ? form.mode : undefined) }
watch(() => props.signatureOnly, () => reset())
watch(() => form.mode, () => {
  dropVersion++; panelDragging.value = false; cancel(); epoch.value++
  crlBinaryBytes.value = undefined; crlSearch.value = ''; error.value = ''; result.value = undefined
})
watch(form, () => { result.value = undefined }, { deep: true })
watch(crlBinaryBytes, () => { result.value = undefined })
watch(readingFiles, reading => { if (reading) { error.value = ''; result.value = undefined } }, { flush: 'sync' })
onBeforeUnmount(() => { dropVersion++; panelDragging.value = false; cancel(); crlBinaryBytes.value = undefined; Object.assign(form, initial()) })

function onCrlMaterialImported() {
  if (crlMode.value && hasCrlInput.value && !readingFiles.value && !busy.value) execute()
}
function hasDraggedFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files') || !!event.dataTransfer?.files?.length
}

/** Step through ASN.1 tag+length header in a small prefix slice without requiring the full multi-MB content! */
function peekTlvHeader(bytes: Uint8Array, pos: number): { tag: number; valueStart: number; end: number } | null {
  if (pos + 2 > bytes.length) return null
  const tag = bytes[pos++]
  if ((tag & 0x1f) === 0x1f) return null
  const lenByte = bytes[pos++]
  let len = lenByte
  if (lenByte >= 0x80) {
    const width = lenByte & 0x7f
    if (width === 0 || width > 4 || pos + width > bytes.length) return null
    len = 0
    for (let i = 0; i < width; i++) len = len * 256 + bytes[pos++]
  }
  return { tag, valueStart: pos, end: pos + len }
}

/** O(1) 4 KB header peek to classify CRL vs Certificate without reading or parsing multi-MB files! */
async function classifyMaterialFile(file: File): Promise<'crl' | 'cert'> {
  const ext = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? ''
  if (ext === '.crl') return 'crl'
  if (file.size === 0 || file.size > MAX_CRL_FILE_BYTES) return ext === '.cer' || ext === '.crt' ? 'cert' : 'crl'
  try {
    const headBytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes).trimStart()
    if (/^-----BEGIN [A-Z0-9 -]*CRL-----/.test(headText)) return 'crl'
    if (/^-----BEGIN (?:TRUSTED )?CERTIFICATE-----/.test(headText)) return 'cert'

    let derPrefix: Uint8Array | null = null
    if (headBytes[0] === 0x30) {
      derPrefix = headBytes
    } else {
      let body = headText
      if (body.startsWith('-----BEGIN ')) {
        const nl = body.indexOf('\n')
        body = nl >= 0 ? body.slice(nl + 1) : ''
      }
      const endIdx = body.indexOf('-----END ')
      if (endIdx >= 0) body = body.slice(0, endIdx)
      const compact = body.replace(/\s+/g, '')
      if (/^[0-9a-fA-F]{32,}$/.test(compact) && compact.slice(0, 2) === '30') {
        const hexSlice = compact.slice(0, Math.min(512, compact.length & ~1))
        derPrefix = decodeMaterial(hexSlice, 'hex')
      } else {
        const b64Clean = compact.replace(/[^A-Za-z0-9+/]/g, '')
        const quadLen = Math.min(512, b64Clean.length - (b64Clean.length % 4))
        if (quadLen >= 16) {
          const bin = atob(b64Clean.slice(0, quadLen))
          derPrefix = Uint8Array.from(bin, ch => ch.charCodeAt(0))
        }
      }
    }

    if (derPrefix && derPrefix[0] === 0x30) {
      const outer = peekTlvHeader(derPrefix, 0)
      const tbs = outer ? peekTlvHeader(derPrefix, outer.valueStart) : null
      if (tbs && tbs.tag === 0x30) {
        const child0 = peekTlvHeader(derPrefix, tbs.valueStart)
        if (child0) {
          // X.509 v2/v3 Certificate starts TBSCertificate with [0] EXPLICIT version (0xA0)
          if (child0.tag === 0xa0) return 'cert'
          const child1 = peekTlvHeader(derPrefix, child0.end)
          const child2 = child1 ? peekTlvHeader(derPrefix, child1.end) : null
          const child3 = child2 ? peekTlvHeader(derPrefix, child2.end) : null
          // CRL v2: version (0x02), signature (0x30), issuer (0x30), thisUpdate (0x17 / 0x18)
          if (child0.tag === 0x02 && (child3?.tag === 0x17 || child3?.tag === 0x18)) return 'crl'
          // CRL v1: signature (0x30), issuer (0x30), thisUpdate (0x17 / 0x18)
          if (child0.tag === 0x30 && (child2?.tag === 0x17 || child2?.tag === 0x18)) return 'crl'
          // Certificate v1: serial (0x02), signature (0x30), issuer (0x30), validity (0x30)
          if (child0.tag === 0x02 && child1?.tag === 0x30 && child2?.tag === 0x30 && child3?.tag === 0x30) return 'cert'
        }
      }
    }
  } catch { /* Fall back to file extension. */ }
  return ext === '.cer' || ext === '.crt' ? 'cert' : 'crl'
}

async function importDroppedMaterials(files: File[]) {
  if (!files.length || busy.value || !crlMode.value) return
  error.value = ''
  if (files.length > 2) {
    error.value = tr('最多同时拖入 2 个文件（CRL 与签发者 CA 证书）', 'Drop at most 2 files at once (CRL and issuer CA certificate)')
    return
  }
  const currentDrop = ++dropVersion
  if (files.length === 1) {
    const kind = await classifyMaterialFile(files[0])
    if (currentDrop !== dropVersion) return
    await (kind === 'cert' ? issuerInput.value?.importFiles(files) : crlInput.value?.importFiles(files))
    return
  }
  const kinds = await Promise.all(files.map(classifyMaterialFile))
  if (currentDrop !== dropVersion) return
  const crlIndex = kinds.indexOf('crl'), certIndex = kinds.indexOf('cert')
  if (crlIndex < 0 || certIndex < 0) {
    error.value = kinds[0] === 'cert'
      ? tr('请拖入 1 个 CRL 文件和 1 个签发者 CA 证书文件，不支持同时导入多张 CA 证书', 'Drop one CRL file and one issuer CA certificate, not multiple CA certificates')
      : tr('请一次拖入 1 个 CRL 文件（可同时附带 1 个签发者 CA 证书）', 'Drop one CRL file at a time (optionally together with one issuer CA certificate)')
    return
  }
  await Promise.all([
    crlInput.value?.importFiles([files[crlIndex]]),
    issuerInput.value?.importFiles([files[certIndex]]),
  ])
}
function onWorkspaceDragOver(event: DragEvent) {
  if (!crlMode.value || !hasDraggedFiles(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = busy.value ? 'none' : 'copy'
}
function onWorkspaceDrop(event: DragEvent) {
  if (!crlMode.value || !hasDraggedFiles(event)) return
  event.preventDefault()
  panelDragging.value = false
  if (!busy.value) void importDroppedMaterials(Array.from(event.dataTransfer?.files ?? []))
}
function onPanelDragOver(event: DragEvent) {
  if (!crlMode.value || !hasDraggedFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  if (busy.value) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
    panelDragging.value = false
    return
  }
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  panelDragging.value = true
}
function onPanelDragLeave(event: DragEvent) {
  const panel = event.currentTarget as HTMLElement
  const related = event.relatedTarget as Node | null
  if (!related || !panel.contains(related)) panelDragging.value = false
}
function onPanelDrop(event: DragEvent) {
  if (!crlMode.value || !hasDraggedFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  panelDragging.value = false
  if (!busy.value) void importDroppedMaterials(Array.from(event.dataTransfer?.files ?? []))
}
function execute() {
  if (busy.value || readingFiles.value || (crlMode.value && !hasCrlInput.value)) return
  error.value = ''; result.value = undefined; crlSearch.value = ''
  if ((!crlMode.value || form.issuer.trim()) && (!window.isSecureContext || !crypto.subtle)) {
    error.value = tr('请通过 HTTPS 或 localhost 打开此工具', 'Open this tool over HTTPS or localhost')
    return
  }
  busy.value = true
  const current = ++version
  try {
    worker = new Worker(new URL('../../../workers/revocation.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = event => {
      if (current !== version) return
      if (event.data.error) error.value = event.data.error
      else result.value = event.data.result
      cancel()
    }
    worker.onerror = () => {
      if (current === version) {
        error.value = tr('本地处理失败，请检查输入材料与浏览器支持', 'Local processing failed; check materials and browser support')
        cancel()
      }
    }
    const payload: RevocationInput = {
      ...form,
      ...(crlMode.value && crlBinaryBytes.value ? { crlBytes: crlBinaryBytes.value } : {}),
    }
    worker.postMessage(payload)
  } catch (reason) { error.value = (reason as Error).message; cancel() }
}
function download(artifact: RevocationArtifact) { downloadBlob(new Blob([decodeMaterial(artifact.hex, 'hex').slice().buffer]), artifact.filename) }
function useRequest(artifact: RevocationArtifact) { form.request = artifact.hex; form.mode = 'response-create' }
const labels: Record<string, [string, string]> = {
  certificateError: ['签发者证书读取失败', 'Issuer certificate error'], policyError: ['CRL 使用条件检查', 'CRL applicability check'],
  signatureValid: ['签名有效', 'Signature valid'], authorized: ['签发者授权', 'Issuer authorization'], bindingValid: ['CertID 绑定', 'CertID binding'], nonceMatches: ['Nonce 绑定', 'Nonce binding'], noncePresent: ['请求含 Nonce', 'Request has nonce'], timeValid: ['时间检查', 'Time checks'], responder: ['响应者', 'Responder'], producedAt: ['响应生成时间', 'Produced at'], authorizationError: ['授权错误', 'Authorization error'], freshness: ['新鲜度范围', 'Freshness scope'], scope: ['校验范围', 'Verification scope'], warning: ['结果说明', 'Result note'], nonce: ['Nonce（Hex）', 'Nonce (Hex)'], signedRequest: ['请求附带签名', 'Signed request'], requestSignature: ['请求签名校验', 'Request signature check'], issuer: ['签发者', 'Issuer'], thisUpdate: ['本次更新时间', 'This update'], nextUpdate: ['下次更新时间', 'Next update'], revokedCount: ['吊销条目数', 'Revoked entry count'], targetSerial: ['目标序号（Hex）', 'Target serial (Hex)'], listed: ['目标列入此 CRL', 'Target listed in this CRL'], revocationTime: ['吊销时间', 'Revocation time'], reason: ['吊销原因代码', 'Reason code'], hashAlgorithm: ['CertID 摘要算法', 'CertID hash'], issuerNameHash: ['签发者名称摘要', 'Issuer name hash'], issuerKeyHash: ['签发者公钥摘要', 'Issuer key hash'], serialNumber: ['证书序号（Hex）', 'Serial number (Hex)'], status: ['响应声明状态', 'Asserted status'],
}
function display(value: unknown) {
  if (typeof value === 'boolean') return value ? tr('是', 'Yes') : tr('否', 'No')
  const text = String(value ?? ''), split = text.indexOf(' / ')
  if (split >= 0 && /[\u3400-\u9fff]/.test(text.slice(0, split))) return tr(text.slice(0, split), text.slice(split + 3))
  if (['good', 'revoked', 'unknown'].includes(text)) return ({ good: tr('good（响应声明未吊销）', 'good (asserted by responder)'), revoked: tr('revoked（响应声明已吊销）', 'revoked (asserted by responder)'), unknown: tr('unknown（状态未知）', 'unknown') })[text]
  return text
}
const fields = computed(() => Object.entries(result.value?.details ?? {}).filter(([key, value]) => key !== 'valid' && !Array.isArray(value) && value !== undefined && value !== '').map(([key, value]) => ({ key, label: labels[key] ? tr(...labels[key]) : key, value: display(value) })))
const records = computed(() => (result.value?.details.responses ?? result.value?.details.requests ?? []) as Record<string, unknown>[])
</script>

<template>
  <section class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0 min-w-0" @dragenter="onWorkspaceDragOver" @dragover="onWorkspaceDragOver" @drop="onWorkspaceDrop">
    <header class="flex-none space-y-1.5">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 class="text-xl font-semibold leading-tight">{{ signatureOnly ? t('tools.crlVerify.title') : tr('离线 OCSP / CRL', 'Offline OCSP / CRL') }}</h1>
          <p class="text-xs sm:text-sm text-muted-foreground">{{ signatureOnly ? t('tools.crlVerify.description') : tr('制作 OCSP 请求，按请求签发测试响应，或校验已有响应与 CRL。所有材料由你提供。', 'Create OCSP requests, sign test responses, or verify imported responses and CRLs using your own materials.') }}</p>
        </div>
        <p class="inline-flex items-center gap-1.5 text-xs sm:text-sm text-primary shrink-0"><ShieldCheck class="w-4 h-4 shrink-0" />{{ signatureOnly ? tr('文件仅在浏览器本地处理', 'Files are processed locally in your browser') : tr('纯前端处理，不连接 OCSP、CRL 或 AIA 服务', 'Local browser processing; no OCSP, CRL or AIA service connections') }}</p>
      </div>
      <p v-if="!crlMode" class="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-1.5 text-xs">{{ tr('生成的 OCSP 响应仅用于离线测试，good / revoked / unknown 由你指定，不代表真实在线吊销状态。签名有效也不等于系统信任或实时有效。', 'Generated OCSP responses are offline test materials. You choose good / revoked / unknown; these are not live revocation results. A valid signature does not establish system trust or current status.') }}</p>
    </header>
    <div class="flex-1 min-h-0 grid gap-4 items-stretch" :class="crlMode ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : 'lg:grid-cols-2'">
      <form class="rounded-lg border bg-card p-4 md:p-5 space-y-4 min-w-0 min-h-0 lg:overflow-y-auto lg:h-full scrollbar-thin" @submit.prevent="execute">
        <fieldset :key="epoch" :disabled="busy" class="space-y-4 min-w-0">
          <label v-if="!signatureOnly" class="block text-sm space-y-2"><span>{{ tr('操作', 'Operation') }}</span><select v-model="form.mode" :aria-label="tr('操作', 'Operation')" class="tool-input"><option v-for="mode in modes" :key="mode[0]" :value="mode[0]">{{ tr(mode[1], mode[2]) }}</option></select></label>
          <template v-if="crlMode">
            <PkiMaterialInput
              ref="crlInput"
              v-model="form.crl"
              v-model:reading="readingCrl"
              v-model:binary-bytes="crlBinaryBytes"
              label="CRL"
              header="X509 CRL"
              file-accept=".crl,.der,.pem,.txt"
              :max-bytes="MAX_CRL_FILE_BYTES"
              :multi-drop="importDroppedMaterials"
              @imported="onCrlMaterialImported"
            />
            <PkiMaterialInput ref="issuerInput" v-model="form.issuer" v-model:reading="readingIssuer" :label="tr('签发者 CA 证书', 'Issuer CA certificate')" header="CERTIFICATE" file-accept=".cer,.crt,.pem,.der" optional :multi-drop="importDroppedMaterials" @imported="onCrlMaterialImported" />
            <details v-if="!signatureOnly" class="text-sm"><summary class="cursor-pointer text-muted-foreground">{{ tr('查询目标证书的吊销记录（可选）', 'Look up a certificate in this CRL (optional)') }}</summary>
              <PkiMaterialInput ref="targetInput" v-model="form.target" v-model:reading="readingTarget" class="mt-3" :label="tr('目标证书', 'Target certificate')" header="CERTIFICATE" file-accept=".cer,.crt,.pem,.der" optional @imported="onCrlMaterialImported" />
            </details>
          </template>
          <template v-else>
            <PkiMaterialInput v-if="needTarget" v-model="form.target" :label="tr('目标证书', 'Target certificate')" header="CERTIFICATE" :optional="form.mode !== 'request-create'" />
            <PkiMaterialInput v-if="form.mode !== 'request-inspect'" v-model="form.issuer" :label="tr('签发者 CA 证书', 'Issuer CA certificate')" header="CERTIFICATE" />
          </template>
          <PkiMaterialInput v-if="needRequest" v-model="form.request" :label="tr('OCSP 请求', 'OCSP request')" header="OCSP REQUEST" />
          <template v-if="form.mode === 'request-create'">
            <label class="block text-sm space-y-2"><span>{{ tr('CertID 摘要算法', 'CertID hash') }}</span><select v-model="form.hashAlgorithm" class="tool-input"><option>SHA-256</option><option>SHA-1</option></select></label>
            <label class="flex items-center gap-2 text-sm"><input v-model="form.nonce" type="checkbox" />{{ tr('添加随机 32 字节 Nonce', 'Include a random 32-byte nonce') }}</label>
          </template>
          <PkiMaterialInput v-if="needResponder" v-model="form.responder" :label="tr('响应者证书', 'Responder certificate')" header="CERTIFICATE" optional :hint="form.mode === 'response-create' ? tr('留空使用签发者；委托响应者需直接由该 CA 签发并具有 OCSP Signing EKU', 'Leave empty to use issuer; delegated responder must be directly issued by this CA with OCSP Signing EKU') : tr('可留空，从响应内嵌证书及签发者中匹配', 'Optional; otherwise match embedded certificates and issuer')" />
          <template v-if="form.mode === 'response-create'">
            <PkiMaterialInput v-model="form.privateKey" :label="tr('响应签名私钥', 'Response signing private key')" header="PRIVATE KEY" :hint="tr('SM2 / RSA / ECDSA；PKCS#8、加密 PKCS#8、PKCS#1、SEC1', 'SM2 / RSA / ECDSA; PKCS#8, encrypted PKCS#8, PKCS#1 or SEC1')" />
            <label class="block text-sm space-y-2"><span>{{ tr('私钥口令', 'Private key password') }}</span><input v-model="form.password" type="password" autocomplete="off" class="tool-input" /></label>
            <label class="block text-sm space-y-2"><span>{{ tr('测试响应状态（应用于请求中全部 CertID）', 'Test response status (all requested CertIDs)') }}</span><select v-model="form.status" class="tool-input"><option value="good">good</option><option value="revoked">revoked</option><option value="unknown">unknown</option></select></label>
            <label class="block text-sm space-y-2"><span>thisUpdate (ISO 8601)</span><input v-model="form.thisUpdate" required class="tool-input" /></label>
            <label class="block text-sm space-y-2"><span>{{ tr('nextUpdate（ISO 8601，可选）', 'nextUpdate (ISO 8601, optional)') }}</span><input v-model="form.nextUpdate" class="tool-input" /></label>
            <template v-if="form.status === 'revoked'">
              <label class="block text-sm space-y-2"><span>{{ tr('吊销时间（ISO 8601）', 'Revocation time (ISO 8601)') }}</span><input v-model="form.revocationTime" required class="tool-input" /></label>
              <label class="block text-sm space-y-2"><span>{{ tr('吊销原因', 'Revocation reason') }}</span><select v-model.number="form.reason" class="tool-input"><option :value="-1">{{ tr('省略原因', 'Omit reason') }}</option><option :value="0">0 · unspecified</option><option :value="1">1 · keyCompromise</option><option :value="2">2 · cACompromise</option><option :value="3">3 · affiliationChanged</option><option :value="4">4 · superseded</option><option :value="5">5 · cessationOfOperation</option><option :value="6">6 · certificateHold</option><option :value="8">8 · removeFromCRL</option><option :value="9">9 · privilegeWithdrawn</option><option :value="10">10 · aACompromise</option></select></label>
            </template>
            <p class="text-xs text-muted-foreground">{{ tr('请求中的 CertID 和 Nonce 将原样绑定到响应。必须拥有匹配的签发者或授权响应者私钥；不会替未知 CA 伪造响应。材料与口令仅保存在当前页面内存。', 'CertIDs and nonce remain bound to the request. A matching issuer or authorized responder key is required. Materials and passwords remain in page memory.') }}</p>
          </template>
          <PkiMaterialInput v-if="form.mode === 'response-verify'" v-model="form.response" :label="tr('OCSP 响应', 'OCSP response')" header="OCSP RESPONSE" />
          <details v-if="form.mode !== 'request-inspect'" class="text-sm">
            <summary class="cursor-pointer text-muted-foreground">{{ tr('SM2 参数', 'SM2 options') }}</summary>
            <label v-if="form.mode !== 'request-create'" class="block mt-3 space-y-2"><span>{{ signatureOnly ? tr('CRL 签名 userId', 'CRL signature userId') : tr('OCSP / CRL 签名 userId', 'OCSP / CRL signature userId') }}</span><input v-model="form.userId" class="tool-input" /></label>
            <label v-if="!signatureOnly" class="block mt-3 space-y-2"><span>{{ tr('证书签名 userId', 'Certificate signature userId') }}</span><input v-model="form.certificateUserId" class="tool-input" /></label>
          </details>
        </fieldset>
        <div class="flex flex-wrap gap-2">
          <BaseButton :disabled="busy || readingFiles || (crlMode && !hasCrlInput)">{{ busy ? tr('本地处理中…', 'Processing locally…') : actionLabel }}</BaseButton>
          <BaseButton v-if="busy" type="button" variant="outline" @click="cancel">{{ tr('取消', 'Cancel') }}</BaseButton>
          <BaseButton v-else type="button" variant="ghost" @click="clear">{{ tr('清空材料', 'Clear materials') }}</BaseButton>
        </div>
        <p v-if="error" role="alert" class="text-sm text-destructive break-words">{{ error }}</p>
      </form>
      <section class="rounded-lg border bg-card p-4 md:p-5 flex flex-col gap-4 min-w-0 min-h-0 lg:overflow-y-auto lg:h-full scrollbar-thin transition-colors"
        :class="crlMode && panelDragging ? 'border-primary bg-primary/5 ring-2 ring-primary/30' : ''"
        aria-live="polite"
        @dragenter="onPanelDragOver" @dragover="onPanelDragOver" @dragleave="onPanelDragLeave" @drop="onPanelDrop">
        <h2 class="text-base font-semibold flex-none">{{ tr('离线处理结果', 'Offline result') }}</h2>
        <div v-if="!result && crlMode" data-crl-result-dropzone
          class="flex-1 min-h-[200px] flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors"
          :class="panelDragging ? 'border-primary bg-primary/10' : 'border-muted-foreground/30 bg-muted/15 hover:border-primary/50 hover:bg-muted/30'"
          @click="crlInput?.openPicker()">
          <Upload aria-hidden="true" class="pointer-events-none size-8 transition-colors" :class="panelDragging ? 'text-primary' : 'text-muted-foreground'" />
          <p class="pointer-events-none text-sm font-medium text-foreground break-words">
            {{ panelDragging ? tr('松开鼠标即可导入并解析文件', 'Drop files here to import and inspect') : tr('拖入 CRL 可解析文件。验签只需再提供签发此 CRL 的一张 CA 证书。', 'Drop a CRL to inspect it. To verify its signature, also provide the single CA certificate that signed it.') }}
          </p>
          <p class="pointer-events-none text-xs text-muted-foreground break-words">
            {{ tr('支持点击选择，或直接拖入超大 CRL（最高 100 MB，.crl / .der / .pem）与签发者 CA 证书（.cer / .crt / .pem）', 'Click to browse, or drop large CRLs (up to 100 MB, .crl / .der / .pem) and issuer CA certificate (.cer / .crt / .pem) files here') }}
          </p>
        </div>
        <div v-else-if="!result" class="flex-1 min-h-[180px] flex items-center justify-center rounded-lg border border-dashed p-6 text-center">
          <p class="text-sm text-muted-foreground max-w-md">{{ tr('填写材料后运行。生成结果支持 Hex / Base64、头尾、换行与 DER 下载。', 'Enter materials and run. Generated results support Hex / Base64, headers, wrapping and DER downloads.') }}</p>
        </div>
        <template v-else>
          <CrlInspectionTable v-if="result.crlInspection" :report="result.crlInspection" :certificate-error="String(result.details.certificateError || '') || undefined" />
          <p v-if="result.valid !== undefined" role="status" class="font-medium" :class="result.valid ? 'text-green-700 dark:text-green-400' : 'text-destructive'">
            <template v-if="signatureOnly">{{ result.valid ? tr('CRL 签名及签发者 DN 验证通过', 'CRL signature and issuer DN verified') : tr('CRL 验证未通过', 'CRL verification failed') }}</template>
            <template v-else>{{ result.valid ? tr('导入材料的离线检查通过', 'Offline material checks passed') : tr('离线检查未通过', 'Offline checks failed') }}</template>
          </p>
          <dl class="space-y-3 text-sm"><div v-for="field in fields" :key="field.key" class="grid sm:grid-cols-[9rem_minmax(0,1fr)] gap-1"><dt class="text-muted-foreground">{{ field.label }}</dt><dd class="break-all whitespace-pre-wrap">{{ field.value }}</dd></div></dl>
          <details v-if="loadedEntries.length" class="border-t pt-3 text-sm">
            <summary class="cursor-pointer font-medium">
              {{ tr('吊销记录', 'Revoked certificates') }} ({{ totalRevokedCount.toLocaleString() }})
            </summary>
            <div class="mt-3 space-y-3">
              <p v-if="totalRevokedCount > loadedEntries.length" class="text-xs text-muted-foreground">
                {{ tr(`CRL 共包含 ${totalRevokedCount.toLocaleString()} 条吊销记录，当前预览前 ${loadedEntries.length.toLocaleString()} 条；如需精确检索特定证书，可在左侧导入「目标证书」。`, `Showing first ${loadedEntries.length.toLocaleString()} of ${totalRevokedCount.toLocaleString()} revoked entries; supply a Target Certificate on the left to query any serial across the entire CRL.`) }}
              </p>
              <div class="relative max-w-sm">
                <Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  v-model="crlSearch"
                  type="text"
                  :placeholder="tr('按序列号（Hex）筛选已加载记录…', 'Filter loaded serials (hex)…')"
                  class="tool-input pl-8 pr-8 text-xs font-mono"
                />
                <button
                  v-if="crlSearch"
                  type="button"
                  :aria-label="tr('清除筛选', 'Clear filter')"
                  class="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  @click="crlSearch = ''"
                >
                  <X class="w-3.5 h-3.5" />
                </button>
              </div>
              <table v-if="pageEntries.length" class="w-full table-fixed text-left">
                <thead><tr><th scope="col">{{ tr('证书序列号（Hex）', 'Certificate serial (hex)') }}</th><th scope="col">{{ tr('吊销时间', 'Revocation date') }}</th></tr></thead>
                <tbody><tr v-for="(entry, index) in pageEntries" :key="index" class="border-t"><td class="break-all py-2 pr-2 font-mono text-xs">{{ entry.serial }}</td><td class="break-words">{{ entry.revokedAt }}</td></tr></tbody>
              </table>
              <p v-else class="text-xs text-muted-foreground py-2">{{ tr('没有匹配的证书序列号', 'No matching certificate serials') }}</p>
              <div v-if="entryCount > pageSize" class="flex items-center gap-3">
                <BaseButton type="button" size="sm" variant="outline" :disabled="crlPage === 0" @click="crlPage--">{{ tr('上一页', 'Previous') }}</BaseButton>
                <span>{{ crlPage + 1 }} / {{ Math.ceil(entryCount / pageSize) }}</span>
                <BaseButton type="button" size="sm" variant="outline" :disabled="(crlPage + 1) * pageSize >= entryCount" @click="crlPage++">{{ tr('下一页', 'Next') }}</BaseButton>
              </div>
            </div>
          </details>
          <div v-for="(entry, index) in records" :key="index" class="rounded-md border p-3 space-y-2 text-sm"><h3 class="font-medium">CertID {{ index + 1 }}</h3><div v-for="(value, key) in entry" :key="key" class="break-all"><template v-if="value !== undefined"><span class="text-muted-foreground">{{ labels[key] ? tr(...labels[key]) : key }}: </span>{{ display(value) }}</template></div></div>
          <EncodedOutput v-for="artifact in result.artifacts" :key="artifact.filename" :value="artifact.hex" :label="artifact.label" :kind="artifact.kind"><template #actions><BaseButton type="button" size="sm" variant="outline" @click="download(artifact)"><Download class="h-4 w-4 mr-1" />DER</BaseButton><BaseButton v-if="artifact.kind === 'ocsp-request'" type="button" size="sm" variant="outline" @click="useRequest(artifact)">{{ tr('用此请求构造响应', 'Create response for this request') }}</BaseButton></template></EncodedOutput>
        </template>
      </section>
    </div>
  </section>
</template>
