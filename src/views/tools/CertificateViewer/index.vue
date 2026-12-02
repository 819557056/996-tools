<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- 左侧：输入区域 -->
    <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-3.5 overflow-y-auto min-h-0 scrollbar-thin">
      <div class="space-y-2 flex-none">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h1 class="text-lg font-bold flex items-center gap-2">
            <FileText class="h-5 w-5 text-primary shrink-0" />
            证书查看器
          </h1>
          <div class="flex flex-wrap gap-1.5">
            <BaseButton
              variant="outline"
              size="sm"
              type="button"
              @click="loadSampleCert"
            >
              <Sparkles class="mr-1.5 h-3.5 w-3.5" />
              加载示例证书
            </BaseButton>
            <BaseButton
              variant="outline"
              size="sm"
              type="button"
              @click="clearAll"
              :disabled="!input && !certificateInfo"
            >
              <X class="mr-1 h-3.5 w-3.5" />
              清空
            </BaseButton>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">
          支持 PEM、Base64、HEX 格式，或直接拖放 / 上传文件 (.crt, .cer, .pem, .der)
        </p>
      </div>

      <!-- 模式切换与行业模板 -->
      <div class="flex flex-wrap gap-3 text-xs sm:text-sm items-center justify-between py-1.5 px-2.5 rounded-md bg-muted/40 border border-border/60 flex-none">
        <div class="flex items-center gap-3.5">
          <label class="flex items-center cursor-pointer">
            <input v-model="inputMode" type="radio" value="text" class="mr-1.5 accent-primary" />
            <span>文本输入</span>
          </label>
          <label class="flex items-center cursor-pointer">
            <input v-model="inputMode" type="radio" value="file" class="mr-1.5 accent-primary" />
            <span>文件上传</span>
          </label>
        </div>

        <div class="flex items-center gap-1.5">
          <span class="text-xs text-muted-foreground">行业模板:</span>
          <select
            v-model="selectedIndustry"
            class="bg-background border border-border rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option v-for="opt in industryOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>
      </div>

      <!-- 文本输入 -->
      <div v-if="inputMode === 'text'" class="flex-1 flex flex-col gap-3 min-h-[200px]">
        <div
          class="relative flex-1 flex flex-col min-h-[180px] border-2 border-dashed rounded-lg transition-colors"
          :class="isDragging ? 'border-primary bg-primary/5' : 'border-border'"
          @dragover.prevent="handleDragOver"
          @dragleave.prevent="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <BaseTextarea
            v-model="input"
            placeholder="在此粘贴 PEM / Base64 / HEX 证书内容，或直接拖放证书文件..."
            :rows="8"
            class="flex-1 min-h-[180px] border-0 font-mono text-xs resize-y"
            @focus="showInput = true"
          />
        </div>
        <BaseButton class="w-full flex-none" @click="parseCert" :disabled="!input.trim()">
          <RefreshCw class="mr-2 h-4 w-4" />
          解析证书
        </BaseButton>
      </div>

      <!-- 文件上传 -->
      <div v-else class="flex-1 flex flex-col min-h-[200px]">
        <div
          class="flex-1 min-h-[180px] flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer hover:border-primary/50"
          :class="isDragging ? 'border-primary bg-primary/5' : 'border-border'"
          @dragover.prevent="handleDragOver"
          @dragleave.prevent="handleDragLeave"
          @drop.prevent="handleDrop"
          @click="triggerFileInput"
        >
          <Upload class="mx-auto h-9 w-9 text-muted-foreground mb-2.5" />
          <div class="text-sm font-medium">点击或拖放证书文件到此处</div>
          <div class="text-xs text-muted-foreground mt-1">支持 .crt / .cer / .pem / .der（最大 5 MB）</div>
          <div
            v-if="fileName"
            class="text-xs text-primary mt-3 font-mono bg-primary/10 inline-block px-2.5 py-1 rounded break-all"
          >
            {{ fileName }}
          </div>
        </div>
        <input
          ref="fileInputRef"
          type="file"
          accept=".crt,.cer,.pem,.der"
          class="hidden"
          @change="onFileChange"
        />
      </div>

      <!-- 错误信息 -->
      <div
        v-if="errorMessage"
        role="alert"
        class="flex-none p-3 bg-destructive/10 border border-destructive/20 rounded text-sm flex items-center gap-2 text-destructive break-all"
      >
        <AlertCircle class="h-4 w-4 flex-shrink-0" />
        <span>{{ errorMessage }}</span>
      </div>
    </BaseCard>

    <!-- 右侧：证书展示区域 -->
    <BaseCard class="lg:col-span-8 p-4 flex flex-col gap-3 overflow-y-auto min-h-0 scrollbar-thin">
      <div
        v-if="!certificateInfo"
        class="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground border border-dashed rounded-lg p-8 min-h-[320px]"
      >
        <FileText class="h-10 w-10 mb-3 opacity-45" />
        <p class="text-sm font-medium text-foreground/80">等待解析证书</p>
        <p class="text-xs mt-1 max-w-md">
          在左侧粘贴或拖放 X.509 / 国密 SM2 证书，或点击「加载示例证书」查看颁发者、有效期、OID 扩展、ASN.1 树结构与指纹详情。
        </p>
      </div>

      <template v-else>
        <!-- 顶部状态栏 -->
        <div class="p-3.5 rounded-lg border bg-muted/20 flex flex-wrap items-center justify-between gap-3 flex-none">
          <div class="flex items-center gap-3 min-w-0">
            <div
              class="p-2.5 rounded-full shrink-0"
              :class="
                isValidCert
                  ? 'bg-green-100 dark:bg-green-900/30'
                  : 'bg-red-100 dark:bg-red-900/30'
              "
            >
              <CheckCircle v-if="isValidCert" class="h-6 w-6 text-green-600 dark:text-green-400" />
              <AlertCircle v-else class="h-6 w-6 text-red-600 dark:text-red-400" />
            </div>
            <div class="min-w-0">
              <h2 class="text-base font-bold truncate">
                {{ certificateInfo.subject.CN || certificateInfo.subject.O || '未知证书' }}
              </h2>
              <div class="flex flex-wrap items-center gap-1.5 text-xs mt-1">
                <button
                  type="button"
                  class="px-2 py-0.5 rounded bg-muted font-mono text-muted-foreground hover:text-foreground transition-colors"
                  title="点击复制序列号"
                  @click="copyText(certificateInfo.serialNumber, '序列号')"
                >
                  SN: {{ certificateInfo.serialNumber }}
                </button>
                <span class="px-2 py-0.5 rounded bg-muted/70 text-muted-foreground font-medium">
                  {{ certificateInfo.version }}
                </span>
                <span class="px-2 py-0.5 rounded bg-muted/70 text-muted-foreground font-medium">
                  {{ certificateInfo.publicKey.algorithm }} · {{ certificateInfo.publicKey.size }}
                </span>
                <span
                  v-if="isSM2"
                  class="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium"
                >
                  国密 SM2
                </span>
              </div>
            </div>
          </div>
          <div class="text-left sm:text-right text-sm shrink-0">
            <div
              :class="
                isValidCert
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-red-600 dark:text-red-400'
              "
              class="font-semibold"
            >
              {{
                validityStatus === 'valid'
                  ? '证书有效'
                  : validityStatus === 'not-yet-valid'
                    ? '尚未生效'
                    : '证书已过期'
              }}
              <span v-if="validityHint" class="text-xs font-normal ml-1 opacity-85">
                ({{ validityHint }})
              </span>
            </div>
            <div class="text-muted-foreground text-xs mt-0.5">
              {{ formatDate(certificateInfo.validTo) }} 到期
            </div>
            <div class="mt-1.5 flex sm:justify-end">
              <BaseButton
                variant="outline"
                size="sm"
                type="button"
                @click="openInGmChecker"
              >
                <ShieldCheck class="mr-1.5 h-3.5 w-3.5 text-primary" />
                国密合规检测
              </BaseButton>
            </div>
          </div>
        </div>

        <!-- 主要内容 Tabs -->
        <div class="bg-background rounded-lg border overflow-hidden flex flex-col flex-1 min-h-[540px] lg:min-h-0">
        <!-- Tab Headers -->
        <div class="flex border-b bg-muted/30 shrink-0">
          <button
            v-for="tab in tabs"
            :key="tab.value"
            @click="activeTab = tab.value"
            class="px-5 sm:px-6 py-3 text-sm font-medium transition-all border-r last:border-r-0 hover:bg-background focus:outline-none flex items-center gap-2"
            :class="
              activeTab === tab.value
                ? 'bg-background text-primary border-b-2 border-b-primary -mb-[1px]'
                : 'text-muted-foreground'
            "
          >
            <span>{{ tab.label }}</span>
            <span
              v-if="tab.value === 'details'"
              class="text-[11px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground"
            >
              {{ detailItems.length }}
            </span>
          </button>
        </div>

        <!-- Tab Content -->
        <div class="flex-1 min-h-0 overflow-hidden relative flex flex-col">
          <!-- 常规信息 -->
          <div v-if="activeTab === 'general'" class="p-6 overflow-y-auto flex-1 space-y-6">
            <div class="grid md:grid-cols-2 gap-6">
              <!-- 颁发给 -->
              <div class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  颁发给 (Subject)
                </h3>
                <div class="bg-muted/30 p-4 rounded-lg border space-y-2.5">
                  <div
                    v-for="(entry, idx) in certificateInfo.subjectEntries"
                    :key="`sub-${idx}-${entry.oid}`"
                    class="flex justify-between items-start gap-4 text-sm"
                  >
                    <span class="text-muted-foreground shrink-0">
                      {{ entry.label }}
                      <span
                        v-if="!entry.shortName && entry.label !== entry.oid"
                        class="block text-[11px] font-mono opacity-75"
                      >
                        {{ entry.oid }}
                      </span>
                    </span>
                    <span class="font-medium text-right break-all">{{ entry.value }}</span>
                  </div>
                  <div v-if="!certificateInfo.subjectEntries.length" class="text-sm text-muted-foreground">
                    无使用者信息
                  </div>
                </div>
              </div>

              <!-- 颁发者 -->
              <div class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  颁发者 (Issuer)
                </h3>
                <div class="bg-muted/30 p-4 rounded-lg border space-y-2.5">
                  <div
                    v-for="(entry, idx) in certificateInfo.issuerEntries"
                    :key="`iss-${idx}-${entry.oid}`"
                    class="flex justify-between items-start gap-4 text-sm"
                  >
                    <span class="text-muted-foreground shrink-0">
                      {{ entry.label }}
                      <span
                        v-if="!entry.shortName && entry.label !== entry.oid"
                        class="block text-[11px] font-mono opacity-75"
                      >
                        {{ entry.oid }}
                      </span>
                    </span>
                    <span class="font-medium text-right break-all">{{ entry.value }}</span>
                  </div>
                  <div v-if="!certificateInfo.issuerEntries.length" class="text-sm text-muted-foreground">
                    无颁发者信息
                  </div>
                </div>
              </div>
            </div>

            <div class="grid md:grid-cols-2 gap-6">
              <!-- 有效期与算法 -->
              <div class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  有效期与算法
                </h3>
                <div class="bg-muted/30 p-4 rounded-lg border space-y-2.5 text-sm">
                  <div class="flex justify-between gap-4">
                    <span class="text-muted-foreground">颁发日期</span>
                    <span class="font-medium">{{ formatDate(certificateInfo.validFrom) }}</span>
                  </div>
                  <div class="flex justify-between gap-4">
                    <span class="text-muted-foreground">截止日期</span>
                    <span class="font-medium">{{ formatDate(certificateInfo.validTo) }}</span>
                  </div>
                  <div class="flex justify-between gap-4">
                    <span class="text-muted-foreground">签名算法</span>
                    <span class="font-medium text-right">
                      {{ certificateInfo.signatureAlgorithm }}
                    </span>
                  </div>
                  <div class="flex justify-between gap-4">
                    <span class="text-muted-foreground">公钥信息</span>
                    <span class="font-medium text-right">
                      {{ certificateInfo.publicKey.algorithm }} ({{ certificateInfo.publicKey.size }})
                    </span>
                  </div>
                </div>
              </div>

              <!-- 指纹 -->
              <div class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  证书指纹
                </h3>
                <div class="bg-muted/30 p-4 rounded-lg border space-y-3">
                  <div>
                    <div class="flex items-center justify-between text-xs text-muted-foreground mb-1">
                      <span>SHA-256</span>
                      <button
                        type="button"
                        class="text-primary hover:underline"
                        @click="copyText(certificateInfo.fingerprints.sha256, 'SHA-256 指纹')"
                      >
                        复制
                      </button>
                    </div>
                    <div class="font-mono text-xs break-all select-all">
                      {{ certificateInfo.fingerprints.sha256 }}
                    </div>
                  </div>
                  <div class="border-t pt-2.5">
                    <div class="flex items-center justify-between text-xs text-muted-foreground mb-1">
                      <span>SHA-1</span>
                      <button
                        type="button"
                        class="text-primary hover:underline"
                        @click="copyText(certificateInfo.fingerprints.sha1, 'SHA-1 指纹')"
                      >
                        复制
                      </button>
                    </div>
                    <div class="font-mono text-xs break-all select-all">
                      {{ certificateInfo.fingerprints.sha1 }}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 关键扩展速览 -->
            <div v-if="quickHighlights.length" class="space-y-3">
              <div class="flex items-center justify-between">
                <h3 class="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  常用扩展概览
                </h3>
                <button
                  type="button"
                  class="text-xs text-primary hover:underline"
                  @click="activeTab = 'details'"
                >
                  查看全部 {{ extensionCount }} 个扩展 →
                </button>
              </div>
              <div class="grid md:grid-cols-2 gap-3">
                <button
                  v-for="ext in quickHighlights"
                  :key="ext.oid"
                  type="button"
                  class="text-left bg-muted/30 hover:bg-muted/50 transition-colors p-3.5 rounded-lg border space-y-1"
                  @click="jumpToExtension(ext.oid)"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-medium">{{ ext.name }}</span>
                    <span class="text-[11px] font-mono text-muted-foreground">{{ ext.oid }}</span>
                  </div>
                  <div class="text-xs text-muted-foreground font-mono line-clamp-2 break-all">
                    {{ ext.summary }}
                  </div>
                </button>
              </div>
            </div>
          </div>

          <!-- 详细信息 (上下分栏，完整解析每一项 OID) -->
          <div v-else-if="activeTab === 'details'" class="flex flex-col flex-1 min-h-0">
            <!-- 筛选与搜索栏 -->
            <div class="px-4 py-2.5 border-b bg-muted/20 flex flex-wrap items-center gap-3 shrink-0">
              <div class="inline-flex rounded-md border bg-background p-0.5 text-xs">
                <button
                  type="button"
                  class="px-2.5 py-1 rounded transition-colors"
                  :class="detailFilter === 'all' ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground hover:text-foreground'"
                  @click="detailFilter = 'all'"
                >
                  全部 ({{ detailItems.length }})
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded transition-colors"
                  :class="detailFilter === 'basic' ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground hover:text-foreground'"
                  @click="detailFilter = 'basic'"
                >
                  基本字段
                </button>
                <button
                  type="button"
                  class="px-2.5 py-1 rounded transition-colors"
                  :class="detailFilter === 'extension' ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground hover:text-foreground'"
                  @click="detailFilter = 'extension'"
                >
                  扩展 / OID ({{ extensionCount }})
                </button>
              </div>

              <div class="relative flex-1 min-w-[200px] max-w-sm ml-auto">
                <Search class="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  v-model="detailSearch"
                  type="text"
                  placeholder="搜索字段名、OID 或扩展内容..."
                  class="w-full pl-8 pr-3 py-1 text-xs bg-background border border-border rounded-md focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            <!-- 上半区：字段列表 -->
            <div class="flex-1 min-h-[150px] overflow-y-auto scrollbar-thin">
              <table class="w-full text-sm text-left border-collapse table-fixed">
                <thead class="bg-muted/60 text-xs uppercase text-muted-foreground sticky top-0 z-10 backdrop-blur-sm border-b">
                  <tr>
                    <th class="px-4 py-2 font-medium w-[40%]">字段 / OID</th>
                    <th class="px-4 py-2 font-medium w-[60%]">摘要值</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  <tr
                    v-for="item in filteredDetailItems"
                    :key="item.id"
                    @click="selectDetail(item)"
                    class="cursor-pointer hover:bg-muted/50 transition-colors"
                    :class="
                      selectedDetail?.id === item.id
                        ? 'bg-primary/10 hover:bg-primary/15 border-l-2 border-l-primary'
                        : ''
                    "
                  >
                    <td class="px-4 py-2.5 align-top">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="font-medium break-words">{{ item.label }}</span>
                        <span
                          v-if="item.critical"
                          class="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-semibold shrink-0"
                          title="关键扩展 (Critical)"
                        >
                          关键
                        </span>
                      </div>
                      <div
                        v-if="item.oid && item.oid !== item.label"
                        class="text-[11px] font-mono text-muted-foreground mt-0.5 break-all"
                      >
                        {{ item.oid }}
                      </div>
                    </td>
                    <td class="px-4 py-2.5 align-top text-muted-foreground font-mono text-xs">
                      <div class="truncate" :title="item.previewValue">
                        {{ item.previewValue }}
                      </div>
                    </td>
                  </tr>
                  <tr v-if="!filteredDetailItems.length">
                    <td colspan="2" class="px-4 py-8 text-center text-sm text-muted-foreground">
                      没有匹配的字段或 OID
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- 下半区：富详情展示面板 -->
            <div class="h-[240px] xl:h-[280px] shrink-0 bg-muted/10 flex flex-col border-t-2 border-border">
              <!-- 详情头 -->
              <div class="px-4 py-2.5 border-b bg-muted/25 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-sm font-semibold truncate">
                      {{ selectedDetail?.label || '选择一项查看详情' }}
                    </span>
                    <button
                      v-if="selectedDetail?.oid"
                      type="button"
                      class="text-[11px] font-mono px-2 py-0.5 rounded bg-background border text-muted-foreground hover:text-foreground transition-colors"
                      title="点击复制 OID"
                      @click="copyText(selectedDetail.oid, 'OID')"
                    >
                      OID: {{ selectedDetail.oid }}
                    </button>
                    <span
                      v-if="selectedDetail?.critical"
                      class="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-medium"
                    >
                      Critical
                    </span>
                    <span
                      v-if="selectedDetail?.byteLength !== undefined"
                      class="text-[11px] text-muted-foreground"
                    >
                      {{ selectedDetail.byteLength }} 字节
                    </span>
                  </div>
                  <p
                    v-if="selectedDetail?.description"
                    class="text-xs text-muted-foreground mt-0.5 truncate"
                  >
                    {{ selectedDetail.description }}
                  </p>
                </div>

                <!-- 视图切换 + 复制 -->
                <div v-if="selectedDetail" class="flex items-center gap-2 shrink-0">
                  <div
                    v-if="selectedDetail.asn1Tree || selectedDetail.rawHex || selectedDetail.hexDump"
                    class="inline-flex rounded-md border bg-background p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      class="px-2 py-1 rounded transition-colors"
                      :class="
                        detailViewMode === 'parsed'
                          ? 'bg-primary text-primary-foreground font-medium'
                          : 'text-muted-foreground hover:text-foreground'
                      "
                      @click="detailViewMode = 'parsed'"
                    >
                      解析详情
                    </button>
                    <button
                      v-if="selectedDetail.asn1Tree"
                      type="button"
                      class="px-2 py-1 rounded transition-colors"
                      :class="
                        detailViewMode === 'asn1'
                          ? 'bg-primary text-primary-foreground font-medium'
                          : 'text-muted-foreground hover:text-foreground'
                      "
                      @click="detailViewMode = 'asn1'"
                    >
                      ASN.1 结构
                    </button>
                    <button
                      v-if="selectedDetail.rawHex || selectedDetail.hexDump"
                      type="button"
                      class="px-2 py-1 rounded transition-colors"
                      :class="
                        detailViewMode === 'hex'
                          ? 'bg-primary text-primary-foreground font-medium'
                          : 'text-muted-foreground hover:text-foreground'
                      "
                      @click="detailViewMode = 'hex'"
                    >
                      原始十六进制
                    </button>
                  </div>

                  <BaseButton
                    variant="outline"
                    size="sm"
                    @click="copyText(activeDetailCopyContent, selectedDetail.label)"
                  >
                    <Clipboard class="h-3.5 w-3.5 mr-1" />
                    复制
                  </BaseButton>
                </div>
              </div>

              <!-- 详情内容滚动区 -->
              <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                <template v-if="selectedDetail">
                  <!-- 解析详情视图 -->
                  <template v-if="detailViewMode === 'parsed'">
                    <div
                      v-if="selectedDetail.fields && selectedDetail.fields.length"
                      class="rounded-lg border bg-background divide-y divide-border"
                    >
                      <div
                        v-for="(field, fIdx) in selectedDetail.fields"
                        :key="fIdx"
                        class="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 text-xs"
                      >
                        <div class="text-muted-foreground font-medium break-words">
                          {{ field.label }}
                        </div>
                        <div
                          class="text-foreground whitespace-pre-wrap break-all select-text"
                          :class="field.mono ? 'font-mono' : ''"
                        >
                          {{ field.value }}
                        </div>
                      </div>
                    </div>

                    <div
                      v-if="shouldShowFullTextBlock"
                      class="space-y-1.5"
                    >
                      <div
                        v-if="selectedDetail.fields && selectedDetail.fields.length"
                        class="text-[11px] font-medium text-muted-foreground"
                      >
                        完整内容
                      </div>
                      <pre
                        class="w-full bg-background border rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all select-text"
                      >{{ selectedDetail.fullValue }}</pre>
                    </div>
                  </template>

                  <!-- ASN.1 树结构视图 -->
                  <template v-else-if="detailViewMode === 'asn1'">
                    <pre
                      class="w-full bg-background border rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre overflow-x-auto select-text"
                    >{{ selectedDetail.asn1Tree }}</pre>
                  </template>

                  <!-- 原始十六进制视图 -->
                  <template v-else-if="detailViewMode === 'hex'">
                    <div class="space-y-3">
                      <div v-if="selectedDetail.hexDump">
                        <div class="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                          <span>Hex Dump (Offset · Hex · ASCII)</span>
                          <button
                            v-if="selectedDetail.rawHex"
                            type="button"
                            class="text-primary hover:underline"
                            @click="copyText(selectedDetail.rawHex, '纯十六进制')"
                          >
                            复制纯 HEX
                          </button>
                        </div>
                        <pre
                          class="w-full bg-background border rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre overflow-x-auto select-text"
                        >{{ selectedDetail.hexDump }}</pre>
                      </div>
                      <pre
                        v-else
                        class="w-full bg-background border rounded-lg p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all select-text"
                      >{{ selectedDetail.rawHex }}</pre>
                    </div>
                  </template>
                </template>
                <div v-else class="h-full flex items-center justify-center text-sm text-muted-foreground">
                  点击上方列表中的任意字段或 OID 查看详细内容
                </div>
              </div>
            </div>
          </div>

          <!-- 原始数据 -->
          <div v-else-if="activeTab === 'raw'" class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 scrollbar-thin">
            <EncodedOutput
              :value="certificateInfo.raw.der"
              label="证书原始数据"
              kind="certificate"
              :rows="12"
            />
          </div>
        </div>
      </div>
      </template>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import EncodedOutput from '@/components/crypto/EncodedOutput.vue'
