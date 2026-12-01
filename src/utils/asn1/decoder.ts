import { ASN1 } from '@lapo/asn1js'
import { Base64 } from '@lapo/asn1js/base64.js'
import { Hex } from '@lapo/asn1js/hex.js'
import { Defs } from '@lapo/asn1js/defs.js'
import { CUSTOMS_OID_MAP, DN_OID_SHORT_NAMES, TAX_OID_MAP, getOidMetadata, type IndustryType } from '../certificateOids'
import {
  ASN1_MAX_BYTES,
  type Asn1Bookmark,
  type Asn1Node,
  type Asn1Request,
  type Asn1Result,
  type Asn1RootObject,
} from './types'

interface DecodedInput {
  bytes: Uint8Array
  format: string
  ignoredNote?: string
  pemBlocks?: { type: string; start: number; end: number }[]
}

const SHORT_EXT_LABELS: Record<string, string> = {
  '2.5.29.14': 'SKI 密钥标识',
  '2.5.29.15': '密钥用法',
  '2.5.29.17': 'SAN 可选名称',
  '2.5.29.19': '基本约束',
  '2.5.29.31': 'CRL 分发点',
  '2.5.29.32': '证书策略',
  '2.5.29.35': 'AKI 授权标识',
  '2.5.29.37': '增强密钥用法',
  '1.3.6.1.5.5.7.1.1': 'AIA 信息访问',
  '1.3.6.1.4.1.11129.2.4.2': 'SCT 时间戳',
}

function isStructuredHex(value: string): boolean {
  if (/^[\da-fA-F\s]+$/.test(value)) return true
  if (/^(?:0x[\da-fA-F]{2}[\s,]*){2,}$/i.test(value)) return true
  if (/^(?:\\x[\da-fA-F]{2}\s*){2,}$/i.test(value)) return true
  if (/^[\da-fA-F]{2}(?:[:\-][\da-fA-F]{2})+(?:[\s,]+[\da-fA-F]{2}(?:[:\-][\da-fA-F]{2})+)*$/.test(value)) return true
  return false
}

function cleanHexInput(value: string): string {
  const stripped = value
    .replace(/0x/gi, '')
    .replace(/\\x/gi, '')
    .replace(/[\s,:\-;]+/g, '')
  if (!stripped || !/^[\da-fA-F]+$/.test(stripped) || stripped.length % 2 !== 0) {
    throw new Error('十六进制格式不正确，请检查是否包含非法字符或奇数个字符。')
  }
  return stripped
}

function decodeBase64Flexible(value: string): { bytes: Uint8Array; isUrl: boolean } {
  const compact = value.replace(/\s+/g, '')
  const isUrl = /[-_]/.test(compact) && !/[+/]/.test(compact)
  let normalized = isUrl ? compact.replace(/-/g, '+').replace(/_/g, '/') : compact
  const mod = normalized.length % 4
  if (mod === 2) normalized += '=='
  else if (mod === 3) normalized += '='
  return { bytes: Uint8Array.from(Base64.decode(normalized)), isUrl }
}

function decodeText(text: string, format: Asn1Request['format']): DecodedInput {
  const value = text.trim()
  if (!value) throw new Error('请粘贴 ASN.1 数据，或选择一个本地文件。')
  const pemPattern = /-----BEGIN ([A-Z0-9 #.-]+)-----[\s\S]*?-----END \1-----/g
  if (format === 'pem' || (format === 'auto' && value.includes('-----BEGIN '))) {
    const blocks = [...value.matchAll(pemPattern)]
    if (!blocks.length) throw new Error('PEM 头尾不完整，请检查 BEGIN 和 END 行。')
    const remainder = value.replace(pemPattern, '').trim()
    if (remainder.includes('-----BEGIN ') || remainder.includes('-----END ')) {
      throw new Error('PEM 头尾不完整，请检查 BEGIN 和 END 行。')
    }
    const parts = blocks.map(block => ({
      type: block[1].trim(),
      bytes: Uint8Array.from(Base64.unarmor(block[0])),
    }))
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.bytes.length, 0))
    const pemBlocks: { type: string; start: number; end: number }[] = []
    let offset = 0
    for (const part of parts) {
      bytes.set(part.bytes, offset)
      pemBlocks.push({ type: part.type, start: offset, end: offset + part.bytes.length })
      offset += part.bytes.length
    }
    return {
      bytes,
      format: blocks.length > 1 ? `PEM · ${blocks.length} 个对象` : 'PEM',
      ignoredNote: remainder ? '已自动忽略 PEM 块外的说明文本' : undefined,
      pemBlocks,
    }
  }
  if (format === 'hex' || (format === 'auto' && isStructuredHex(value))) {
    const cleaned = format === 'hex' ? cleanHexInput(value) : /^[\da-fA-F\s]+$/.test(value) ? value : cleanHexInput(value)
    return { bytes: Uint8Array.from(Hex.decode(cleaned)), format: 'HEX' }
  }
  const decoded = decodeBase64Flexible(value)
  return { bytes: decoded.bytes, format: decoded.isUrl ? 'Base64URL' : 'Base64' }
}

