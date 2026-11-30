import type { IndustryType } from '@/utils/certificateOids'

export type InputFormat = 'auto' | 'pem' | 'base64' | 'hex'
export type Asn1Part = 'node' | 'tag' | 'length' | 'value'
export type Asn1Encoding = 'hex' | 'hex-compact' | 'base64' | 'base64url' | 'pem' | 'readable' | 'tree'

export interface Asn1ExportRequest {
  action: 'export'
  bytes: Uint8Array
  offset: number
  part: Asn1Part
  encoding: Asn1Encoding
  pemLabel?: string
}

export interface Asn1Request {
  text?: string
  bytes?: Uint8Array
  format: InputFormat
  definition: string
  industry?: IndustryType
}

export interface Asn1Node {
  id: string
  rootIndex: number
  parent: string | null
  depth: number
  type: string
  tagClass: number
  tagNumber: string
  constructed: boolean
  encapsulated: boolean
  indefinite: boolean
  offset: number
  lengthOffset: number
  contentOffset: number
  end: number
  header: number
  contentLength: number
  unusedBits?: number
  value: string
  field: string
  schema: string
  definitionMismatch: boolean
  oid: string
  oidName: string
  oidDescription?: string
  children: string[]
}

export interface Asn1RootObject {
  index: number
  rootId: string
  label: string
  pemType?: string
  definition: string
  offset: number
  end: number
  byteLength: number
  nodeCount: number
  matchedCount: number
  summary: string
}

export interface Asn1Bookmark {
  id: string
  nodeId: string
  rootIndex: number
  label: string
  detail?: string
  kind: 'core' | 'extension' | 'crypto'
  critical?: boolean
}

export interface Asn1Result {
  bytes: Uint8Array
  nodes: Asn1Node[]
  roots: string[]
  objects: Asn1RootObject[]
  bookmarks: Asn1Bookmark[]
  format: string
  definition: string
  elapsed: number
  hasIndefinite: boolean
  ignoredNote?: string
}

export const ASN1_MAX_BYTES = 2 * 1024 * 1024

export const definitionOptions = [
  { value: 'auto', label: '自动匹配定义' },
  { value: 'none', label: '原始 ASN.1 结构' },
  { value: 'X.509 certificate', label: 'X.509 证书' },
  { value: 'X.509 public key info', label: '公钥 · SPKI' },
  { value: 'PKCS#10 certification request', label: '证书请求 · CSR' },
  { value: 'X.509 certificate revocation list', label: '吊销列表 · CRL' },
  { value: 'CMS / PKCS#7 envelope', label: 'CMS / PKCS#7' },
  { value: 'PKCS#8 private key', label: '私钥 · PKCS#8' },
  { value: 'PKCS#8 encrypted private key', label: '加密私钥 · PKCS#8' },
  { value: 'PKCS#1 RSA private key', label: 'RSA 私钥 · PKCS#1' },
  { value: 'Time Stamp Request', label: '时间戳请求 · TSP' },
  { value: 'CMP PKI Message', label: '证书管理消息 · CMP' },
  { value: 'LDAP Message', label: '目录协议消息 · LDAP' },
]
