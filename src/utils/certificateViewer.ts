import * as asn1js from 'asn1js';
import * as forge from 'node-forge';
import {
  DN_OID_SHORT_NAMES,
  INDUSTRY_OID_MAPS,
  getOidMetadata,
  type IndustryType,
} from './certificateOids';

export interface CertificateDnEntry {
  oid: string;
  shortName?: string;
  label: string;
  value: string;
  rawHex: string;
}

export interface CertificateExtensionField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface CertificateExtension {
  oid: string;
  name: string;
  description?: string;
  critical: boolean;
  source?: 'extension' | 'subject' | 'issuer';
  value: string;
  summary: string;
  fields?: CertificateExtensionField[];
  asn1Tree?: string;
  rawHex?: string;
  hexDump?: string;
  byteLength?: number;
}

export interface CertificateInfo {
  version: string;
  serialNumber: string;
  signatureAlgorithm: string;
  signatureAlgorithmOid: string;
  issuer: Record<string, string>;
  issuerEntries: CertificateDnEntry[];
  subject: Record<string, string>;
  subjectEntries: CertificateDnEntry[];
  validFrom: string;
  validTo: string;
  publicKey: {
    algorithm: string;
    algorithmOid?: string;
    size: string;
    exponent?: string;
    modulus?: string;
    curve?: string;
    curveOid?: string;
    publicKey?: string;
    [key: string]: any;
  };
  extensions: CertificateExtension[];
  signatureHex?: string;
  fingerprints: {
    sha1: string;
    sha256: string;
    md5: string;
  };
  raw: {
    pem: string;
    der: string;
  };
}

const MAX_ASN1_DEPTH = 14;
const MAX_ASN1_NODES = 240;

const UNIVERSAL_TAG_NAMES: Record<number, string> = {
  1: 'BOOLEAN',
  2: 'INTEGER',
  3: 'BIT STRING',
  4: 'OCTET STRING',
  5: 'NULL',
  6: 'OBJECT IDENTIFIER',
  10: 'ENUMERATED',
  12: 'UTF8String',
  16: 'SEQUENCE',
  17: 'SET',
  18: 'NumericString',
  19: 'PrintableString',
  20: 'TeletexString',
  21: 'VideotexString',
  22: 'IA5String',
  23: 'UTCTime',
  24: 'GeneralizedTime',
  25: 'GraphicString',
  26: 'VisibleString',
  27: 'GeneralString',
  28: 'UniversalString',
  30: 'BMPString',
};

const CURVE_INFO: Record<string, { name: string; size: string }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256 (secp256r1)', size: '256 位' },
  '1.3.132.0.10': { name: 'secp256k1', size: '256 位' },
  '1.3.132.0.34': { name: 'P-384 (secp384r1)', size: '384 位' },
  '1.3.132.0.35': { name: 'P-521 (secp521r1)', size: '521 位' },
  '1.2.156.10197.1.301': { name: 'SM2 (sm2p256v1)', size: '256 位' },
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  let result = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    result += String.fromCharCode(...chunk);
  }
  return result;
}

function bytesToBase64(bytes: Uint8Array): string {
  return btoa(bytesToBinaryString(bytes));
}

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '').replace(/[\s:-]/g, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('无效的 HEX 十六进制数据');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHexCompact(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function formatHexBytes(bytes: Uint8Array, sep = ' '): string {
  if (!bytes.length) return '';
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(sep);
}

export function formatHexDump(bytes: Uint8Array, bytesPerLine = 16): string {
  if (!bytes.length) return '';
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += bytesPerLine) {
    const slice = bytes.subarray(offset, offset + bytesPerLine);
    const addr = offset.toString(16).padStart(4, '0').toUpperCase();
    const hexParts: string[] = [];
    let ascii = '';
    for (let i = 0; i < bytesPerLine; i++) {
      if (i < slice.length) {
        const b = slice[i];
        hexParts.push(b.toString(16).padStart(2, '0').toUpperCase());
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
      }
    }
    const left = hexParts.slice(0, 8).join(' ');
    const right = hexParts.slice(8).join(' ');
    lines.push(`${addr}  ${left}  ${right}  |${ascii}|`);
  }
  return lines.join('\n');
}

function getValueHexBytes(block: asn1js.BaseBlock): Uint8Array {
  const vb = block.valueBlock as any;
  if (vb?.valueHexView instanceof Uint8Array) {
    return vb.valueHexView;
  }
  if (vb?.valueHex instanceof ArrayBuffer) {
    return new Uint8Array(vb.valueHex);
  }
  if (block.valueBeforeDecodeView instanceof Uint8Array) {
    return block.valueBeforeDecodeView;
  }
  return new Uint8Array(0);
}

function getChildren(block: asn1js.BaseBlock): asn1js.BaseBlock[] {
  const vb = block.valueBlock as any;
  if (Array.isArray(vb?.value)) {
    return vb.value as asn1js.BaseBlock[];
  }
  return [];
}

function decodeStrictDer(bytes: Uint8Array): asn1js.BaseBlock | null {
  if (!bytes.length) return null;
  try {
    const parsed = asn1js.fromBER(toArrayBuffer(bytes));
    if (parsed.offset !== bytes.length || parsed.result.error) {
      return null;
    }
    return parsed.result;
  } catch {
    return null;
  }
}

function decodeImplicitUniversal(tag: number, raw: Uint8Array): asn1js.BaseBlock | null {
  const len = raw.length;
  const lenBytes: number[] = [];
  if (len < 0x80) {
    lenBytes.push(len);
  } else {
    const octets: number[] = [];
    let n = len;
    while (n > 0) {
      octets.unshift(n & 0xff);
      n >>= 8;
    }
    lenBytes.push(0x80 | octets.length, ...octets);
  }
  const wrapped = new Uint8Array(1 + lenBytes.length + len);
  wrapped[0] = tag;
  wrapped.set(lenBytes, 1);
  wrapped.set(raw, 1 + lenBytes.length);
  return decodeStrictDer(wrapped);
}

function isReadableText(str: string, strictRaw = false): boolean {
  if (!str) return false;
  const trimmed = str.trim();
  if (!trimmed) return false;

  let printableChars = 0;
  let meaningfulChars = 0;

  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0xfffd) return false;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return false;
    if (code >= 0x7f && code <= 0x9f) return false;

    printableChars++;
    if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      '._-:/@=+(), '.includes(str[i])
    ) {
      meaningfulChars++;
    }
  }

  if (printableChars === 0) return false;
  if (strictRaw) {
    if (trimmed.length < 2) return false;
    return meaningfulChars / printableChars >= 0.8;
  }
  return true;
}

function tryDecodeReadableText(bytes: Uint8Array, strictRaw = false): string | null {
  if (!bytes.length) return null;

  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (isReadableText(utf8, strictRaw)) {
      return utf8;
    }
  } catch {
    // Fallback to GBK below
  }

  try {
    const gbk = new TextDecoder('gbk', { fatal: true }).decode(bytes);
    if (isReadableText(gbk, true) && /[\u4e00-\u9fff]/.test(gbk)) {
      return gbk;
    }
  } catch {
    // Ignore unsupported GBK or invalid bytes
  }

  return null;
}

function decodeUniversalString(bytes: Uint8Array): string {
  const codePoints: number[] = [];
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const cp =
      ((bytes[i] << 24) >>> 0) |
      (bytes[i + 1] << 16) |
      (bytes[i + 2] << 8) |
      bytes[i + 3];
    if (cp <= 0x10ffff) codePoints.push(cp);
  }
  return String.fromCodePoint(...codePoints);
}

function decodeAsn1StringBlock(block: asn1js.BaseBlock): string | null {
  const tagClass = block.idBlock.tagClass;
  const tagNumber = block.idBlock.tagNumber;
  if (tagClass !== 1) return null;

  const bytes = getValueHexBytes(block);

  if (tagNumber === 12) {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      return (block.valueBlock as any).value ?? '';
    }
  }
  if (tagNumber === 30) {
    try {
      return new TextDecoder('utf-16be').decode(bytes);
    } catch {
      return (block.valueBlock as any).value ?? '';
    }
  }
  if (tagNumber === 28) {
    try {
      return decodeUniversalString(bytes);
    } catch {
      return (block.valueBlock as any).value ?? '';
    }
  }
  if (
    tagNumber === 18 ||
    tagNumber === 19 ||
    tagNumber === 20 ||
    tagNumber === 21 ||
    tagNumber === 22 ||
    tagNumber === 25 ||
    tagNumber === 26 ||
    tagNumber === 27
  ) {
    if (tagNumber === 20) {
      // TeletexString / T61String in CAs often carries UTF-8 or GBK bytes
      const decoded = tryDecodeReadableText(bytes, false);
      if (decoded !== null) return decoded;
    }
    const val = (block.valueBlock as any).value;
    if (typeof val === 'string') {
      const utf8 = tryDecodeReadableText(bytes, false);
      return utf8 ?? val;
    }
    return new TextDecoder('latin1').decode(bytes);
  }
  return null;
}

