<script setup lang="ts">
import AdminTableScroll from "@/components/admin/AdminTableScroll.vue";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import { getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import QuantAiTradePlan from "@/components/quant/QuantAiTradePlan.vue";
import QuantFundamentals from "@/components/quant/QuantFundamentals.vue";
import QuantTailRanking from "@/components/quant/QuantTailRanking.vue";
import type { QuantAiCard, QuantFundamentalsCollection, QuantJob, QuantRecord, QuantStrategy } from "@/types/quant";
import {
  formatQuantFactorContribution, formatQuantFactorDiagnostics, formatQuantFactorPercentile, formatQuantFactorValue,
  formatQuantSecurityName, formatQuantTime, quantCandidateStatus, quantExemptionReason, quantFactorLabel,
  quantAiCardKey, quantFactorMissing, quantResearchDate, QUANT_STATUSES, QUANT_STRATEGIES, QUANT_WARMUP_LABEL,
} from "@/utils/quant";

const props = defineProps<{
  canRun: boolean;
  revision: number;
  jobId?: string;
  aiCards?: Record<string, QuantAiCard>;
  fundamentalsCollections?: Record<string, QuantFundamentalsCollection>;
}>();
const emit = defineEmits<{
  analyze: [jobId: string, symbol: string, strategy: QuantStrategy];
  records: [];
  collectFundamentals: [symbol: string];
  collectionRecord: [job: QuantJob];
  selection: [job: QuantJob, explicit: boolean];
  customResearch: [];
}>();
const latest = ref<QuantJob>();
const history = ref<QuantJob[]>([]);
const selectedId = ref("");
const strategy = ref<QuantStrategy>("short");
const keywordInput = ref("");
const keyword = ref("");
const busy = ref(false);
const detailBusy = ref(false);
const listError = ref("");
const detailError = ref("");
const detail = ref<QuantJob>();
const tailLinked = ref(false);
const tailDate = ref("");
const useTailBatch = ref(Boolean(props.jobId));
const tailLookupReady = computed(() => !useTailBatch.value || Boolean(detail.value || detailError.value));
const tailSourceJobId = computed(() => useTailBatch.value && detail.value?.status === "SUCCEEDED" ? detail.value.jobId : undefined);
const tailResearchDate = computed(() => tailDate.value || (useTailBatch.value && !tailSourceJobId.value ? quantResearchDate(detail.value) : undefined));
const preferredView = ref<"tail" | "baseline">();
const tailVisible = computed(() => (preferredView.value ?? (tailLinked.value ? "tail" : "baseline")) === "tail");
const rows = ref<QuantRecord[]>([]);
const page = ref(1);
const total = ref(0);
const rowsBusy = ref(false);
const rowsError = ref("");
const PAGE_SIZE = 20;
let rowsVersion = 0;
const factorRows = ref<QuantRecord[]>([]);
const factorsBusy = ref(false);
const factorsError = ref(false);
let factorsVersion = 0;
const selectedKey = ref("");
const activePanel = ref<"factors" | "fundamentals" | "ai">("factors");
const narrow = ref(false);
const drawer = ref(false);
const drawerReady = ref(false);
const detailsEl = ref<HTMLElement>();
let listVersion = 0;
let detailVersion = 0;
let userSelected = false;
let timer: ReturnType<typeof setInterval> | undefined;
let media: MediaQueryList | undefined;
let rowTrigger: HTMLElement | undefined;

const qualities: Record<string, string> = { AVAILABLE: "可用", COMPLETE: "完整", LIMITED: "受限", UNAVAILABLE: "不可用" };

function dateOf(job: QuantJob): string {
  return quantResearchDate(job) ?? "";
}

function batchLabel(job: QuantJob): string {
  const status = job.quality === "UNAVAILABLE" ? "数据不可用" : QUANT_STATUSES[job.status];
  return [dateOf(job) || "等待研究日期", job.result?.recomputedAfterBackfill === true ? "补采后重算" : "", status]
    .filter(Boolean).join(" · ");
}

function isEvaluated(job: QuantJob): boolean {
  return job.status === "SUCCEEDED" && count(job.result?.universeCount) !== undefined;
}

function keyOf(row: QuantRecord): string {
  return [row.assetType, row.group, row.symbol].join(":");
}

function objects(value: unknown): QuantRecord[] {
  return Array.isArray(value) ? value.filter((item): item is QuantRecord => item !== null && typeof item === "object" && !Array.isArray(item)) : [];
}

function record(value: unknown): QuantRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as QuantRecord : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function valueOf(value: unknown, percent = false): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("zh-CN", percent ? { style: "percent", maximumFractionDigits: 2 } : { maximumFractionDigits: 6 }).format(value)
    : "—";
}

