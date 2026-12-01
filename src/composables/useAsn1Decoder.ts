import { onBeforeUnmount, ref, shallowRef } from 'vue'
import type { Asn1Request, Asn1Result } from '@/utils/asn1/types'

export interface Asn1DecodeOptions {
  commitResult?: boolean
}

export function useAsn1Decoder() {
  const result = shallowRef<Asn1Result | null>(null)
  const loading = ref(false)
  const error = ref('')
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let finish: ((value: Asn1Result | null) => void) | undefined
  let requestId = 0

  function stop() {
    requestId++
    worker?.terminate()
    worker = undefined
    clearTimeout(timer)
    timer = undefined
    loading.value = false
    const pending = finish
    finish = undefined
    pending?.(null)
  }

  function clear() {
    stop()
    result.value = null
    error.value = ''
  }

  async function decode(request: Asn1Request, options: Asn1DecodeOptions = {}): Promise<Asn1Result | null> {
    const commitResult = options.commitResult !== false
    stop()
    const id = ++requestId
    if (commitResult) error.value = ''
    loading.value = true

    return new Promise(resolve => {
      finish = resolve
      try {
        worker = new Worker(new URL('../workers/asn1-decoder.worker.ts', import.meta.url), { type: 'module' })
        timer = setTimeout(() => {
          if (id !== requestId) return
          if (commitResult) error.value = '解析用时过长，已停止。请缩小数据后重试。'
          stop()
        }, 6000)
        worker.onmessage = ({ data }: MessageEvent<{ result?: Asn1Result; error?: string }>) => {
          if (id !== requestId) return
          if (data.result) {
            if (commitResult) result.value = data.result
            finish = undefined
            stop()
            resolve(data.result)
          } else {
            if (commitResult) error.value = data.error || '无法解析，请检查输入格式。'
            stop()
          }
        }
        worker.onerror = event => {
          event.preventDefault()
          if (id !== requestId) return
          if (commitResult) error.value = '解析线程未能启动，请刷新页面后重试。'
          stop()
        }
        worker.postMessage(request)
      } catch {
        if (commitResult) error.value = '浏览器无法启动本地解析线程。'
        stop()
      }
    })
  }

  onBeforeUnmount(clear)
  return { result, loading, error, decode, clear, stop }
}
