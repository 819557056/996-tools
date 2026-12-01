<template>
  <Teleport to="body">
    <TransitionGroup
      name="toast-stack"
      tag="div"
      class="pointer-events-none fixed bottom-4 right-4 z-[110] flex max-w-[calc(100vw-2rem)] flex-col gap-2.5"
    >
      <Toast
        v-for="toast in toasts"
        :key="toast.id"
        :visible="toast.visible"
        :title="toast.title"
        :description="toast.description"
        :variant="toast.variant"
        :duration="0"
        @close="removeToast(toast.id)"
      />
    </TransitionGroup>
  </Teleport>
</template>

<script setup lang="ts">
import { useToast } from '@/composables/useToast'
import Toast from './ui/Toast.vue'

const { toasts, removeToast } = useToast()
</script>

<style scoped>
.toast-stack-enter-active,
.toast-stack-leave-active,
.toast-stack-move {
  transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-stack-enter-from,
.toast-stack-leave-to {
  opacity: 0;
  transform: translateX(24px) scale(0.96);
}
</style>
