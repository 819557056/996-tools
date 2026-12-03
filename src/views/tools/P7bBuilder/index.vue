<template>
  <section
    class="w-full lg:h-[calc(100vh-5.75rem)] flex flex-col gap-3 min-h-0 min-w-0"
    @dragover.prevent="onPageDragOver"
    @dragleave="onPageDragLeave"
    @drop.prevent="onPageDrop"
  >
    <!-- 顶部标题栏 -->
    <header class="flex-none flex flex-wrap items-baseline justify-between gap-2">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
        <h1 class="text-xl font-semibold tracking-tight">
          {{ tr('P7B 证书包制作', 'P7B / PKCS#7 Certificate Bundle') }}
        </h1>
        <p class="text-xs sm:text-sm text-muted-foreground">
          {{
            tr(
              '上传或粘贴多张证书（如 CA + 用户、根 CA + 子 CA + 用户等），本地合成标准 P7B / PKCS#7 证书链容器',
              'Upload or paste multiple certificates (CA + User, Root + Sub CA + User, etc.) to build a P7B / PKCS#7 bundle locally'
            )
          }}
        </p>
      </div>
      <p class="inline-flex items-center gap-1.5 text-xs sm:text-sm text-primary shrink-0">
        <ShieldCheck class="w-4 h-4 shrink-0" />
        {{ tr('浏览器本地处理，证书材料不上传服务器', 'Processed locally in your browser; nothing is uploaded') }}
      </p>
    </header>

    <!-- 主体三栏工作台 -->
    <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      <!-- 左栏：示例预设 + 上传/粘贴导入 -->
      <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-3.5 min-h-0 min-w-0 lg:overflow-y-auto scrollbar-thin">
        <!-- 1. 一键示例预设 -->
        <div class="space-y-2 flex-none">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles class="h-3.5 w-3.5 text-primary shrink-0" />
              {{ tr('快速加载示例证书链', 'Load Sample Certificate Chains') }}
            </span>
            <BaseButton
              v-if="certificates.length || pasteInput || errorMessage"
              variant="ghost"
              size="xs"
              type="button"
              @click="clearAll"
            >
              <Trash2 class="w-3.5 h-3.5 mr-1" />
              {{ tr('清空全部', 'Clear all') }}
            </BaseButton>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="preset in samplePresets"
              :key="preset.key"
              type="button"
              :title="tr(preset.description, preset.enDescription)"
              class="text-xs px-2.5 py-1.5 rounded-md border transition-colors flex items-center gap-1.5 text-left"
              :class="
                activePreset === preset.key
                  ? 'border-primary bg-primary/10 text-primary font-medium'
                  : 'border-border bg-muted/30 hover:bg-muted/70 text-foreground'
              "
              @click="loadPreset(preset.key)"
            >
              <span>{{ tr(preset.label, preset.enLabel) }}</span>
              <span class="text-[10px] opacity-75 font-mono px-1 py-0.2 rounded bg-background/80">
                {{ preset.badge }}
              </span>
            </button>
          </div>
        </div>

        <!-- 2. 多文件选择与拖拽导入 -->
        <div class="space-y-1.5 flex-none">
          <span class="text-xs font-semibold text-foreground block">
            {{ tr('方式一：上传或拖入证书文件（支持多选）', 'Option 1: Upload or Drop Certificate Files (Multiple)') }}
          </span>
          <div
            data-p7b-dropzone
            class="relative flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-5 text-center transition-colors cursor-pointer"
            :class="
              isDropActive
                ? 'border-primary bg-primary/10'
                : 'border-muted-foreground/35 bg-muted/20 hover:border-primary/60 hover:bg-muted/35'
            "
            @click="triggerFilePicker"
          >
            <Upload
              aria-hidden="true"
              class="size-6 transition-colors"
              :class="isDropActive ? 'text-primary' : 'text-muted-foreground'"
            />
            <p class="text-xs sm:text-sm font-medium text-foreground">
              {{
                isDropActive
                  ? tr('松开鼠标将证书加入列表', 'Drop files here to add certificates')
                  : tr('点击选择文件，或直接将多张证书拖到此处', 'Click to select or drag multiple certificate files here')
              }}
            </p>
            <p class="text-[11px] text-muted-foreground leading-relaxed">
              {{
                tr(
                  '支持 .cer / .crt / .pem / .der（自动识别 PEM、DER、Base64、HEX），也支持导入已有 .p7b / .p7c 拆包编辑',
                  'Supports .cer / .crt / .pem / .der (PEM, DER, Base64, HEX) and existing .p7b / .p7c bundles'
                )
              }}
            </p>
            <input
              ref="fileInputRef"
              type="file"
              multiple
              accept=".cer,.crt,.pem,.der,.p7b,.p7c,.spc,.txt"
              :aria-label="tr('选择证书文件', 'Choose certificate files')"
              class="sr-only"
              @change="onFileSelect"
            />
          </div>
        </div>

        <!-- 3. 文本粘贴输入 -->
        <div class="flex-1 flex flex-col gap-2 min-h-[180px]">
          <div class="flex items-center justify-between gap-2">
            <label for="p7b-paste-textarea" class="text-xs font-semibold text-foreground">
              {{ tr('方式二：粘贴证书内容（单张或多张）', 'Option 2: Paste Certificate Content (Single or Multiple)') }}
            </label>
            <span class="text-[11px] text-muted-foreground font-mono">PEM / Base64 / HEX</span>
          </div>
          <textarea
            id="p7b-paste-textarea"
            v-model="pasteInput"
            rows="6"
            spellcheck="false"
            class="tool-input flex-1 min-h-[130px] font-mono text-xs resize-y leading-relaxed"
            :placeholder="
              tr(
                '粘贴一张或多张 -----BEGIN CERTIFICATE----- 证书内容；\n也支持粘贴单段或空行分隔的多段 Base64 / HEX 编码证书...',
                'Paste one or more -----BEGIN CERTIFICATE----- blocks,\nor Base64 / HEX encoded certificates (separated by blank lines)...'
              )
            "
            @input="errorMessage = ''"
          />
          <div class="flex flex-wrap gap-2">
            <BaseButton
              type="button"
              size="sm"
              class="flex-1"
              :disabled="!pasteInput.trim() || readingFiles"
              @click="addFromPaste(false)"
            >
              <Plus class="w-4 h-4 mr-1" />
              {{ tr('追加到证书列表', 'Add to Bundle') }}
            </BaseButton>
            <BaseButton
              v-if="certificates.length > 0"
              type="button"
              size="sm"
              variant="outline"
              :disabled="!pasteInput.trim() || readingFiles"
              @click="addFromPaste(true)"
            >
              {{ tr('替换现有列表', 'Replace List') }}
            </BaseButton>
          </div>
        </div>

        <!-- 错误提示 -->
        <div
          v-if="errorMessage"
          role="alert"
          class="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive break-words"
        >
          {{ errorMessage }}
        </div>
      </BaseCard>

      <!-- 中栏：证书链列表与顺序编排 -->
      <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-3 min-h-0 min-w-0 lg:overflow-hidden">
        <div class="flex-none space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold flex items-center gap-1.5">
              <Layers class="w-4 h-4 text-primary shrink-0" />
              <span>{{ tr('证书包列表', 'Certificates in Bundle') }}</span>
              <span
                class="px-1.5 py-0.5 text-xs rounded-full bg-primary/10 text-primary font-mono"
              >
                {{ certificates.length }}
              </span>
            </h2>
            <div v-if="certificates.length > 1" class="flex flex-wrap items-center gap-1">
              <button
                type="button"
                class="text-[11px] px-2 py-1 rounded border transition-colors inline-flex items-center gap-1"
                :class="
                  bundleAnalysis.detectedOrder === 'root-to-leaf'
                    ? 'border-primary/50 bg-primary/10 text-primary font-medium'
                    : 'border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground'
                "
                :title="tr('按 根 CA → 子 CA → 用户证书 排序', 'Sort Root CA → Sub CA → User')"
                @click="sortChain('root-to-leaf')"
              >
                <ArrowDownWideNarrow class="w-3 h-3" />
                {{ tr('CA → 用户', 'CA → User') }}
              </button>
              <button
                type="button"
                class="text-[11px] px-2 py-1 rounded border transition-colors inline-flex items-center gap-1"
                :class="
                  bundleAnalysis.detectedOrder === 'leaf-to-root'
                    ? 'border-primary/50 bg-primary/10 text-primary font-medium'
                    : 'border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground'
                "
                :title="tr('按 用户证书 → 子 CA → 根 CA 排序', 'Sort User → Sub CA → Root CA')"
                @click="sortChain('leaf-to-root')"
              >
                <ArrowUpNarrowWide class="w-3 h-3" />
                {{ tr('用户 → CA', 'User → CA') }}
              </button>
            </div>
          </div>

          <!-- 链拓扑摘要条 -->
          <div
            v-if="certificates.length"
            class="rounded-md bg-muted/45 border border-border/70 px-2.5 py-2 text-xs space-y-1"
          >
            <p class="font-medium text-foreground">{{ bundleAnalysis.summaryText }}</p>
            <p
              v-if="bundleAnalysis.missingIssuers.length"
              class="text-amber-700 dark:text-amber-400 leading-snug break-words"
            >
              {{
                tr(
                  `提示：列表中未包含上级签发者「${bundleAnalysis.missingIssuers.join('、')}」（若目标环境已内置该 CA 信任锚可忽略，P7B 仍可正常生成）`,
                  `Note: Issuer "${bundleAnalysis.missingIssuers.join(', ')}" is not included in this bundle (OK if already trusted by target system)`
                )
              }}
            </p>
            <p
              v-for="(warn, wIdx) in bundleAnalysis.warnings"
              :key="wIdx"
              class="text-amber-700 dark:text-amber-400 leading-snug break-words"
            >
              {{ warn }}
            </p>
          </div>
        </div>

        <!-- 空状态 -->
        <div
          v-if="!certificates.length"
          class="flex-1 min-h-[220px] flex flex-col items-center justify-center rounded-lg border border-dashed p-6 text-center gap-2"
        >
          <Layers class="w-8 h-8 text-muted-foreground/60" />
          <p class="text-sm font-medium text-muted-foreground">
            {{ tr('暂未添加证书', 'No certificates added yet') }}
          </p>
          <p class="text-xs text-muted-foreground max-w-xs leading-relaxed">
            {{
              tr(
                '可在左侧点击「CA + 用户证书」「根 CA + 子 CA + 用户」等示例体验，或直接上传/粘贴您的证书内容。',
                'Select a sample chain on the left (e.g. CA + User, Root + Sub CA + User) or upload/paste your own certificates.'
              )
            }}
          </p>
        </div>

        <!-- 证书卡片列表 -->
        <ol
          v-else
          data-p7b-cert-list
          class="flex-1 min-h-0 space-y-2.5 overflow-y-auto pr-0.5 scrollbar-thin"
        >
          <li
            v-for="(item, index) in certificates"
            :key="item.id"
            draggable="true"
            class="rounded-lg border p-3 transition-all bg-background/60 hover:border-primary/40 space-y-2"
            :class="dragOverIndex === index ? 'border-primary ring-1 ring-primary/40 bg-primary/5' : 'border-border'"
            @dragstart="onItemDragStart(index, $event)"
            @dragover.prevent="onItemDragOver(index)"
            @dragleave="onItemDragLeave(index)"
            @drop.stop.prevent="onItemDrop(index)"
            @dragend="onItemDragEnd"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  class="inline-flex items-center justify-center w-5 h-5 rounded bg-muted text-[11px] font-mono font-semibold text-muted-foreground shrink-0"
                >
                  {{ index + 1 }}
                </span>
                <span
                  class="px-2 py-0.5 text-[11px] font-medium rounded-full shrink-0"
                  :class="roleBadgeClass(item.role)"
                >
                  {{ roleLabel(item.role) }}
                </span>
                <span class="px-1.5 py-0.5 text-[10px] font-mono rounded bg-muted text-foreground shrink-0">
                  {{ item.algorithm }}
                </span>
                <span
                  v-if="!item.withinValidity"
                  class="px-1.5 py-0.5 text-[10px] rounded bg-destructive/15 text-destructive font-medium shrink-0"
                >
                  {{ tr('不在有效期内', 'Outside validity') }}
                </span>
              </div>

              <!-- 单张操作按钮组 -->
              <div class="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  class="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30"
                  :disabled="index === 0"
                  :aria-label="tr('上移', 'Move up')"
                  :title="tr('上移', 'Move up')"
                  @click="moveCertificate(index, -1)"
                >
                  <ArrowUp class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-30"
                  :disabled="index === certificates.length - 1"
                  :aria-label="tr('下移', 'Move down')"
                  :title="tr('下移', 'Move down')"
                  @click="moveCertificate(index, 1)"
                >
                  <ArrowDown class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                  :aria-label="tr('在证书查看器中打开', 'Open in Certificate Viewer')"
                  :title="tr('查看证书详情', 'Inspect certificate')"
                  @click="inspectInViewer(item)"
                >
                  <ExternalLink class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                  :aria-label="tr('复制单张 PEM', 'Copy single PEM')"
                  :title="tr('复制该证书 PEM', 'Copy PEM')"
                  @click="copyCertPem(item)"
                >
                  <Copy class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  class="p-1 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive"
                  :aria-label="tr('移除该证书', 'Remove certificate')"
                  :title="tr('移除', 'Remove')"
                  @click="removeCertificate(item.id)"
                >
                  <X class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <!-- 主体与签发关系 -->
            <div class="space-y-1 text-xs min-w-0">
              <div class="font-semibold text-foreground break-words">
                {{ item.subjectCn }}
              </div>
              <div class="text-[11px] text-muted-foreground break-all">
                {{ tr('主体 DN：', 'Subject: ') }}{{ item.subjectDn }}
              </div>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                <span v-if="item.isSelfIssued" class="text-emerald-700 dark:text-emerald-400 font-medium">
                  {{ tr('自签名证书', 'Self-signed') }}
                </span>
                <span
                  v-else-if="bundleAnalysis.links[item.id]?.issuerItemId"
                  class="text-primary font-medium break-words"
                >
                  {{
                    tr(
                      `签发者：${item.issuerCn}（列表 #${issuerDisplayIndex(bundleAnalysis.links[item.id].issuerItemId!)}）`,
                      `Issued by: ${item.issuerCn} (#${issuerDisplayIndex(bundleAnalysis.links[item.id].issuerItemId!)})`
                    )
                  }}
                </span>
                <span v-else class="text-amber-700 dark:text-amber-400 break-words">
                  {{ tr(`签发者：${item.issuerCn}（未在列表中）`, `Issuer: ${item.issuerCn} (not in list)`) }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[10px] text-muted-foreground font-mono">
                <span>SN: {{ shortSerial(item.serialNumberHex) }}</span>
                <span>·</span>
                <span>{{ item.validFrom.slice(0, 10) }} ~ {{ item.validTo.slice(0, 10) }}</span>
                <span v-if="item.keyUsages.length" class="font-sans">
                  · {{ item.keyUsages.join(' / ') }}
                </span>
              </div>
            </div>
          </li>
        </ol>
      </BaseCard>

      <!-- 右栏：P7B 容器参数与实时生成导出 -->
      <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-3.5 min-h-0 min-w-0 lg:overflow-y-auto scrollbar-thin">
        <div class="flex items-center justify-between gap-2 flex-none">
          <h2 class="text-sm font-semibold flex items-center gap-1.5">
            <FileCheck2 class="w-4 h-4 text-primary shrink-0" />
            {{ tr('P7B 输出与下载', 'P7B Output & Export') }}
          </h2>
          <span
            v-if="buildState.result"
            class="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          >
            {{ buildState.result.byteLength.toLocaleString() }} B
          </span>
        </div>

        <!-- 容器与编码选项 -->
        <div class="p-3 rounded-lg bg-muted/35 border border-border/70 space-y-2.5 text-xs flex-none">
          <div class="space-y-1">
            <label for="p7b-standard-select" class="font-medium text-muted-foreground block">
              {{ tr('SignedData 容器标准', 'SignedData Container OID') }}
            </label>
            <select
              id="p7b-standard-select"
              v-model="containerStandard"
              class="w-full bg-background border border-border rounded-md px-2.5 py-1.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="pkcs7">
                {{ tr('PKCS#7 / CMS 通用标准 (1.2.840.113549.1.7.2) — 推荐', 'PKCS#7 / CMS Standard (1.2.840.113549.1.7.2) — Recommended') }}
              </option>
              <option value="gmt0010">
                {{ tr('GM/T 0010 国密容器标准 (1.2.156.10197.6.1.4.2.2)', 'GM/T 0010 Container OID (1.2.156.10197.6.1.4.2.2)') }}
              </option>
            </select>
            <p class="text-[11px] text-muted-foreground leading-snug">
              {{ containerOids[containerStandard].description }}
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <div class="space-y-1">
              <label for="p7b-encoding-select" class="font-medium text-muted-foreground block">
                {{ tr('文本显示格式', 'Text Encoding') }}
              </label>
              <select
                id="p7b-encoding-select"
                v-model="viewEncoding"
                class="w-full bg-background border border-border rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="PEM">PEM ({{ pemHeader }})</option>
                <option value="BASE64">{{ tr('Base64（无头尾）', 'Base64 (Raw)') }}</option>
                <option value="HEX">HEX</option>
              </select>
            </div>

            <div class="space-y-1">
              <label for="p7b-wrap-select" class="font-medium text-muted-foreground block">
                {{ tr('换行方式', 'Line Wrapping') }}
              </label>
              <select
                id="p7b-wrap-select"
                v-model.number="lineLength"
                class="w-full bg-background border border-border rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option :value="64">{{ tr('64 列换行（标准）', '64 columns (Standard)') }}</option>
                <option :value="76">{{ tr('76 列换行（MIME）', '76 columns (MIME)') }}</option>
                <option :value="0">{{ tr('单行不换行（接口传参）', 'Single line (No wrap)') }}</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <div v-if="viewEncoding === 'PEM'" class="space-y-1">
              <label for="p7b-header-select" class="font-medium text-muted-foreground block">
                {{ tr('PEM 头尾标签', 'PEM Header') }}
              </label>
              <select
                id="p7b-header-select"
                v-model="pemHeader"
                class="w-full bg-background border border-border rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="PKCS7">BEGIN PKCS7</option>
                <option value="CMS">BEGIN CMS</option>
              </select>
            </div>
            <div class="space-y-1" :class="viewEncoding !== 'PEM' ? 'col-span-2' : ''">
              <label for="p7b-eol-select" class="font-medium text-muted-foreground block">
                {{ tr('换行符', 'Line Ending') }}
              </label>
              <select
                id="p7b-eol-select"
                v-model="lineEnding"
                class="w-full bg-background border border-border rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="LF">LF (\n)</option>
                <option value="CRLF">CRLF (\r\n · Windows)</option>
              </select>
            </div>
          </div>

          <div class="space-y-1">
            <label for="p7b-filename-input" class="font-medium text-muted-foreground block">
              {{ tr('导出文件名前缀', 'Output Filename') }}
            </label>
            <input
              id="p7b-filename-input"
              v-model="filenameBase"
              type="text"
              maxlength="80"
              placeholder="cert-bundle"
              class="w-full bg-background border border-border rounded-md px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        <!-- 导出与复制操作区 -->
        <div class="space-y-2 flex-none">
          <div class="grid grid-cols-2 gap-2">
            <BaseButton
              type="button"
              size="sm"
              :disabled="!buildState.result"
              @click="downloadDerP7b('p7b')"
            >
              <Download class="w-4 h-4 mr-1.5 shrink-0" />
              <span class="truncate">{{ tr('下载 .p7b (DER)', 'Download .p7b (DER)') }}</span>
            </BaseButton>
            <BaseButton
              type="button"
              size="sm"
              variant="outline"
              :disabled="!buildState.result"
              @click="downloadPemP7b"
            >
              <Download class="w-4 h-4 mr-1.5 shrink-0" />
              <span class="truncate">{{ tr('下载 PEM 版 .p7b', 'Download PEM .p7b') }}</span>
            </BaseButton>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <BaseButton
              type="button"
              size="sm"
              variant="outline"
              :disabled="!displayedOutput"
              @click="copyCurrentOutput"
            >
              <Copy class="w-3.5 h-3.5 mr-1.5 shrink-0" />
              <span class="truncate">{{ tr('复制当前文本', 'Copy Output') }}</span>
            </BaseButton>
            <BaseButton
              type="button"
              size="sm"
              variant="ghost"
              :disabled="!certificates.length"
              @click="downloadFullchainPem"
            >
              <Download class="w-3.5 h-3.5 mr-1.5 shrink-0" />
              <span class="truncate">{{ tr('导出合并 .pem 链', 'Export .pem Chain') }}</span>
            </BaseButton>
          </div>
        </div>

        <!-- 实时输出文本框 -->
        <div class="flex-1 flex flex-col gap-1.5 min-h-[160px]">
          <div class="flex items-center justify-between text-xs text-muted-foreground">
            <span>{{ tr('P7B 实时编码结果', 'Generated P7B Content') }}</span>
            <span v-if="buildState.result" class="font-mono text-[11px]">
              OID: {{ buildState.result.contentTypeOid }}
            </span>
          </div>
          <textarea
            data-p7b-output
            :value="displayedOutput"
            readonly
            rows="8"
            wrap="off"
            spellcheck="false"
            :aria-label="tr('P7B 编码输出', 'P7B encoded output')"
            :placeholder="
              tr(
                '添加证书后将自动在此处生成 P7B（PKCS#7 SignedData）编码内容...',
                'Add certificates to generate the P7B (PKCS#7 SignedData) output automatically...'
              )
            "
            class="w-full flex-1 min-h-[140px] rounded-md border border-input bg-muted/30 px-2.5 py-2 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary overflow-x-auto scrollbar-thin"
          />
          <p v-if="buildState.error" role="alert" class="text-xs text-destructive break-words">
            {{ buildState.error }}
          </p>
        </div>
      </BaseCard>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpNarrowWide,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Layers,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import type { P7bCertRole } from '@/utils/p7b'
import { useP7bBuilder } from './useP7bBuilder'

const {
  tr,
  certificates,
  pasteInput,
  errorMessage,
  activePreset,
  readingFiles,
  containerStandard,
  viewEncoding,
  pemHeader,
  lineLength,
  lineEnding,
  filenameBase,
  samplePresets,
  containerOids,
  bundleAnalysis,
  buildState,
  displayedOutput,
  addFromPaste,
  importFiles,
  loadPreset,
  sortChain,
  moveCertificate,
  reorderCertificate,
  removeCertificate,
  clearAll,
  downloadDerP7b,
  downloadPemP7b,
  downloadFullchainPem,
  copyCurrentOutput,
  copyCertPem,
  inspectInViewer,
} = useP7bBuilder()

const fileInputRef = ref<HTMLInputElement>()
const isDropActive = ref(false)
const draggedIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)

