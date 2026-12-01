import { computed, ref } from 'vue'
import { sm3 } from 'sm-crypto'
import { MD5, SHA1, SHA224, SHA256, SHA384, SHA512, RIPEMD160, enc, lib } from 'crypto-js'
import { convertHexToBin, keccak_512, sha3_256, sha3_512 } from './hash-text.service'
import { useToast } from '@/composables/useToast'

export const algos = {
  SM3: (text: string) => sm3(text),
  MD5,
  SHA1,
  SHA224,
  SHA256,
  SHA384,
  SHA512,
  'SHA3-256': sha3_256,
  'SHA3-512': sha3_512,
  'Keccak-512': keccak_512,
  RIPEMD160,
} as const

export type AlgoNames = keyof typeof algos
export type Encoding = 'Hex' | 'Bin' | 'Base64' | 'Base64url'

function formatWithEncoding(words: lib.WordArray | string, encodingType: Encoding): string {
  const hexStr = typeof words === 'string' ? words : words.toString(enc.Hex)
  if (encodingType === 'Hex') {
    return hexStr
  }
  if (encodingType === 'Bin') {
    return convertHexToBin(hexStr)
  }
  const bytes = hexStr.match(/.{2}/g)?.map((byte) => parseInt(byte, 16)) || []
  const binaryStr = String.fromCharCode(...bytes)
  const base64 = btoa(binaryStr)
  if (encodingType === 'Base64url') {
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  }
  return base64
}

export function useHashText() {
  const input = ref('')
  const encoding = ref<Encoding>('Hex')
  const { toast } = useToast()

  const algoNames = Object.keys(algos) as AlgoNames[]

  // Memoize raw hex digests per input text so switching output encoding is instant
  const rawHexMap = computed<Record<AlgoNames, string>>(() => {
    const map = {} as Record<AlgoNames, string>
    if (!input.value) {
      for (const name of algoNames) map[name] = ''
      return map
    }
    for (const name of algoNames) {
      try {
        const res = algos[name](input.value)
        map[name] = typeof res === 'string' ? res : res.toString(enc.Hex)
      } catch {
        map[name] = 'Error'
      }
    }
    return map
  })

  const hashes = computed<Record<AlgoNames, string>>(() => {
    const out = {} as Record<AlgoNames, string>
    const raw = rawHexMap.value
    const encType = encoding.value
    for (const name of algoNames) {
      const hexVal = raw[name]
      out[name] = !hexVal || hexVal === 'Error' ? hexVal : formatWithEncoding(hexVal, encType)
    }
    return out
  })

  const getHash = (algo: AlgoNames) => hashes.value[algo] ?? ''

  const clearInput = () => {
    input.value = ''
  }

  const copyToClipboard = async (text: string) => {
    if (!text || text === 'Error') return
    try {
      await navigator.clipboard.writeText(text)
      toast({
        title: '已复制 / Copied',
        description: '哈希值已复制到剪贴板',
        variant: 'success',
      })
    } catch {
      toast({
        title: '复制失败 / Copy failed',
        description: '无法复制到剪贴板',
        variant: 'destructive',
      })
    }
  }

  return {
    input,
    encoding,
    algoNames,
    hashes,
    getHash,
    clearInput,
    copyToClipboard,
  }
}
