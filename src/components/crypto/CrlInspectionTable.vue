<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CrlInspection } from '@/utils/pki/revocation'
import PkiInspectionTable, { type InspectionCheck } from './PkiInspectionTable.vue'

const props = defineProps<{ report: CrlInspection; certificateError?: string }>()
const { locale } = useI18n()
const tr = (zh: string, en: string) => locale.value.startsWith('zh') ? zh : en
const message = (text: string) => {
  const [zh, en] = text.split(' / ')
  return en && /[\u3400-\u9fff]/.test(zh) ? tr(zh, en) : text
}
const checks = computed<InspectionCheck[]>(() => {
  const r = props.report, format = tr('CRL X.509 格式解码', 'X.509 CRL decoding')
  if ('formatError' in r) return [{ item: format, state: 'failed', lines: [{ value: message(r.formatError) }] }]
  const dnText = (dn: typeof r.dn, key: 'value' | 'encoding') =>
    dn.map(rdn => rdn.map(attr => `${attr.field}=${attr[key]}`).join(' + ')).join(', ') || tr('空 DN', 'Empty DN')
  const pending = props.certificateError ? tr('签发者证书无法解析', 'Could not read the issuer certificate')
    : tr('提供签发本 CRL 的 CA 证书即可验证。', 'Provide the CA certificate that signed this CRL.')
  const state = (value?: boolean) => value === undefined ? 'pending' : value ? 'passed' : 'failed'
  return [
    { item: format, state: 'passed', lines: [{ value: 'X.509 CRL' }] },
    { item: tr('CRL 版本号', 'CRL version'), state: [0, 1].includes(r.version) ? 'passed' : 'unsupported', lines: [{ value: 'v' + (r.version + 1) }] },
    { item: tr('CRL 签名算法及 OID', 'Signature algorithm and OID'), state: r.signatureName ? 'parsed' : 'unsupported', lines: [
      { value: r.signatureName ?? tr('未识别', 'Unrecognized') }, { label: 'OID', value: r.oid },
    ] },
    { item: tr('CRL 签名验证', 'CRL signature verification'), state: state(r.signatureValid), lines: [
      { value: message(r.signatureError) || (r.signatureValid ? tr('已使用签发者公钥验证签名。', 'Verified with the issuer public key.') : pending) },
      ...(r.parts ? [{ label: 'R', value: r.parts.r, hex: true }, { label: 'S', value: r.parts.s, hex: true }] : []),
    ] },
    { item: tr('CRL 颁发者 DN 项顺序', 'Issuer DN order'), state: 'parsed', lines: [{ value: dnText(r.dn, 'value') }] },
    { item: tr('CRL 颁发者 DN 项编码', 'Issuer DN encodings'), state: 'parsed', lines: [{ value: dnText(r.dn, 'encoding') }] },
    { item: tr('CRL 颁发者与证书主体 DN 一致性', 'CRL issuer and certificate subject match'), state: state(r.issuerMatches),
      lines: r.caDn ? [{ label: 'CRL', value: dnText(r.dn, 'value') }, { label: 'CA', value: dnText(r.caDn, 'value') }] : [{ value: pending }] },
  ]
})
</script>

<template>
  <PkiInspectionTable :caption="tr('CRL 文件检测', 'CRL inspection')" :checks="checks" />
</template>
