<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import PkiInspectionTable, { type InspectionCheck } from './PkiInspectionTable.vue'
import type { CsrInspection } from '@/utils/pki/core'

const props = defineProps<{ report: CsrInspection }>()
const { locale } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
function diagnostic(message: string) {
  const [zh, en] = message.split(' / ')
  return en && /[\u3400-\u9fff]/.test(zh) ? tr(zh, en) : message
}

const checks = computed<InspectionCheck[]>(() => {
  const report = props.report
  const format = tr('CA请求格式检测', 'Request format')
  if ('formatError' in report) {
    return [{ item: format, state: 'failed', lines: [{ value: diagnostic(report.formatError) }] }]
  }
  const dnText = (field: 'encoding' | 'value') => report.dn.map(rdn =>
    rdn.map(attr => `${attr.field}=${attr[field]}`).join(' + '),
  ).join(', ')
  const emptyDn = tr('申请主体为空', 'Empty request subject')
  const dnState = report.dn.length ? 'parsed' : 'empty'
  const parameterLabel = report.algorithm === 'SM2' ? tr('SM2 椭圆曲线参数 OID', 'SM2 curve OID')
    : report.algorithm === 'ECDSA' ? tr('椭圆曲线参数 OID', 'Curve OID') : tr('公钥参数', 'Key parameters')
  return [
    { item: format, state: 'passed', lines: [{ value: report.format }] },
    { item: tr('签名算法及OID', 'Signature algorithm and OID'), state: report.signatureName ? 'parsed' : 'unsupported', lines: [
      { label: tr('签名算法', 'Algorithm'), value: report.signatureName ?? tr('未识别', 'Unrecognized') },
      { label: tr('算法标识', 'OID'), value: report.signatureAlgorithm },
    ] },
    { item: tr('DN项编码', 'DN attribute encodings'), state: dnState, lines: [{ value: dnText('encoding') || emptyDn }] },
    { item: tr('DN项顺序', 'DN attribute order'), state: dnState, lines: [
      { label: tr('申请主体', 'Request subject'), value: dnText('value') || emptyDn },
    ] },
    { item: tr('公钥信息附加参数OID', 'Public key and parameter OID'), state: report.algorithm ? 'parsed' : 'unsupported', lines: [
      { label: tr('公钥算法', 'Public key algorithm'), value: [report.algorithm, report.publicKeyOid].filter(Boolean).join(' · ') },
      { label: parameterLabel, value: report.parameterOid ?? report.parameterType ?? tr('未提供', 'Absent') },
      { label: tr('公钥（SPKI Hex）', 'Public key (SPKI hex)'), value: report.publicKeyHex, hex: true },
    ] },
    { item: tr('签名值验证', 'Signature verification'), state: report.signatureValid ? 'passed' : 'failed', lines: [{
      value: report.signatureValid ? tr('已使用申请公钥验证签名。', 'The request public key verified the signature.')
        : diagnostic(report.signatureError) || tr('签名与申请内容或验签参数不匹配。', 'The signature does not match the request data or verification parameters.'),
    }] },
  ]
})
</script>

<template>
  <PkiInspectionTable :caption="tr('CA申请文件检测', 'CA request inspection')" :checks="checks" />
</template>
