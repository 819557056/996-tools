<template>
  <div class="min-h-screen bg-background text-foreground">
    <RouterView />
    <ToastContainer />
  </div>
</template>

<script setup lang="ts">
import { RouterView } from 'vue-router'
import ToastContainer from './components/ToastContainer.vue'
import { useThemeStore } from './stores/theme'

useThemeStore()
</script>
