<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Focus,
  ListTree,
  TextCursorInput,
  X,
} from 'lucide-vue-next'
import type { Asn1Encoding, Asn1Node, Asn1Part } from '@/utils/asn1/types'

const props = defineProps<{ node: Asn1Node; x: number; y: number; canDrill?: boolean }>()
const emit = defineEmits<{
  close: [restoreFocus: boolean]
  copy: [part: Asn1Part, encoding: Asn1Encoding]
  download: []
  drill: [part: 'node' | 'value']
}>()

const menu = ref<HTMLElement>()
const position = ref({ left: props.x, top: props.y })
const advanced = ref(false)

const parts: { key: Asn1Part; label: string; hint: string }[] = [
  { key: 'node', label: '完整节点', hint: 'Tag + Length + Value' },
  { key: 'tag', label: 'Tag', hint: '类型的原始编码' },
  { key: 'length', label: 'Length', hint: '长度的原始编码' },
  { key: 'value', label: 'Value', hint: '内容的原始字节' },
]

const formats: { key: Asn1Encoding; label: string }[] = [
  { key: 'hex', label: 'Hex' },
  { key: 'base64', label: 'Base64' },
  { key: 'base64url', label: 'Base64URL' },
]

function outside(event: Event) {
  if (!menu.value?.contains(event.target as Node)) emit('close', false)
}

function resize() {
  emit('close', false)
}

function keyboard(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (advanced.value) advanced.value = false
    else emit('close', true)
    return
  }
  if (event.key === 'Tab') {
    emit('close', false)
    return
  }
  const items = Array.from(menu.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') || [])
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  let index: number
  if (['ArrowDown', 'ArrowRight'].includes(event.key)) index = (current + 1) % items.length
  else if (['ArrowUp', 'ArrowLeft'].includes(event.key)) index = (current - 1 + items.length) % items.length
  else if (event.key === 'Home') index = 0
  else if (event.key === 'End') index = items.length - 1
  else return
  event.preventDefault()
  items[index]?.focus()
}

async function place() {
  await nextTick()
  if (!menu.value) return
  const rect = menu.value.getBoundingClientRect()
  position.value = {
    left: Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8)),
    top: Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8)),
  }
  await nextTick()
  menu.value?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true })
}

watch(advanced, place)

onMounted(async () => {
  await place()
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('scroll', outside, true)
  window.addEventListener('resize', resize)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('scroll', outside, true)
  window.addEventListener('resize', resize)
})
</script>