function resolveOidInfo(oid: string, lapoFallback: string, industry: IndustryType = 'standard') {
  if (industry === 'tax' && TAX_OID_MAP[oid]) {
    return { oidName: TAX_OID_MAP[oid], oidDescription: '税务行业扩展 OID' }
  }
  if (industry === 'customs' && CUSTOMS_OID_MAP[oid]) {
    return { oidName: CUSTOMS_OID_MAP[oid], oidDescription: '海关行业扩展 OID' }
  }
  const meta = getOidMetadata(oid, industry)
  if (meta.known) {
    return { oidName: meta.name, oidDescription: meta.description }
  }
  return { oidName: lapoFallback, oidDescription: undefined }
}

function extractDnSummary(rootNode: Asn1Node, nodeById: Map<string, Asn1Node>, targetPrefix: string): string {
  const queue = [...rootNode.children]
  while (queue.length) {
    const id = queue.shift()!
    const current = nodeById.get(id)
    if (!current) continue
    const head = current.field.split(' ')[0]
    if (head === targetPrefix) {
      const pairs: Record<string, string> = {}
      const walk = (n: Asn1Node) => {
        if (n.children.length === 2) {
          const first = nodeById.get(n.children[0])
          const second = nodeById.get(n.children[1])
          if (first?.oid && second?.value) {
            const key = DN_OID_SHORT_NAMES[first.oid] || first.oid
            if (!pairs[key]) pairs[key] = second.value.split('\n')[0].trim()
          }
        }
        for (const childId of n.children) {
          const child = nodeById.get(childId)
          if (child) walk(child)
        }
      }
      walk(current)
      if (pairs.CN) return `CN=${pairs.CN}`
      if (pairs.O) return `O=${pairs.O}`
      if (pairs.OU) return `OU=${pairs.OU}`
      const firstKey = Object.keys(pairs)[0]
      if (firstKey) return `${firstKey}=${pairs[firstKey]}`
    }
    if (current.depth - rootNode.depth < 3) queue.push(...current.children)
  }
  return ''
}

function buildObjectSummary(rootNode: Asn1Node, definitionName: string, nodeById: Map<string, Asn1Node>): string {
  if (definitionName === 'X.509 certificate' || definitionName === 'PKCS#10 certification request') {
    const sub = extractDnSummary(rootNode, nodeById, 'subject')
    if (sub) return sub
  }
  if (definitionName === 'X.509 certificate revocation list') {
    const iss = extractDnSummary(rootNode, nodeById, 'issuer')
    if (iss) return `签发者 ${iss}`
  }
  // Find first OID name in shallow children as algorithm/content summary
  const queue = [...rootNode.children]
  while (queue.length) {
    const id = queue.shift()!
    const current = nodeById.get(id)
    if (!current) continue
    if (current.oidName) return current.oidName
    if (current.depth - rootNode.depth < 3) queue.push(...current.children)
  }
  return rootNode.children.length ? `${rootNode.children.length} 个子节点` : rootNode.type
}

