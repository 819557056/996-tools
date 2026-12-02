<template>
  <div class="w-full lg:h-[calc(100vh-5.75rem)] grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
    <!-- 左侧：证书输入与检测参数配置 -->
    <BaseCard class="lg:col-span-4 p-4 flex flex-col gap-3.5 overflow-y-auto min-h-0 scrollbar-thin">
      <div class="space-y-1.5 flex-none">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h1 class="text-lg font-bold flex items-center gap-2">
            <ShieldCheck class="h-5 w-5 text-primary shrink-0" />
            证书国密检测
          </h1>
          <BaseButton
            variant="outline"
            size="sm"
            type="button"
            :disabled="!input && !report && !issuerInput"
            @click="clearAll"
          >
            <X class="mr-1 h-3.5 w-3.5" />
            清空
          </BaseButton>
        </div>
        <p class="text-xs text-muted-foreground leading-relaxed">
          依据 GM/T 0015-2023《数字证书格式》附录 A~C，检测根 CA、下级 CA、用户、服务器及终端签名/加密证书合规性。
        </p>
      </div>

      <!-- 标准示例一键加载 -->
      <div class="space-y-1.5 flex-none">
        <div class="flex items-center justify-between text-xs">
          <span class="font-medium text-muted-foreground flex items-center gap-1">
            <Sparkles class="h-3.5 w-3.5 text-primary" />
            加载标准示例样本
          </span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="preset in samplePresets"
            :key="preset.key"
            type="button"
            class="text-xs px-2 py-1 rounded-md border transition-colors flex items-center gap-1"
            :class="
              preset.key === 'non-compliant'
                ? 'border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10'
                : 'border-border bg-muted/30 hover:bg-muted/70 text-foreground'
            "
            @click="loadSample(preset.key)"
          >
            <span>{{ preset.label }}</span>
            <span class="text-[10px] opacity-70 font-mono">{{ preset.badge }}</span>
          </button>
        </div>
      </div>

      <!-- 规范版本 & 证书类型配置 -->
      <div class="p-3 rounded-lg bg-muted/35 border border-border/70 space-y-2.5 flex-none">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium text-muted-foreground shrink-0">标准版本</span>
          <div class="inline-flex rounded-md border bg-background p-0.5 text-xs">
            <button
              type="button"
              class="px-2.5 py-1 rounded transition-colors"
              :class="
                standardVersion === '2023'
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="standardVersion = '2023'"
            >
              GM/T 0015-2023
            </button>
            <button
              type="button"
              class="px-2.5 py-1 rounded transition-colors"
              :class="
                standardVersion === '2012'
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="standardVersion = '2012'"
            >
              GM/T 0015-2012
            </button>
          </div>
        </div>

        <div class="space-y-1">
          <label for="gm-profile-select" class="text-xs font-medium text-muted-foreground block">
            检测证书类型
          </label>
          <select
            id="gm-profile-select"
            v-model="selectedProfile"
            class="w-full bg-background border border-border rounded-md px-2.5 py-1.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option v-for="opt in profileOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }} — {{ opt.tableRef }}
            </option>
          </select>
          <p class="text-[11px] text-muted-foreground leading-snug">
            {{ activeProfileDesc }}
          </p>
        </div>
      </div>

      <!-- 输入方式切换 -->
      <div class="flex items-center justify-between py-1.5 px-2.5 rounded-md bg-muted/40 border border-border/60 text-xs flex-none">
        <div class="flex items-center gap-4">
          <label class="flex items-center cursor-pointer">
            <input v-model="inputMode" type="radio" value="text" class="mr-1.5 accent-primary" />
            <span>文本粘贴</span>
          </label>
          <label class="flex items-center cursor-pointer">
            <input v-model="inputMode" type="radio" value="file" class="mr-1.5 accent-primary" />
            <span>文件上传</span>
          </label>
        </div>
        <span class="text-[11px] text-muted-foreground">PEM / Base64 / HEX / DER</span>
      </div>

      <!-- 待检证书输入区 -->
      <div v-if="inputMode === 'text'" class="flex-1 flex flex-col gap-2.5 min-h-[160px]">
        <div
          class="relative flex-1 flex flex-col min-h-[140px] border-2 border-dashed rounded-lg transition-colors"
          :class="isDragging ? 'border-primary bg-primary/5' : 'border-border'"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <BaseTextarea
            v-model="input"
            placeholder="在此粘贴待检测的 PEM / Base64 / HEX 证书内容，或直接拖放证书文件..."
            :rows="6"
            class="flex-1 min-h-[140px] border-0 font-mono text-xs resize-y"
          />
        </div>
      </div>

      <div v-else class="flex-1 flex flex-col min-h-[160px]">
        <div
          class="flex-1 min-h-[140px] flex flex-col items-center justify-center border-2 border-dashed rounded-lg p-5 text-center transition-colors cursor-pointer hover:border-primary/50"
          :class="isDragging ? 'border-primary bg-primary/5' : 'border-border'"
          @dragover.prevent="isDragging = true"
          @dragleave.prevent="handleDragLeave"
          @drop.prevent="handleDrop"
          @click="fileInputRef?.click()"
        >
          <Upload class="mx-auto h-8 w-8 text-muted-foreground mb-2" />
          <div class="text-sm font-medium">点击或拖放待检证书文件</div>
          <div class="text-xs text-muted-foreground mt-1">支持 .cer / .crt / .pem / .der（最大 5 MB）</div>
          <div
            v-if="fileName"
            class="text-xs text-primary mt-2.5 font-mono bg-primary/10 inline-block px-2.5 py-1 rounded break-all"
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

      <!-- 可选：上级签发者 CA 证书与 SM2 userId -->
      <div class="rounded-lg border border-border/70 bg-muted/20 overflow-hidden flex-none">
        <button
          type="button"
          class="w-full px-3 py-2 text-xs font-medium flex items-center justify-between hover:bg-muted/40 transition-colors"
          @click="showIssuerPanel = !showIssuerPanel"
        >
          <span class="flex items-center gap-1.5">
            <span>可选：签发者 CA 证书与验签参数</span>
            <span
              v-if="issuerInput.trim()"
              class="px-1.5 py-0.5 text-[10px] rounded bg-primary/15 text-primary font-semibold"
            >
              已配置
            </span>
          </span>
          <ChevronDown
            class="h-3.5 w-3.5 text-muted-foreground transition-transform"
            :class="showIssuerPanel ? 'rotate-180' : ''"
          />
        </button>

        <div v-if="showIssuerPanel" class="p-3 pt-2 border-t border-border/60 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] text-muted-foreground">上级 CA 证书 (核验 AKI 与签名)</span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="text-[11px] text-primary hover:underline"
                @click="issuerFileInputRef?.click()"
              >
                上传文件
              </button>
              <button
                v-if="issuerInput"
                type="button"
                class="text-[11px] text-muted-foreground hover:text-foreground"
                @click="issuerInput = ''"
              >
                清除
              </button>
            </div>
            <input
              ref="issuerFileInputRef"
              type="file"
              accept=".crt,.cer,.pem,.der"
              class="hidden"
              @change="onIssuerFileChange"
            />
          </div>
          <BaseTextarea
            v-model="issuerInput"
            placeholder="粘贴直接签发该证书的上级 CA 证书 (PEM / Base64 / HEX)..."
            :rows="3"
            class="font-mono text-xs"
          />
          <div class="space-y-1">
            <label for="sm2-userid-input" class="text-[11px] text-muted-foreground block">
              SM2 签名者标识 userId (默认 1234567812345678)
            </label>
            <input
              id="sm2-userid-input"
              v-model="sm2UserId"
              type="text"
              class="w-full px-2.5 py-1 text-xs font-mono bg-background border border-border rounded focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
      </div>

      <BaseButton
        class="w-full flex-none"
        type="button"
        :disabled="isChecking || (inputMode === 'text' ? !input.trim() : !fileName && !report)"
        @click="runCheck(false)"
      >
        <ShieldCheck class="mr-2 h-4 w-4" />
        {{ isChecking ? '正在执行国密合规检测...' : '开始国密检测' }}
      </BaseButton>

      <!-- 错误提示 -->
      <div
        v-if="errorMessage"
        role="alert"
        class="flex-none p-3 bg-destructive/10 border border-destructive/20 rounded text-xs flex items-center gap-2 text-destructive break-all"
      >
        <AlertCircle class="h-4 w-4 shrink-0" />
        <span>{{ errorMessage }}</span>
      </div>
    </BaseCard>

    <!-- 右侧：国密检测报告展示区 -->
    <BaseCard class="lg:col-span-8 p-4 flex flex-col gap-3 overflow-y-auto min-h-0 scrollbar-thin">
      <!-- 空状态 -->
      <div
        v-if="!report"
        class="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground border border-dashed rounded-lg p-8 min-h-[360px]"
      >
        <ShieldCheck class="h-11 w-11 mb-3 opacity-45 text-primary" />
        <p class="text-sm font-semibold text-foreground/85">等待执行 GM/T 0015 国密合规检测</p>
        <p class="text-xs mt-1.5 max-w-lg leading-relaxed">
          支持自动识别或指定检测
          <strong class="text-foreground/80">CA 根证书（表 C.1）</strong>、
          <strong class="text-foreground/80">下级 CA 证书（表 C.2）</strong>、
          <strong class="text-foreground/80">用户证书（表 B.1）</strong>、
          <strong class="text-foreground/80">服务器证书（表 B.2）</strong>、
          <strong class="text-foreground/80">终端签名/加密证书（表 C.3/C.4）</strong>，
          逐项校验版本、序列号、时间编码、SM2 曲线点、表 A.3 扩展关键度、SM3 密钥标识符及数字签名。
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2">
          <BaseButton variant="outline" size="sm" type="button" @click="loadSample('server')">
            <Sparkles class="mr-1.5 h-3.5 w-3.5" />
            体验服务器证书检测
          </BaseButton>
          <BaseButton variant="outline" size="sm" type="button" @click="loadSample('non-compliant')">
            <AlertTriangle class="mr-1.5 h-3.5 w-3.5" />
            查看违规缺陷检测演示
          </BaseButton>
        </div>
      </div>

      <template v-else>
        <!-- 顶部总览横幅 -->
        <div class="p-3.5 rounded-lg border bg-muted/20 flex flex-wrap items-center justify-between gap-3 flex-none">
          <div class="flex items-start gap-3 min-w-0">
            <div
              class="p-2.5 rounded-full shrink-0 mt-0.5"
              :class="
                report.overallStatus === 'compliant'
                  ? 'bg-green-100 dark:bg-green-900/30'
                  : report.overallStatus === 'warning'
                    ? 'bg-amber-100 dark:bg-amber-900/30'
                    : 'bg-red-100 dark:bg-red-900/30'
              "
            >
              <CheckCircle
                v-if="report.overallStatus === 'compliant'"
                class="h-6 w-6 text-green-600 dark:text-green-400"
              />
              <AlertTriangle
                v-else-if="report.overallStatus === 'warning'"
                class="h-6 w-6 text-amber-600 dark:text-amber-400"
              />
              <XCircle v-else class="h-6 w-6 text-red-600 dark:text-red-400" />
            </div>

            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-base font-bold truncate max-w-md">
                  {{
                    report.certificateInfo.subject.CN ||
                    report.certificateInfo.subject.O ||
                    '未命名主体证书'
                  }}
                </h2>
                <span
                  class="text-xs px-2 py-0.5 rounded-full font-semibold"
                  :class="
                    report.overallStatus === 'compliant'
                      ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                      : report.overallStatus === 'warning'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                        : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                  "
                >
                  {{
                    report.overallStatus === 'compliant'
                      ? '符合国密规范'
                      : report.overallStatus === 'warning'
                        ? '基本符合（含建议项）'
                        : `不符合规范（${report.counts.fail} 项违规）`
                  }}
                </span>
                <span
                  class="text-xs px-2 py-0.5 rounded font-medium"
                  :class="
                    report.isGmAlgorithm
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                  "
                >
                  {{ report.isGmAlgorithm ? 'SM2 + SM3withSM2' : '非纯国密算法' }}
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span class="font-medium text-foreground/85">
                  检测依据：GM/T 0015-{{ report.standardVersion }} · {{ report.profileLabel }}（{{ report.tableRef }}）
                </span>
                <span class="font-mono">SN: {{ report.certificateInfo.serialNumber }}</span>
              </div>
              <p
                v-if="report.requestedProfile === 'auto' || report.requestedProfile === 'terminal'"
                class="text-[11px] text-muted-foreground"
              >
                自动识别说明：{{ report.detectedReason }}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            <BaseButton variant="outline" size="sm" type="button" @click="copyMarkdownReport">
              <Clipboard class="mr-1.5 h-3.5 w-3.5" />
              复制报告
            </BaseButton>
            <BaseButton variant="outline" size="sm" type="button" @click="openInCertificateViewer">
              <ExternalLink class="mr-1.5 h-3.5 w-3.5" />
              在查看器中打开
            </BaseButton>
          </div>
        </div>

        <!-- 6 类规范适配速览条（点击可快速切换目标证书类型） -->
        <div class="flex flex-wrap items-center gap-1.5 px-3 py-2 rounded-lg bg-muted/25 border text-xs flex-none">
          <span class="text-muted-foreground font-medium mr-1">各类型适配度:</span>
          <button
            v-for="m in report.profileMatrix"
            :key="m.profile"
            type="button"
            class="px-2 py-1 rounded border transition-all flex items-center gap-1.5"
            :class="
              report.resolvedProfile === m.profile
                ? 'border-primary bg-primary/10 text-primary font-semibold'
                : 'border-border/70 bg-background hover:bg-muted/60 text-muted-foreground'
            "
            :title="`点击切换按「${m.label}」标准检查`"
            @click="selectProfileFromMatrix(m.profile)"
          >
            <span>{{ m.shortLabel }}</span>
            <span
              class="text-[10px] px-1 py-0.2 rounded font-mono"
              :class="
                m.failCount === 0
                  ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                  : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
              "
            >
              {{ m.failCount === 0 ? '0 违规' : `${m.failCount} 不符` }}
            </span>
          </button>
        </div>

        <!-- 主体列表 + 底部规范对照详情面板 -->
        <div class="bg-background rounded-lg border overflow-hidden flex flex-col flex-1 min-h-[500px] lg:min-h-0">
          <!-- 状态筛选栏与搜索框 -->
          <div class="px-3.5 py-2.5 border-b bg-muted/20 flex flex-wrap items-center gap-2 shrink-0">
            <div class="flex flex-wrap items-center gap-1 text-xs">
              <button
                type="button"
                class="px-2.5 py-1 rounded-md border transition-colors"
                :class="
                  statusFilter === 'all'
                    ? 'bg-primary text-primary-foreground border-primary font-medium'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                "
                @click="statusFilter = 'all'"
              >
                全部 ({{ report.items.length }})
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-md border transition-colors"
                :class="
                  statusFilter === 'fail'
                    ? 'bg-red-600 text-white border-red-600 font-medium'
                    : 'bg-background border-border text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
                "
                @click="statusFilter = 'fail'"
              >
                不符合 ({{ report.counts.fail }})
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-md border transition-colors"
                :class="
                  statusFilter === 'warn'
                    ? 'bg-amber-600 text-white border-amber-600 font-medium'
                    : 'bg-background border-border text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                "
                @click="statusFilter = 'warn'"
              >
                告警/建议 ({{ report.counts.warn }})
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-md border transition-colors"
                :class="
                  statusFilter === 'pass'
                    ? 'bg-green-600 text-white border-green-600 font-medium'
                    : 'bg-background border-border text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950/30'
                "
                @click="statusFilter = 'pass'"
              >
                符合 ({{ report.counts.pass }})
              </button>
              <button
                type="button"
                class="px-2.5 py-1 rounded-md border transition-colors"
                :class="
                  statusFilter === 'optional'
                    ? 'bg-primary text-primary-foreground border-primary font-medium'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                "
                @click="statusFilter = 'optional'"
              >
                可选未含 ({{ report.counts.optional }})
              </button>
            </div>

            <div class="relative flex-1 min-w-[180px] max-w-xs ml-auto">
              <Search class="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                v-model="searchQuery"
                type="text"
                placeholder="搜索检查项、条款、OID..."
                class="w-full pl-8 pr-3 py-1 text-xs bg-background border border-border rounded-md focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          <!-- 分组检测项表格 -->
          <div class="flex-1 min-h-[180px] overflow-y-auto scrollbar-thin">
            <template v-if="groupedItems.length">
              <div v-for="group in groupedItems" :key="group.category" class="border-b last:border-b-0">
                <div class="px-4 py-1.5 bg-muted/45 text-xs font-semibold text-muted-foreground sticky top-0 z-10 backdrop-blur-sm border-b">
                  {{ group.label }}
                </div>
                <div class="divide-y divide-border">
                  <div
                    v-for="item in group.items"
                    :key="item.id"
                    class="px-4 py-2.5 cursor-pointer transition-colors hover:bg-muted/40 grid grid-cols-1 sm:grid-cols-12 gap-2 items-start"
                    :class="
                      selectedItem?.id === item.id
                        ? 'bg-primary/8 hover:bg-primary/12 border-l-2 border-l-primary'
                        : ''
                    "
                    @click="selectedItemId = item.id"
                  >
                    <div class="sm:col-span-5 flex items-start gap-2 min-w-0">
                      <span
                        class="text-[11px] px-1.5 py-0.5 rounded font-semibold shrink-0 mt-0.5"
                        :class="statusBadgeClass(item.status)"
                      >
                        {{ statusLabel(item.status) }}
                      </span>
                      <div class="min-w-0">
                        <div class="text-xs sm:text-sm font-medium break-words">
                          {{ item.title }}
                        </div>
                        <div class="text-[11px] text-muted-foreground font-mono truncate" :title="item.field">
                          {{ item.field }}
                        </div>
                      </div>
                    </div>

                    <div class="sm:col-span-2 text-[11px] text-muted-foreground">
                      <span class="inline-block px-1.5 py-0.5 rounded bg-muted font-medium break-words">
                        {{ item.clause }}
                      </span>
                    </div>

                    <div class="sm:col-span-5 text-xs min-w-0 space-y-0.5">
                      <div
                        class="font-mono text-[11px] truncate text-foreground/85"
                        :title="item.actual"
                      >
                        {{ item.actual }}
                      </div>
                      <div
                        class="text-[11px] leading-snug line-clamp-2"
                        :class="
                          item.status === 'fail'
                            ? 'text-red-600 dark:text-red-400 font-medium'
                            : item.status === 'warn'
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-muted-foreground'
                        "
                      >
                        {{ item.message }}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <div v-else class="p-10 text-center text-sm text-muted-foreground">
              当前筛选条件下没有匹配的检测项
            </div>
          </div>

          <!-- 下半区：选中检测项的标准要求与实测值详细对照 -->
          <div
            v-if="selectedItem"
            class="h-[205px] shrink-0 bg-muted/10 border-t-2 border-border flex flex-col"
          >
            <div class="px-4 py-2 border-b bg-muted/25 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div class="flex items-center gap-2 min-w-0">
                <span
                  class="text-[11px] px-1.5 py-0.5 rounded font-semibold shrink-0"
                  :class="statusBadgeClass(selectedItem.status)"
                >
                  {{ statusLabel(selectedItem.status) }}
                </span>
                <span class="text-sm font-semibold truncate">{{ selectedItem.title }}</span>
                <span class="text-xs px-2 py-0.5 rounded bg-background border text-muted-foreground shrink-0">
                  {{ selectedItem.clause }}
                </span>
              </div>
              <span class="text-[11px] font-mono text-muted-foreground truncate max-w-xs">
                {{ selectedItem.field }}
              </span>
            </div>

            <div class="flex-1 min-h-0 overflow-y-auto p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div class="rounded-md border bg-background p-2.5 space-y-1">
                <div class="text-[11px] font-semibold text-muted-foreground">
                  标准规范要求 (GM/T 0015-{{ report.standardVersion }})
                </div>
                <div class="text-foreground leading-relaxed break-words select-text">
                  {{ selectedItem.expected }}
                </div>
              </div>

              <div class="rounded-md border bg-background p-2.5 space-y-1">
                <div class="text-[11px] font-semibold text-muted-foreground">
                  证书实测值与判定说明
                </div>
                <div class="font-mono text-[11px] text-foreground break-all select-text">
                  实测：{{ selectedItem.actual }}
                </div>
                <div
                  class="leading-relaxed pt-1 border-t border-border/60 break-words select-text"
                  :class="
                    selectedItem.status === 'fail'
                      ? 'text-red-600 dark:text-red-400 font-medium'
                      : selectedItem.status === 'warn'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-muted-foreground'
                  "
                >
                  结论：{{ selectedItem.message }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </BaseCard>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ShieldCheck,
  Upload,
  X,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Clipboard,
  ExternalLink,
  Search,
  Sparkles,
  ChevronDown,
} from 'lucide-vue-next'
import BaseCard from '@/components/ui/BaseCard.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseTextarea from '@/components/ui/BaseTextarea.vue'
import type { GmCheckStatus } from '@/utils/certificateGmCheck'
import { useCertificateGmCheck } from './useCertificateGmCheck'