function referenceText(reference: QuantRecord): string {
  return Object.values(reference).filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
}

function inFlight(job?: QuantJob): boolean { return job?.status === "QUEUED" || job?.status === "RUNNING"; }

const result = computed(() => detail.value?.result);
const strategyCounts = computed(() => record(result.value?.strategyCounts));
const selectedCounts = computed(() => record(strategyCounts.value?.[strategy.value]));
const assessedCount = computed(() => count(selectedCounts.value?.candidateCount));
const eligibleCount = computed(() => count(selectedCounts.value?.eligibleCount));
const riskCount = computed(() => count(result.value?.riskCount));
const warmupCount = computed(() => count(result.value?.warmupCount));
const coverageInsufficient = computed(() => detail.value?.quality === "UNAVAILABLE"
  || (count(result.value?.insufficientDataCount) ?? 0) > 0
  || (riskCount.value === undefined && warmupCount.value === undefined
    && count(result.value?.universeCount) !== undefined && result.value?.verifiedCount === 0));
const selected = computed(() => rows.value.find((row) => keyOf(row) === selectedKey.value));
const factors = computed(() => {
  const row = selected.value;
  if (!row) return [];
  const scored = objects(row.components);
  const scoredNames = new Set(scored.map((item) => item.factor));
  return [...scored, ...factorRows.value.filter((item) => keyOf(item) === keyOf(row) && !scoredNames.has(item.factor))];
});
const aiCard = computed(() => {
  const symbol = selected.value?.symbol;
  return detail.value && typeof symbol === "string" ? props.aiCards?.[quantAiCardKey(detail.value.jobId, symbol, strategy.value)] : undefined;
});
const aiJob = computed(() => aiCard.value?.job);
const canAnalyzeRow = computed(() => props.canRun && detail.value?.quality !== "UNAVAILABLE"
  && factors.value.some((factor) => typeof factor.value === "number" && Number.isFinite(factor.value)));
const reasons = computed(() => strings(detail.value?.result?.reasons));
const latestNotice = computed(() => {
  const job = latest.value;
  if (!job || job.jobId === detail.value?.jobId || (isEvaluated(job) && job.quality !== "UNAVAILABLE")) return "";
  const date = dateOf(job);
  const status = job.quality === "UNAVAILABLE" ? "数据不可用" : QUANT_STATUSES[job.status];
  const shownDate = quantResearchDate(detail.value);
  return `最新盘后任务${date ? "（" + date + "）" : ""}${status}${shownDate ? "，当前显示 " + shownDate : ""}`;
});

async function loadDetail(id: string): Promise<void> {
  const version = ++detailVersion;
  const current = () => version === detailVersion;
  detailBusy.value = true;
  detailError.value = "";
  detail.value = undefined;
  ++rowsVersion;
  rowsBusy.value = false;
  rowsError.value = "";
  rows.value = [];
  total.value = 0;
  page.value = 1;
  resetSelection();
  try {
    const job = await getQuantJob(id);
    if (!current()) return;
    detail.value = job;
    emit("selection", job, userSelected);
    const index = history.value.findIndex((item) => item.jobId === id);
    if (index >= 0) history.value.splice(index, 1, job);
    else history.value.push(job);
    if (job.status === "SUCCEEDED") {
      const firstStrategy = (Object.keys(QUANT_STRATEGIES) as QuantStrategy[]).find((key) => strategyCounts.value?.[key]);
      if (firstStrategy && !selectedCounts.value) strategy.value = firstStrategy;
      await loadCandidates();
    }
  } catch (cause) {
    if (current()) detailError.value = cause instanceof Error ? cause.message : "候选结果读取失败";
  } finally {
    if (current()) detailBusy.value = false;
  }
}

