import { checkCertificateInCrl, type CrlCheckInput } from '../utils/pki/crl-check'

self.onmessage = async (event: MessageEvent<CrlCheckInput>) => {
  try {
    const result = await checkCertificateInCrl(event.data)
    self.postMessage({ result })
  } catch (reason) {
    self.postMessage({ error: reason instanceof Error ? reason.message : String(reason) })
  }
}