function parseAsn1TimeBlock(block: asn1js.BaseBlock): Date {
  if (block instanceof asn1js.UTCTime || block instanceof asn1js.GeneralizedTime) {
    const d = block.toDate();
    if (!Number.isNaN(d.getTime())) return d;
  }

  const raw = new TextDecoder('ascii').decode(getValueHexBytes(block)).trim();
  const utcMatch = raw.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z?$/);
  if (utcMatch) {
    const yy = parseInt(utcMatch[1], 10);
    const fullYear = yy >= 50 ? 1900 + yy : 2000 + yy;
    return new Date(
      Date.UTC(
        fullYear,
        parseInt(utcMatch[2], 10) - 1,
        parseInt(utcMatch[3], 10),
        parseInt(utcMatch[4], 10),
        parseInt(utcMatch[5], 10),
        parseInt(utcMatch[6] || '0', 10)
      )
    );
  }

  const genMatch = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(\.\d+)?Z?$/);
  if (genMatch) {
    return new Date(
      Date.UTC(
        parseInt(genMatch[1], 10),
        parseInt(genMatch[2], 10) - 1,
        parseInt(genMatch[3], 10),
        parseInt(genMatch[4], 10),
        parseInt(genMatch[5], 10),
        parseInt(genMatch[6] || '0', 10)
      )
    );
  }

  return new Date(0);
}

