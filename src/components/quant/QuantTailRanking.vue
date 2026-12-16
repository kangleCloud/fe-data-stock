<script setup lang="ts">
import AdminTableScroll from "@/components/admin/AdminTableScroll.vue";
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";

import { createQuantJob, getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import type { QuantJobQuery, QuantTailCandidate, QuantTailComparison, QuantTailObservation, QuantTailResearchJob } from "@/types/quant";
import {
  formatQuantSecurityName, formatQuantTime, isQuantWeakMarketObservation, QUANT_STATUSES, QUANT_TAIL_COMPARISON_GROUP_LABELS,
  QUANT_TAIL_COMPARISON_STATUS_LABELS, QUANT_TAIL_DECISION_LABELS, QUANT_TAIL_MARKET_LABELS, QUANT_TAIL_PATTERN_LABELS,
  QUANT_TAIL_PHASE_LABELS, QUANT_TAIL_WEAK_MARKET_COMPARISON_NOTE, QUANT_TAIL_WEAK_MARKET_LABEL, QUANT_TAIL_WEAK_MARKET_LIST, quantRequestId,
} from "@/utils/quant";

const props = defineProps<{ sourceJobId?: string; researchDate?: string; revision: number; canRun?: boolean }>();
const emit = defineEmits<{ availability: [linked: boolean] }>();

const PAGE_SIZE = 20;
const ARCHIVE_PAGE_SIZE = 10;
const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
const beijingMinute = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const referenceLabels: Record<QuantTailObservation, string> = {
  dailyReturn: "日涨幅", volumeRatio: "量比", turnoverRate: "换手率", floatMarketCap: "流通市值",
};
const qualityLabels: Record<string, string> = { AVAILABLE: "可用", LIMITED: "部分覆盖", UNAVAILABLE: "不可用" };
type RecomputeMode = "repair" | "upgrade";

const job = shallowRef<QuantTailResearchJob>();
const latestUnshownJob = shallowRef<QuantTailResearchJob>();
const jobBusy = ref(false);
const jobError = ref("");
const rows = shallowRef<QuantTailCandidate[]>([]);
const page = ref(1);
const total = ref<number>();
const rowsBusy = ref(false);
const rowsError = ref("");
const comparisons = shallowRef<QuantTailComparison[]>([]);
const comparisonBusy = ref(false);
const comparisonError = ref("");
const recomputeJob = shallowRef<QuantTailResearchJob>();
const recomputeSubmitting = ref(false);
const recomputeReading = ref(false);
const recomputeError = ref("");
const repairSource = shallowRef<QuantTailResearchJob>();
const repairSourceBusy = ref(false);
const repairSourceError = ref("");

let batch: AbortController | undefined;
let jobVersion = 0;
let rowsVersion = 0;
let comparisonVersion = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let archiveLookupJobId: string | undefined;
let recomputeRequest: { originalId: string; mode: RecomputeMode; requestId: string } | undefined;

const result = computed(() => job.value?.result);
const inFlight = computed(() => active(job.value));
const recomputeInFlight = computed(() => active(recomputeJob.value));
const recomputeMode = computed<RecomputeMode | undefined>(() => {
  if (!props.canRun || job.value?.status !== "SUCCEEDED") return undefined;
  if (result.value?.repairable) return "repair";
  if (job.value.quality === "LIMITED" && result.value?.marketStatus === "READY" && result.value.strategyVersion === "short-sector-tail-1") return "upgrade";
  return undefined;
});
const shownResearchDate = computed(() => result.value?.asOf || job.value?.researchDate);
const latestUnshownDate = computed(() => latestUnshownJob.value?.result?.asOf || latestUnshownJob.value?.researchDate);
const latestUnshownStatus = computed(() => {
  const latest = latestUnshownJob.value;
  if (!latest) return "";
  if (latest.status === "SUCCEEDED" && latest.quality === "UNAVAILABLE") return "数据不可用";
  const phase = latest.result?.phase;
  return [QUANT_STATUSES[latest.status], active(latest) && phase ? QUANT_TAIL_PHASE_LABELS[phase] : ""]
    .filter(Boolean).join(" · ");
});
const emptyMessage = computed(() => props.sourceJobId ? "所选研究批次暂无尾盘联合研究。"
  : props.researchDate ? "所选交易日暂无尾盘联合研究。" : "暂无尾盘联合研究任务。");
const weakMarketObservation = computed(() => isQuantWeakMarketObservation(result.value));
const marketLabel = computed(() => weakMarketObservation.value ? "偏弱"
  : result.value?.marketStatus ? QUANT_TAIL_MARKET_LABELS[result.value.marketStatus] : "—");
const reasons = computed(() => Array.from(new Set(result.value?.reasons ?? [])));
const minuteCoverage = computed(() => result.value?.minuteCoverage);
const minuteGapNote = computed(() => {
  const coverage = minuteCoverage.value;
  if (!coverage) return "";
  const hasVerificationCounts = coverage.anchorFallbackCount != null || coverage.continuousAcceptedCount != null;
  const gaps = [
    { label: hasVerificationCounts ? "14:30 原始分钟线缺失" : "14:30 分钟线缺失", count: coverage.missingAnchorCount },
    { label: hasVerificationCounts ? "14:31–14:57 连续竞价原始缺口" : "14:31–14:57 连续竞价缺口", count: coverage.missingContinuousCount },
    { label: "15:00 收盘缺失", count: coverage.missingCloseCount },
    { label: "盘中量额待核验", count: coverage.unverifiedIntradayCount },
  ];
  return gaps.filter(({ count }) => count > 0).map(({ label, count }) => `${label} ${number(count)} 只`).join(" · ");
});
const minuteVerificationNote = computed(() => {
  const coverage = minuteCoverage.value;
  if (!coverage) return "";
  const { anchorFallbackCount = 0, continuousAcceptedCount = 0 } = coverage;
  return [
    anchorFallbackCount > 0 ? `备用锚点核验通过 ${number(anchorFallbackCount)} 只` : "",
    continuousAcceptedCount > 0 ? `连续竞价容缺核验通过 ${number(continuousAcceptedCount)} 只` : "",
  ].filter(Boolean).join(" · ");
});
const publishedReasons = computed(() => {
  const availableReasons = minuteCoverage.value && result.value?.nonMinuteReasons
    ? Array.from(new Set(result.value.nonMinuteReasons)) : reasons.value;
  return weakMarketObservation.value ? availableReasons.filter((reason) => reason !== result.value?.marketReason) : availableReasons;
});
const showCoverageFallback = computed(() => job.value?.quality === "LIMITED" && !publishedReasons.value.length && !minuteGapNote.value);
const repairSelectionNote = computed(() => {
  const before = repairSource.value?.result?.selectedCount;
  const after = result.value?.selectedCount;
  if (!Number.isFinite(before) || !Number.isFinite(after)) return "";
  if (weakMarketObservation.value) return `正式入选 ${number(before)} → ${number(after)}`;
  return before === after ? "入选数不变" : `入选 ${number(before)} → ${number(after)}`;
});
const repairWeakMarketNote = computed(() => {
  const before = repairSource.value?.result;
  if (!weakMarketObservation.value || !before) return "";
  const previousCount = before.weakMarketWatchCount == null ? "未计算" : number(before.weakMarketWatchCount);
  return `弱市观察榜 ${previousCount} → ${number(result.value?.weakMarketWatchCount)}`;
});
const repairUnverifiedNote = computed(() => {
  const before = repairSource.value?.result?.unverifiedCount;
  const after = result.value?.unverifiedCount;
  return before == null || after == null ? "" : `联合待核验 ${number(before)} → ${number(after)}`;
});
const repairSummary = computed(() => [
  minuteCoverage.value?.reconciledCount ? `补证恢复 ${number(minuteCoverage.value.reconciledCount)} 只` : "",
  repairSelectionNote.value, repairWeakMarketNote.value, repairUnverifiedNote.value,
].filter(Boolean).join(" · "));
const repairCoverageNote = computed(() => {
  const before = qualityLabels[repairSource.value?.quality ?? ""];
  const after = qualityLabels[job.value?.quality ?? ""];
  return before && after && before !== after ? `${before} → ${after}` : after;
});
const phaseLabel = computed(() => result.value?.phase ? QUANT_TAIL_PHASE_LABELS[result.value.phase] : "");
const progress = computed(() => result.value?.progress);
const nextTradeDate = computed(() => comparisons.value.find((row) => row.nextTradeDate)?.nextTradeDate);
const canRefreshComparison = computed(() => comparisons.value.some((row) => row.status === "PENDING" || row.status === "LIMITED"));
const canCompare = computed(() => job.value?.status === "SUCCEEDED" && job.value.quality !== "UNAVAILABLE" && Boolean(result.value?.sourceJobId));

function number(value: number | null | undefined, formatter = integer): string {
  return typeof value === "number" && Number.isFinite(value) ? formatter.format(value) : "—";
}

function formatMinuteTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : beijingMinute.format(date);
}