<template>
  <div
    ref="menu"
    class="asn-node-menu"
    :class="{ advanced }"
    role="menu"
    aria-label="节点操作"
    :style="{ left: `${position.left}px`, top: `${position.top}px` }"
    @keydown="keyboard"
    @contextmenu.prevent
  >
    <template v-if="!advanced">
      <div class="menu-caption">
        <span>{{ node.field || node.type }}</span>
        <small>0x{{ node.offset.toString(16).toUpperCase().padStart(4, '0') }}</small>
      </div>
      <div class="copy-primary">
        <button role="menuitem" aria-label="复制完整节点 Hex" @click="emit('copy', 'node', 'hex')">
          <span><Copy /> 复制节点 Hex</span>
          <small>TLV</small>
        </button>
        <button role="menuitem" aria-label="复制节点 Value Hex" @click="emit('copy', 'value', 'hex')">
          <span><Copy /> 复制内容 Hex</span>
          <small>Value</small>
        </button>
        <button role="menuitem" aria-label="复制完整节点 Base64" @click="emit('copy', 'node', 'base64')">
          <span><FileCode2 /> 复制 Base64</span>
        </button>
        <button role="menuitem" aria-label="复制 PEM 格式" @click="emit('copy', 'node', 'pem')">
          <span><FileCode2 /> 复制 PEM 块</span>
        </button>
        <button
          v-if="!['SEQUENCE', 'SET'].includes(node.type)"
          role="menuitem"
          @click="emit('copy', 'value', 'readable')"
        >
          <span><TextCursorInput /> 复制可读值</span>
        </button>
        <button role="menuitem" @click="emit('copy', 'node', 'tree')">
          <span><ListTree /> 复制结构子树</span>
        </button>
        <button v-if="canDrill" class="menu-divider" role="menuitem" @click="emit('drill', 'value')">
          <span><Focus /> 提取此节点独立解析</span>
        </button>
        <button class="menu-divider" role="menuitem" @click="emit('download')">
          <span><Download /> 下载节点 DER</span>
          <small>{{ node.end - node.offset }} B</small>
        </button>
        <button class="menu-more" role="menuitem" @click="advanced = true">
          <span>更多编码格式</span>
          <ChevronRight />
        </button>
      </div>
    </template>

    <template v-else>
      <header>
        <button aria-label="返回常用操作" @click="advanced = false"><ArrowLeft /></button>
        <div>
          <strong>按分片复制编码</strong>
          <span>{{ node.type }} · 偏移 {{ node.offset }} (0x{{ node.offset.toString(16).toUpperCase() }})</span>
        </div>
        <button aria-label="关闭节点菜单" @click="emit('close', true)"><X /></button>
      </header>
      <div class="copy-caption">选择 ASN.1 分片与目标格式</div>
      <div v-for="part in parts" :key="part.key" class="copy-row" role="group" :aria-label="part.label">
        <span :title="part.hint"><i :class="part.key" />{{ part.label }}</span>
        <button
          v-for="format in formats"
          :key="format.key"
          role="menuitem"
          :aria-label="`复制${part.label} ${format.label}`"
          @click="emit('copy', part.key, format.key)"
        >
          {{ format.label }}
        </button>
      </div>
      <div class="copy-other">
        <button role="menuitem" @click="emit('copy', 'node', 'hex-compact')">
          <Copy />复制连续 Hex<span>无空格</span>
        </button>
        <button role="menuitem" @click="emit('copy', 'value', 'hex-compact')">
          <Copy />复制 Value 连续 Hex<span>纯内容字节</span>
        </button>
        <button role="menuitem" @click="emit('copy', 'node', 'pem')">
          <FileCode2 />导出 PEM 文本<span>64 列封装</span>
        </button>
        <button role="menuitem" @click="emit('download')">
          <Download />下载原始二进制<span>.der / .asn1</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.asn-node-menu {
  position: fixed;
  z-index: 100;
  width: 224px;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--asn-line);
  border-radius: 8px;
  background: var(--asn-surface);
  color: var(--asn-ink);
  box-shadow: 0 10px 30px -5px rgb(15 23 42 / 0.18), 0 4px 10px -4px rgb(15 23 42 / 0.1);
  font: 13px/1.5 system-ui, -apple-system, sans-serif;
}
.asn-node-menu.advanced {
  width: 368px;
  padding: 8px;
}
.menu-caption {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px 7px;
  margin-bottom: 3px;
  border-bottom: 1px solid var(--asn-line);
  color: var(--asn-muted);
  font: 11px/1.4 var(--asn-code);
}
.menu-caption span {
  flex: 1;
  font-weight: 600;
  color: var(--asn-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.menu-caption small {
  font: inherit;
}
.copy-primary button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  text-align: left;
  border-radius: 5px;
  font-size: 12.5px;
}
.copy-primary button > span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.copy-primary button small {
  color: var(--asn-muted);
  font: 10.5px/1 var(--asn-code);
}
.copy-primary .menu-divider {
  border-top: 1px solid var(--asn-line);
  margin-top: 3px;
  padding-top: 7px;
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}
.copy-primary .menu-more {
  border-top: 1px solid var(--asn-line);
  margin-top: 3px;
  padding-top: 7px;
  border-top-left-radius: 0;
  border-top-right-radius: 0;
  font-weight: 500;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 4px 10px;
  border-bottom: 1px solid var(--asn-line);
}
header div {
  min-width: 0;
  flex: 1;
}
header strong,
header span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
header span {
  font-size: 11px;
  color: var(--asn-muted);
  font-family: var(--asn-code);
}
button {
  cursor: pointer;
  color: inherit;
  font: inherit;
  border: 0;
  background: transparent;
  border-radius: 5px;
  transition: background-color 0.12s ease, color 0.12s ease;
}
button:hover,
button:focus-visible {
  background: var(--asn-blue-bg);
  color: var(--asn-blue);
  outline: none;
}
button:focus-visible {
  box-shadow: inset 0 0 0 1px var(--asn-blue);
}
header button {
  display: grid;
  place-items: center;
  padding: 5px;
}
svg {
  width: 14px;
  height: 14px;
  flex: none;
}
.copy-caption {
  padding: 9px 6px 5px;
  color: var(--asn-muted);
  font-size: 11.5px;
}
.copy-row {
  display: grid;
  grid-template-columns: 98px 52px 68px 1fr;
  align-items: center;
  min-height: 34px;
  gap: 4px;
  padding: 2px 4px;
}
.copy-row > span {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 550;
}
.copy-row i {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background: var(--asn-muted);
}
.copy-row .tag {
  background: var(--asn-teal);
}
.copy-row .length {
  background: var(--asn-amber);
}
.copy-row .value {
  background: var(--asn-blue);
}
.copy-row button {
  padding: 5px 4px;
  font: 11.5px/1.4 var(--asn-code);
  border: 1px solid var(--asn-line);
  text-align: center;
}
.copy-other {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--asn-line);
}
.copy-other button {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
  padding: 6px 8px;
  text-align: left;
  font-size: 12.5px;
}
.copy-other button span {
  margin-left: auto;
  font-size: 11px;
  color: var(--asn-muted);
}
@media (max-width: 380px) {
  .copy-row {
    grid-template-columns: 86px 44px 58px 1fr;
    gap: 2px;
  }
  .copy-row button {
    font-size: 11px;
  }
}
</style>
