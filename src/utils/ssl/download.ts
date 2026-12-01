import type { CertificateFile } from '../../types/ssl'
import { downloadBlob } from '../download'

function mimeTypeForSslFile(name: string): string {
  if (name.endsWith('.der')) return 'application/pkix-cert'
  if (name.endsWith('.txt')) return 'text/plain;charset=utf-8'
  if (name.endsWith('.pem') || name.endsWith('.crt') || name.endsWith('.pub') || name.endsWith('.key')) {
    return 'application/x-pem-file'
  }
  return 'application/octet-stream'
}

export function downloadSslFile(file: CertificateFile) {
  const bytes = typeof file.content === 'string' ? new TextEncoder().encode(file.content) : file.content
  downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeTypeForSslFile(file.name) }), file.name)
}

export async function downloadSiteBundle(files: CertificateFile[]) {
  const { default: JSZip } = await import('jszip')
  const archive = new JSZip()
  // Site bundle includes fullchain.pem, server.crt, server.der, server.pub, server.key (if generated), and README.txt.
  // Root CA private key stays separate from the deployable site archive.
  for (const file of files.filter(item => item.group === 'site')) {
    archive.file(file.name, file.content)
  }
  downloadBlob(await archive.generateAsync({ type: 'blob', compression: 'DEFLATE' }), 'ssl-site-bundle.zip')
}