async function loadCandidates(): Promise<void> {
  const job = detail.value;
  const version = ++rowsVersion;
  rowsError.value = "";
  rows.value = [];
  resetSelection();
  if (job?.status !== "SUCCEEDED" || job.quality === "UNAVAILABLE" || assessedCount.value === 0) {
    rowsBusy.value = false;
    return;
  }
  rowsBusy.value = true;
  try {
    const result = await getQuantRows(job.jobId, {
      section: "candidates", pageNum: page.value, pageSize: PAGE_SIZE, strategy: strategy.value,
      ...(keyword.value ? { keyword: keyword.value } : {}),
    });
    if (version !== rowsVersion) return;
    rows.value = result.list;
    total.value = result.total;
    selectDefault();
  } catch (cause) {
    if (version === rowsVersion) rowsError.value = cause instanceof Error ? cause.message : "候选结果读取失败";
  } finally {
    if (version === rowsVersion) rowsBusy.value = false;
  }
}

async function loadHistory(background = false): Promise<void> {
  const version = ++listVersion;
  if (!background) busy.value = true;
  listError.value = "";
  try {
    const first = await getQuantJobs({ kind: "RESEARCH", pageNum: 1, pageSize: 10 });
    if (version !== listVersion) return;
    const entries = first.list.filter((job) => job.kind === "RESEARCH");
    latest.value = entries[0];
    const isStockResult = (job: QuantJob) => isEvaluated(job) && job.quality !== "UNAVAILABLE" && job.result?.assetType === "STOCK";
    for (let pageNum = 2; !entries.some(isStockResult) && (pageNum - 1) * 10 < first.total; pageNum += 1) {
      const page = await getQuantJobs({ kind: "RESEARCH", pageNum, pageSize: 10 });
      if (version !== listVersion) return;
      if (!page.list.length) break;
      entries.push(...page.list.filter((job) => job.kind === "RESEARCH"));
    }
    const loaded = entries.filter(isEvaluated);
    const selectedBatch = detail.value ?? entries.find((job) => job.jobId === selectedId.value);
    history.value = selectedBatch && userSelected && !loaded.some((job) => job.jobId === selectedBatch.jobId)
      ? [...loaded, selectedBatch] : loaded;
    const best = history.value.find(isStockResult) ?? history.value[0];
    if (!userSelected && best && selectedId.value !== best.jobId) {
      selectedId.value = best.jobId;
      await loadDetail(best.jobId);
    }
  } catch (cause) {
    if (version === listVersion) listError.value = cause instanceof Error ? cause.message : "盘后批次读取失败";
  } finally {
    if (version === listVersion) busy.value = false;
  }
}

function selectBatch(): void {
  userSelected = true;
  tailDate.value = "";
  useTailBatch.value = true;
  tailLinked.value = false;
  if (selectedId.value) void loadDetail(selectedId.value);
}

function selectTailDate(): void {
  useTailBatch.value = false;
  preferredView.value = "tail";
}

function resetSelection(): void {
  ++factorsVersion;
  selectedKey.value = "";
  factorRows.value = [];
  factorsBusy.value = false;
  factorsError.value = false;
  activePanel.value = "factors";
  drawer.value = false;
}

function selectDefault(): void {
  const first = rows.value[0];
  selectedKey.value = first ? keyOf(first) : "";
  if (first) void loadFactors();
}