function formatIsoTime(date: Date): string {
  if (Number.isNaN(date.getTime())) return '无效时间';
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function formatIntegerBytes(bytes: Uint8Array): string {
  if (!bytes.length) return '0';
  const hex = formatHexBytes(bytes, ':');
  if (bytes.length <= 6) {
    let val = 0n;
    const negative = (bytes[0] & 0x80) !== 0;
    for (const b of bytes) {
      val = (val << 8n) | BigInt(b);
    }
    if (negative) {
      val -= 1n << BigInt(bytes.length * 8);
    }
    return `${val.toString(10)} (0x${bytesToHexCompact(bytes)})`;
  }
  return hex;
}

function formatSerialBytes(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  let view = bytes;
  if (view.length > 1 && view[0] === 0x00 && (view[1] & 0x80) !== 0) {
    view = view.subarray(1);
  }
  return bytesToHexCompact(view);
}

function getBitLengthFromPositiveInteger(bytes: Uint8Array): number {
  let start = 0;
  while (start < bytes.length && bytes[start] === 0) {
    start++;
  }
  if (start >= bytes.length) return 0;
  const firstByte = bytes[start];
  const leadingBits = 8 - Math.clz32(firstByte) + 24;
  return leadingBits + (bytes.length - start - 1) * 8;
}

function formatOidWithName(oid: string, industry: IndustryType): string {
  const meta = getOidMetadata(oid, industry);
  if (meta.known && meta.name !== oid) {
    return `${meta.name} (${oid})`;
  }
  return oid;
}

function formatIpAddress(bytes: Uint8Array): string {
  if (bytes.length === 4) {
    return Array.from(bytes).join('.');
  }
  if (bytes.length === 16) {
    const groups: string[] = [];
    for (let i = 0; i < 16; i += 2) {
      groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
    }
    return groups.join(':');
  }
  if (bytes.length === 8) {
    const ip = Array.from(bytes.subarray(0, 4)).join('.');
    const mask = Array.from(bytes.subarray(4, 8)).join('.');
    return `${ip}/${mask}`;
  }
  if (bytes.length === 32) {
    const ip = formatIpAddress(bytes.subarray(0, 16));
    const mask = formatIpAddress(bytes.subarray(16, 32));
    return `${ip}/${mask}`;
  }
  return formatHexBytes(bytes);
}

function parseDistinguishedNameEntries(
  dnBlock: asn1js.BaseBlock,
  industry: IndustryType
): { map: Record<string, string>; entries: CertificateDnEntry[] } {
  const map: Record<string, string> = {};
  const entries: CertificateDnEntry[] = [];

  for (const rdn of getChildren(dnBlock)) {
    for (const atv of getChildren(rdn)) {
      const parts = getChildren(atv);
      if (parts.length < 2) continue;

      const oidBlock = parts[0];
      const valBlock = parts[1];
      if (!(oidBlock instanceof asn1js.ObjectIdentifier)) continue;

      const oid = oidBlock.valueBlock.toString();
      const rawBytes = getValueHexBytes(valBlock);
      const rawHex = formatHexBytes(rawBytes);

      let value = decodeAsn1StringBlock(valBlock);
      if (value === null) {
        if (valBlock instanceof asn1js.ObjectIdentifier) {
          value = formatOidWithName(valBlock.valueBlock.toString(), industry);
        } else {
          value = tryDecodeReadableText(rawBytes, false) ?? `#${bytesToHexCompact(rawBytes)}`;
        }
      }

      const shortName = DN_OID_SHORT_NAMES[oid];
      const meta = getOidMetadata(oid, industry);
      const key = shortName || (meta.known ? meta.name : oid);

      entries.push({
        oid,
        shortName,
        label: meta.known ? meta.name : oid,
        value,
        rawHex,
      });

      if (map[key]) {
        map[key] = `${map[key]}, ${value}`;
      } else {
        map[key] = value;
      }
    }
  }

  return { map, entries };
}

function formatGeneralName(block: asn1js.BaseBlock, industry: IndustryType): string {
  const tagClass = block.idBlock.tagClass;
  const tagNumber = block.idBlock.tagNumber;

  if (tagClass !== 3) {
    return summarizeAsn1Node(block, industry);
  }

  const rawBytes = getValueHexBytes(block);

  switch (tagNumber) {
    case 0: {
      // otherName [0] IMPLICIT SEQUENCE { type-id OBJECT IDENTIFIER, value [0] EXPLICIT ANY }
      let children = getChildren(block);
      if (!children.length && rawBytes.length) {
        const inner = decodeStrictDer(rawBytes);
        if (inner) children = getChildren(inner);
      }
      if (children.length >= 1 && children[0] instanceof asn1js.ObjectIdentifier) {
        const typeOid = children[0].valueBlock.toString();
        const typeLabel = formatOidWithName(typeOid, industry);
        if (children.length >= 2) {
          const valWrapper = children[1];
          const valInner = getChildren(valWrapper)[0] ?? decodeStrictDer(getValueHexBytes(valWrapper));
          const valText = valInner
            ? summarizeAsn1Node(valInner, industry)
            : tryDecodeReadableText(getValueHexBytes(valWrapper), false) ?? formatHexBytes(getValueHexBytes(valWrapper));
          return `OtherName [${typeLabel}]: ${valText}`;
        }
        return `OtherName [${typeLabel}]`;
      }
      return `OtherName: ${formatHexBytes(rawBytes)}`;
    }
    case 1:
      return `Email: ${tryDecodeReadableText(rawBytes, false) ?? new TextDecoder('latin1').decode(rawBytes)}`;
    case 2:
      return `DNS: ${tryDecodeReadableText(rawBytes, false) ?? new TextDecoder('latin1').decode(rawBytes)}`;
    case 3:
      return `X400Address: ${summarizeAsn1Node(block, industry)}`;
    case 4: {
      // directoryName [4] EXPLICIT Name
      const inner = getChildren(block)[0] ?? decodeStrictDer(rawBytes);
      if (inner) {
        const { map } = parseDistinguishedNameEntries(inner, industry);
        const formatted = formatDistinguishedName(map);
        if (formatted) return `目录名 (DN): ${formatted}`;
      }
      return `目录名 (DN): ${formatHexBytes(rawBytes)}`;
    }
    case 5:
      return `EDIPartyName: ${summarizeAsn1Node(block, industry)}`;
    case 6:
      return `URI: ${tryDecodeReadableText(rawBytes, false) ?? new TextDecoder('latin1').decode(rawBytes)}`;
    case 7:
      return `IP: ${formatIpAddress(rawBytes)}`;
    case 8: {
      const oidBlock = decodeImplicitUniversal(0x06, rawBytes);
      if (oidBlock instanceof asn1js.ObjectIdentifier) {
        return `RegisteredID: ${formatOidWithName(oidBlock.valueBlock.toString(), industry)}`;
      }
      return `RegisteredID: ${formatHexBytes(rawBytes)}`;
    }
    default: {
      const text = tryDecodeReadableText(rawBytes, true);
      return `GeneralName [${tagNumber}]: ${text ?? formatHexBytes(rawBytes)}`;
    }
  }
}

function getTagLabel(block: asn1js.BaseBlock): string {
  const { tagClass, tagNumber, isConstructed } = block.idBlock;
  if (tagClass === 1) {
    return UNIVERSAL_TAG_NAMES[tagNumber] || `UNIVERSAL [${tagNumber}]`;
  }
  const className = tagClass === 2 ? 'APPLICATION' : tagClass === 3 ? 'CONTEXT' : 'PRIVATE';
  return `[${tagNumber}] ${className}${isConstructed ? ' (Constructed)' : ''}`;
}

function renderAsn1Tree(
  block: asn1js.BaseBlock,
  industry: IndustryType,
  depth = 0,
  counter = { count: 0 }
): string {
  const indent = '  '.repeat(depth);
  if (counter.count >= MAX_ASN1_NODES) {
    return `${indent}...(节点过多，已省略后续项)`;
  }
  if (depth > MAX_ASN1_DEPTH) {
    return `${indent}...(嵌套过深，已省略)`;
  }
  counter.count++;

  const tagLabel = getTagLabel(block);

  if (block instanceof asn1js.ObjectIdentifier) {
    const oid = block.valueBlock.toString();
    return `${indent}${tagLabel}: ${formatOidWithName(oid, industry)}`;
  }

  if (block instanceof asn1js.Boolean) {
    return `${indent}${tagLabel}: ${block.valueBlock.value ? 'true' : 'false'}`;
  }

  if (block instanceof asn1js.Null) {
    return `${indent}${tagLabel}`;
  }

  if (block instanceof asn1js.Integer || block instanceof asn1js.Enumerated) {
    return `${indent}${tagLabel}: ${formatIntegerBytes(getValueHexBytes(block))}`;
  }

  if (block instanceof asn1js.UTCTime || block instanceof asn1js.GeneralizedTime) {
    return `${indent}${tagLabel}: ${formatIsoTime(parseAsn1TimeBlock(block))}`;
  }

  const strVal = decodeAsn1StringBlock(block);
  if (strVal !== null) {
    return `${indent}${tagLabel}: "${strVal}"`;
  }

  if (block instanceof asn1js.BitString) {
    const bytes = getValueHexBytes(block);
    const unused = block.valueBlock.unusedBits || 0;
    const totalBits = Math.max(0, bytes.length * 8 - unused);
    const header = `${indent}${tagLabel} (${totalBits} bits${unused ? `, unused=${unused}` : ''})`;
    if (unused === 0 && bytes.length >= 2) {
      const inner = decodeStrictDer(bytes);
      if (inner) {
        return `${header} [封装 ASN.1]\n${renderAsn1Tree(inner, industry, depth + 1, counter)}`;
      }
    }
    return `${header}: ${formatHexBytes(bytes)}`;
  }

  if (block instanceof asn1js.OctetString) {
    const bytes = getValueHexBytes(block);
    const inner = bytes.length >= 2 ? decodeStrictDer(bytes) : null;
    if (inner) {
      return `${indent}${tagLabel} (${bytes.length} 字节) [封装 ASN.1]\n${renderAsn1Tree(inner, industry, depth + 1, counter)}`;
    }
    const text = tryDecodeReadableText(bytes, true);
    if (text !== null) {
      return `${indent}${tagLabel} (${bytes.length} 字节): "${text}"\n${indent}  HEX: ${formatHexBytes(bytes)}`;
    }
    return `${indent}${tagLabel} (${bytes.length} 字节): ${formatHexBytes(bytes)}`;
  }

  const children = getChildren(block);
  if (block.idBlock.isConstructed || children.length > 0) {
    if (!children.length) {
      return `${indent}${tagLabel} (空)`;
    }
    const lines = [`${indent}${tagLabel} (${children.length} 项)`];
    for (const child of children) {
      if (counter.count >= MAX_ASN1_NODES) {
        lines.push(`${indent}  ...(更多节点已省略)`);
        break;
      }
      lines.push(renderAsn1Tree(child, industry, depth + 1, counter));
    }
    return lines.join('\n');
  }

  // Primitive CONTEXT_SPECIFIC / APPLICATION / PRIVATE
  const rawBytes = getValueHexBytes(block);
  const inner = rawBytes.length >= 2 ? decodeStrictDer(rawBytes) : null;
  if (inner) {
    return `${indent}${tagLabel} (${rawBytes.length} 字节) [封装 ASN.1]\n${renderAsn1Tree(inner, industry, depth + 1, counter)}`;
  }
  const text = tryDecodeReadableText(rawBytes, true);
  if (text !== null) {
    return `${indent}${tagLabel} (${rawBytes.length} 字节): "${text}"`;
  }
  return `${indent}${tagLabel} (${rawBytes.length} 字节): ${formatHexBytes(rawBytes)}`;
}

function summarizeAsn1Node(block: asn1js.BaseBlock, industry: IndustryType, depth = 0): string {
  if (depth > 6) return '...';

  if (block instanceof asn1js.ObjectIdentifier) {
    return formatOidWithName(block.valueBlock.toString(), industry);
  }
  if (block instanceof asn1js.Boolean) {
    return block.valueBlock.value ? '是 (true)' : '否 (false)';
  }
  if (block instanceof asn1js.Null) {
    return 'NULL';
  }
  if (block instanceof asn1js.Integer || block instanceof asn1js.Enumerated) {
    return formatIntegerBytes(getValueHexBytes(block));
  }
  if (block instanceof asn1js.UTCTime || block instanceof asn1js.GeneralizedTime) {
    return formatIsoTime(parseAsn1TimeBlock(block));
  }
  const strVal = decodeAsn1StringBlock(block);
  if (strVal !== null) {
    return strVal;
  }
  if (block instanceof asn1js.OctetString) {
    const bytes = getValueHexBytes(block);
    const inner = bytes.length >= 2 ? decodeStrictDer(bytes) : null;
    if (inner) return summarizeAsn1Node(inner, industry, depth + 1);
    const text = tryDecodeReadableText(bytes, true);
    if (text !== null) return text;
    return formatHexBytes(bytes);
  }
  if (block instanceof asn1js.BitString) {
    const bytes = getValueHexBytes(block);
    if ((block.valueBlock.unusedBits || 0) === 0 && bytes.length >= 2) {
      const inner = decodeStrictDer(bytes);
      if (inner) return summarizeAsn1Node(inner, industry, depth + 1);
    }
    return formatHexBytes(bytes);
  }

  const children = getChildren(block);
  if (children.length > 0) {
    return children
      .slice(0, 6)
      .map((child) => summarizeAsn1Node(child, industry, depth + 1))
      .filter(Boolean)
      .join(' · ');
  }

  const rawBytes = getValueHexBytes(block);
  const inner = rawBytes.length >= 2 ? decodeStrictDer(rawBytes) : null;
  if (inner) return summarizeAsn1Node(inner, industry, depth + 1);
  const text = tryDecodeReadableText(rawBytes, true);
  return text ?? formatHexBytes(rawBytes);
}

function buildHumanReadableFallback(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields?: CertificateExtensionField[] } {
  const strVal = decodeAsn1StringBlock(block);
  if (strVal !== null) {
    return {
      value: strVal,
      summary: strVal,
      fields: [{ label: `解码内容 (${getTagLabel(block)})`, value: strVal }],
    };
  }

  if (block instanceof asn1js.ObjectIdentifier) {
    const text = formatOidWithName(block.valueBlock.toString(), industry);
    return {
      value: text,
      summary: text,
      fields: [{ label: '对象标识符 (OID)', value: text, mono: true }],
    };
  }

  if (block instanceof asn1js.Boolean) {
    const text = block.valueBlock.value ? '是 (true)' : '否 (false)';
    return {
      value: text,
      summary: text,
      fields: [{ label: '布尔值', value: text }],
    };
  }

  if (block instanceof asn1js.Null) {
    return {
      value: 'NULL (标记存在，无附加值)',
      summary: 'NULL',
      fields: [{ label: '值', value: 'NULL (无附加数据)' }],
    };
  }

  if (block instanceof asn1js.Integer || block instanceof asn1js.Enumerated) {
    const text = formatIntegerBytes(getValueHexBytes(block));
    return {
      value: text,
      summary: text,
      fields: [{ label: '整数值', value: text, mono: true }],
    };
  }

  if (block instanceof asn1js.UTCTime || block instanceof asn1js.GeneralizedTime) {
    const text = formatIsoTime(parseAsn1TimeBlock(block));
    return {
      value: text,
      summary: text,
      fields: [{ label: '时间', value: text }],
    };
  }

  if (block instanceof asn1js.OctetString) {
    const bytes = getValueHexBytes(block);
    const inner = bytes.length >= 2 ? decodeStrictDer(bytes) : null;
    if (inner) {
      return buildHumanReadableFallback(inner, industry);
    }
    const text = tryDecodeReadableText(bytes, true);
    const hex = formatHexBytes(bytes);
    if (text !== null) {
      return {
        value: text,
        summary: text,
        fields: [
          { label: '解码文本', value: text },
          { label: '原始十六进制', value: hex, mono: true },
        ],
      };
    }
    return {
      value: hex || '(空)',
      summary: hex ? `${bytes.length} 字节 · ${hex.slice(0, 48)}` : '(空)',
      fields: [
        { label: '数据长度', value: `${bytes.length} 字节` },
        { label: '十六进制', value: hex || '(空)', mono: true },
      ],
    };
  }

  const tree = renderAsn1Tree(block, industry);
  const summary = summarizeAsn1Node(block, industry);
  const fields: CertificateExtensionField[] = [];

  // Extract concise key-value hints for top-level SEQUENCE / SET items
  const children = getChildren(block);
  if (children.length > 0 && children.length <= 12) {
    children.forEach((child, index) => {
      const childSummary = summarizeAsn1Node(child, industry);
      if (childSummary) {
        fields.push({
          label: `项目 [${index}] · ${getTagLabel(child)}`,
          value: childSummary,
          mono: !/[\u4e00-\u9fff]/.test(childSummary),
        });
      }
    });
  }

  return {
    value: tree,
    summary: summary || tree.split('\n')[0] || '(已解析 ASN.1)',
    fields: fields.length ? fields : undefined,
  };
}

// --- Specific Standard X.509 Extension Decoders ---

function parseKeyUsageBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} {
  const bytes = getValueHexBytes(block);
  const unused = block instanceof asn1js.BitString ? block.valueBlock.unusedBits || 0 : 0;
  const totalBits = Math.max(0, bytes.length * 8 - unused);

  const bitLabels = [
    '数字签名 (Digital Signature)',
    '内容承诺 / 不可否认性 (Non Repudiation)',
    '密钥加密 (Key Encipherment)',
    '数据加密 (Data Encipherment)',
    '密钥协商 (Key Agreement)',
    '证书签名 (Key Cert Sign)',
    'CRL 签名 (CRL Sign)',
    '仅加密 (Encipher Only)',
    '仅解密 (Decipher Only)',
  ];

  const usages: string[] = [];
  for (let i = 0; i < Math.min(bitLabels.length, totalBits); i++) {
    const byteIndex = Math.floor(i / 8);
    const bitMask = 0x80 >> (i % 8);
    if ((bytes[byteIndex] & bitMask) !== 0) {
      usages.push(bitLabels[i]);
    }
  }

  const text = usages.length ? usages.join('\n') : '未指定';
  return {
    value: text,
    summary: usages.length ? usages.map((u) => u.split(' (')[0]).join('、') : '未指定',
    fields: [
      { label: '允许用途', value: usages.length ? usages.join('；') : '未指定' },
      { label: '位掩码 (Hex)', value: formatHexBytes(bytes) || '00', mono: true },
    ],
  };
}

function parseBasicConstraintsBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} {
  let isCA = false;
  let pathLen: string | undefined;

  for (const child of getChildren(block)) {
    if (child instanceof asn1js.Boolean) {
      isCA = child.valueBlock.value;
    } else if (child instanceof asn1js.Integer) {
      pathLen = String(child.valueBlock.valueDec);
    }
  }

  const fields: CertificateExtensionField[] = [
    { label: '是否为 CA 证书', value: isCA ? '是 (CA=TRUE)' : '否 (CA=FALSE)' },
  ];
  const lines = [`CA: ${isCA ? '是' : '否'}`];
  if (pathLen !== undefined) {
    fields.push({ label: '路径长度限制 (pathLenConstraint)', value: pathLen });
    lines.push(`路径长度限制: ${pathLen}`);
  }

  return {
    value: lines.join('\n'),
    summary: pathLen !== undefined ? `CA: ${isCA ? '是' : '否'}, 路径长度限制: ${pathLen}` : `CA: ${isCA ? '是' : '否'}`,
    fields,
  };
}

function parseSubjectKeyIdentifierBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} {
  const bytes = getValueHexBytes(block);
  const hex = formatHexBytes(bytes, ':');
  return {
    value: hex,
    summary: hex,
    fields: [{ label: '密钥标识符 (Key ID)', value: hex, mono: true }],
  };
}

function parseAuthorityKeyIdentifierBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const fields: CertificateExtensionField[] = [];
  const lines: string[] = [];

  for (const item of getChildren(block)) {
    const tag = item.idBlock.tagNumber;
    const raw = getValueHexBytes(item);
    if (tag === 0) {
      const keyId = formatHexBytes(raw, ':');
      fields.push({ label: '授权密钥标识 (Key ID)', value: keyId, mono: true });
      lines.push(`Key ID: ${keyId}`);
    } else if (tag === 1) {
      const names = getChildren(item).map((gn) => formatGeneralName(gn, industry));
      const issuerText = names.length ? names.join('\n') : formatHexBytes(raw);
      fields.push({ label: '授权证书颁发者 (Cert Issuer)', value: issuerText });
      lines.push(`Issuer: ${issuerText}`);
    } else if (tag === 2) {
      const serial = formatHexBytes(raw, ':');
      fields.push({ label: '授权证书序列号 (Cert Serial)', value: serial, mono: true });
      lines.push(`Serial: ${serial}`);
    }
  }

  if (!lines.length) {
    const fallback = formatHexBytes(getValueHexBytes(block), ':');
    return {
      value: fallback,
      summary: fallback,
      fields: [{ label: '授权密钥标识', value: fallback, mono: true }],
    };
  }

  return {
    value: lines.join('\n'),
    summary: lines[0],
    fields,
  };
}

function parseGeneralNamesExtension(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const names = getChildren(block).map((item) => formatGeneralName(item, industry));
  const fields = names.map((entry, idx) => {
    const sep = entry.indexOf(': ');
    if (sep > 0) {
      return {
        label: `${entry.slice(0, sep)} #${idx + 1}`,
        value: entry.slice(sep + 2),
        mono: true,
      };
    }
    return { label: `条目 #${idx + 1}`, value: entry, mono: true };
  });

  return {
    value: names.length ? names.join('\n') : '无',
    summary: names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` 等 ${names.length} 项` : '') : '无',
    fields,
  };
}

function parseExtKeyUsageBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const items: string[] = [];
  const fields: CertificateExtensionField[] = [];

  for (const child of getChildren(block)) {
    if (child instanceof asn1js.ObjectIdentifier) {
      const oid = child.valueBlock.toString();
      const meta = getOidMetadata(oid, industry);
      const formatted = meta.known && meta.name !== oid ? `${meta.name} (${oid})` : oid;
      items.push(formatted);
      fields.push({
        label: meta.known ? meta.name : '扩展用途 OID',
        value: oid,
        mono: true,
      });
    }
  }

  return {
    value: items.length ? items.join('\n') : '未指定',
    summary: items.length ? items.map((s) => s.split(' (')[0]).join('、') : '未指定',
    fields,
  };
}

function parseCrlDistributionPointsBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const reasonNames = [
    '未使用 (unused)',
    '密钥泄露 (keyCompromise)',
    'CA 泄露 (cACompromise)',
    '隶属关系变更 (affiliationChanged)',
    '已被取代 (superseded)',
    '停止运行 (cessationOfOperation)',
    '证书挂起 (certificateHold)',
    '权限撤销 (privilegeWithdrawn)',
    'AA 泄露 (aACompromise)',
  ];

  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];
  const urls: string[] = [];

  getChildren(block).forEach((dp, index) => {
    const dpLabel = `分发点 #${index + 1}`;
    const dpLines: string[] = [];

    for (const part of getChildren(dp)) {
      if (part.idBlock.tagClass !== 3) continue;
      if (part.idBlock.tagNumber === 0) {
        // distributionPoint [0] DistributionPointName
        for (const nameChoice of getChildren(part)) {
          if (nameChoice.idBlock.tagClass === 3 && nameChoice.idBlock.tagNumber === 0) {
            // fullName [0] GeneralNames
            for (const gn of getChildren(nameChoice)) {
              const formatted = formatGeneralName(gn, industry);
              dpLines.push(formatted);
              fields.push({ label: `${dpLabel} 地址`, value: formatted, mono: true });
              urls.push(formatted.replace(/^URI:\s*/, ''));
            }
          } else if (nameChoice.idBlock.tagClass === 3 && nameChoice.idBlock.tagNumber === 1) {
            // nameRelativeToCRLIssuer [1]
            const { map } = parseDistinguishedNameEntries(nameChoice, industry);
            const dn = formatDistinguishedName(map) || summarizeAsn1Node(nameChoice, industry);
            dpLines.push(`相对名称: ${dn}`);
            fields.push({ label: `${dpLabel} 相对名称`, value: dn });
          }
        }
      } else if (part.idBlock.tagNumber === 1) {
        // reasons [1] ReasonFlags BIT STRING (IMPLICIT tag [1] over BIT STRING)
        const raw = getValueHexBytes(part);
        let unusedBits = 0;
        let bitBytes: Uint8Array;
        if (part instanceof asn1js.BitString) {
          unusedBits = part.valueBlock.unusedBits || 0;
          bitBytes = raw;
        } else if (raw.length >= 1) {
          unusedBits = raw[0] <= 7 ? raw[0] : 0;
          bitBytes = raw.subarray(1);
        } else {
          bitBytes = new Uint8Array(0);
        }
        const totalBits = Math.max(0, bitBytes.length * 8 - unusedBits);
        const activeReasons: string[] = [];
        for (let i = 0; i < Math.min(reasonNames.length, totalBits); i++) {
          if ((bitBytes[Math.floor(i / 8)] & (0x80 >> (i % 8))) !== 0) {
            activeReasons.push(reasonNames[i]);
          }
        }
        const reasonStr = activeReasons.join('、') || formatHexBytes(raw);
        dpLines.push(`吊销原因: ${reasonStr}`);
        fields.push({ label: `${dpLabel} 吊销原因`, value: reasonStr });
      } else if (part.idBlock.tagNumber === 2) {
        // cRLIssuer [2] GeneralNames
        const issuers = getChildren(part).map((gn) => formatGeneralName(gn, industry));
        if (issuers.length) {
          dpLines.push(`CRL 颁发者: ${issuers.join(', ')}`);
          fields.push({ label: `${dpLabel} CRL 颁发者`, value: issuers.join(', ') });
        }
      }
    }

    if (dpLines.length) {
      lines.push(`[${dpLabel}]\n${dpLines.map((l) => `  ${l}`).join('\n')}`);
    }
  });

  if (!lines.length) {
    const fallback = buildHumanReadableFallback(block, industry);
    return { ...fallback, fields: fallback.fields || [] };
  }

  return {
    value: lines.join('\n\n'),
    summary: urls.length ? urls.join(', ') : lines[0].replace(/\s+/g, ' '),
    fields,
  };
}

function parseAuthorityInfoAccessBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];

  for (const desc of getChildren(block)) {
    const parts = getChildren(desc);
    if (parts.length < 2) continue;
    const methodOid = parts[0] instanceof asn1js.ObjectIdentifier ? parts[0].valueBlock.toString() : '';
    const methodLabel = methodOid ? formatOidWithName(methodOid, industry) : summarizeAsn1Node(parts[0], industry);
    const location = formatGeneralName(parts[1], industry);
    lines.push(`${methodLabel}\n  ${location}`);
    fields.push({
      label: methodOid ? getOidMetadata(methodOid, industry).name : '访问方法',
      value: location,
      mono: true,
    });
  }

  if (!lines.length) {
    const fallback = buildHumanReadableFallback(block, industry);
    return { ...fallback, fields: fallback.fields || [] };
  }

  return {
    value: lines.join('\n\n'),
    summary: fields.map((f) => `${f.label.split(' (')[0]}: ${f.value.replace(/^URI:\s*/, '')}`).join(' | '),
    fields,
  };
}

function parseCertificatePoliciesBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];
  const summaryParts: string[] = [];

  getChildren(block).forEach((policyInfo, index) => {
    const parts = getChildren(policyInfo);
    if (!parts.length) return;
    const policyOid = parts[0] instanceof asn1js.ObjectIdentifier ? parts[0].valueBlock.toString() : '';
    const policyLabel = policyOid ? formatOidWithName(policyOid, industry) : summarizeAsn1Node(parts[0], industry);
    summaryParts.push(policyOid ? getOidMetadata(policyOid, industry).name : policyLabel);

    const entryLines = [`[策略 #${index + 1}] ${policyLabel}`];
    fields.push({ label: `策略 #${index + 1} OID`, value: policyLabel, mono: true });

    if (parts.length > 1) {
      for (const qualifierInfo of getChildren(parts[1])) {
        const qParts = getChildren(qualifierInfo);
        if (qParts.length < 2) continue;
        const qOid = qParts[0] instanceof asn1js.ObjectIdentifier ? qParts[0].valueBlock.toString() : '';
        const qName = qOid ? getOidMetadata(qOid, industry).name : '限定符';
        let qVal = '';
        if (qOid === '1.3.6.1.5.5.7.2.1') {
          qVal = decodeAsn1StringBlock(qParts[1]) ?? summarizeAsn1Node(qParts[1], industry);
        } else if (qOid === '1.3.6.1.5.5.7.2.2') {
          // UserNotice ::= SEQUENCE { noticeRef OPTIONAL, explicitText OPTIONAL }
          const unParts = getChildren(qParts[1]).map((p) => summarizeAsn1Node(p, industry));
          qVal = unParts.join(' | ');
        } else {
          qVal = summarizeAsn1Node(qParts[1], industry);
        }
        entryLines.push(`  ${qName}: ${qVal}`);
        fields.push({ label: `策略 #${index + 1} ${qName}`, value: qVal, mono: qOid === '1.3.6.1.5.5.7.2.1' });
      }
    }

    lines.push(entryLines.join('\n'));
  });

  if (!lines.length) {
    const fallback = buildHumanReadableFallback(block, industry);
    return { ...fallback, fields: fallback.fields || [] };
  }

  return {
    value: lines.join('\n\n'),
    summary: summaryParts.join('、'),
    fields,
  };
}

function parseNameConstraintsBlock(
  block: asn1js.BaseBlock,
  industry: IndustryType
): { value: string; summary: string; fields: CertificateExtensionField[] } {
  const permitted: string[] = [];
  const excluded: string[] = [];

  for (const subtreeGroup of getChildren(block)) {
    if (subtreeGroup.idBlock.tagClass !== 3) continue;
    const target = subtreeGroup.idBlock.tagNumber === 0 ? permitted : subtreeGroup.idBlock.tagNumber === 1 ? excluded : null;
    if (!target) continue;
    for (const subtree of getChildren(subtreeGroup)) {
      const base = getChildren(subtree)[0];
      if (base) target.push(formatGeneralName(base, industry));
    }
  }

  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];
  if (permitted.length) {
    lines.push(`允许范围 (Permitted):\n${permitted.map((v) => `  ${v}`).join('\n')}`);
    fields.push({ label: '允许范围 (Permitted)', value: permitted.join('\n'), mono: true });
  }
  if (excluded.length) {
    lines.push(`排除范围 (Excluded):\n${excluded.map((v) => `  ${v}`).join('\n')}`);
    fields.push({ label: '排除范围 (Excluded)', value: excluded.join('\n'), mono: true });
  }

  if (!lines.length) {
    const fallback = buildHumanReadableFallback(block, industry);
    return { ...fallback, fields: fallback.fields || [] };
  }

  return {
    value: lines.join('\n\n'),
    summary: `允许 ${permitted.length} 项 / 排除 ${excluded.length} 项`,
    fields,
  };
}

function parsePrivateKeyUsagePeriodBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} {
  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];

  for (const part of getChildren(block)) {
    const raw = getValueHexBytes(part);
    const decodedTime = decodeImplicitUniversal(0x18, raw);
    const formatted = decodedTime ? formatIsoTime(parseAsn1TimeBlock(decodedTime)) : formatHexBytes(raw);
    if (part.idBlock.tagNumber === 0) {
      lines.push(`私钥生效时间 (notBefore): ${formatted}`);
      fields.push({ label: '私钥生效时间', value: formatted });
    } else if (part.idBlock.tagNumber === 1) {
      lines.push(`私钥过期时间 (notAfter): ${formatted}`);
      fields.push({ label: '私钥过期时间', value: formatted });
    }
  }

  return {
    value: lines.join('\n') || '无',
    summary: lines.join(' / ') || '无',
    fields,
  };
}

function parseSctListBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} | null {
  const data = getValueHexBytes(block);
  if (data.length < 4) return null;

  const listLen = (data[0] << 8) | data[1];
  if (listLen + 2 !== data.length) return null;

  const hashNames: Record<number, string> = { 0: 'None', 1: 'MD5', 2: 'SHA1', 3: 'SHA224', 4: 'SHA256', 5: 'SHA384', 6: 'SHA512' };
  const sigNames: Record<number, string> = { 0: 'Anonymous', 1: 'RSA', 2: 'DSA', 3: 'ECDSA' };

  const lines: string[] = [];
  const fields: CertificateExtensionField[] = [];
  let offset = 2;
  let index = 0;

  while (offset + 2 <= data.length) {
    const sctLen = (data[offset] << 8) | data[offset + 1];
    offset += 2;
    if (offset + sctLen > data.length || sctLen < 43) break;

    const sct = data.subarray(offset, offset + sctLen);
    offset += sctLen;
    index++;

    const version = sct[0];
    const logId = formatHexBytes(sct.subarray(1, 33), ':');
    let tsMs = 0n;
    for (let i = 33; i < 41; i++) {
      tsMs = (tsMs << 8n) | BigInt(sct[i]);
    }
    const tsDate = new Date(Number(tsMs));
    const extLen = (sct[41] << 8) | sct[42];
    const sigOffset = 43 + extLen;
    const hashAlg = sigOffset < sct.length ? hashNames[sct[sigOffset]] ?? `Hash(${sct[sigOffset]})` : '?';
    const sigAlg = sigOffset + 1 < sct.length ? sigNames[sct[sigOffset + 1]] ?? `Sig(${sct[sigOffset + 1]})` : '?';

    lines.push(
      `[SCT #${index}]\n  版本: v${version + 1}\n  Log ID: ${logId}\n  时间戳: ${formatIsoTime(tsDate)}\n  签名算法: ${hashAlg} / ${sigAlg}`
    );
    fields.push({ label: `SCT #${index} 时间戳`, value: formatIsoTime(tsDate) });
    fields.push({ label: `SCT #${index} Log ID`, value: logId, mono: true });
  }

  if (!index) return null;

  return {
    value: lines.join('\n\n'),
    summary: `共 ${index} 条证书透明度 (CT) 时间戳记录`,
    fields,
  };
}

function parseNetscapeCertTypeBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} {
  const bytes = getValueHexBytes(block);
  const labels = [
    'SSL 客户端 (SSL Client)',
    'SSL 服务器 (SSL Server)',
    'S/MIME',
    '对象签名 (Object Signing)',
    '保留 (Reserved)',
    'SSL CA',
    'S/MIME CA',
    '对象签名 CA (Object Signing CA)',
  ];
  const flags: string[] = [];
  if (bytes.length > 0) {
    for (let i = 0; i < 8; i++) {
      if ((bytes[0] & (0x80 >> i)) !== 0) {
        flags.push(labels[i]);
      }
    }
  }
  const text = flags.length ? flags.join('\n') : formatHexBytes(bytes);
  return {
    value: text,
    summary: flags.length ? flags.map((f) => f.split(' (')[0]).join('、') : formatHexBytes(bytes),
    fields: [{ label: '证书类型', value: flags.join('；') || formatHexBytes(bytes) }],
  };
}

function parseGmIdentifyCodeBlock(block: asn1js.BaseBlock): {
  value: string;
  summary: string;
  fields: CertificateExtensionField[];
} | null {
  if (block.idBlock.tagClass === 3) {
    const tag = block.idBlock.tagNumber;
    const raw = getValueHexBytes(block);
    const inner = getChildren(block)[0] ?? decodeStrictDer(raw);
    const text =
      (inner ? decodeAsn1StringBlock(inner) : null) ??
      tryDecodeReadableText(raw, false) ??
      formatHexBytes(raw);
    const labelMap: Record<number, string> = {
      0: '身份证号码 (residenterCardNumber)',
      1: '军官证号码 (militaryOfficerCardNumber)',
      2: '护照号码 (passportNumber)',
    };
    const label = labelMap[tag] || `身份标识 [${tag}]`;
    return {
      value: `${label}: ${text}`,
      summary: `${label.split(' (')[0]}: ${text}`,
      fields: [{ label, value: text, mono: true }],
    };
  }
  const str = decodeAsn1StringBlock(block);
  if (str !== null) {
    return {
      value: str,
      summary: str,
      fields: [{ label: `身份标识码 (${getTagLabel(block)})`, value: str, mono: true }],
    };
  }
  return null;
}