const {
  input,
  inputMode,
  fileName,
  standardVersion,
  selectedProfile,
  showIssuerPanel,
  issuerInput,
  sm2UserId,
  report,
  errorMessage,
  isChecking,
  statusFilter,
  searchQuery,
  selectedItemId,
  selectedItem,
  groupedItems,
  profileOptions,
  samplePresets,
  runCheck,
  handleFileUpload,
  handleIssuerFileUpload,
  loadSample,
  clearAll,
  selectProfileFromMatrix,
  openInCertificateViewer,
  copyMarkdownReport,
} = useCertificateGmCheck()

const fileInputRef = ref<HTMLInputElement>()
const issuerFileInputRef = ref<HTMLInputElement>()
const isDragging = ref(false)

const activeProfileDesc = computed(() => {
  return profileOptions.find((o) => o.value === selectedProfile.value)?.description || ''
})

function statusLabel(status: GmCheckStatus): string {
  switch (status) {
    case 'pass':
      return '符合'
    case 'warn':
      return '告警'
    case 'fail':
      return '不符'
    case 'optional':
      return '可选'
    case 'info':
      return '提示'
  }
}

function statusBadgeClass(status: GmCheckStatus): string {
  switch (status) {
    case 'pass':
      return 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
    case 'warn':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
    case 'fail':
      return 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
    case 'optional':
      return 'bg-muted text-muted-foreground'
    case 'info':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
  }
}

function onFileChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (file) void handleFileUpload(file)
}

function onIssuerFileChange(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (file) void handleIssuerFileUpload(file)
}

function handleDragLeave(e: DragEvent) {
  const zone = e.currentTarget as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (!zone || !related || !zone.contains(related)) {
    isDragging.value = false
  }
}

async function handleDrop(e: DragEvent) {
  isDragging.value = false
  const file = e.dataTransfer?.files[0]
  if (file) {
    await handleFileUpload(file)
  }
}
</script>