async function loadFactors(): Promise<void> {
  const job = detail.value;
  const row = selected.value;
  if (factorRows.value.length || factorsBusy.value || !job || typeof row?.symbol !== "string") return;
  const requestVersion = ++factorsVersion;
  factorsBusy.value = true;
  factorsError.value = false;
  try {
    const result = await getQuantRows(job.jobId, { section: "factors", pageNum: 1, pageSize: 100, symbol: row.symbol });
    if (requestVersion === factorsVersion) factorRows.value = result.list;
  } catch {
    if (requestVersion === factorsVersion) factorsError.value = true;
  } finally {
    if (requestVersion === factorsVersion) factorsBusy.value = false;
  }
}

function selectRow(row: QuantRecord, event: MouseEvent): void {
  const keepFundamentals = activePanel.value === "fundamentals";
  if (selectedKey.value !== keyOf(row)) resetSelection();
  selectedKey.value = keyOf(row);
  activePanel.value = keepFundamentals ? "fundamentals" : "factors";
  void loadFactors();
  if (narrow.value) {
    rowTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    drawer.value = true;
  }
}

function restoreFocus(): void {
  if (rowTrigger?.isConnected) rowTrigger.focus({ preventScroll: true });
}

function reloadFirstPage(): void {
  page.value = 1;
  total.value = 0;
  void loadCandidates();
}

function searchCandidates(): void {
  keyword.value = keywordInput.value.trim();
  reloadFirstPage();
}

function clearCandidateSearch(): void {
  keywordInput.value = "";
  searchCandidates();
}

function changePage(value: number): void {
  if (page.value === value) return;
  page.value = value;
  void loadCandidates();
}

function updateNarrow(): void {
  narrow.value = media?.matches ?? false;
  if (!narrow.value) drawer.value = false;
}

watch(() => props.revision, () => void loadHistory());
watch(() => props.jobId, (id) => {
  if (!id || id === selectedId.value) return;
  selectedId.value = id;
  selectBatch();
});

onMounted(() => {
  if (window.matchMedia) {
    media = window.matchMedia("(max-width: 900px)");
    updateNarrow();
    media.addEventListener?.("change", updateNarrow);
  }
  if (props.jobId) {
    userSelected = true;
    selectedId.value = props.jobId;
    void loadDetail(props.jobId);
  }
  void loadHistory();
  timer = setInterval(() => {
    if (document.hidden) return;
    if (inFlight(latest.value) || !latest.value) void loadHistory(true);
    const current = detail.value;
    if (current && inFlight(current) && !detailBusy.value) void loadDetail(current.jobId);
  }, 5000);
});
onUnmounted(() => {
  listVersion += 1;
  detailVersion += 1;
  rowsVersion += 1;
  factorsVersion += 1;
  clearInterval(timer);
  media?.removeEventListener?.("change", updateNarrow);
});
</script>

