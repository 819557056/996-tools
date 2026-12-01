<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- Left Column: Configuration & About -->
    <div class="lg:col-span-5 flex flex-col gap-4 overflow-y-auto min-h-0 scrollbar-thin">
      <BaseCard class="p-5 space-y-4">
        <div>
          <h1 class="text-xl font-bold mb-1">{{ t('tools.uuid.title') }}</h1>
          <p class="text-xs text-muted-foreground">
            {{ t('tools.uuid.description') }}
          </p>
        </div>

        <!-- UUID Version Selection -->
        <div class="space-y-2">
          <BaseLabel>{{ t('tools.uuid.version') }}</BaseLabel>
          <BaseSelect v-model="version">
            <option value="v1">v1 {{ tr('(基于时间戳)', '(Time-based)') }}</option>
            <option value="v4">v4 {{ tr('(随机)', '(Random)') }}</option>
            <option value="v5">v5 {{ tr('(基于名称 SHA-1)', '(Name-based SHA-1)') }}</option>
          </BaseSelect>
          <p class="text-xs text-muted-foreground">
            {{ versionDescription }}
          </p>
        </div>

        <!-- v5 Specific Options -->
        <div v-if="version === 'v5'" class="space-y-3 border-t pt-3">
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <BaseLabel>{{ tr('命名空间 UUID', 'Namespace UUID') }}</BaseLabel>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs text-muted-foreground">
                  {{ tr('标准预设:', 'Presets:') }}
                </span>
                <button
                  type="button"
                  v-for="preset in namespacePresets"
                  :key="preset.label"
                  @click="applyNamespacePreset(preset.value)"
                  class="px-2 py-0.5 text-xs rounded border transition-colors"
                  :class="
                    namespace.toLowerCase() === preset.value
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-foreground hover:bg-accent'
                  "
                >
                  {{ preset.label }}
                </button>
              </div>
            </div>

            <div class="flex gap-2">
              <BaseInput
                v-model="namespace"
                :placeholder="tr('输入标准或自定义命名空间 UUID', 'Enter namespace UUID')"
                :error="!!namespaceError"
                class="flex-1 font-mono"
              />
              <BaseButton
                variant="outline"
                size="icon"
                @click="generateNewNamespace"
                :title="tr('随机生成新的 v4 命名空间 UUID', 'Generate random v4 namespace UUID')"
              >
                <RefreshCw class="h-4 w-4" />
              </BaseButton>
            </div>
            <p v-if="namespaceError" class="text-xs text-destructive">
              {{ namespaceError }}
            </p>
          </div>

          <div class="space-y-2">
            <BaseLabel>{{ tr('名称 (Name)', 'Name') }}</BaseLabel>
            <BaseInput
              v-model="name"
              :placeholder="tr('输入要哈希的名称（如 example.com）', 'Enter a name (e.g. example.com)')"
            />
            <p class="text-xs text-muted-foreground">
              {{
                tr(
                  '提示：UUID v5 是确定性的，相同的命名空间与名称始终生成唯一的固定 UUID。',
                  'Note: UUID v5 is deterministic — the same namespace and name always produce 1 identical UUID.'
                )
              }}
            </p>
          </div>
        </div>

        <!-- Quantity & Formatting Options -->
        <div class="space-y-3 border-t pt-3">
          <div v-if="version !== 'v5'" class="space-y-2">
            <BaseLabel>{{ t('tools.uuid.quantity') }}: {{ quantity }}</BaseLabel>
            <BaseSelect v-model.number="quantity">
              <option v-for="num in 20" :key="num" :value="num">{{ num }}</option>
            </BaseSelect>
          </div>
          <div v-else class="text-xs text-muted-foreground">
            {{ tr('v5 确定性模式固定输出 1 条结果', 'v5 deterministic mode outputs 1 UUID') }}
          </div>

          <div class="flex flex-wrap items-center gap-6 pt-1">
            <label class="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                v-model="uppercase"
                type="checkbox"
                class="w-4 h-4 rounded border-input accent-primary cursor-pointer"
              />
              <span>{{ t('tools.uuid.uppercase') }}</span>
            </label>

            <label class="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                v-model="withHyphens"
                type="checkbox"
                class="w-4 h-4 rounded border-input accent-primary cursor-pointer"
              />
              <span>{{ t('tools.uuid.withHyphens') }}</span>
            </label>
          </div>
        </div>

        <!-- Generate Button -->
        <BaseButton @click="generateUUIDs" class="w-full">
          <RefreshCw class="mr-2 h-4 w-4" /> {{ t('tools.uuid.generate') }}
        </BaseButton>
      </BaseCard>

      <!-- Compact About Notes -->
      <BaseCard class="p-4 text-xs text-muted-foreground space-y-1.5">
        <p class="font-medium text-foreground">{{ tr('关于 UUID', 'About UUID') }}</p>
        <p>
          {{
            tr(
              'UUID（通用唯一识别码）是一个 128 位标识符，无需中心协调即可跨系统保持极高唯一性。',
              'A UUID (Universally Unique Identifier) is a 128-bit value used to uniquely identify resources across distributed systems.'
            )
          }}
        </p>
        <p>
          {{ tr('当前输出格式：', 'Current format: ') }}{{ formatDescription }}
        </p>
      </BaseCard>
    </div>

    <!-- Right Column: Generated Output -->
    <BaseCard class="lg:col-span-7 p-5 flex flex-col gap-3 min-h-0 overflow-hidden">
      <div class="flex flex-wrap items-center justify-between gap-2 flex-none pb-2 border-b">
        <div class="flex items-center gap-2">
          <h2 class="font-semibold text-sm">
            {{ tr('生成的 UUID', 'Generated UUIDs') }}
          </h2>
          <span class="px-2 py-0.5 text-xs font-mono rounded-full bg-muted text-muted-foreground">
            {{ generatedUUIDs.length }}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <BaseButton variant="outline" size="sm" @click="generateUUIDs">
            <RefreshCw class="h-3.5 w-3.5 mr-1" /> {{ tr('重新生成', 'Regenerate') }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            :disabled="generatedUUIDs.length === 0"
            @click="copyAllUUIDs"
          >
            <Clipboard class="h-3.5 w-3.5 mr-1" /> {{ tr('复制全部', 'Copy All') }}
          </BaseButton>
        </div>
      </div>

      <div
        v-if="generatedUUIDs.length > 0"
        class="flex-1 overflow-y-auto min-h-0 space-y-2 pr-1 scrollbar-thin"
      >
        <div
          v-for="(uuid, index) in generatedUUIDs"
          :key="index"
          class="flex items-center justify-between gap-2 px-3 py-2 rounded-md border bg-muted/30 hover:bg-muted/50 transition-colors"
        >
          <span class="font-mono text-sm break-all select-all">{{ uuid }}</span>
          <BaseButton
            variant="ghost"
            size="icon"
            class="h-8 w-8 shrink-0"
            @click="copyToClipboard(uuid)"
            :title="t('common.copy')"
          >
            <Clipboard class="h-4 w-4" />
          </BaseButton>
        </div>
      </div>

      <div
        v-else
        class="flex-1 flex items-center justify-center text-sm text-muted-foreground py-12"
      >
        {{ tr('暂无生成结果，请检查配置并点击生成', 'No UUIDs generated yet. Check options and click Generate.') }}
      </div>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { RefreshCw, Clipboard } from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import { useUuidGenerator } from './useUuidGenerator'

const {
  t,
  tr,
  version,
  quantity,
  uppercase,
  withHyphens,
  generatedUUIDs,
  namespace,
  name,
  namespaceError,
  namespacePresets,
  versionDescription,
  formatDescription,
  generateUUIDs,
  copyToClipboard,
  copyAllUUIDs,
  applyNamespacePreset,
  generateNewNamespace
} = useUuidGenerator()
</script>
