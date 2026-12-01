<template>
  <div class="max-w-4xl">
    <BaseCard class="p-6">
      <div class="mb-6">
        <h1 class="text-2xl font-bold mb-2">{{ t('tools.uuid.title') }}</h1>
        <p class="text-sm text-muted-foreground">
          {{ t('tools.uuid.description') }}
        </p>
      </div>

      <div class="space-y-6">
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
        <div v-if="version === 'v5'" class="space-y-4 border-t pt-4">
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
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div v-if="version !== 'v5'" class="space-y-2">
            <BaseLabel>{{ t('tools.uuid.quantity') }}: {{ quantity }}</BaseLabel>
            <BaseSelect v-model.number="quantity">
              <option v-for="num in 20" :key="num" :value="num">{{ num }}</option>
            </BaseSelect>
          </div>
          <div v-else class="text-xs text-muted-foreground py-2">
            {{ tr('v5 确定性模式固定输出 1 条结果', 'v5 deterministic mode outputs 1 UUID') }}
          </div>

          <div class="flex flex-wrap items-center gap-6 py-2">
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

        <!-- Generated UUIDs -->
        <div v-if="generatedUUIDs.length > 0" class="space-y-2">
          <div class="flex justify-between items-center">
            <h3 class="font-medium">
              {{ tr('生成的 UUID：', 'Generated UUIDs:') }}
            </h3>
            <BaseButton
              v-if="generatedUUIDs.length > 1"
              variant="outline"
              size="sm"
              @click="copyAllUUIDs"
            >
              <Clipboard class="h-3.5 w-3.5 mr-1" /> {{ tr('复制全部', 'Copy All') }}
            </BaseButton>
          </div>
          <div class="space-y-2">
            <div
              v-for="(uuid, index) in generatedUUIDs"
              :key="index"
              class="flex items-center gap-2"
            >
              <BaseInput :model-value="uuid" readonly class="font-mono" />
              <BaseButton
                variant="outline"
                size="icon"
                @click="copyToClipboard(uuid)"
                :title="t('common.copy')"
              >
                <Clipboard class="h-4 w-4" />
              </BaseButton>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer Info -->
      <div class="mt-6 pt-6 border-t text-xs text-muted-foreground space-y-2">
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
