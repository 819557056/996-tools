<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { Asn1Node } from '@/utils/asn1/types'

const props = defineProps<{ node: Asn1Node; x: number; y: number }>()
const tooltip = ref<HTMLElement>()
const position = ref({ x: props.x + 16, y: props.y + 14 })

const tagClassLabel = computed(() => {
  const names = ['Universal', 'Application', 'Context-specific', 'Private']
  return names[props.node.tagClass] || `Class ${props.node.tagClass}`
})

const hexOffset = computed(() => `0x${props.node.offset.toString(16).toUpperCase().padStart(4, '0')}`)

async function place() {
  await nextTick()
  const rect = tooltip.value?.getBoundingClientRect()
  if (!rect) return
  position.value = {
    x: Math.max(8, Math.min(props.x + 16, window.innerWidth - rect.width - 8)),
    y:
      props.y + 16 + rect.height > window.innerHeight - 8
        ? Math.max(8, props.y - rect.height - 10)
        : props.y + 16,
  }
}

onMounted(place)
watch(() => [props.x, props.y, props.node.id], place)
</script>

<template>
  <div
    ref="tooltip"
    role="tooltip"
    class="asn-tooltip"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
  >
    <div class="tooltip-head">
      <strong>{{ node.field || node.type }}</strong>
      <span class="tooltip-type">{{ node.type }}</span>
    </div>
    <div class="tooltip-metrics">
      <div>
        <span>Offset</span>
        <b>{{ node.offset }} ({{ hexOffset }})</b>
      </div>
      <div>
        <span>Length</span>
        <b>{{ node.header }} + {{ node.indefinite ? `${node.contentLength} (不定长)` : node.contentLength }} B</b>
      </div>
      <div>
        <span>Tag</span>
        <b>{{ tagClassLabel }} #{{ node.tagNumber }}</b>
      </div>
    </div>
    <p v-if="node.constructed || node.encapsulated || node.unusedBits !== undefined" class="tooltip-flags">
      <span v-if="node.constructed">Constructed 构造类型</span>
      <span v-if="node.encapsulated">Encapsulates 内嵌 ASN.1</span>
      <span v-if="node.unusedBits !== undefined">未用位 {{ node.unusedBits }} bit</span>
    </p>
    <div v-if="node.oidName || node.value || node.type === 'NULL'" class="tooltip-value">
      <small v-if="node.oidName" class="tooltip-oid-name">{{ node.oidName }}</small>
      <small v-if="node.oidDescription && node.oidDescription !== node.oidName" class="tooltip-oid-desc">
        {{ node.oidDescription }}
      </small>
      <pre>{{ node.oid || node.value || (node.type === 'NULL' ? 'NULL' : '—') }}</pre>
    </div>
  </div>
</template>

<style scoped>
.asn-tooltip {
  position: fixed;
  z-index: 90;
  width: max-content;
  max-width: min(380px, calc(100vw - 16px));
  padding: 9px 11px;
  background: var(--asn-surface);
  color: var(--asn-ink);
  border: 1px solid var(--asn-line);
  border-radius: 8px;
  box-shadow: 0 8px 24px -4px rgb(15 23 42 / 0.16), 0 2px 6px -2px rgb(15 23 42 / 0.08);
  pointer-events: none;
  font: 11.5px/1.45 var(--asn-code);
}
.tooltip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 5px;
  margin-bottom: 5px;
  border-bottom: 1px solid var(--asn-line);
}
.tooltip-head strong {
  font-weight: 600;
  color: var(--asn-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tooltip-type {
  flex: none;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--asn-soft);
  color: var(--asn-muted);
  font-size: 10.5px;
}
.tooltip-metrics {
  display: grid;
  gap: 2px;
}
.tooltip-metrics > div {
  display: flex;
  justify-content: space-between;
  gap: 14px;
}
.tooltip-metrics span {
  color: var(--asn-muted);
}
.tooltip-metrics b {
  font-weight: 500;
}
.tooltip-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 5px 0 0;
  color: var(--asn-blue);
  font-size: 10.5px;
}
.tooltip-value {
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px dashed var(--asn-line);
}
.tooltip-oid-name {
  display: block;
  color: var(--asn-teal);
  font-weight: 600;
  font-size: 11.5px;
  margin-bottom: 2px;
}
.tooltip-oid-desc {
  display: block;
  color: var(--asn-muted);
  font-size: 10.5px;
  margin-bottom: 3px;
}
.tooltip-value pre {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 150px;
  overflow: hidden;
  font: inherit;
  color: var(--asn-ink);
}
</style>