function collectBookmarks(rootNode: Asn1Node, rootIndex: number, nodeById: Map<string, Asn1Node>): Asn1Bookmark[] {
  const bookmarks: Asn1Bookmark[] = []
  const seenFields = new Set<string>()
  const push = (
    node: Asn1Node,
    label: string,
    kind: Asn1Bookmark['kind'],
    detail?: string,
    critical?: boolean,
  ) => {
    bookmarks.push({
      id: `bm-${rootIndex}-${bookmarks.length}`,
      nodeId: node.id,
      rootIndex,
      label,
      detail,
      kind,
      critical,
    })
  }

  const walk = (node: Asn1Node) => {
    const fieldHead = node.field.split(' ')[0]
    if (fieldHead && !seenFields.has(`${node.depth}:${fieldHead}`)) {
      if (fieldHead === 'serialNumber' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '序列号', 'core')
      } else if (fieldHead === 'issuer' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '签发者', 'core')
      } else if (fieldHead === 'validity' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '有效期', 'core')
      } else if (fieldHead === 'subject' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '使用者', 'core')
      } else if ((fieldHead === 'subjectPublicKeyInfo' || fieldHead === 'subjectPKInfo') && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '公钥信息', 'crypto')
      } else if (fieldHead === 'privateKeyAlgorithm' && node.depth <= 2) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '密钥算法', 'crypto')
      } else if (fieldHead === 'privateKey' && node.depth <= 2) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '私钥数据', 'crypto')
      } else if (fieldHead === 'modulus' && node.depth <= 2) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '模数 Modulus', 'crypto')
      } else if ((fieldHead === 'extensions' || fieldHead === 'crlExtensions') && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        const seq = node.children.length === 1 ? nodeById.get(node.children[0]) : node
        const count = seq?.children.length || node.children.length
        push(node, '扩展项', 'core', count ? `${count}` : undefined)
      } else if (fieldHead === 'attributes' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '请求属性', 'core', node.children.length ? `${node.children.length}` : undefined)
      } else if (fieldHead === 'revokedCertificates' && node.depth <= 3) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '吊销列表', 'core', `${node.children.length}`)
      } else if (fieldHead === 'encapContentInfo' && node.depth <= 4) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '封装内容', 'core')
      } else if (fieldHead === 'certificates' && node.depth <= 4) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '证书集', 'core', `${node.children.length}`)
      } else if (fieldHead === 'signerInfos' && node.depth <= 4) {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '签名者信息', 'crypto', `${node.children.length}`)
      } else if (fieldHead === 'signature' && node.depth === 1 && node.type === 'BIT STRING') {
        seenFields.add(`${node.depth}:${fieldHead}`)
        push(node, '签名值', 'crypto')
      }
    }

    // Individual X.509 extension entries
    if (node.schema === 'Extension' && node.children.length >= 2) {
      const oidNode = nodeById.get(node.children[0])
      if (oidNode?.oid) {
        const second = nodeById.get(node.children[1])
        const isCritical = second?.type === 'BOOLEAN' && /true/i.test(second.value)
        const shortLabel =
          SHORT_EXT_LABELS[oidNode.oid] ||
          oidNode.oidName.replace(/\s*\([^)]*\)\s*$/, '').slice(0, 12) ||
          oidNode.oid
        push(node, shortLabel, 'extension', isCritical ? '关键' : undefined, isCritical)
      }
    }

    for (const childId of node.children) {
      const child = nodeById.get(childId)
      if (child) walk(child)
    }
  }

  walk(rootNode)
  return bookmarks
}

