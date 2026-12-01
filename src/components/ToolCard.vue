<template>
  <RouterLink
    :to="tool.path"
    :class="cardClasses"
  >
    <!-- Favorite Button -->
    <button
      type="button"
      @click.prevent.stop="toggleFavorite(tool.key)"
      class="absolute top-2.5 right-2.5 p-1.5 rounded-full hover:bg-accent transition-all z-10 focus:opacity-100"
      :class="
        isFavorite(tool.key)
          ? 'opacity-100 text-amber-500'
          : 'opacity-60 sm:opacity-0 sm:group-hover:opacity-100 text-muted-foreground hover:text-foreground'
      "
      :title="isFavorite(tool.key) ? t('common.unfavorite') : t('common.favorite')"
      :aria-label="isFavorite(tool.key) ? t('common.unfavorite') : t('common.favorite')"
    >
      <Star class="h-4 w-4" :class="{ 'fill-current': isFavorite(tool.key) }" />
    </button>

    <div v-if="compact" class="flex flex-col h-full">
      <div class="flex items-center gap-2.5 mb-2 pr-7">
        <div class="p-2 rounded-lg bg-primary/10 text-primary group-hover:bg-primary/15 transition-colors flex-shrink-0">
          <component :is="iconComponent" class="h-4 w-4" />
        </div>
        <h3 class="font-semibold text-sm line-clamp-1 flex-1 text-card-foreground">{{ localizedTitle }}</h3>
        <span
          v-if="tool.isNew"
          class="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary flex-shrink-0"
        >
          {{ t('sidebar.newBadge') }}
        </span>
      </div>
      <p class="text-xs text-muted-foreground line-clamp-2 mt-auto leading-relaxed">
        {{ localizedDescription }}
      </p>
    </div>

    <template v-else>
      <div class="flex items-center justify-between mb-3.5 pr-8">
        <div class="flex items-center gap-2.5">
          <div class="p-2.5 rounded-lg bg-primary/10 text-primary group-hover:bg-primary/15 transition-colors">
            <component :is="iconComponent" class="h-5 w-5" />
          </div>
          <span
            v-if="tool.isNew"
            class="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
          >
            {{ t('sidebar.newBadge') }}
          </span>
        </div>
        <ArrowRight class="h-4 w-4 text-muted-foreground opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
      </div>

      <h3 class="font-semibold text-base mb-1.5 text-card-foreground group-hover:text-primary transition-colors line-clamp-1">
        {{ localizedTitle }}
      </h3>
      <p class="text-sm text-muted-foreground line-clamp-2 leading-relaxed flex-1">
        {{ localizedDescription }}
      </p>

      <div v-if="tool.badges?.length" class="mt-4 flex flex-wrap gap-1.5">
        <span
          v-for="badge in tool.badges.slice(0, 4)"
          :key="badge"
          class="inline-flex items-center rounded-md bg-secondary text-secondary-foreground px-2 py-0.5 text-[11px] font-medium"
        >
          {{ badge }}
        </span>
      </div>
    </template>
  </RouterLink>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ArrowRight, Star } from 'lucide-vue-next'
import { cn } from '@/lib/utils'
import { getToolIcon } from '@/lib/tool-icons'
import type { Tool } from '@/lib/tools-data'
import { useFavoritesStore } from '@/stores/favorites'

interface Props {
  tool: Tool
  compact?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  compact: false,
})

const { t, te } = useI18n()
const favoritesStore = useFavoritesStore()
const { toggleFavorite, isFavorite } = favoritesStore

const iconComponent = computed(() => getToolIcon(props.tool.icon))

const localizedTitle = computed(() => {
  const key = `${props.tool.i18nKey}.title`
  return te(key) ? t(key) : props.tool.label
})

const localizedDescription = computed(() => {
  const key = `${props.tool.i18nKey}.description`
  return te(key) ? t(key) : props.tool.description
})

const cardClasses = computed(() => {
  if (props.compact) {
    return cn(
      'group block p-4 border rounded-xl transition-all duration-200 hover:border-primary/60 hover:shadow-md bg-card hover:bg-accent/40 relative overflow-hidden h-full flex flex-col',
    )
  }
  return cn(
    'group flex flex-col p-5 border rounded-xl transition-all duration-200 hover:border-primary/60 hover:shadow-md bg-card hover:bg-accent/40 relative overflow-hidden h-full',
  )
})
</script>