function peerLabel(row: QuantTailCandidate): string {
  if (row.peerUpCount == null || row.peerCount == null) return "—";
  const counts = `${number(row.peerUpCount)} / ${number(row.peerCount)}`;
  return row.peerUpRatio == null ? counts : `${counts} · ${number(row.peerUpRatio, percent)}`;
}

function observationLabel(key: QuantTailObservation, value?: number | null): string {
  const label = referenceLabels[key];
  if (value == null || !Number.isFinite(value)) return label;
  if (key === "floatMarketCap") return `${label} ${number(value / 100_000_000, decimal)} 亿元`;
  if (key === "volumeRatio") return `${label} ${number(value, decimal)} 倍`;
  return `${label} ${number(value, percent)}`;
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function active(task?: QuantTailResearchJob): boolean {
  return task?.status === "QUEUED" || task?.status === "RUNNING";
}

function usableArchive(task?: QuantTailResearchJob): boolean {
  return task?.kind === "TAIL_RESEARCH" && task.status === "SUCCEEDED"
    && task.quality !== "UNAVAILABLE" && Boolean(task.result);
}

function resetResult(): void {
  ++rowsVersion;
  ++comparisonVersion;
  rows.value = [];
  page.value = 1;
  total.value = undefined;
  rowsBusy.value = false;
  rowsError.value = "";
  comparisons.value = [];
  comparisonBusy.value = false;
  comparisonError.value = "";
}

function showJob(child?: QuantTailResearchJob): void {
  const previous = job.value;
  if (previous?.jobId !== child?.jobId) {
    resetResult();
    const original = child?.result?.repairedFromJobId;
    repairSource.value = original && original === previous?.jobId ? previous : undefined;
    repairSourceBusy.value = false;
    repairSourceError.value = "";
  }
  job.value = child;
  emit("availability", Boolean(child));
  if (child?.status === "SUCCEEDED" && (previous?.jobId !== child.jobId || previous.status !== child.status)) {
    void loadRows();
    void loadComparison();
    void loadRepairSource();
  }
}

async function loadRepairSource(): Promise<void> {
  const signal = batch?.signal;
  const id = result.value?.repairedFromJobId;
  if (!signal || signal.aborted || !id || repairSource.value?.jobId === id || repairSourceBusy.value) return;
  const current = () => !signal.aborted && result.value?.repairedFromJobId === id;
  repairSourceBusy.value = true;
  repairSourceError.value = "";
  try {
    const original = await getQuantJob<QuantTailResearchJob>(id, signal);
    if (current()) repairSource.value = original;
  } catch (cause) {
    if (current()) repairSourceError.value = message(cause, "原联合研究暂不可读取");
  } finally {
    if (current()) repairSourceBusy.value = false;
  }
}

async function findLatestArchive(signal: AbortSignal): Promise<QuantTailResearchJob | undefined> {
  for (let pageNum = 1; !signal.aborted; pageNum++) {
    const { list, total } = await getQuantJobs<QuantTailResearchJob>({
      kind: "TAIL_RESEARCH", status: "SUCCEEDED", pageNum, pageSize: ARCHIVE_PAGE_SIZE,
    }, signal);
    const archived = list.find(usableArchive);
    if (archived || !list.length || pageNum * ARCHIVE_PAGE_SIZE >= total) return archived;
  }
}

async function loadJob(background = false): Promise<void> {
  const signal = batch?.signal;
  if (!signal || signal.aborted || jobBusy.value || recomputeSubmitting.value) return;
  const version = ++jobVersion;
  jobBusy.value = true;
  jobError.value = "";
  try {
    const query: QuantJobQuery = { kind: "TAIL_RESEARCH", pageNum: 1, pageSize: 1 };
    if (props.sourceJobId) query.sourceJobId = props.sourceJobId;
    else if (props.researchDate) query.researchDate = props.researchDate;
    const latest = await getQuantJobs<QuantTailResearchJob>(query, signal);
    if (signal.aborted || version !== jobVersion) return;
    const child = latest.list.find((item) => item.kind === "TAIL_RESEARCH");
    const unscoped = !query.sourceJobId && !query.researchDate;
    const archiveDate = query.researchDate || child?.result?.asOf || child?.researchDate;
    if (child && child.status !== "SUCCEEDED" && job.value?.jobId !== child.jobId
      && (!child.result?.phase || child.result.repairedFromJobId) && (query.sourceJobId || archiveDate)) {
      const sameScope = query.sourceJobId || shownResearchDate.value === archiveDate;
      const archiveQuery = query.sourceJobId ? query : { ...query, researchDate: archiveDate ?? undefined };
      const archived = sameScope && job.value?.status === "SUCCEEDED" ? job.value
        : (await getQuantJobs<QuantTailResearchJob>({ ...archiveQuery, status: "SUCCEEDED" }, signal)).list.find(
          (item) => item.kind === "TAIL_RESEARCH" && item.status === "SUCCEEDED");
      if (signal.aborted || version !== jobVersion) return;
      if (archived && archived.jobId !== child.jobId) {
        latestUnshownJob.value = undefined;
        showJob(archived);
        recomputeJob.value = child;
        return;
      }
    }
    recomputeJob.value = undefined;
    if (unscoped && child && !usableArchive(child)) {
      const current = job.value;
      const archived = background && archiveLookupJobId === child.jobId
        ? (usableArchive(current) ? current : undefined)
        : await findLatestArchive(signal);
      if (signal.aborted || version !== jobVersion) return;
      archiveLookupJobId = child.jobId;
      latestUnshownJob.value = archived ? child : undefined;
      showJob(archived ?? child);
      return;
    }
    archiveLookupJobId = undefined;
    latestUnshownJob.value = undefined;
    showJob(child);
  } catch (cause) {
    if (!signal.aborted && version === jobVersion) jobError.value = message(cause, "尾盘联合任务读取失败");
  } finally {
    if (!signal.aborted) jobBusy.value = false;
  }
}

function acceptRecompute(child: QuantTailResearchJob): void {
  if (child.status === "SUCCEEDED") {
    recomputeJob.value = undefined;
    showJob(child);
  } else {
    recomputeJob.value = child;
  }
}

async function recompute(): Promise<void> {
  const signal = batch?.signal;
  const originalId = job.value?.jobId;
  const mode = recomputeMode.value;
  if (!signal || signal.aborted || !originalId || !mode || recomputeSubmitting.value || recomputeInFlight.value) return;
  if (recomputeRequest?.originalId !== originalId || recomputeRequest.mode !== mode) {
    recomputeRequest = { originalId, mode, requestId: quantRequestId() };
  }
  ++jobVersion;
  recomputeSubmitting.value = true;
  jobError.value = "";
  recomputeError.value = "";
  recomputeJob.value = undefined;
  try {
    const child = await createQuantJob<QuantTailResearchJob>({
      kind: "TAIL_RESEARCH", requestId: recomputeRequest.requestId,
      parameters: mode === "repair" ? { repairJobId: originalId } : { recomputeJobId: originalId },
    });
    if (signal.aborted) return;
    recomputeRequest = undefined;
    acceptRecompute(child);
  } catch (cause) {
    if (!signal.aborted) recomputeError.value = message(cause, "联合研究重算申请失败，请重试");
  } finally {
    if (!signal.aborted) recomputeSubmitting.value = false;
  }
}

async function pollRecompute(): Promise<void> {
  const signal = batch?.signal;
  const current = recomputeJob.value;
  if (!signal || signal.aborted || !current || !active(current) || recomputeReading.value) return;
  recomputeReading.value = true;
  try {
    const child = await getQuantJob<QuantTailResearchJob>(current.jobId, signal);
    if (signal.aborted || recomputeJob.value?.jobId !== current.jobId) return;
    recomputeError.value = "";
    acceptRecompute(child);
  } catch (cause) {
    if (!signal.aborted) recomputeError.value = message(cause, "重算状态暂不可读取，稍后重试");
  } finally {
    if (!signal.aborted) recomputeReading.value = false;
  }
}

async function loadRows(): Promise<void> {
  const signal = batch?.signal;
  const currentJob = job.value;
  if (!signal || signal.aborted || currentJob?.status !== "SUCCEEDED" || currentJob.quality === "UNAVAILABLE") return;
  const version = ++rowsVersion;
  rowsBusy.value = true;
  rowsError.value = "";
  rows.value = [];
  try {
    const pageResult = await getQuantRows<QuantTailCandidate>(currentJob.jobId, {
      section: "candidates", pageNum: page.value, pageSize: PAGE_SIZE,
    }, signal);
    if (signal.aborted || version !== rowsVersion) return;
    rows.value = pageResult.list;
    total.value = pageResult.total;
  } catch (cause) {
    if (!signal.aborted && version === rowsVersion) rowsError.value = message(cause, "联合排名读取失败");
  } finally {
    if (!signal.aborted && version === rowsVersion) rowsBusy.value = false;
  }
}

async function loadComparison(): Promise<void> {
  const signal = batch?.signal;
  const currentJob = job.value;
  if (!signal || signal.aborted || comparisonBusy.value || !currentJob || !canCompare.value) return;
  const version = ++comparisonVersion;
  comparisonBusy.value = true;
  comparisonError.value = "";
  try {
    const pageResult = await getQuantRows<QuantTailComparison>(currentJob.jobId, { section: "comparison", pageNum: 1, pageSize: 3 }, signal);
    if (!signal.aborted && version === comparisonVersion) comparisons.value = pageResult.list;
  } catch (cause) {
    if (!signal.aborted && version === comparisonVersion) comparisonError.value = message(cause, "次日对照读取失败");
  } finally {
    if (!signal.aborted && version === comparisonVersion) comparisonBusy.value = false;
  }
}

function changePage(value: number): void {
  if (page.value === value) return;
  page.value = value;
  void loadRows();
}

watch([() => props.sourceJobId, () => props.researchDate], (_, __, onCleanup) => {
  const controller = new AbortController();
  batch = controller;
  onCleanup(() => controller.abort());
  job.value = undefined;
  latestUnshownJob.value = undefined;
  archiveLookupJobId = undefined;
  jobBusy.value = false;
  jobError.value = "";
  recomputeJob.value = undefined;
  recomputeSubmitting.value = false;
  recomputeReading.value = false;
  recomputeError.value = "";
  recomputeRequest = undefined;
  repairSource.value = undefined;
  repairSourceBusy.value = false;
  repairSourceError.value = "";
  resetResult();
  emit("availability", false);
  void loadJob();
}, { immediate: true });

watch(() => props.revision, () => {
  if (recomputeInFlight.value) void pollRecompute();
  else if (!recomputeSubmitting.value) void loadJob();
  if (job.value?.status === "SUCCEEDED") {
    void loadRows();
    void loadComparison();
  }
});

onMounted(() => {
  timer = setInterval(() => {
    if (document.hidden) return;
    if (recomputeInFlight.value) void pollRecompute();
    else if (inFlight.value || active(latestUnshownJob.value)) void loadJob(true);
  }, 5000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <section class="tail-research" aria-label="尾盘联合排名" :aria-busy="jobBusy && !job">
    <section class="page-panel tail-card" aria-labelledby="tail-ranking-title">
      <header class="tail-heading">
        <h2 id="tail-ranking-title">{{ weakMarketObservation ? QUANT_TAIL_WEAK_MARKET_LIST : "尾盘联合排名" }}</h2>
        <span v-if="shownResearchDate">交易日 <time :datetime="shownResearchDate">{{ shownResearchDate }}</time></span>
        <span v-if="result?.signalAt">发布时间 <time :datetime="result.signalAt">{{ formatQuantTime(result.signalAt) }}</time></span>
        <span v-if="result?.recomputedFromJobId">按新版规则重算</span>
        <span v-if="result?.repairedFromJobId">补证重算结果</span>
        <el-button v-if="recomputeMode" type="primary" plain class="tail-action tail-recompute" :loading="recomputeSubmitting" :disabled="recomputeInFlight" @click="recompute">{{ recomputeMode === "repair" ? "补证重算" : "按新版规则重算" }}</el-button>
      </header>
      <p v-if="result?.scheduledPublishAt || result?.evidenceCutoff || result?.repairEvidenceCutoff" class="tail-schedule">
        <span v-if="result?.scheduledPublishAt">计划发布 <time :datetime="result.scheduledPublishAt">{{ formatQuantTime(result.scheduledPublishAt) }}</time></span>
        <span v-if="result?.evidenceCutoff">证据截止 <time :datetime="result.evidenceCutoff">{{ formatQuantTime(result.evidenceCutoff) }}</time></span>
        <span v-if="result?.repairEvidenceCutoff">补证截止 <time :datetime="result.repairEvidenceCutoff">{{ formatQuantTime(result.repairEvidenceCutoff) }}</time></span>
      </p>
      <p v-if="latestUnshownJob" role="status" class="tail-schedule">
        <span><time v-if="latestUnshownDate" :datetime="latestUnshownDate">{{ latestUnshownDate }}</time> 联合研究 · {{ latestUnshownStatus }}</span>
        <span v-if="active(latestUnshownJob) && latestUnshownJob.result?.scheduledPublishAt">
          计划发布 <time :datetime="latestUnshownJob.result.scheduledPublishAt">{{ formatQuantTime(latestUnshownJob.result.scheduledPublishAt) }}</time>
        </span>
      </p>
      <p v-if="jobError" role="alert" class="tail-warning">{{ jobError }} <el-button link type="primary" class="tail-action" @click="loadJob()">重试</el-button></p>
      <p v-if="recomputeInFlight && recomputeJob" role="status">联合研究重算{{ QUANT_STATUSES[recomputeJob.status] }}</p>
      <p v-if="recomputeError || recomputeJob?.status === 'FAILED'" role="alert" class="tail-warning">{{ recomputeError || recomputeJob?.error || "联合研究重算失败" }}</p>
      <p v-if="!job && jobBusy" role="status">正在读取联合研究任务…</p>
      <p v-else-if="!job && !jobError" role="status">{{ emptyMessage }}</p>
      <template v-else-if="inFlight && job">
        <div class="tail-progress" role="status">
          <strong>联合研究{{ QUANT_STATUSES[job.status] }}</strong><span v-if="phaseLabel">{{ phaseLabel }}</span>
          <span v-if="progress?.industryReady != null || progress?.industryTotal != null">行业证据 {{ number(progress?.industryReady) }} / {{ number(progress?.industryTotal) }}</span>
          <span v-if="progress?.stockReady != null || progress?.stockTotal != null">个股分钟 {{ number(progress?.stockReady) }} / {{ number(progress?.stockTotal) }}</span>
        </div>
        <ul v-if="reasons.length" class="tail-warning" aria-label="待完成证据"><li v-for="reason in reasons" :key="reason">{{ reason }}</li></ul>
      </template>
      <p v-else-if="job?.status === 'FAILED'" role="alert" class="tail-warning">{{ job.error || "联合研究执行失败" }}</p>
      <template v-else-if="job?.status === 'SUCCEEDED'">
        <p v-if="weakMarketObservation" role="status" class="tail-warning tail-market-warning">
          <strong>{{ QUANT_TAIL_WEAK_MARKET_LABEL }}</strong>
          <span v-if="result?.marketReason">{{ result.marketReason }}</span>
        </p>
        <dl v-if="job.quality !== 'UNAVAILABLE' || result?.benchmarkReturn != null" class="tail-summary" aria-label="市场及联合入选概况">
          <div><dt>市场判断</dt><dd>{{ marketLabel }}</dd></div>
          <div><dt>沪深 300 涨跌幅</dt><dd>{{ number(result?.benchmarkReturn, signedPercent) }}</dd></div>
          <div v-if="result?.shanghaiReturn != null"><dt>上证指数涨跌幅</dt><dd>{{ number(result.shanghaiReturn, signedPercent) }}</dd></div>
          <div><dt>主板上涨 / 下跌</dt><dd>{{ number(result?.upCount) }} / {{ number(result?.downCount) }}</dd></div>
          <div><dt>主板待核验</dt><dd>{{ number(result?.unknownCount) }}</dd></div>
          <div v-if="weakMarketObservation && total != null"><dt>原短期候选</dt><dd>{{ number(total) }}</dd></div>
          <div><dt>{{ weakMarketObservation ? "正式入选" : "联合入选" }}</dt><dd>{{ number(result?.selectedCount) }}</dd></div>
          <div v-if="weakMarketObservation"><dt>{{ QUANT_TAIL_WEAK_MARKET_LIST }}</dt><dd>{{ number(result?.weakMarketWatchCount) }}</dd></div>
          <div v-if="weakMarketObservation && result?.watchCount != null"><dt>观察合计</dt><dd>{{ number(result.watchCount) }}</dd></div>
          <div v-if="weakMarketObservation && result?.excludedCount != null"><dt>联合排除</dt><dd>{{ number(result.excludedCount) }}</dd></div>
          <div v-if="result?.unverifiedCount != null"><dt>联合待核验</dt><dd>{{ number(result.unverifiedCount) }}</dd></div>
        </dl>
        <ul v-if="publishedReasons.length || minuteGapNote || showCoverageFallback || job.quality === 'UNAVAILABLE'" class="tail-warning" aria-label="联合研究数据说明">
          <li v-if="showCoverageFallback">数据覆盖受限。</li>
          <li v-if="job.quality === 'UNAVAILABLE'">联合研究数据不可用。</li>
          <li v-if="minuteGapNote">{{ minuteGapNote }}</li>
          <li v-for="reason in publishedReasons" :key="reason">{{ reason }}</li>
        </ul>
        <p v-if="minuteVerificationNote" class="tail-context">{{ minuteVerificationNote }}</p>
        <details
          v-if="minuteCoverage?.reconciledCount || result?.repairedFromJobId" :key="job.jobId" class="tail-repair-summary"
          :aria-label="result?.repairedFromJobId ? '补证重算前后对照' : '补证说明'" :aria-busy="repairSourceBusy"
        >
          <summary>
            <strong>{{ repairSummary || "补证结果" }}</strong>
            <span v-if="repairSourceError"> · 补证前结果读取失败</span>
          </summary>
          <div class="tail-repair-detail">
            <p v-if="minuteCoverage?.reconciledCount">通过新浪 5/15 分钟量额对账，恢复尾盘判定。</p>
            <p v-if="result?.repairedFromJobId && repairCoverageNote">数据覆盖 {{ repairCoverageNote }}</p>
            <p v-if="repairSourceBusy" role="status">正在读取补证前结果…</p>
            <p v-if="repairSourceError" role="alert">{{ repairSourceError }} <el-button link type="primary" class="tail-action" @click="loadRepairSource">重试</el-button></p>
            <div v-if="repairSource?.result?.reasons?.length">
              <p>补证前的数据说明</p>
              <ul><li v-for="reason in repairSource.result.reasons" :key="reason">{{ reason }}</li></ul>
            </div>
          </div>
        </details>
        <div :aria-busy="rowsBusy">
          <p
            v-if="weakMarketObservation && result?.weakMarketWatchCount === 0 && job.quality !== 'UNAVAILABLE'
              && !publishedReasons.length && !result.unverifiedCount"
            role="status"
          >
            本批次暂无弱市观察标的。
          </p>
          <p v-if="rowsError" class="tail-warning" role="alert">{{ rowsError }} <el-button link type="primary" class="tail-action" @click="loadRows">重试</el-button></p>
          <p v-else-if="rowsBusy" role="status">正在读取联合候选…</p>
          <p v-else-if="!rows.length && job.quality !== 'UNAVAILABLE' && result?.marketStatus !== 'WEAK'" role="status">
            {{ result?.marketStatus === "UNVERIFIED" || job.quality === "LIMITED" ? "证据不足，暂无可确认的联合候选。" : "该批次没有符合联合条件的候选。" }}
          </p>
          <p v-else-if="!weakMarketObservation && rows.length && result?.selectedCount === 0" role="status">该批次无联合入选，表内列明各标的结论。</p>
          <AdminTableScroll v-if="rows.length" class="tail-scroll" label="尾盘联合候选表">
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ weakMarketObservation ? "弱市观察排名" : "联合排名" }}</th><th scope="col">原短期排名</th><th scope="col">证券</th><th scope="col">申万一级行业</th>
                  <th scope="col">已核验同业上涨（剔除该股）</th><th scope="col">较行业超额</th><th scope="col">联合分</th>
                  <th scope="col">尾盘形态</th><th scope="col">结论及原因</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.symbol">
                  <td class="tail-number">{{ number(weakMarketObservation ? row.weakMarketRank : row.rank) }}</td><td class="tail-number">{{ number(row.shortRank) }}</td>
                  <th scope="row" class="tail-security">{{ formatQuantSecurityName(row.securityName) }} <span>{{ row.symbol }}</span></th>
                  <td>{{ row.industryName || row.industryCode || "—" }}</td>
                  <td class="tail-number">{{ peerLabel(row) }}<span v-if="row.peerUnknownCount" class="tail-context">{{ number(row.peerUnknownCount) }} 只待核验</span></td>
                  <td class="tail-number">{{ number(row.industryExcessReturn, signedPercent) }}</td>
                  <td class="tail-number">{{ number(row.score, decimal) }}</td><td>{{ row.pattern ? QUANT_TAIL_PATTERN_LABELS[row.pattern] : "—" }}</td>
                  <td class="tail-reason">
                    <strong>{{ weakMarketObservation && row.weakMarketRank != null ? "弱市观察" : QUANT_TAIL_DECISION_LABELS[row.decision] }}</strong><span v-if="row.reason">{{ row.reason }}</span>
                    <span v-if="row.minuteCoverage?.anchorFallbackAt">
                      备用锚点 <time :datetime="row.minuteCoverage.anchorFallbackAt">{{ formatMinuteTime(row.minuteCoverage.anchorFallbackAt) }}</time>
                    </span>
                    <span v-if="row.minuteCoverage?.continuousMissingTimes?.length">
                      连续竞价缺失 {{ row.minuteCoverage.continuousMissingTimes.join("、") }}
                      <template v-if="row.minuteCoverage.continuousGapAccepted != null"> · {{ row.minuteCoverage.continuousGapAccepted ? "容缺核验通过" : "容缺核验未通过" }}</template>
                    </span>
                    <span v-if="row.minuteCoverage?.continuousEndAt">
                      连续竞价末价时间 <time :datetime="row.minuteCoverage.continuousEndAt">{{ formatMinuteTime(row.minuteCoverage.continuousEndAt) }}</time>
                    </span>
                    <span v-if="row.industryTailReturn != null">行业尾盘 {{ number(row.industryTailReturn, signedPercent) }}</span>
                    <span v-if="row.supportPrice != null">参考支撑 {{ number(row.supportPrice, decimal) }} 元</span>
                    <ul v-if="row.referenceHits?.length" class="tail-reference-hits" aria-label="参考区间命中">
                      <li v-for="hit in row.referenceHits" :key="hit">{{ observationLabel(hit, row.observationMetrics?.[hit]) }}</li>
                    </ul>
                  </td>
                </tr>
              </tbody>
            </table>
          </AdminTableScroll>
          <el-pagination
            v-if="total != null && total > PAGE_SIZE" :current-page="page" :page-size="PAGE_SIZE" :total="total" :pager-count="5"
            layout="prev, pager, next" aria-label="联合候选分页" @current-change="changePage"
          />
        </div>
      </template>
    </section>

    <section v-if="canCompare" class="page-panel tail-card" aria-labelledby="tail-comparison-title" :aria-busy="comparisonBusy">
      <header class="tail-heading">
        <h2 id="tail-comparison-title">次日对照</h2>
        <span v-if="nextTradeDate">交易日 <time :datetime="nextTradeDate">{{ nextTradeDate }}</time></span>
        <el-button v-if="canRefreshComparison && !comparisonError" link type="primary" class="tail-action" :disabled="comparisonBusy" @click="loadComparison">刷新对照</el-button>
      </header>
      <p v-if="weakMarketObservation" class="tail-context">{{ QUANT_TAIL_WEAK_MARKET_COMPARISON_NOTE }}</p>
      <p v-if="comparisonError" class="tail-warning" role="alert">{{ comparisonError }} <el-button link type="primary" class="tail-action" @click="loadComparison">重试</el-button></p>
      <p v-else-if="comparisonBusy && !comparisons.length" role="status">正在读取次日对照…</p>
      <p v-else-if="!comparisons.length" role="status">暂无次日对照结果。</p>
      <AdminTableScroll v-if="comparisons.length" class="tail-scroll" label="次日三组对照表">
        <table>
          <thead>
            <tr>
              <th scope="col">对照组</th><th scope="col">有效样本 / 候选</th><th scope="col">开盘溢价中位数</th>
              <th scope="col">正开盘溢价比例</th><th scope="col">开盘至收盘平均收益</th><th scope="col">状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in comparisons" :key="row.group">
              <th scope="row">{{ weakMarketObservation && row.group === "TAIL" ? QUANT_TAIL_WEAK_MARKET_LIST : QUANT_TAIL_COMPARISON_GROUP_LABELS[row.group] }}</th>
              <td class="tail-number">{{ number(row.sampleCount) }} / {{ number(row.candidateCount) }}</td>
              <td class="tail-number">{{ number(row.medianOpenPremium, signedPercent) }}</td>
              <td class="tail-number">{{ number(row.positiveOpenRate, percent) }}</td>
              <td class="tail-number">{{ number(row.meanOpenToCloseReturn, signedPercent) }}</td>
              <td class="tail-reason"><strong>{{ QUANT_TAIL_COMPARISON_STATUS_LABELS[row.status] }}</strong><span v-if="row.reason">{{ row.reason }}</span></td>
            </tr>
          </tbody>
        </table>
      </AdminTableScroll>
    </section>
  </section>
</template>

<style scoped>
.tail-research, .tail-card { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-width: 0; }
.tail-card { padding: 14px; color: var(--color-text); }
.tail-card :is(h2, h3, p, dl) { margin: 0; }
.tail-card h2 { font-size: 17px; }
.tail-card h3 { font-size: 14px; }
.tail-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.tail-heading > span, .tail-schedule, .tail-summary dt, .tail-reason span, .tail-security span, .tail-context { color: var(--color-text-secondary); font-size: 13px; }
.tail-schedule, .tail-progress { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.tail-repair-summary { background: var(--color-surface-subtle); border-radius: var(--radius-sm); }
.tail-repair-summary summary { cursor: pointer; min-height: 44px; align-content: center; padding: 6px 10px; }
.tail-repair-summary summary:focus-visible { outline: 2px solid var(--color-primary); }
.tail-repair-detail { display: grid; gap: 6px; padding: 0 10px 10px; color: var(--color-text-secondary); font-size: 13px; }
.tail-repair-detail ul { margin: 4px 0 0; padding-inline-start: 20px; }
.tail-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 8px 16px; }
.tail-summary dd { margin: 3px 0 0; font-weight: 650; }
.tail-warning { border-inline-start: 3px solid var(--color-warning); background: var(--color-warning-soft, var(--color-surface-subtle)); padding: 7px 10px; margin: 0; }
.tail-market-warning { display: grid; gap: 3px; overflow-wrap: anywhere; }
ul.tail-warning { padding-inline-start: 28px; }
.tail-action:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tail-scroll table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tail-scroll :is(th, td) { padding: 8px 9px; text-align: start; vertical-align: top; border-bottom: 1px solid var(--color-border); }
.tail-scroll thead th { background: var(--color-surface-subtle); white-space: nowrap; }
.tail-scroll .tail-number { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.tail-security { min-width: 92px; overflow-wrap: anywhere; }
.tail-security span, .tail-reason span, .tail-context { display: block; }
.tail-reason { min-width: 152px; overflow-wrap: anywhere; }
.tail-reference-hits { display: flex; flex-wrap: wrap; gap: 4px; list-style: none; margin: 5px 0 0; padding: 0; }
.tail-reference-hits li { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 1px 5px; background: var(--color-surface-subtle); }
.tail-action { min-height: 44px; }
.tail-recompute { margin-inline-start: auto; }
.tail-card .el-pagination { margin-block-start: 8px; }
</style>
