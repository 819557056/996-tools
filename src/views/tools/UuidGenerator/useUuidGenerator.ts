import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { v1 as uuidv1, v4 as uuidv4, v5 as uuidv5, validate } from 'uuid'
import { useToast } from '@/composables/useToast'
import { copyToClipboard as writeClipboard } from '@/lib/utils'

export const NAMESPACE_PRESETS = [
  { label: 'DNS', value: '6ba7b810-9dad-11d1-80b4-00c04fd430c8' },
  { label: 'URL', value: '6ba7b811-9dad-11d1-80b4-00c04fd430c8' },
  { label: 'OID', value: '6ba7b812-9dad-11d1-80b4-00c04fd430c8' },
  { label: 'X.500', value: '6ba7b814-9dad-11d1-80b4-00c04fd430c8' }
] as const

export function useUuidGenerator() {
  const { t, locale } = useI18n()
  const { toast } = useToast()
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const version = ref<'v1' | 'v4' | 'v5'>('v4')
  const quantity = ref<number>(5)
  const rawUUIDs = ref<string[]>([])
  const namespace = ref<string>(NAMESPACE_PRESETS[1].value)
  const name = ref<string>('example.com')
  const namespaceError = ref<string>('')
  const uppercase = ref(false)
  const withHyphens = ref(true)

  function formatUuidString(id: string): string {
    let out = withHyphens.value ? id : id.replace(/-/g, '')
    out = uppercase.value ? out.toUpperCase() : out.toLowerCase()
    return out
  }

  const generatedUUIDs = computed(() => rawUUIDs.value.map(formatUuidString))

  const versionDescription = computed(() => {
    const descriptions = {
      v1: tr('基于时间戳和节点标识生成', 'Generated from timestamp and node identifier'),
      v4: tr('使用密码学安全随机数生成', 'Generated using cryptographically strong random numbers'),
      v5: tr(
        '基于命名空间与名称的 SHA-1 确定性哈希（相同输入始终生成同一 UUID）',
        'Deterministic SHA-1 hash of namespace and name (identical inputs always produce the same UUID)'
      )
    }
    return descriptions[version.value]
  })

  const formatDescription = computed(() => {
    const sample = withHyphens.value ? '8-4-4-4-12' : tr('32 位连续十六进制', '32 hex chars (no hyphens)')
    const casing = uppercase.value ? tr('大写', 'uppercase') : tr('小写', 'lowercase')
    return `${sample} (${casing})`
  })

  function generateUUIDs() {
    try {
      const safeQty = Math.min(100, Math.max(1, Math.floor(Number(quantity.value) || 1)))

      if (version.value === 'v5') {
        if (!validate(namespace.value.trim())) {
          namespaceError.value = tr('无效的命名空间 UUID', 'Invalid namespace UUID')
          rawUUIDs.value = []
          return
        }
        namespaceError.value = ''
        // v5 是确定性算法，相同命名空间与名称唯一对应 1 个 UUID
        rawUUIDs.value = [uuidv5(name.value, namespace.value.trim())]
      } else if (version.value === 'v1') {
        namespaceError.value = ''
        rawUUIDs.value = Array.from({ length: safeQty }, () => uuidv1())
      } else {
        namespaceError.value = ''
        rawUUIDs.value = Array.from({ length: safeQty }, () => uuidv4())
      }
    } catch (error) {
      toast({
        title: tr('生成 UUID 时出错', 'Failed to generate UUID'),
        description: (error as Error).message,
        variant: 'destructive'
      })
    }
  }

  function applyNamespacePreset(presetValue: string) {
    namespace.value = presetValue
    namespaceError.value = ''
  }

  function generateNewNamespace() {
    namespace.value = uuidv4()
    namespaceError.value = ''

    toast({
      title: tr('已生成随机命名空间', 'Generated random namespace'),
      description: tr('已填入一个新的 UUID v4 命名空间', 'Created a new random UUID v4 namespace'),
      variant: 'success',
      duration: 2000
    })
  }

  async function copyToClipboard(text: string) {
    if (!text) return
    try {
      const res: unknown = await writeClipboard(text)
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

  function copyAllUUIDs() {
    if (generatedUUIDs.value.length === 0) return
    copyToClipboard(generatedUUIDs.value.join('\n'))
  }

  watch([version, quantity, namespace, name], () => {
    generateUUIDs()
  })

  onMounted(() => {
    generateUUIDs()
  })

  return {
    t,
    tr,
    locale,
    version,
    quantity,
    uppercase,
    withHyphens,
    generatedUUIDs,
    namespace,
    name,
    namespaceError,
    namespacePresets: NAMESPACE_PRESETS,
    versionDescription,
    formatDescription,
    generateUUIDs,
    copyToClipboard,
    copyAllUUIDs,
    applyNamespacePreset,
    generateNewNamespace
  }
}