function parseExtension(
  oid: string,
  critical: boolean,
  rawBytes: Uint8Array,
  industry: IndustryType
): CertificateExtension {
  const meta = getOidMetadata(oid, industry);
  const rawHex = formatHexBytes(rawBytes);
  const hexDump = formatHexDump(rawBytes);
  const valueBlock = decodeStrictDer(rawBytes);
  const asn1Tree = valueBlock ? renderAsn1Tree(valueBlock, industry) : undefined;

  let parsed: {
    value: string;
    summary: string;
    fields?: CertificateExtensionField[];
  } | null = null;

  if (valueBlock) {
    try {
      switch (oid) {
        case '2.5.29.15':
          parsed = parseKeyUsageBlock(valueBlock);
          break;
        case '2.5.29.19':
          parsed = parseBasicConstraintsBlock(valueBlock);
          break;
        case '2.5.29.14':
          parsed = parseSubjectKeyIdentifierBlock(valueBlock);
          break;
        case '2.5.29.35':
          parsed = parseAuthorityKeyIdentifierBlock(valueBlock, industry);
          break;
        case '2.5.29.17':
        case '2.5.29.18':
          parsed = parseGeneralNamesExtension(valueBlock, industry);
          break;
        case '2.5.29.37':
          parsed = parseExtKeyUsageBlock(valueBlock, industry);
          break;
        case '2.5.29.31':
        case '2.5.29.46':
          parsed = parseCrlDistributionPointsBlock(valueBlock, industry);
          break;
        case '1.3.6.1.5.5.7.1.1':
        case '1.3.6.1.5.5.7.1.11':
          parsed = parseAuthorityInfoAccessBlock(valueBlock, industry);
          break;
        case '2.5.29.32':
          parsed = parseCertificatePoliciesBlock(valueBlock, industry);
          break;
        case '2.5.29.30':
          parsed = parseNameConstraintsBlock(valueBlock, industry);
          break;
        case '2.5.29.16':
          parsed = parsePrivateKeyUsagePeriodBlock(valueBlock);
          break;
        case '1.3.6.1.4.1.11129.2.4.2':
          parsed = parseSctListBlock(valueBlock);
          break;
        case '1.3.6.1.5.5.7.48.1.5':
          parsed = {
            value: '此 OCSP 签名证书不要求检查吊销状态 (NULL)',
            summary: 'OCSP 不检查吊销',
            fields: [{ label: '含义', value: '客户端无需对该 OCSP 响应签名证书执行吊销检查' }],
          };
          break;
        case '1.3.6.1.4.1.11129.2.4.3':
          parsed = {
            value: '此证书为证书透明度 (CT) 预证书，不得直接用于 TLS 连接 (NULL)',
            summary: 'CT 预证书标记',
            fields: [{ label: '含义', value: 'RFC 6962 Precertificate Poison 关键扩展' }],
          };
          break;
        case '2.16.840.1.113730.1.1':
          parsed = parseNetscapeCertTypeBlock(valueBlock);
          break;
        case '1.2.156.10260.4.1.1':
          parsed = parseGmIdentifyCodeBlock(valueBlock);
          break;
        case '2.5.29.36':
        case '2.5.29.54':
        case '1.3.6.1.5.5.7.1.24':
        case '2.16.840.1.113730.1.13':
        case '1.3.6.1.4.1.311.20.2':
        case '1.3.6.1.4.1.311.21.7':
        default:
          parsed = buildHumanReadableFallback(valueBlock, industry);
          break;
      }
    } catch {
      parsed = buildHumanReadableFallback(valueBlock, industry);
    }
  }

  if (!parsed) {
    // Non-ASN.1 raw payload inside extension OCTET STRING (e.g., plain text or binary custom OID)
    const readable = tryDecodeReadableText(rawBytes, true);
    if (readable !== null) {
      parsed = {
        value: readable,
        summary: readable,
        fields: [
          { label: '解码文本', value: readable },
          { label: '数据长度', value: `${rawBytes.length} 字节` },
        ],
      };
    } else {
      parsed = {
        value: rawHex ? `原始十六进制 (${rawBytes.length} 字节):\n${rawHex}` : '(空扩展值)',
        summary: rawHex ? `${rawBytes.length} 字节 · ${rawHex.slice(0, 48)}` : '(空)',
        fields: [
          { label: '数据长度', value: `${rawBytes.length} 字节` },
          { label: '原始十六进制', value: rawHex || '(空)', mono: true },
        ],
      };
    }
  }

  const finalSummary = (parsed.summary || parsed.value || rawHex || '(空)').replace(/\s+/g, ' ').trim();
  const finalValue = (parsed.value || asn1Tree || rawHex || '(空)').trim();

  return {
    oid,
    name: meta.name,
    description: meta.description,
    critical,
    source: 'extension',
    value: finalValue,
    summary: finalSummary.length > 120 ? `${finalSummary.slice(0, 120)}...` : finalSummary,
    fields: parsed.fields,
    asn1Tree,
    rawHex,
    hexDump,
    byteLength: rawBytes.length,
  };
}

function parsePublicKeyBlock(
  spkiBlock: asn1js.BaseBlock,
  industry: IndustryType
): CertificateInfo['publicKey'] {
  try {
    const parts = getChildren(spkiBlock);
    const algSeq = parts[0];
    const bitString = parts[1];

    const algParts = getChildren(algSeq);
    const algOid = algParts[0] instanceof asn1js.ObjectIdentifier ? algParts[0].valueBlock.toString() : '';
    const paramBlock = algParts[1];
    const pubKeyBytes = getValueHexBytes(bitString);

    if (algOid === '1.2.840.113549.1.1.1') {
      const rsaSeq = decodeStrictDer(pubKeyBytes);
      const rsaParts = rsaSeq ? getChildren(rsaSeq) : [];
      const modulusBytes = rsaParts[0] ? getValueHexBytes(rsaParts[0]) : new Uint8Array(0);
      const exponentBytes = rsaParts[1] ? getValueHexBytes(rsaParts[1]) : new Uint8Array(0);
      const bitLen = getBitLengthFromPositiveInteger(modulusBytes);
      let exponent = '';
      if (exponentBytes.length && exponentBytes.length <= 6) {
        let eVal = 0n;
        for (const b of exponentBytes) eVal = (eVal << 8n) | BigInt(b);
        exponent = eVal.toString(10);
      } else {
        exponent = formatHexBytes(exponentBytes);
      }

      const trimmedModulus =
        modulusBytes.length > 1 && modulusBytes[0] === 0x00 ? modulusBytes.subarray(1) : modulusBytes;

      return {
        algorithm: 'RSA',
        algorithmOid: algOid,
        size: bitLen ? `${bitLen} 位` : '未知',
        exponent,
        modulus: formatHexBytes(trimmedModulus),
      };
    }

    if (algOid === '1.2.156.10197.1.301') {
      return {
        algorithm: 'SM2 (国密)',
        algorithmOid: algOid,
        size: '256 位',
        curve: 'SM2 (sm2p256v1)',
        curveOid: '1.2.156.10197.1.301',
        publicKey: formatHexBytes(pubKeyBytes),
      };
    }

    if (algOid === '1.2.840.10045.2.1') {
      const curveOid =
        paramBlock instanceof asn1js.ObjectIdentifier ? paramBlock.valueBlock.toString() : '';
      const curve = CURVE_INFO[curveOid];
      const isSm2Curve = curveOid === '1.2.156.10197.1.301';

      return {
        algorithm: isSm2Curve ? 'SM2 (国密)' : 'ECDSA / EC Public Key',
        algorithmOid: algOid,
        size: curve?.size || (pubKeyBytes.length ? `${pubKeyBytes.length * 8} 位` : '未知'),
        curve: curve?.name || curveOid || '未知曲线',
        curveOid: curveOid || undefined,
        publicKey: formatHexBytes(pubKeyBytes),
      };
    }

    if (algOid === '1.3.101.112' || algOid === '1.3.101.113') {
      return {
        algorithm: algOid === '1.3.101.112' ? 'Ed25519' : 'Ed448',
        algorithmOid: algOid,
        size: algOid === '1.3.101.112' ? '256 位' : '456 位',
        publicKey: formatHexBytes(pubKeyBytes),
      };
    }

    const meta = getOidMetadata(algOid, industry);
    return {
      algorithm: meta.name || '未知',
      algorithmOid: algOid || undefined,
      size: pubKeyBytes.length ? `${pubKeyBytes.length * 8} 位` : '未知',
      publicKey: formatHexBytes(pubKeyBytes),
    };
  } catch {
    return {
      algorithm: '未知',
      size: '未知',
    };
  }
}

function calculateFingerprintsFromBytes(derBytes: Uint8Array) {
  const binary = bytesToBinaryString(derBytes);

  const md5 = forge.md.md5.create();
  md5.update(binary);

  const sha1 = forge.md.sha1.create();
  sha1.update(binary);

  const sha256 = forge.md.sha256.create();
  sha256.update(binary);

  const toHex = (digest: forge.util.ByteStringBuffer) => {
    const raw = digest.getBytes();
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return formatHexBytes(arr);
  };

  return {
    md5: toHex(md5.digest()),
    sha1: toHex(sha1.digest()),
    sha256: toHex(sha256.digest()),
  };
}

function decodeInputToDerBytes(input: string): Uint8Array {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('请输入证书内容');
  }

  // 1. PEM 格式
  const pemMatch = trimmed.match(
    /-----BEGIN (?:[A-Z0-9 ]*CERTIFICATE)-----([\s\S]*?)-----END (?:[A-Z0-9 ]*CERTIFICATE)-----/
  );
  if (pemMatch) {
    return base64ToBytes(pemMatch[1]);
  }

  // 2. 优先判断 DER HEX（常见以 30 开头且全为偶数字节十六进制，防止被误判为 Base64）
  const hexCandidate = trimmed.replace(/^0x/i, '').replace(/[\s:-]/g, '');
  if (
    hexCandidate.length >= 20 &&
    hexCandidate.length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(hexCandidate) &&
    hexCandidate.toLowerCase().startsWith('30')
  ) {
    const hexBytes = hexToBytes(hexCandidate);
    if (decodeStrictDer(hexBytes)) {
      return hexBytes;
    }
  }

  // 3. Base64 格式（无 PEM 头尾）
  if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    try {
      const b64Bytes = base64ToBytes(trimmed);
      if (decodeStrictDer(b64Bytes)) {
        return b64Bytes;
      }
    } catch {
      // Fallback to HEX below
    }
  }

  // 4. 兜底 HEX
  if (hexCandidate.length >= 4 && hexCandidate.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hexCandidate)) {
    return hexToBytes(hexCandidate);
  }

  throw new Error('无法识别的证书格式。请输入 PEM、Base64 或 HEX 格式的证书');
}

