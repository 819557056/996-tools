<template>
  <div class="max-w-6xl mx-auto">
    <div class="mb-8 text-center">
      <h1 class="text-3xl font-bold mb-2">{{ t('tools.qrcode.title') }}</h1>
      <p class="text-muted-foreground">
        {{ t('tools.qrcode.description') }}
      </p>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">
      <!-- Left Column: Controls -->
      <div class="lg:col-span-7 space-y-6">
        <BaseCard class="p-0 overflow-hidden">
          <!-- Type Selection Tabs -->
          <div class="flex border-b overflow-x-auto">
            <button
              type="button"
              v-for="tab in tabs"
              :key="tab.value"
              @click="activeTab = tab.value"
              class="flex items-center px-6 py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap"
              :class="[
                activeTab === tab.value
                  ? 'border-primary text-primary bg-primary/5'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50'
              ]"
            >
              <component :is="tab.icon" class="w-4 h-4 mr-2" />
              {{ tab.label }}
            </button>
          </div>

          <div class="p-6 space-y-6">
            <!-- Dynamic Content Input -->
            <div v-if="activeTab === 'url'" class="space-y-4">
              <div class="space-y-2">
                <BaseLabel>{{ tr('网址 URL', 'Website URL') }}</BaseLabel>
                <BaseInput
                  v-model="content.url"
                  placeholder="https://www.example.com"
                  :error="!!content.url && !isValidUrl"
                />
                <p v-if="content.url && !isValidUrl" class="text-xs text-destructive">
                  {{
                    tr(
                      '请输入有效的网址，需包含 http:// 或 https://',
                      'Please enter a valid URL starting with http:// or https://'
                    )
                  }}
                </p>
              </div>
            </div>

            <div v-if="activeTab === 'text'" class="space-y-4">
              <div class="space-y-2">
                <BaseLabel>{{ t('tools.qrcode.input') }}</BaseLabel>
                <BaseTextarea
                  v-model="content.text"
                  :placeholder="tr('请输入要生成二维码的文本内容', 'Enter text to encode in the QR code')"
                  :rows="4"
                  class="resize-none"
                />
              </div>
            </div>

            <div v-if="activeTab === 'wifi'" class="space-y-4">
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="space-y-2">
                  <BaseLabel>{{ tr('WiFi 名称 (SSID)', 'WiFi Network (SSID)') }}</BaseLabel>
                  <BaseInput v-model="content.wifi.ssid" :placeholder="tr('输入 WiFi 名称', 'Network SSID')" />
                </div>
                <div class="space-y-2">
                  <BaseLabel>{{ tr('加密方式', 'Encryption') }}</BaseLabel>
                  <BaseSelect v-model="content.wifi.encryption">
                    <option value="WPA">WPA / WPA2 / WPA3</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">{{ tr('无密码', 'None (Open)') }}</option>
                  </BaseSelect>
                </div>
              </div>
              <div class="space-y-2" v-if="content.wifi.encryption !== 'nopass'">
                <BaseLabel>{{ tr('WiFi 密码', 'WiFi Password') }}</BaseLabel>
                <BaseInput
                  v-model="content.wifi.password"
                  type="text"
                  :placeholder="tr('输入 WiFi 密码', 'Network password')"
                />
              </div>
              <div class="space-y-2">
                <label class="flex items-center space-x-2 text-sm cursor-pointer select-none">
                  <input
                    type="checkbox"
                    v-model="content.wifi.hidden"
                    class="rounded border-input accent-primary"
                  />
                  <span>{{ tr('隐藏网络 (Hidden SSID)', 'Hidden Network') }}</span>
                </label>
              </div>
            </div>
          </div>
        </BaseCard>

        <!-- Styling Options -->
        <BaseCard class="p-6">
          <h3 class="text-lg font-medium mb-4 flex items-center">
            <Settings2 class="w-5 h-5 mr-2" />
            {{ tr('样式设置', 'Appearance & Style') }}
          </h3>

          <div class="space-y-6">
            <!-- Colors -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div class="space-y-2">
                <BaseLabel>{{ tr('前景色 (码点)', 'Dots Color') }}</BaseLabel>
                <div class="flex gap-2">
                  <div class="relative w-10 h-10 overflow-hidden rounded-md border shadow-sm">
                    <input
                      v-model="style.dotsColor"
                      type="color"
                      class="absolute -top-2 -left-2 w-16 h-16 cursor-pointer p-0 border-0"
                    />
                  </div>
                  <BaseInput v-model="style.dotsColor" class="flex-1 font-mono" />
                </div>
              </div>

              <div class="space-y-2">
                <BaseLabel>{{ tr('背景色', 'Background Color') }}</BaseLabel>
                <div class="flex gap-2">
                  <div class="relative w-10 h-10 overflow-hidden rounded-md border shadow-sm">
                    <input
                      v-model="style.backgroundColor"
                      type="color"
                      class="absolute -top-2 -left-2 w-16 h-16 cursor-pointer p-0 border-0"
                    />
                  </div>
                  <BaseInput v-model="style.backgroundColor" class="flex-1 font-mono" />
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div class="space-y-2">
                <BaseLabel>{{ tr('码眼颜色 (外框)', 'Corner Square Color') }}</BaseLabel>
                <div class="flex gap-2">
                  <div class="relative w-10 h-10 overflow-hidden rounded-md border shadow-sm">
                    <input
                      v-model="style.cornerSquareColor"
                      type="color"
                      class="absolute -top-2 -left-2 w-16 h-16 cursor-pointer p-0 border-0"
                    />
                  </div>
                  <BaseInput v-model="style.cornerSquareColor" class="flex-1 font-mono" />
                </div>
              </div>
              <div class="space-y-2">
                <BaseLabel>{{ tr('码眼颜色 (内点)', 'Corner Dot Color') }}</BaseLabel>
                <div class="flex gap-2">
                  <div class="relative w-10 h-10 overflow-hidden rounded-md border shadow-sm">
                    <input
                      v-model="style.cornerDotColor"
                      type="color"
                      class="absolute -top-2 -left-2 w-16 h-16 cursor-pointer p-0 border-0"
                    />
                  </div>
                  <BaseInput v-model="style.cornerDotColor" class="flex-1 font-mono" />
                </div>
              </div>
            </div>

            <!-- Appearance -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div class="space-y-2">
                <BaseLabel>{{ tr('码点样式', 'Dots Shape') }}</BaseLabel>
                <BaseSelect v-model="style.dotsType">
                  <option value="square">{{ tr('方块 (Square)', 'Square') }}</option>
                  <option value="dots">{{ tr('圆点 (Dots)', 'Dots') }}</option>
                  <option value="rounded">{{ tr('圆角 (Rounded)', 'Rounded') }}</option>
                  <option value="classy">{{ tr('优雅 (Classy)', 'Classy') }}</option>
                  <option value="classy-rounded">
                    {{ tr('优雅圆角 (Classy Rounded)', 'Classy Rounded') }}
                  </option>
                  <option value="extra-rounded">
                    {{ tr('超圆角 (Extra Rounded)', 'Extra Rounded') }}
                  </option>
                </BaseSelect>
              </div>

              <div class="space-y-2">
                <BaseLabel>{{ t('tools.qrcode.errorCorrection') }}</BaseLabel>
                <BaseSelect v-model="style.errorCorrectionLevel">
                  <option value="L">{{ tr('低 L (7%)', 'Low L (7%)') }}</option>
                  <option value="M">{{ tr('中 M (15%)', 'Medium M (15%)') }}</option>
                  <option value="Q">{{ tr('高 Q (25%)', 'Quartile Q (25%)') }}</option>
                  <option value="H">{{ tr('极高 H (30%)', 'High H (30%)') }}</option>
                </BaseSelect>
              </div>
            </div>

            <!-- Logo Upload -->
            <div class="space-y-2">
              <BaseLabel>{{ tr('Logo 图片 (可选)', 'Center Logo (Optional)') }}</BaseLabel>
              <div class="flex items-center gap-4">
                <div class="relative flex-1">
                  <input
                    ref="logoInputRef"
                    type="file"
                    accept="image/*"
                    @change="handleLogoUpload"
                    class="hidden"
                    id="logo-upload"
                  />
                  <label
                    for="logo-upload"
                    class="flex items-center justify-center w-full px-4 py-2 border border-dashed rounded-md cursor-pointer hover:bg-muted/50 transition-colors"
                  >
                    <Upload class="w-4 h-4 mr-2 text-muted-foreground" />
                    <span class="text-sm text-muted-foreground">
                      {{
                        style.image
                          ? tr('点击更换 Logo', 'Change Logo')
                          : tr('点击上传 Logo', 'Upload Logo')
                      }}
                    </span>
                  </label>
                </div>
                <BaseButton
                  v-if="style.image"
                  variant="outline"
                  size="icon"
                  @click="clearLogo"
                  :title="tr('清除 Logo', 'Remove Logo')"
                >
                  <X class="w-4 h-4" />
                </BaseButton>
              </div>
              <p class="text-xs text-muted-foreground">
                {{
                  tr(
                    '建议上传背景透明的 PNG 图片，Logo 将居中展示',
                    'Transparent PNG recommended; displayed at the center of the QR code'
                  )
                }}
              </p>
            </div>

            <!-- Size and Margin -->
            <div class="space-y-4 pt-4 border-t">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div class="space-y-2">
                  <div class="flex justify-between">
                    <BaseLabel>{{ t('tools.qrcode.size') }}: {{ style.width }}px</BaseLabel>
                  </div>
                  <input
                    v-model.number="style.width"
                    type="range"
                    min="100"
                    max="1000"
                    step="10"
                    class="w-full"
                  />
                </div>
                <div class="space-y-2">
                  <div class="flex justify-between">
                    <BaseLabel>{{ tr('边距', 'Margin') }}: {{ style.margin }}px</BaseLabel>
                  </div>
                  <input
                    v-model.number="style.margin"
                    type="range"
                    min="0"
                    max="50"
                    step="1"
                    class="w-full"
                  />
                </div>
              </div>
            </div>
          </div>
        </BaseCard>
      </div>

      <!-- Right Column: Preview -->
      <div class="lg:col-span-5 space-y-6">
        <BaseCard class="p-6 sticky top-6">
          <div class="space-y-6">
            <h3 class="font-medium text-lg text-center">
              {{ tr('预览与下载', 'Preview & Download') }}
            </h3>

            <div
              class="flex justify-center p-6 bg-slate-50 dark:bg-zinc-900/80 border rounded-xl min-h-[320px] items-center shadow-sm relative overflow-hidden pattern-bg"
            >
              <div
                v-if="!qrData"
                class="text-center text-sm text-slate-600 dark:text-zinc-300 z-10 absolute inset-0 flex items-center justify-center px-6"
              >
                {{ tr('请输入内容以生成二维码', 'Enter content on the left to generate a QR code') }}
              </div>

              <div
                v-else-if="qrError"
                class="text-center text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg p-4 z-10 max-w-[90%]"
              >
                {{ qrError }}
              </div>

              <div
                ref="qrRef"
                class="qr-code-container z-10 bg-white shadow-lg p-2 rounded-lg max-w-full flex items-center justify-center"
                :class="{ 'opacity-0 pointer-events-none': !qrData || !!qrError }"
              ></div>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div class="space-y-2">
                <BaseLabel>{{ tr('下载格式', 'Format') }}</BaseLabel>
                <BaseSelect v-model="fileExtension">
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                  <option value="webp">WEBP</option>
                  <option value="svg">SVG</option>
                </BaseSelect>
              </div>
              <div class="flex items-end">
                <BaseButton
                  class="w-full"
                  variant="default"
                  @click="downloadQrCode"
                  :disabled="!qrCode || !qrData || !!qrError || isDownloading"
                >
                  <Download class="h-4 w-4 mr-2" /> {{ t('tools.qrcode.download') }}
                </BaseButton>
              </div>
            </div>

            <div class="text-sm text-muted-foreground bg-muted/50 p-4 rounded-lg">
              <ul class="list-disc list-inside space-y-1 text-xs">
                <li>
                  {{
                    tr(
                      `预览自动缩放适配窗口，下载时按所选尺寸 (${style.width}×${style.width}px) 导出`,
                      `Preview scales to fit; downloads export at full ${style.width}×${style.width}px resolution`
                    )
                  }}
                </li>
                <li>
                  {{
                    tr(
                      '添加中心 Logo 时建议使用 Q 或 H 容错率，并在下载前扫码验证',
                      'Use Q or H error correction when adding a logo and scan-test before printing'
                    )
                  }}
                </li>
                <li>
                  {{ tr('SVG 矢量格式适合印刷与高清设计稿', 'SVG format is ideal for print and vector design') }}
                </li>
              </ul>
            </div>
          </div>
        </BaseCard>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import QRCodeStyling from 'qr-code-styling'