export function decodeAsn1(request: Asn1Request): Asn1Result {
  const started = performance.now()
  const industry = request.industry || 'standard'
  if ((request.bytes?.length || 0) > ASN1_MAX_BYTES || (request.text?.length || 0) > ASN1_MAX_BYTES * 4) {
    throw new Error('数据超过 2 MB，请选择较小的 ASN.1 文件。')
  }
  let input: DecodedInput
  if (request.bytes) {
    const text = new TextDecoder().decode(request.bytes)
    const isText = request.bytes.length > 0 && /^[\s\x20-\x7e]*$/.test(text)
    input = isText ? decodeText(text, request.format) : { bytes: request.bytes, format: 'DER / BER' }
  } else {
    input = decodeText(request.text || '', request.format)
  }
  if (!input.bytes.length) throw new Error('没有可解析的字节，请检查数据内容。')
  if (input.bytes.length > ASN1_MAX_BYTES) {
    throw new Error('解码后数据超过 2 MB，请选择较小的 ASN.1 文件。')
  }

  const roots: ASN1[] = []
  let offset = 0
  while (offset < input.bytes.length) {
    const root = ASN1.decode(input.bytes, offset)
    if (root.posEnd() <= offset) throw new Error('数据未能完整解析，请检查编码格式。')
    roots.push(root)
    offset = root.posEnd()
    if (roots.length > 100) throw new Error('一次最多解析 100 个顶层对象。')
  }

  const nodes: Asn1Node[] = []
  const nodeById = new Map<string, Asn1Node>()
  const names: string[] = []
  const objects: Asn1RootObject[] = []
  const bookmarks: Asn1Bookmark[] = []

  for (let rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    const root = roots[rootIndex]
    let definition =
      request.definition === 'none'
        ? undefined
        : Defs.commonTypes.find(item => item.description === request.definition)
    let matchedCount = 0
    if (request.definition === 'auto') {
      let score = 0.6
      for (const candidate of Defs.commonTypes) {
        try {
          const match = Defs.match(root, candidate)
          const ratio = match.recognized / match.total
          // A high overall score can hide an incompatible required field.
          const compatible = [root, ...(root.sub || [])].every(node => !node.def?.mismatch)
          if (compatible && ratio > score) {
            score = ratio
            definition = candidate
          }
        } catch {
          /* Unsupported definitions must not prevent raw ASN.1 inspection. */
        }
      }
    }
    try {
      const stats = Defs.match(root, definition || null)
      matchedCount = stats.recognized
    } catch {
      definition = undefined
      Defs.match(root, null)
      matchedCount = 0
    }
    const defLabel = definition?.description || '通用 ASN.1'
    if (definition) names.push(definition.description)

    const startNodeIndex = nodes.length
    const visit = (node: ASN1, parent: string | null, depth: number): string => {
      if (nodes.length >= 12000 || depth > 80) throw new Error('结构过大或嵌套过深，请分段解析。')
      const id = `node-${nodes.length}`
      let value: string
      try {
        value = (node.content(180) || '').slice(0, 600)
      } catch {
        value = '内容无法解码，仍可查看原始字节。'
      }
      const type = node.typeName().replace(/_/g, ' ')
      const oid = node.typeName() === 'OBJECT_IDENTIFIER' ? value.split('\n')[0] : ''
      const lapoOidFallback = oid ? value.split('\n').slice(1).join(' · ') : ''
      const resolvedOid = oid ? resolveOidInfo(oid, lapoOidFallback, industry) : { oidName: '', oidDescription: undefined }
      const contentOffset = node.posContent()
      const contentLength = Math.abs(node.length)
      const unusedBits =
        type === 'BIT STRING' && contentLength >= 1 && contentOffset < input.bytes.length
          ? input.bytes[contentOffset]
          : undefined

      const item: Asn1Node = {
        id,
        rootIndex,
        parent,
        depth,
        type,
        tagClass: node.tag.tagClass,
        tagNumber: String(node.tag.tagNumber),
        constructed: node.tag.tagConstructed,
        encapsulated: !node.tag.tagConstructed && !!node.sub?.length,
        indefinite: node.length < 0,
        offset: node.posStart(),
        lengthOffset: node.posLen(),
        contentOffset,
        end: node.posEnd(),
        header: node.header,
        contentLength,
        unusedBits,
        value,
        field: node.def?.id || '',
        schema: node.def?.name || '',
        definitionMismatch: !!node.def?.mismatch,
        oid,
        oidName: resolvedOid.oidName,
        oidDescription: resolvedOid.oidDescription,
        children: [],
      }
      nodes.push(item)
      nodeById.set(id, item)
      item.children = (node.sub || []).map(child => visit(child, id, depth + 1))
      return id
    }

    const rootId = visit(root, null, 0)
    const rootNode = nodeById.get(rootId)!
    const nodeCount = nodes.length - startNodeIndex
    const pemBlock = input.pemBlocks?.find(block => block.start <= rootNode.offset && block.end >= rootNode.end)
    const summary = buildObjectSummary(rootNode, defLabel, nodeById)

    objects.push({
      index: rootIndex,
      rootId,
      label: pemBlock ? pemBlock.type : rootNode.schema || rootNode.type,
      pemType: pemBlock?.type,
      definition: defLabel,
      offset: rootNode.offset,
      end: rootNode.end,
      byteLength: rootNode.end - rootNode.offset,
      nodeCount,
      matchedCount,
      summary,
    })

    bookmarks.push(...collectBookmarks(rootNode, rootIndex, nodeById))
  }

  return {
    bytes: input.bytes,
    format: input.format,
    ignoredNote: input.ignoredNote,
    nodes,
    roots: nodes.filter(node => !node.parent).map(node => node.id),
    objects,
    bookmarks,
    definition: [...new Set(names)].join(' / ') || '通用 ASN.1',
    elapsed: Math.max(1, Math.round(performance.now() - started)),
    hasIndefinite: nodes.some(node => node.indefinite),
  }
}
