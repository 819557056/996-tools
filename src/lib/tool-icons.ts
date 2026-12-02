import type { Component } from 'vue'
import {
  ArrowLeftRight,
  Binary,
  BookOpen,
  Code2,
  FileCode,
  FileJson,
  FileSignature,
  Fingerprint,
  Folder,
  GitCompare,
  Hash,
  IdCard,
  Image,
  KeyRound,
  Link as LinkIcon,
  Lock,
  Mail,
  Network,
  QrCode,
  Search,
  Shield,
  Table,
  Text,
  Watch,
} from 'lucide-vue-next'

const TOOL_ICON_MAP: Record<string, Component> = {
  ArrowLeftRight,
  Binary,
  BookOpen,
  Code2,
  FileCode,
  FileJson,
  FileSignature,
  Fingerprint,
  GitCompare,
  Hash,
  IdCard,
  Image,
  KeyRound,
  Link: LinkIcon,
  Lock,
  Mail,
  Network,
  PKI: Shield,
  QrCode,
  Search,
  Shield,
  Table,
  Text,
  Watch,
}

const CATEGORY_ICON_MAP: Record<string, Component> = {
  Learning_Tools: BookOpen,
  Document_Tools: FileSignature,
  Converters: ArrowLeftRight,
  pki: Shield,
  PKI: Shield,
  Encryption_Tools: Lock,
  Security_Tools: Shield,
  Image_Videos: Image,
  ID_Generators: Fingerprint,
  Development: Code2,
  Text_Manipulation: Text,
}

export function getToolIcon(iconName?: string): Component {
  return (iconName && TOOL_ICON_MAP[iconName]) || Text
}

export function getCategoryIcon(categoryName?: string): Component {
  return (categoryName && CATEGORY_ICON_MAP[categoryName]) || Folder
}