import {
  Download,
  Link,
  Type,
  Wifi,
  Settings2,
  Upload,
  X
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseLabel from '@/components/ui/BaseLabel.vue'
import BaseSelect from '@/components/ui/BaseSelect.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { useToast } from '@/composables/useToast'

const { t, locale } = useI18n()
const { toast } = useToast()
const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

type TabType = 'url' | 'text' | 'wifi'
type DotsType =
  | 'square'
  | 'dots'
  | 'rounded'
  | 'classy'
  | 'classy-rounded'
  | 'extra-rounded'
type ErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H'
type FileExtension = 'png' | 'jpeg' | 'webp' | 'svg'

const tabs = computed(() => [
  { label: tr('网址', 'URL'), value: 'url' as TabType, icon: Link },
  { label: tr('文本', 'Text'), value: 'text' as TabType, icon: Type },
  { label: 'WiFi', value: 'wifi' as TabType, icon: Wifi }
])

const qrRef = ref<HTMLDivElement | null>(null)
const logoInputRef = ref<HTMLInputElement | null>(null)
const qrCode = ref<QRCodeStyling | null>(null)
const activeTab = ref<TabType>('url')
const fileExtension = ref<FileExtension>('png')
const qrError = ref('')
const isDownloading = ref(false)

const content = ref({
  url: 'https://example.com',
  text: '',
  wifi: {
    ssid: '',
    password: '',
    encryption: 'WPA' as 'WPA' | 'WEP' | 'nopass',
    hidden: false
  }
})

const style = ref({
  width: 280,
  height: 280,
  margin: 10,
  dotsType: 'square' as DotsType,
  dotsColor: '#000000',
  backgroundColor: '#ffffff',
  cornerSquareColor: '#000000',
  cornerDotColor: '#000000',
  image: null as string | null,
  errorCorrectionLevel: 'Q' as ErrorCorrectionLevel
})

function escapeWifiField(val: string): string {
  return val.replace(/([\\;,":])/g, '\\$1')
}

const isValidUrl = computed(() => {
  if (!content.value.url) return false
  try {
    const parsed = new URL(content.value.url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
})

const qrData = computed(() => {
  switch (activeTab.value) {
    case 'url':
      return isValidUrl.value ? content.value.url : ''
    case 'text':
      return content.value.text
    case 'wifi': {
      if (!content.value.wifi.ssid) return ''
      const { ssid, password, encryption, hidden } = content.value.wifi
      const escapedSsid = escapeWifiField(ssid)
      const escapedPass = escapeWifiField(password)
      let wifiStr = `WIFI:S:${escapedSsid};`
      if (encryption !== 'nopass') {
        wifiStr += `T:${encryption};P:${escapedPass};`
      } else {
        wifiStr += 'T:nopass;'
      }
      if (hidden) {
        wifiStr += 'H:true;'
      }
      wifiStr += ';'
      return wifiStr
    }
    default:
      return ''
  }
})

let updateTimeout: ReturnType<typeof setTimeout> | null = null

onMounted(() => {
  initQrCode()
})

onBeforeUnmount(() => {
  if (updateTimeout !== null) {
    clearTimeout(updateTimeout)
    updateTimeout = null
  }
})

function buildQrOptions(data: string) {
  return {
    width: style.value.width,
    height: style.value.width,
    margin: style.value.margin,
    data,
    image: style.value.image || undefined,
    dotsOptions: {
      color: style.value.dotsColor,
      type: style.value.dotsType
    },
    backgroundOptions: {
      color: style.value.backgroundColor
    },
    cornersSquareOptions: {
      color: style.value.cornerSquareColor,
      type: 'square' as const
    },
    cornersDotOptions: {
      color: style.value.cornerDotColor,
      type: 'square' as const
    },
    imageOptions: {
      crossOrigin: 'anonymous',
      margin: 5
    },
    qrOptions: {
      errorCorrectionLevel: style.value.errorCorrectionLevel
    }
  }
}

function initQrCode() {
  qrError.value = ''
  try {
    qrCode.value = new QRCodeStyling(buildQrOptions(qrData.value || 'https://example.com'))

    nextTick(() => {
      if (qrCode.value && qrRef.value) {
        qrRef.value.innerHTML = ''
        qrCode.value.append(qrRef.value)
      }
    })
  } catch {
    qrError.value = tr(
      '内容超出二维码容量上限，请精简文本或调低容错率（如改为 L 或 M）',
      'Content exceeds maximum QR capacity. Shorten text or lower Error Correction (e.g. L or M).'
    )
  }
}

watch(
  [activeTab, content, style],
  () => {
    if (updateTimeout !== null) {
      clearTimeout(updateTimeout)
    }
    updateTimeout = setTimeout(() => {
      updateQrCode()
    }, 100)
  },
  { deep: true }
)

watch(
  () => style.value.width,
  (newWidth) => {
    style.value.height = newWidth
  }
)

function updateQrCode() {
  const currentData = qrData.value
  if (!currentData) {
    qrError.value = ''
    return
  }

  if (!qrCode.value) {
    initQrCode()
    return
  }

  qrError.value = ''
  try {
    qrCode.value.update(buildQrOptions(currentData))

    nextTick(() => {
      if (qrRef.value && qrRef.value.childNodes.length === 0) {
        qrCode.value?.append(qrRef.value)
      }
    })
  } catch {
    qrError.value = tr(
      '内容超出二维码容量上限，请精简文本或调低容错率（如改为 L 或 M）',
      'Content exceeds maximum QR capacity. Shorten text or lower Error Correction (e.g. L or M).'
    )
  }
}

function handleLogoUpload(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files && input.files[0]) {
    const reader = new FileReader()
    reader.onload = (e) => {
      style.value.image = e.target?.result as string
    }
    reader.readAsDataURL(input.files[0])
  }
}

function clearLogo() {
  style.value.image = null
  if (logoInputRef.value) {
    logoInputRef.value.value = ''
  }
}

async function downloadQrCode() {
  if (!qrCode.value || !qrData.value || qrError.value) return

  isDownloading.value = true
  try {
    await qrCode.value.download({
      extension: fileExtension.value,
      name: `qrcode-${Date.now()}`
    })

    toast({
      title: tr('二维码已下载', 'QR code downloaded'),
      description: `${tr('格式', 'Format')}: ${fileExtension.value.toUpperCase()}`,
      variant: 'success',
      duration: 2000
    })
  } catch (e) {
    toast({
      title: tr('下载失败', 'Download failed'),
      description: (e as Error).message,
      variant: 'destructive',
      duration: 2500
    })
  } finally {
    isDownloading.value = false
  }
}
</script>

<style scoped>
input[type='range'] {
  @apply h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer dark:bg-gray-700;
}

input[type='range']::-webkit-slider-thumb {
  @apply appearance-none w-4 h-4 bg-primary rounded-full cursor-pointer;
}

input[type='range']::-moz-range-thumb {
  @apply w-4 h-4 bg-primary rounded-full cursor-pointer border-0;
}

.qr-code-container :deep(canvas),
.qr-code-container :deep(svg) {
  max-width: 100%;
  max-height: 320px;
  width: auto !important;
  height: auto !important;
}

.pattern-bg {
  background-image: radial-gradient(#cbd5e1 1px, transparent 1px);
  background-size: 20px 20px;
}

:global(.dark) .pattern-bg {
  background-image: radial-gradient(#334155 1px, transparent 1px);
}
</style>