<template>
  <section class="overnight" aria-label="隔夜候选">
    <div class="page-panel overnight-filters">
      <div class="overnight-filter overnight-batch-filter">
        <label for="quant-batch-filter">原策略批次</label>
        <el-select size="large" id="quant-batch-filter" v-model="selectedId" aria-label="原策略批次" placeholder="选择盘后批次" :disabled="!history.length" @change="selectBatch">
          <el-option
            v-for="item in history" :key="item.jobId" :value="item.jobId"
            :label="batchLabel(item)"
          />
        </el-select>
      </div>
      <div class="overnight-filter overnight-date-filter">
        <label for="quant-tail-date">联合研究交易日</label>
        <el-date-picker
          id="quant-tail-date" v-model="tailDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD"
          value-on-clear="" :placeholder="tailSourceJobId ? quantResearchDate(detail) || '所选批次交易日' : '最近交易日'" aria-label="联合研究交易日" @change="selectTailDate"
        />
      </div>
      <div class="overnight-views" role="group" aria-label="候选视图">
        <el-button size="large" :type="tailVisible ? 'primary' : 'default'" :plain="tailVisible" :aria-pressed="tailVisible" @click="preferredView = 'tail'">尾盘联合排名</el-button>
        <el-button size="large" :type="!tailVisible ? 'primary' : 'default'" :plain="!tailVisible" :aria-pressed="!tailVisible" @click="preferredView = 'baseline'">原策略排名</el-button>
      </div>
      <div v-if="!tailVisible" class="overnight-filter overnight-strategy-filter">
        <label for="quant-strategy-filter">策略周期</label>
        <el-select size="large" id="quant-strategy-filter" v-model="strategy" aria-label="策略周期" @change="reloadFirstPage">
          <el-option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key" :label="label" />
        </el-select>
      </div>
      <form v-if="!tailVisible" class="overnight-filter overnight-search-filter" role="search" aria-label="隔夜候选证券搜索" @submit.prevent="searchCandidates">
        <label for="quant-candidate-keyword">证券代码或简称</label>
        <div class="overnight-search-controls">
          <el-input id="quant-candidate-keyword" v-model="keywordInput" size="large" :maxlength="100" enterkeyhint="search" />
          <el-button size="large" native-type="submit">搜索</el-button>
          <el-button size="large" :disabled="!keywordInput && !keyword" @click="clearCandidateSearch">清空</el-button>
        </div>
      </form>
    </div>
    <p v-if="!tailVisible && (result?.recomputedAfterBackfill === true || typeof result?.signalAt === 'string')" class="overnight-evidence">
      <el-tag v-if="result?.recomputedAfterBackfill === true" size="small" effect="plain">补采后重算</el-tag>
      <span v-if="typeof result?.signalAt === 'string'">证据截止 <time :datetime="result.signalAt">{{ formatQuantTime(result.signalAt) }}</time></span>
    </p>
    <p v-if="!tailVisible && latestNotice" class="overnight-warning" role="status">{{ latestNotice }}</p>
    <p v-if="!tailVisible && (listError || detailError)" class="overnight-warning" role="alert">
      {{ listError || detailError }}
      <el-button link type="primary" class="overnight-button" @click="detailError && selectedId ? loadDetail(selectedId) : loadHistory()">重试</el-button>
    </p>
    <QuantTailRanking
      v-if="tailLookupReady" v-show="tailVisible" :source-job-id="tailSourceJobId" :research-date="tailResearchDate"
      :revision="revision" :can-run="canRun" @availability="tailLinked = $event"
    />
    <p v-else-if="tailVisible" role="status">正在读取所选研究批次…</p>
    <p v-if="!tailVisible && detail && detail.status !== 'SUCCEEDED'" class="overnight-warning" role="status">
      {{ dateOf(detail) ? dateOf(detail) + " · " : "" }}{{ detail.error || QUANT_STATUSES[detail.status] }}
    </p>
    <section v-else-if="!tailVisible && detail?.quality === 'UNAVAILABLE'" class="page-panel overnight-card">
      <el-alert
        type="warning" show-icon :closable="false"
        :title="dateOf(detail) ? dateOf(detail) + ' 研究数据不可用' : '研究数据不可用'"
        :description="reasons.join('；') || '该批次没有可供评估的数据。'"
      />
      <div class="overnight-panel-actions">
        <el-button v-if="canRun" type="primary" plain @click="emit('customResearch')">调整研究日期</el-button>
        <el-button @click="emit('records')">查看任务记录</el-button>
      </div>
    </section>
    <template v-else-if="!tailVisible && detail">
      <dl class="overnight-summary">
        <div class="page-panel"><dt>研究池标的</dt><dd>{{ valueOf(result?.universeCount) }}</dd></div>
        <div class="page-panel"><dt>通过资格核验</dt><dd>{{ valueOf(result?.verifiedCount) }}</dd></div>
        <div v-if="riskCount !== undefined" class="page-panel"><dt>风险</dt><dd>{{ valueOf(riskCount) }}</dd></div>
        <div v-if="warmupCount !== undefined" class="page-panel"><dt>{{ QUANT_WARMUP_LABEL }}</dt><dd>{{ valueOf(warmupCount) }}</dd></div>
        <div class="page-panel"><dt>数据不足</dt><dd>{{ valueOf(result?.insufficientDataCount) }}</dd></div>
        <div class="page-panel"><dt>当前策略评估</dt><dd>{{ valueOf(assessedCount) }}</dd></div>
        <div class="page-panel"><dt>当前策略入选</dt><dd>{{ valueOf(eligibleCount) }}</dd></div>
        <div class="page-panel"><dt>数据质量</dt><dd>{{ qualities[detail.quality ?? ""] ?? "—" }}</dd></div>
      </dl>
      <ul v-if="reasons.length" class="overnight-warning" aria-label="结果质量说明">
        <li v-for="reason in reasons" :key="reason">{{ reason }}</li>
      </ul>
      <div class="overnight-layout">
        <section class="page-panel overnight-card" aria-label="候选列表" :aria-busy="rowsBusy">
          <div class="overnight-candidate-heading">
            <h2>隔夜候选</h2>
            <span v-if="keyword && !rowsBusy && !rowsError" role="status">匹配 {{ total }} 条</span>
          </div>
          <p v-if="rowsError" class="overnight-warning" role="alert">{{ rowsError }} <el-button link type="primary" class="overnight-button" @click="loadCandidates">重试</el-button></p>
          <p v-else-if="rowsBusy" role="status">正在读取候选…</p>
          <p v-else-if="keyword && total === 0" role="status">没有匹配的证券</p>
          <p v-else-if="!keyword && eligibleCount === undefined" role="status">该批次没有此策略的评估结果</p>
          <p v-else-if="!keyword && eligibleCount === 0" role="status">{{ coverageInsufficient ? "覆盖不足，暂无可确认的候选" : assessedCount ? "无合格候选" : "该批次没有此策略的评估结果" }}</p>
          <AdminTableScroll class="overnight-scroll" label="候选表格">
            <table v-if="rows.length">
              <thead><tr><th scope="col" class="overnight-number">排名</th><th scope="col">证券代码</th><th scope="col">证券名称</th><th scope="col" class="overnight-number">综合分</th><th scope="col">状态</th></tr></thead>
              <tbody>
                <tr v-for="row in rows" :key="keyOf(row)" :class="{ 'overnight-selected': selectedKey === keyOf(row) }">
                  <td class="overnight-number">{{ valueOf(row.rank) }}</td>
                  <td><el-button link type="primary" class="overnight-button" :aria-pressed="selectedKey === keyOf(row)" @click="selectRow(row, $event)">{{ row.symbol }}</el-button></td>
                  <td class="overnight-security-name">{{ formatQuantSecurityName(row.securityName) }}</td>
                  <td class="overnight-number">{{ valueOf(row.score) }}</td>
                  <td>
                    {{ quantCandidateStatus(row) }}
                    <span v-if="row.eligible !== true && row.reason && !quantExemptionReason(row.coverageStatus, row.reason)" class="overnight-reason">{{ row.reason }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </AdminTableScroll>
          <el-pagination
            v-if="total > PAGE_SIZE" :current-page="page" :page-size="PAGE_SIZE" :total="total" :pager-count="5"
            layout="prev, pager, next" aria-label="候选分页" @current-change="changePage"
          />
        </section>

        <el-drawer v-if="narrow" v-model="drawer" title="标的详情" size="min(460px, 96vw)" @close="drawerReady = false" @closed="restoreFocus" @opened="drawerReady = true; nextTick(() => detailsEl?.focus())">
          <div id="quant-overnight-drawer" />
        </el-drawer>
        <Teleport defer to="#quant-overnight-drawer" :disabled="!narrow" v-if="selected && (!narrow || drawerReady)">
          <section ref="detailsEl" tabindex="-1" class="page-panel overnight-card" aria-label="标的详情">
            <h2>{{ selected.symbol }}</h2>
            <p v-if="selected.eligible !== true && selected.reason" class="overnight-reason">{{ selected.reason }}</p>
            <div role="group" aria-label="标的详情类型" class="overnight-panel-actions">
              <el-button link type="primary" class="overnight-button" :aria-pressed="activePanel === 'factors'" @click="activePanel = 'factors'">因子明细</el-button>
              <el-button link type="primary" class="overnight-button" :aria-pressed="activePanel === 'fundamentals'" @click="activePanel = 'fundamentals'">基本面</el-button>
              <el-button link type="primary" class="overnight-button" :aria-pressed="activePanel === 'ai'" @click="activePanel = 'ai'">AI 解读</el-button>
            </div>
            <AdminTableScroll v-if="activePanel === 'factors'" class="overnight-scroll" label="因子明细">
              <table v-if="factors.length">
                <thead><tr><th scope="col">因子</th><th scope="col">原始值</th><th scope="col">百分位</th><th scope="col">权重</th><th scope="col">评分贡献</th></tr></thead>
                <tbody>
                  <tr v-for="factor in factors" :key="String(factor.factor)">
                    <td>{{ quantFactorLabel(factor.factor) }}</td>
                    <td>
                      {{ quantFactorMissing(factor) ? "缺失" : formatQuantFactorValue(factor) }}
                      <span v-if="formatQuantFactorDiagnostics(factor)" class="overnight-factor-figures">{{ formatQuantFactorDiagnostics(factor) }}</span>
                    </td>
                    <td>{{ formatQuantFactorPercentile(factor) }}</td>
                    <td>{{ valueOf(factor.weight, true) }}</td><td>{{ formatQuantFactorContribution(factor) }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-if="factorsBusy" role="status">正在读取因子明细…</p>
              <p v-else-if="factorsError" role="alert">因子明细读取失败 <el-button link type="primary" class="overnight-button" @click="loadFactors">重试</el-button></p>
              <p v-else-if="!factors.length">暂无可用因子明细</p>
            </AdminTableScroll>
            <QuantFundamentals
              v-else-if="activePanel === 'fundamentals' && typeof selected.symbol === 'string'"
              :job-id="detail.jobId" :symbol="selected.symbol" :can-run="canRun"
              :collection="fundamentalsCollections?.[selected.symbol]" @collect="emit('collectFundamentals', $event)"
              @view-collection="emit('collectionRecord', $event)"
            />
            <div v-else-if="activePanel === 'ai'" class="overnight-ai">
              <p v-if="aiJob" role="status">{{ QUANT_STRATEGIES[strategy] }} · {{ QUANT_STATUSES[aiJob.status] }}</p>
              <p v-if="aiJob?.error || aiCard?.error" role="alert">{{ aiJob?.error || aiCard?.error }}</p>
              <p v-if="aiJob?.result?.summary">{{ aiJob.result.summary }}</p>
              <QuantAiTradePlan :value="aiJob?.result?.tradePlan" />
              <template v-if="strings(aiJob?.result?.limitations).length">
                <h3>证据缺口</h3><ul><li v-for="item in strings(aiJob?.result?.limitations)" :key="item">{{ item }}</li></ul>
              </template>
              <template v-if="objects(aiJob?.result?.references).length">
                <h3>引用证据</h3><ul><li v-for="(item, index) in objects(aiJob?.result?.references)" :key="index">{{ referenceText(item) }}</li></ul>
              </template>
              <el-button v-if="canAnalyzeRow && typeof selected.symbol === 'string'" type="primary" :disabled="inFlight(aiJob)" @click="emit('analyze', detail.jobId, selected.symbol, strategy)">生成解读</el-button>
              <p v-else-if="!aiJob">暂无已加载的解读</p>
            </div>
          </section>
        </Teleport>
      </div>
    </template>
    <p v-else-if="!tailVisible && (busy || detailBusy)" role="status">正在读取盘后候选…</p>
    <div v-else-if="!tailVisible && !listError && !detailError" class="page-panel overnight-card">
      <p role="status">暂无可查看的盘后评估结果</p>
      <el-button link type="primary" class="overnight-button" @click="emit('records')">查看任务记录</el-button>
    </div>
  </section>
</template>

<style scoped>
.overnight { display: grid; gap: 14px; min-width: 0; }
.overnight-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 10px 16px; padding: 14px; }
.overnight-filter { display: grid; gap: 4px; min-width: 0; max-width: 100%; }
.overnight-filter label { color: var(--color-text-secondary); font-size: 13px; }
.overnight-batch-filter { width: min(100%, 330px); }
.overnight-date-filter { width: min(100%, 190px); }
.overnight-date-filter :deep(.el-date-editor) { width: 100%; }
.overnight-strategy-filter { width: min(100%, 190px); }
.overnight-search-filter { width: min(100%, 336px); }
.overnight-search-controls { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; }
.overnight-search-controls > .el-button { min-height: 44px; margin-inline-start: 0; }
.overnight-views { display: flex; flex-wrap: wrap; gap: 8px; }
.overnight-views > .el-button { min-height: 44px; margin-inline-start: 0; }
.overnight-views > .el-button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.overnight-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(125px, 1fr)); gap: 10px; margin: 0; }
.overnight-summary > div, .overnight-card { padding: 14px; min-width: 0; }
.overnight-summary dt, .overnight-reason, .overnight-factor-figures { color: var(--color-text-secondary); font-size: 13px; }
.overnight-summary dd { color: var(--color-text); font-size: 21px; font-weight: 650; margin: 3px 0 0; }
.overnight-evidence { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--color-text-secondary); font-size: 13px; margin: 0; }
.overnight-warning { color: var(--color-text); background: var(--color-warning-soft, var(--color-surface-subtle)); border-inline-start: 3px solid var(--color-warning, var(--color-border-strong)); margin: 0; padding: 8px 12px; }
ul.overnight-warning { padding-inline-start: 30px; }
.overnight-layout { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); align-items: start; gap: 14px; }
.overnight-card { display: grid; gap: 10px; color: var(--color-text); }
.overnight-card h2, .overnight-card h3, .overnight-card p { margin: 0; }
.overnight-card h2 { font-size: 17px; }
.overnight-card h3 { font-size: 14px; }
.overnight-candidate-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.overnight-candidate-heading span { color: var(--color-text-secondary); font-size: 13px; }
.overnight-scroll table { width: 100%; border-collapse: collapse; font-size: 13px; }
.overnight-scroll th, .overnight-scroll td { padding: 7px 9px; text-align: left; border-bottom: 1px solid var(--color-border); vertical-align: top; }
.overnight-scroll th { white-space: nowrap; background: var(--color-surface-subtle); }
.overnight-scroll .overnight-number { text-align: right; font-variant-numeric: tabular-nums; }
.overnight-security-name { min-width: 96px; overflow-wrap: anywhere; }
.overnight-selected { background: var(--color-primary-soft); }
.overnight-reason, .overnight-factor-figures { display: block; overflow-wrap: anywhere; }
.overnight-button { justify-self: start; min-height: 36px; padding: 3px 7px; }
.overnight-button[aria-pressed="true"] { font-weight: 650; box-shadow: inset 0 -2px var(--color-primary); }
.overnight-button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.overnight-panel-actions { display: flex; flex-wrap: wrap; gap: 10px; border-bottom: 1px solid var(--color-border); }
.overnight-panel-actions .el-button + .el-button { margin-left: 0; }
.overnight-ai { display: grid; gap: 8px; overflow-wrap: anywhere; }
.overnight-ai ul { margin: 0; padding-inline-start: 20px; }
.overnight-ai .el-button { justify-self: start; }
@media (max-width: 900px) { .overnight-layout { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) {
  .overnight-filter { width: 100%; }
  .overnight-summary > div, .overnight-card { padding: 9px; }
  .overnight-summary dd { font-size: 17px; }
}
</style>