function triggerFilePicker() {
  fileInputRef.value?.click()
}

async function onFileSelect(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) {
    await importFiles(files, false)
  }
}

function hasDraggedFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function onPageDragOver(event: DragEvent) {
  if (!hasDraggedFiles(event)) return
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  isDropActive.value = true
}

function onPageDragLeave(event: DragEvent) {
  const section = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (!section || !related || !section.contains(related)) {
    isDropActive.value = false
  }
}

async function onPageDrop(event: DragEvent) {
  isDropActive.value = false
  if (!hasDraggedFiles(event)) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length) {
    await importFiles(files, false)
  }
}

function onItemDragStart(index: number, event: DragEvent) {
  draggedIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}

function onItemDragOver(index: number) {
  if (draggedIndex.value === null || draggedIndex.value === index) return
  dragOverIndex.value = index
}

function onItemDragLeave(index: number) {
  if (dragOverIndex.value === index) {
    dragOverIndex.value = null
  }
}

function onItemDrop(index: number) {
  if (draggedIndex.value !== null && draggedIndex.value !== index) {
    reorderCertificate(draggedIndex.value, index)
  }
  draggedIndex.value = null
  dragOverIndex.value = null
}

function onItemDragEnd() {
  draggedIndex.value = null
  dragOverIndex.value = null
}

function roleLabel(role: P7bCertRole): string {
  switch (role) {
    case 'root-ca':
      return tr('根 CA', 'Root CA')
    case 'sub-ca':
      return tr('子 CA', 'Sub CA')
    case 'self-signed':
      return tr('自签终端', 'Self-signed')
    default:
      return tr('用户/终端', 'End-Entity')
  }
}

function roleBadgeClass(role: P7bCertRole): string {
  switch (role) {
    case 'root-ca':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
    case 'sub-ca':
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30'
    case 'self-signed':
      return 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30'
    default:
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
  }
}

function issuerDisplayIndex(issuerId: string): number {
  const idx = certificates.value.findIndex((c) => c.id === issuerId)
  return idx >= 0 ? idx + 1 : 0
}

function shortSerial(hex: string): string {
  return hex.length > 20 ? `${hex.slice(0, 10)}…${hex.slice(-8)}` : hex
}
</script>