function extractCertificateInfoFromDerBytes(
  derBytes: Uint8Array,
  industry: IndustryType = 'standard'
): CertificateInfo {
  const parsed = asn1js.fromBER(toArrayBuffer(derBytes));
  if (parsed.offset === -1 || parsed.result.error) {
    throw new Error('无效的 ASN.1 DER 证书结构');
  }
  if (parsed.offset < derBytes.byteLength) {
    const trailing = derBytes.subarray(parsed.offset);
    const onlyWhitespace = trailing.every((b) => b === 0x09 || b === 0x0a || b === 0x0d || b === 0x20);
    if (!onlyWhitespace) {
      throw new Error('无效的证书 DER 数据：末尾存在多余非空白字节');
    }
  }
  const certDerBytes = derBytes.subarray(0, parsed.offset);

  const rootChildren = getChildren(parsed.result);
  if (rootChildren.length < 3 || !(rootChildren[0] instanceof asn1js.Sequence)) {
    throw new Error('不是有效的 X.509 证书结构');
  }

  const tbsChildren = getChildren(rootChildren[0]);
  if (tbsChildren.length < 6) {
    throw new Error('TBSCertificate 字段不完整');
  }

  let idx = 0;
  let version = 0;
  if (tbsChildren[0].idBlock.tagClass === 3 && tbsChildren[0].idBlock.tagNumber === 0) {
    const verInt = getChildren(tbsChildren[0])[0];
    if (verInt instanceof asn1js.Integer) {
      version = verInt.valueBlock.valueDec;
    }
    idx = 1;
  }

  const serialBlock = tbsChildren[idx++];
  const sigAlgBlock = tbsChildren[idx++];
  const issuerBlock = tbsChildren[idx++];
  const validityBlock = tbsChildren[idx++];
  const subjectBlock = tbsChildren[idx++];
  const spkiBlock = tbsChildren[idx++];

  if (!serialBlock || !sigAlgBlock || !issuerBlock || !validityBlock || !subjectBlock || !spkiBlock) {
    throw new Error('证书核心字段缺失');
  }

  const serialNumber = formatSerialBytes(getValueHexBytes(serialBlock));

  const sigAlgChildren = getChildren(sigAlgBlock);
  const signatureAlgorithmOid =
    sigAlgChildren[0] instanceof asn1js.ObjectIdentifier ? sigAlgChildren[0].valueBlock.toString() : '';
  const signatureAlgorithm = signatureAlgorithmOid
    ? getOidMetadata(signatureAlgorithmOid, industry).name
    : '未知';

  const { map: issuer, entries: issuerEntries } = parseDistinguishedNameEntries(issuerBlock, industry);
  const { map: subject, entries: subjectEntries } = parseDistinguishedNameEntries(subjectBlock, industry);

  const validityChildren = getChildren(validityBlock);
  const validFrom = validityChildren[0] ? parseAsn1TimeBlock(validityChildren[0]).toISOString() : new Date(0).toISOString();
  const validTo = validityChildren[1] ? parseAsn1TimeBlock(validityChildren[1]).toISOString() : new Date(0).toISOString();

  const publicKey = parsePublicKeyBlock(spkiBlock, industry);

  const extensions: CertificateExtension[] = [];

  // 扫描行业特定 OID（来自 Subject / Issuer DN）
  const industryMap = INDUSTRY_OID_MAPS[industry];
  if (industry !== 'standard' && industryMap) {
    const appendIndustryEntries = (entries: CertificateDnEntry[], source: 'subject' | 'issuer') => {
      for (const entry of entries) {
        if (industryMap[entry.oid]) {
          extensions.push({
            oid: entry.oid,
            name: industryMap[entry.oid],
            description: `${source === 'subject' ? '使用者' : '颁发者'} DN 中的行业 OID`,
            critical: false,
            source,
            value: entry.value,
            summary: entry.value,
            fields: [
              { label: '来源', value: source === 'subject' ? '使用者 (Subject)' : '颁发者 (Issuer)' },
              { label: '值', value: entry.value },
            ],
            rawHex: entry.rawHex,
          });
        }
      }
    };
    appendIndustryEntries(subjectEntries, 'subject');
    appendIndustryEntries(issuerEntries, 'issuer');
  }

  // 查找 [3] EXPLICIT Extensions（正确跳过可能存在的 [1] issuerUniqueID / [2] subjectUniqueID）
  for (let i = idx; i < tbsChildren.length; i++) {
    const field = tbsChildren[i];
    if (field.idBlock.tagClass === 3 && field.idBlock.tagNumber === 3) {
      const extsSeq = getChildren(field)[0];
      if (!extsSeq) continue;

      for (const ext of getChildren(extsSeq)) {
        try {
          const extParts = getChildren(ext);
          if (extParts.length < 2 || !(extParts[0] instanceof asn1js.ObjectIdentifier)) continue;

          const extOid = extParts[0].valueBlock.toString();
          let critical = false;
          let extValueBlock = extParts[extParts.length - 1];

          if (extParts.length >= 3 && extParts[1] instanceof asn1js.Boolean) {
            critical = extParts[1].valueBlock.value;
            extValueBlock = extParts[2];
          }

          const rawBytes = getValueHexBytes(extValueBlock);
          extensions.push(parseExtension(extOid, critical, rawBytes, industry));
        } catch {
          // Skip malformed single extension without failing whole cert
        }
      }
    }
  }

  const signatureBlock = rootChildren[2];
  const signatureHex = signatureBlock ? formatHexBytes(getValueHexBytes(signatureBlock)) : undefined;
  const fingerprints = calculateFingerprintsFromBytes(certDerBytes);
  const base64Body = bytesToBase64(certDerBytes).match(/.{1,64}/g)?.join('\n') || '';
  const pem = `-----BEGIN CERTIFICATE-----\n${base64Body}\n-----END CERTIFICATE-----`;
  const derHex = bytesToHexCompact(certDerBytes);

  return {
    version: `V${version + 1}`,
    serialNumber,
    signatureAlgorithm,
    signatureAlgorithmOid,
    issuer,
    issuerEntries,
    subject,
    subjectEntries,
    validFrom,
    validTo,
    publicKey,
    extensions,
    signatureHex,
    fingerprints,
    raw: {
      pem,
      der: derHex,
    },
  };
}

// 解析输入的证书（支持 PEM / Base64 / HEX 格式）
export function parseCertificate(input: string, industry: IndustryType = 'standard'): CertificateInfo {
  try {
    const derBytes = decodeInputToDerBytes(input);
    return extractCertificateInfoFromDerBytes(derBytes, industry);
  } catch (error: any) {
    throw new Error(`证书解析失败: ${error?.message || String(error)}`);
  }
}

// 从文件解析证书（兼容二进制 DER 及 PEM / Base64 / HEX 文本证书）
export async function parseCertificateFromFile(
  file: File,
  industry: IndustryType = 'standard'
): Promise<CertificateInfo> {
  if (file.size === 0) {
    throw new Error('证书文件为空');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('证书文件超过 5 MB 大小限制');
  }
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  // 如果看起来像二进制 DER（以 0x30 开头），优先直接按 DER 解析
  if (bytes.length > 0 && bytes[0] === 0x30) {
    try {
      return extractCertificateInfoFromDerBytes(bytes, industry);
    } catch {
      // Fallback to text decoding below
    }
  }

  try {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseCertificate(text, industry);
  } catch (textError: any) {
    try {
      return extractCertificateInfoFromDerBytes(bytes, industry);
    } catch {
      throw new Error(`证书文件解析失败: ${textError?.message || String(textError)}`);
    }
  }
}

// 格式化 Distinguished Name
export function formatDistinguishedName(dn: Record<string, string>): string {
  const order = ['CN', 'OU', 'O', 'L', 'ST', 'C'];
  const parts: string[] = [];

  for (const key of order) {
    if (dn[key]) {
      parts.push(`${key}=${dn[key]}`);
    }
  }

  for (const [key, value] of Object.entries(dn)) {
    if (!order.includes(key)) {
      parts.push(`${key}=${value}`);
    }
  }

  return parts.join(', ');
}
