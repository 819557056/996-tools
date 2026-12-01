import CryptoJS from 'crypto-js'
import { Sm3Stream } from '../utils/crypto/sm3-stream'

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    const file = event.data
    const hashes = [CryptoJS.algo.MD5.create(), CryptoJS.algo.SHA1.create(), CryptoJS.algo.SHA256.create()]
    const sm3 = new Sm3Stream()
    const chunkSize = 1024 * 1024
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer())
      const wordCount = (bytes.length + 3) >>> 2
      const words = new Array<number>(wordCount)
      const fullWords = bytes.length >>> 2
      for (let w = 0; w < fullWords; w++) {
        const b = w << 2
        words[w] = (bytes[b] << 24) | (bytes[b + 1] << 16) | (bytes[b + 2] << 8) | bytes[b + 3]
      }
      if ((bytes.length & 3) !== 0) {
        let tail = 0
        const base = fullWords << 2
        for (let r = base; r < bytes.length; r++) {
          tail |= bytes[r] << (24 - ((r & 3) << 3))
        }
        words[fullWords] = tail
      }
      const chunk = CryptoJS.lib.WordArray.create(words, bytes.length)
      for (const hash of hashes) hash.update(chunk)
      sm3.update(bytes)
      self.postMessage({ progress: Math.min(100, Math.round(((offset + bytes.length) / file.size) * 100)) })
    }
    self.postMessage({
      progress: 100,
      result: {
        MD5: hashes[0].finalize().toString(),
        SHA1: hashes[1].finalize().toString(),
        SHA256: hashes[2].finalize().toString(),
        SM3: sm3.digest(),
      },
    })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Digest failed' })
  } finally {
    self.close()
  }
}