import { computed, ref } from 'vue'
import {
  FileText,
  Upload,
  X,
  AlertCircle,
  CheckCircle,
  Clipboard,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import { useCertificateViewer } from './useCertificateViewer'

const {
  input,
  inputMode,
  showInput,
  certificateInfo,
  errorMessage,
  activeTab,
  fileName,
  selectedDetail,
  detailViewMode,
  detailFilter,
  detailSearch,
  tabs,
  validityStatus,
  validityHint,
  isValidCert,
  isSM2,
  detailItems,
  filteredDetailItems,
  extensionCount,
  activeDetailCopyContent,
  quickHighlights,
  selectDetail,
  parseCert,
  loadSampleCert,
  handleFileUpload,
  clearAll,
  copyText,
  formatDate,
  openInGmChecker,
  selectedIndustry,
  industryOptions,
} = useCertificateViewer()

const shouldShowFullTextBlock = computed(() => {
  const item = selectedDetail.value
  if (!item) return false
  if (!item.fields || !item.fields.length) return true
  if (item.fields.length === 1 && item.fields[0].value.trim() === item.fullValue.trim()) {
    return false
  }
  return Boolean(item.fullValue && item.fullValue.includes('\n'))
})

function jumpToExtension(oid: string) {
  activeTab.value = 'details'
  detailFilter.value = 'all'
  detailSearch.value = ''
  const target = detailItems.value.find((item) => item.oid === oid)
  if (target) {
    selectDetail(target)
  }
}

// UI State
const fileInputRef = ref<HTMLInputElement>()
const isDragging = ref(false)

// UI Handlers
function onFileChange(e: Event) {
  const inputEl = e.target as HTMLInputElement
  const file = inputEl.files?.[0]
  inputEl.value = ''
  if (file) {
    void handleFileUpload(file)
  }
}

function triggerFileInput() {
  fileInputRef.value?.click()
}

function handleDragOver(e: DragEvent) {
  e.preventDefault()
  isDragging.value = true
}

function handleDragLeave(e: DragEvent) {
  e.preventDefault()
  const zone = e.currentTarget as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (!zone || !related || !zone.contains(related)) {
    isDragging.value = false
  }
}

async function handleDrop(e: DragEvent) {
  e.preventDefault()
  isDragging.value = false
  const file = e.dataTransfer?.files[0]
  if (file) {
    await handleFileUpload(file)
  }
}
</script>
