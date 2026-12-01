<template>
  <div
    v-if="visible"
    :role="variant === 'error' ? 'alert' : 'status'"
    :aria-live="variant === 'error' ? 'assertive' : 'polite'"
    :class="toastClasses"
    @click="close"
  >
    <div class="flex items-start gap-2.5">
      <component :is="iconComponent" v-if="iconComponent" class="mt-0.5 h-5 w-5 flex-shrink-0" />
      <div class="min-w-0 flex-1">
        <p v-if="title" class="font-semibold leading-snug break-words">{{ title }}</p>
        <p v-if="description" class="text-sm leading-relaxed break-words opacity-90" :class="{ 'mt-0.5': title }">
          {{ description }}
        </p>
      </div>
      <button
        type="button"
        class="ml-1 rounded p-0.5 opacity-60 transition-opacity hover:opacity-100 focus:outline-none focus:ring-1 focus:ring-current"
        aria-label="Close notification"
        @click.stop="close"
      >
        <X class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { CheckCircle, XCircle, AlertCircle, Info, X } from 'lucide-vue-next'

interface Props {
  visible: boolean
  title?: string
  description?: string
  variant?: 'success' | 'error' | 'warning' | 'info'
  duration?: number
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'info',
  duration: 3000,
})

const emit = defineEmits<{
  close: []
}>()

const iconComponent = computed(() => {
  const icons = {
    success: CheckCircle,
    error: XCircle,
    warning: AlertCircle,
    info: Info,
  }
  return icons[props.variant]
})

const toastClasses = computed(() => {
  const baseClasses =
    'pointer-events-auto min-w-[280px] sm:min-w-[320px] max-w-md rounded-lg border px-4 py-3 shadow-lg backdrop-blur-md cursor-pointer'
  const variants = {
    success:
      'bg-emerald-50/95 border-emerald-200 text-emerald-950 dark:bg-zinc-900/95 dark:border-emerald-700/70 dark:text-emerald-200',
    error:
      'bg-red-50/95 border-red-200 text-red-950 dark:bg-zinc-900/95 dark:border-red-700/70 dark:text-red-200',
    warning:
      'bg-amber-50/95 border-amber-200 text-amber-950 dark:bg-zinc-900/95 dark:border-amber-700/70 dark:text-amber-200',
    info:
      'bg-sky-50/95 border-sky-200 text-sky-950 dark:bg-zinc-900/95 dark:border-sky-700/70 dark:text-sky-200',
  }
  return `${baseClasses} ${variants[props.variant]}`
})

let timeoutId: number | null = null

watch(
  () => props.visible,
  (newVisible) => {
    if (newVisible && props.duration > 0) {
      if (timeoutId) clearTimeout(timeoutId)
      timeoutId = window.setTimeout(() => {
        close()
      }, props.duration)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (timeoutId) {
    clearTimeout(timeoutId)
    timeoutId = null
  }
})

function close() {
  if (timeoutId) {
    clearTimeout(timeoutId)
    timeoutId = null
  }
  emit('close')
}
</script>
