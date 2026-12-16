<script setup lang="ts">
import AdminTableScroll from "@/components/admin/AdminTableScroll.vue";
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";

import { createQuantJob, getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import type { QuantJobQuery, QuantTailCandidate, QuantTailCandidateGroup, QuantTailComparison, QuantTailResearchJob, QuantTailResearchResult } from "@/types/quant";
import {
  formatQuantSecurityName, formatQuantTime, isQuantWeakMarketObservation, QUANT_STATUSES, QUANT_TAIL_COMPARISON_GROUP_LABELS,
  QUANT_TAIL_COMPARISON_STATUS_LABELS, QUANT_TAIL_DECISION_LABELS, QUANT_TAIL_MARKET_LABELS, QUANT_TAIL_PATTERN_LABELS,
  QUANT_TAIL_PHASE_LABELS, QUANT_TAIL_WEAK_MARKET_COMPARISON_NOTE, QUANT_TAIL_WEAK_MARKET_LABEL, QUANT_TAIL_WEAK_MARKET_LIST, quantRequestId,
} from "@/utils/quant";

const props = defineProps<{ sourceJobId?: string; researchDate?: string; revision: number; canRun?: boolean; toolbarTarget?: string }>();
const emit = defineEmits<{
  availability: [linked: boolean];
  selection: [job: QuantTailResearchJob];
  inspect: [row: QuantTailCandidate, sourceJobId: string | undefined, event: MouseEvent];
  records: [];
}>();

const PAGE_SIZE = 20;
const ARCHIVE_PAGE_SIZE = 10;
const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
const versionTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "medium" });
const qualityLabels: Record<string, string> = { AVAILABLE: "可用", LIMITED: "部分覆盖", UNAVAILABLE: "不可用" };
const categories: { key: QuantTailCandidateGroup | ""; label: string }[] = [
  { key: "RANKED", label: "已上榜" }, { key: "WATCH", label: "普通观察" },
  { key: "UNVERIFIED", label: "待核验" }, { key: "EXCLUDED", label: "已排除" }, { key: "", label: "全部候选" },
];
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
const category = ref<QuantTailCandidateGroup | "">("RANKED");
const keywordInput = ref("");
const keyword = ref("");
const detailBusy = ref(false);
const detailError = ref("");
const versions = shallowRef<QuantTailResearchJob[]>([]);
const versionsBusy = ref(false);
const versionsError = ref("");
const selectedVersionId = ref("");
const latestVersion = shallowRef<QuantTailResearchJob>();
const processDetails = ref<HTMLDetailsElement>();
const candidateResults = ref<HTMLElement>();
const comparisonOpen = ref(false);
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
const summary = computed(() => result.value?.tailSummary);
const ordinaryWatchCount = computed(() => summary.value?.ordinaryWatchCount
  ?? (typeof result.value?.watchCount === "number" ? result.value.watchCount - (result.value.weakMarketWatchCount ?? 0) : undefined));
const candidateCount = computed(() => {
  if (summary.value) return summary.value.candidateCount;
  const counts = [result.value?.selectedCount, result.value?.watchCount, result.value?.excludedCount, result.value?.unverifiedCount];
  return counts.every((count) => typeof count === "number") ? counts.reduce((sum, count) => sum + count, 0) : undefined;
});
const lateSignal = computed(() => summary.value?.signalStatus === "LATE_SIGNAL"
  || comparisons.value.some(({ status }) => status === "LATE_SIGNAL"));
const zeroRanked = computed(() => job.value?.status === "SUCCEEDED" && job.value.quality !== "UNAVAILABLE"
  && (weakMarketObservation.value ? result.value?.weakMarketWatchCount === 0 : result.value?.selectedCount === 0)
  && (Boolean(summary.value) || result.value?.marketStatus !== "WEAK" || weakMarketObservation.value));
const rankedLabel = computed(() => weakMarketObservation.value ? "弱市观察" : "正式入选");
const previousVersionId = computed(() => result.value?.repairedFromJobId || result.value?.recomputedFromJobId
  || (typeof result.value?.replayedFromJobId === "string" ? result.value.replayedFromJobId : undefined));
const versionOptions = computed(() => {
  const shown = job.value;
  const list = shown && !versions.value.some(({ jobId }) => jobId === shown.jobId) ? [shown, ...versions.value] : versions.value;
  return list.filter(({ jobId }) => jobId !== latestVersion.value?.jobId);
});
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
  comparisonOpen.value = false;
}

function showJob(child?: QuantTailResearchJob): void {
  const previous = job.value;
  if (child?.jobId && child.jobId === previous?.jobId && previous.status === "SUCCEEDED" && child.status === "SUCCEEDED") return;
  if (previous?.jobId !== child?.jobId) {
    resetResult();
    detailBusy.value = false;
    detailError.value = "";
    const original = child?.result?.repairedFromJobId;
    repairSource.value = original && original === previous?.jobId ? previous : undefined;
    repairSourceBusy.value = false;
    repairSourceError.value = "";
  }
  job.value = child;
  emit("availability", Boolean(child));
  if (child?.status === "SUCCEEDED") {
    if (!selectedVersionId.value) latestVersion.value = child;
    emit("selection", child);
  }
  if (child?.status === "SUCCEEDED" && (previous?.jobId !== child.jobId || previous.status !== child.status)) {
    if (!child.result?.tailSummary) void loadDetail();
    void loadRows();
    void loadRepairSource();
  }
}

async function loadDetail(): Promise<void> {
  const signal = batch?.signal;
  const id = job.value?.jobId;
  if (!signal || signal.aborted || !id || detailBusy.value) return;
  const current = () => !signal.aborted && job.value?.jobId === id;
  detailBusy.value = true;
  detailError.value = "";
  try {
    const detail = await getQuantJob<QuantTailResearchJob>(id, signal);
    if (current() && detail.kind === "TAIL_RESEARCH") {
      job.value = detail;
      if (!selectedVersionId.value) latestVersion.value = detail;
      emit("selection", detail);
    }
  } catch (cause) {
    if (current()) detailError.value = message(cause, "榜单摘要暂不可读取");
  } finally {
    if (current()) detailBusy.value = false;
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

async function findLatestArchive(signal: AbortSignal, scope: Pick<QuantJobQuery, "sourceJobId" | "researchDate"> = {}): Promise<QuantTailResearchJob | undefined> {
  for (let pageNum = 1; !signal.aborted; pageNum++) {
    const { list, total } = await getQuantJobs<QuantTailResearchJob>({
      ...scope, kind: "TAIL_RESEARCH", view: "COMPACT", status: "SUCCEEDED", pageNum, pageSize: ARCHIVE_PAGE_SIZE,
    }, signal);
    const archived = list.find((item) => usableArchive(item)
      && (!scope.researchDate || (item.result?.asOf || item.researchDate) === scope.researchDate));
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
    const query: QuantJobQuery = { kind: "TAIL_RESEARCH", view: "COMPACT", pageNum: 1, pageSize: 1 };
    if (props.sourceJobId) query.sourceJobId = props.sourceJobId;
    else if (props.researchDate) query.researchDate = props.researchDate;
    const latest = await getQuantJobs<QuantTailResearchJob>(query, signal);
    if (signal.aborted || version !== jobVersion) return;
    const child = latest.list.find((item) => item.kind === "TAIL_RESEARCH");
    if (selectedVersionId.value) {
      latestUnshownJob.value = active(child) ? child : undefined;
      return;
    }
    const unscoped = !query.sourceJobId && !query.researchDate;
    const archiveDate = query.researchDate || child?.result?.asOf || child?.researchDate;
    if (child && child.status !== "SUCCEEDED" && job.value?.jobId !== child.jobId
      && (!child.result?.phase || child.result.repairedFromJobId) && (query.sourceJobId || archiveDate)) {
      const sameScope = query.sourceJobId || shownResearchDate.value === archiveDate;
      const archived = sameScope && usableArchive(job.value) ? job.value
        : await findLatestArchive(signal, { sourceJobId: query.sourceJobId, researchDate: query.sourceJobId ? undefined : archiveDate ?? undefined });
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
    if (!unscoped && child && !usableArchive(child)) {
      const archived = usableArchive(job.value) ? job.value : await findLatestArchive(signal, {
        sourceJobId: query.sourceJobId, researchDate: query.researchDate,
      });
      if (signal.aborted || version !== jobVersion) return;
      if (archived) {
        latestUnshownJob.value = child;
        showJob(archived);
        return;
      }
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
    selectedVersionId.value = "";
    versions.value = [];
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
      ...(category.value ? { candidateGroup: category.value } : {}),
      ...(keyword.value ? { keyword: keyword.value } : {}),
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

function filterRows(next = category.value): void {
  category.value = next;
  page.value = 1;
  total.value = undefined;
  void loadRows();
}

function searchRows(): void {
  keyword.value = keywordInput.value.trim();
  filterRows();
}

async function openCandidateGroup(group: QuantTailCandidateGroup): Promise<void> {
  filterRows(group);
  await nextTick();
  candidateResults.value?.focus({ preventScroll: true });
  candidateResults.value?.scrollIntoView({ block: "nearest" });
}

function versionLabel(item: QuantTailResearchJob): string {
  const version = item.result?.strategyVersion?.match(/\d+$/)?.[0];
  const variant = item.result?.repairedFromJobId ? "补证版" : item.result?.recomputedFromJobId ? "规则重算版"
    : item.result?.replayedFromJobId ? "重放版" : "原始版";
  const released = new Date(item.result?.signalAt ?? "");
  const time = Number.isNaN(released.getTime()) ? item.result?.signalAt : versionTime.format(released);
  return [version ? `V${version} ${variant}` : variant, time].filter(Boolean).join(" · ");
}

async function loadVersions(): Promise<void> {
  const signal = batch?.signal;
  const date = shownResearchDate.value;
  if (!signal || signal.aborted || !date || versionsBusy.value) return;
  versionsBusy.value = true;
  versionsError.value = "";
  const sourceJobId = result.value?.sourceJobId ?? props.sourceJobId;
  try {
    const entries: QuantTailResearchJob[] = [];
    for (let pageNum = 1; !signal.aborted; pageNum++) {
      const page = await getQuantJobs<QuantTailResearchJob>({
        kind: "TAIL_RESEARCH", status: "SUCCEEDED", researchDate: date, sourceJobId,
        pageNum, pageSize: ARCHIVE_PAGE_SIZE,
      }, signal);
      entries.push(...page.list);
      if (!page.list.length || pageNum * ARCHIVE_PAGE_SIZE >= page.total) break;
    }
    if (!signal.aborted) versions.value = entries;
  } catch (cause) {
    if (!signal.aborted) versionsError.value = message(cause, "历史版本读取失败");
  } finally {
    if (!signal.aborted) versionsBusy.value = false;
  }
}

function selectVersion(id: string): void {
  if (id === job.value?.jobId) return;
  if (!id) {
    selectedVersionId.value = "";
    void loadJob();
    return;
  }
  const version = versions.value.find((item) => item.jobId === id);
  if (version) {
    selectedVersionId.value = id;
    showJob(version);
  }
}

async function openOriginal(): Promise<void> {
  const signal = batch?.signal;
  const start = job.value?.jobId;
  let id = previousVersionId.value;
  if (!signal || signal.aborted || !id || versionsBusy.value) return;
  versionsBusy.value = true;
  versionsError.value = "";
  try {
    const visited = new Set([start]);
    let original: QuantTailResearchJob | undefined;
    while (id && !visited.has(id)) {
      visited.add(id);
      original = await getQuantJob<QuantTailResearchJob>(id, signal);
      if (signal.aborted || job.value?.jobId !== start || original.kind !== "TAIL_RESEARCH") return;
      const archive: QuantTailResearchResult | null | undefined = original.result;
      id = archive?.repairedFromJobId || archive?.recomputedFromJobId || (typeof archive?.replayedFromJobId === "string" ? archive.replayedFromJobId : undefined);
    }
    if (original) {
      selectedVersionId.value = original.jobId;
      showJob(original);
    }
  } catch (cause) {
    if (!signal.aborted) versionsError.value = message(cause, "原始发布榜单暂不可读取");
  } finally {
    if (!signal.aborted) versionsBusy.value = false;
  }
}

function showProcess(): void {
  if (!processDetails.value) return;
  processDetails.value.open = true;
  processDetails.value.querySelector("summary")?.focus();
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
  detailBusy.value = false;
  detailError.value = "";
  selectedVersionId.value = "";
  latestVersion.value = undefined;
  versions.value = [];
  versionsBusy.value = false;
  versionsError.value = "";
  category.value = "RANKED";
  keywordInput.value = "";
  keyword.value = "";
  resetResult();
  void loadJob();
}, { immediate: true });

watch(() => props.revision, () => {
  if (recomputeInFlight.value) void pollRecompute();
  else if (!recomputeSubmitting.value) void loadJob();
  if (job.value?.status === "SUCCEEDED") {
    void loadDetail();
    void loadRows();
    if (comparisonOpen.value) void loadComparison();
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
    <Teleport defer :to="toolbarTarget || 'body'" :disabled="!toolbarTarget">
      <div class="tail-toolbar" v-if="job?.status === 'SUCCEEDED'">
        <label class="tail-field" for="quant-tail-version">
          <span>榜单版本</span>
          <select id="quant-tail-version" :value="selectedVersionId" @focus="loadVersions" @change="selectVersion(($event.target as HTMLSelectElement).value)">
            <option value="">{{ latestVersion ? versionLabel(latestVersion) : "最新可用版" }}</option>
            <option v-for="item in versionOptions" :key="item.jobId" :value="item.jobId">
              {{ versionLabel(item) }}
            </option>
          </select>
        </label>
        <form class="tail-search tail-field" role="search" aria-label="联合候选证券搜索" @submit.prevent="searchRows">
          <label for="quant-tail-keyword">证券代码或简称</label>
          <div>
            <el-input id="quant-tail-keyword" v-model="keywordInput" size="large" :maxlength="100" enterkeyhint="search" />
            <el-button native-type="submit" size="large">搜索</el-button>
            <el-button v-if="keyword || keywordInput" size="large" @click="keywordInput = ''; searchRows()">清空</el-button>
          </div>
        </form>
      </div>
    </Teleport>
    <section class="page-panel tail-card" aria-labelledby="tail-ranking-title">
      <header class="tail-heading">
        <h2 id="tail-ranking-title">{{ weakMarketObservation ? QUANT_TAIL_WEAK_MARKET_LIST : "尾盘联合排名" }}</h2>
        <span v-if="shownResearchDate">交易日 <time :datetime="shownResearchDate">{{ shownResearchDate }}</time></span>
        <span v-if="result?.signalAt">发布时间 <time :datetime="result.signalAt">{{ formatQuantTime(result.signalAt) }}</time></span>
        <el-dropdown v-if="job?.status === 'SUCCEEDED'" trigger="click" class="tail-menu">
          <el-button class="tail-action" :loading="recomputeSubmitting">榜单操作</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="recomputeMode" :disabled="recomputeInFlight" @click="recompute">
                {{ recomputeMode === "repair" ? "补证重算" : "按新版规则重算" }}
              </el-dropdown-item>
              <el-dropdown-item @click="emit('records')">历史版本与任务</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </header>
      <p v-if="latestUnshownJob" role="status" class="tail-schedule">
        <span>
          <time v-if="latestUnshownDate" :datetime="latestUnshownDate">{{ latestUnshownDate }}</time>
          联合研究 · {{ latestUnshownStatus }}
        </span>
        <span v-if="active(latestUnshownJob) && latestUnshownJob.result?.scheduledPublishAt">
          计划发布 <time :datetime="latestUnshownJob.result.scheduledPublishAt">{{ formatQuantTime(latestUnshownJob.result.scheduledPublishAt) }}</time>
        </span>
        <span v-if="job && shownResearchDate && latestUnshownDate !== shownResearchDate">当前显示 {{ shownResearchDate }} 榜单</span>
        <span v-if="latestUnshownJob.result?.progress?.industryTotal != null">
          行业证据 {{ number(latestUnshownJob.result.progress.industryReady) }} / {{ number(latestUnshownJob.result.progress.industryTotal) }}
        </span>
        <span v-if="latestUnshownJob.result?.progress?.stockTotal != null">
          个股分钟 {{ number(latestUnshownJob.result.progress.stockReady) }} / {{ number(latestUnshownJob.result.progress.stockTotal) }}
        </span>
      </p>
      <p v-if="jobError" role="alert" class="tail-warning">{{ jobError }} <el-button link type="primary" class="tail-action" @click="loadJob()">重试</el-button></p>
      <p v-if="recomputeInFlight && recomputeJob" role="status">联合研究重算{{ QUANT_STATUSES[recomputeJob.status] }}</p>
      <p v-if="recomputeError || recomputeJob?.status === 'FAILED'" role="alert" class="tail-warning">{{ recomputeError || recomputeJob?.error || "联合研究重算失败" }}</p>
      <p v-if="versionsError" role="alert" class="tail-warning">{{ versionsError }} <el-button link type="primary" class="tail-action" @click="loadVersions">重试</el-button></p>
      <p v-if="!job && jobBusy" role="status">正在读取联合研究任务…</p>
      <p v-else-if="!job && !jobError" role="status">{{ emptyMessage }}</p>
      <template v-else-if="inFlight && job">
        <div class="tail-progress" role="status">
          <strong>联合研究{{ QUANT_STATUSES[job.status] }}</strong><span v-if="phaseLabel">{{ phaseLabel }}</span>
          <span v-if="result?.scheduledPublishAt">计划发布 <time :datetime="result.scheduledPublishAt">{{ formatQuantTime(result.scheduledPublishAt) }}</time></span>
          <span v-if="progress?.industryReady != null || progress?.industryTotal != null">行业证据 {{ number(progress?.industryReady) }} / {{ number(progress?.industryTotal) }}</span>
          <span v-if="progress?.stockReady != null || progress?.stockTotal != null">个股分钟 {{ number(progress?.stockReady) }} / {{ number(progress?.stockTotal) }}</span>
        </div>
        <ul v-if="reasons.length" class="tail-warning" aria-label="待完成证据"><li v-for="reason in reasons" :key="reason">{{ reason }}</li></ul>
      </template>
      <p v-else-if="job?.status === 'FAILED'" role="alert" class="tail-warning">{{ job.error || "联合研究执行失败" }}</p>
      <template v-else-if="job?.status === 'SUCCEEDED'">
        <div v-if="lateSignal || weakMarketObservation || previousVersionId" class="tail-risk" role="status">
          <div>
            <strong v-if="lateSignal">信号晚到 · 仅供复盘</strong>
            <span v-if="weakMarketObservation">{{ lateSignal ? "市场偏弱" : QUANT_TAIL_WEAK_MARKET_LABEL }}</span>
          </div>
          <el-button v-if="previousVersionId" link type="primary" class="tail-action" :loading="versionsBusy" @click="openOriginal">查看原始发布榜单</el-button>
        </div>
        <dl v-if="job.quality !== 'UNAVAILABLE' || result?.benchmarkReturn != null" class="tail-summary" aria-label="市场及联合入选概况">
          <div>
            <dt>沪深 300</dt>
            <dd :class="{ 'tail-up': (result?.benchmarkReturn ?? 0) > 0, 'tail-down': (result?.benchmarkReturn ?? 0) < 0 }">{{ number(result?.benchmarkReturn, signedPercent) }}</dd>
          </div>
          <div>
            <dt>主板涨 / 跌</dt>
            <dd><span class="tail-up">{{ number(result?.upCount) }}</span> / <span class="tail-down">{{ number(result?.downCount) }}</span></dd>
          </div>
          <div><dt>{{ rankedLabel }}</dt><dd>{{ number(weakMarketObservation ? result?.weakMarketWatchCount : result?.selectedCount) }}</dd></div>
          <div><dt>待核验</dt><dd>{{ number(result?.unverifiedCount) }}</dd></div>
        </dl>
        <p v-if="detailError" class="tail-warning" role="alert">{{ detailError }} <el-button link type="primary" class="tail-action" @click="loadDetail">重试</el-button></p>
        <div v-if="job.quality === 'UNAVAILABLE'" class="tail-zero" role="status">
          <strong>联合研究数据不可用</strong>
          <p v-if="publishedReasons.length">{{ publishedReasons.join("；") }}</p>
          <el-button link type="primary" class="tail-action" @click="showProcess">查看数据覆盖</el-button>
        </div>
        <div v-else-if="zeroRanked && category === 'RANKED' && !keyword" class="tail-zero" role="status">
          <strong>{{ weakMarketObservation ? "本次暂无符合条件的弱市观察标的" : "本次暂无正式入选标的" }}</strong>
          <p v-if="summary?.emptyReason">{{ summary.emptyReason }}</p>
          <p v-else-if="publishedReasons.length">{{ publishedReasons.join("；") }}</p>
          <div class="tail-links">
            <el-button v-if="ordinaryWatchCount" link type="primary" class="tail-action" @click="openCandidateGroup('WATCH')">查看普通观察 {{ number(ordinaryWatchCount) }}</el-button>
            <el-button v-if="result?.unverifiedCount" link type="primary" class="tail-action" @click="openCandidateGroup('UNVERIFIED')">查看待核验 {{ number(result.unverifiedCount) }}</el-button>
            <el-button link type="primary" class="tail-action" @click="showProcess">查看筛选过程</el-button>
          </div>
        </div>
        <div v-if="job.quality !== 'UNAVAILABLE'" ref="candidateResults" tabindex="-1" :aria-busy="rowsBusy" class="tail-results">
          <div class="tail-result-heading">
            <component :is="zeroRanked && category === 'RANKED' && !keyword ? 'details' : 'div'" class="tail-classifications">
              <summary v-if="zeroRanked && category === 'RANKED' && !keyword">更多分类</summary>
              <nav class="tail-links tail-categories" aria-label="候选分类">
                <el-button
                  v-for="item in categories" :key="item.key" text class="tail-action" :aria-pressed="category === item.key"
                  @click="filterRows(item.key)"
                >
                  {{ item.key === "RANKED" ? rankedLabel : item.label }}
                </el-button>
              </nav>
            </component>
            <span v-if="keyword && total != null && !rowsError">匹配 {{ number(total) }} 只</span>
          </div>
          <p v-if="rowsError" class="tail-warning" role="alert">{{ rowsError }} <el-button link type="primary" class="tail-action" @click="loadRows">重试</el-button></p>
          <p v-else-if="rowsBusy" role="status">正在读取联合候选…</p>
          <p v-else-if="!rows.length && (keyword || category !== 'RANKED' || !zeroRanked)" role="status">
            {{ keyword ? "没有匹配的证券。" : result?.marketStatus === "UNVERIFIED" ? "证据不足，暂无可确认的联合候选。" : "此分类暂无标的。" }}
          </p>
          <AdminTableScroll v-if="rows.length" class="tail-scroll" label="尾盘联合候选表">
            <table>
              <thead>
                <tr>
                  <th scope="col">排名</th><th scope="col">证券</th><th scope="col" class="tail-optional">申万一级行业</th>
                  <th scope="col">联合分</th><th scope="col" class="tail-optional">尾盘形态</th><th scope="col">结论</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.symbol">
                  <td class="tail-number">{{ number(weakMarketObservation ? row.weakMarketRank : row.rank) }}</td>
                  <th scope="row" class="tail-security">
                    <button type="button" class="tail-row-button" @click="emit('inspect', row, result?.sourceJobId ?? undefined, $event)">
                      <strong>{{ formatQuantSecurityName(row.securityName) }}</strong><span>{{ row.symbol }}</span>
                    </button>
                  </th>
                  <td class="tail-optional">{{ row.industryName || row.industryCode || "—" }}</td>
                  <td class="tail-number">{{ number(row.score, decimal) }}</td>
                  <td class="tail-optional">{{ row.pattern ? QUANT_TAIL_PATTERN_LABELS[row.pattern] : "—" }}</td>
                  <td>{{ weakMarketObservation && row.weakMarketRank != null ? "弱市观察" : QUANT_TAIL_DECISION_LABELS[row.decision] }}</td>
                </tr>
              </tbody>
            </table>
          </AdminTableScroll>
          <el-pagination
            v-if="total != null && total > PAGE_SIZE" :current-page="page" :page-size="PAGE_SIZE" :total="total" :pager-count="5"
            layout="prev, pager, next" aria-label="联合候选分页" @current-change="changePage"
          />
        </div>
        <div class="tail-disclosures">
          <details class="tail-disclosure">
            <summary>市场详情</summary>
            <p>{{ result?.marketReason || marketLabel }}</p>
            <dl class="tail-summary">
              <div v-if="result?.shanghaiReturn != null"><dt>上证指数涨跌幅</dt><dd>{{ number(result.shanghaiReturn, signedPercent) }}</dd></div>
              <div><dt>主板待核验</dt><dd>{{ number(result?.unknownCount) }}</dd></div>
            </dl>
          </details>
          <details ref="processDetails" class="tail-disclosure">
            <summary>数据覆盖与筛选过程</summary>
            <dl class="tail-summary">
              <div><dt>原短期候选</dt><dd>{{ number(candidateCount) }}</dd></div>
              <div><dt>板块初筛</dt><dd>{{ number(summary?.sectorQualifiedCount) }}</dd></div>
              <div><dt>涉及行业 / 尾盘下跌</dt><dd>{{ number(summary?.industryCount) }} / {{ number(summary?.fallingIndustryCount) }}</dd></div>
              <div><dt>正式入选</dt><dd>{{ number(result?.selectedCount) }}</dd></div>
              <div><dt>普通观察</dt><dd>{{ number(ordinaryWatchCount) }}</dd></div>
              <div><dt>已排除</dt><dd>{{ number(result?.excludedCount) }}</dd></div>
            </dl>
            <p v-if="result?.scheduledPublishAt || result?.evidenceCutoff || result?.repairEvidenceCutoff" class="tail-schedule">
              <span v-if="result?.scheduledPublishAt">计划发布 <time :datetime="result.scheduledPublishAt">{{ formatQuantTime(result.scheduledPublishAt) }}</time></span>
              <span v-if="result?.evidenceCutoff">证据截止 <time :datetime="result.evidenceCutoff">{{ formatQuantTime(result.evidenceCutoff) }}</time></span>
              <span v-if="result?.repairEvidenceCutoff">补证截止 <time :datetime="result.repairEvidenceCutoff">{{ formatQuantTime(result.repairEvidenceCutoff) }}</time></span>
            </p>
            <ul v-if="publishedReasons.length || minuteGapNote || showCoverageFallback" class="tail-warning" aria-label="联合研究数据说明">
              <li v-if="showCoverageFallback">数据覆盖受限。</li>
              <li v-if="minuteGapNote">{{ minuteGapNote }}</li>
              <li v-for="reason in publishedReasons" :key="reason">{{ reason }}</li>
            </ul>
            <p v-if="minuteVerificationNote" class="tail-context">{{ minuteVerificationNote }}</p>
            <details
              v-if="minuteCoverage?.reconciledCount || result?.repairedFromJobId" :key="job.jobId" class="tail-repair-summary"
              :aria-label="result?.repairedFromJobId ? '补证重算前后对照' : '补证说明'" :aria-busy="repairSourceBusy"
            >
              <summary><strong>{{ repairSummary || "补证结果" }}</strong><span v-if="repairSourceError"> · 补证前结果读取失败</span></summary>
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
          </details>
          <details class="tail-disclosure">
            <summary>策略规则</summary>
            <p>依次检查市场环境、板块联动、个股相对强度和尾盘量价。偏弱市场下，通过核验的标的进入观察榜。</p>
            <p v-if="result?.strategyVersion" class="tail-context">{{ versionLabel(job) }}</p>
          </details>
        </div>
      </template>
    </section>

    <details v-if="canCompare" :key="job?.jobId" class="page-panel tail-card tail-disclosure tail-comparison" :aria-busy="comparisonBusy" @toggle="comparisonOpen = ($event.target as HTMLDetailsElement).open; comparisonOpen && !comparisons.length && loadComparison()">
      <summary>次日表现对照</summary>
      <div class="tail-heading">
        <span v-if="nextTradeDate">交易日 <time :datetime="nextTradeDate">{{ nextTradeDate }}</time></span>
        <el-button v-if="canRefreshComparison && !comparisonError" link type="primary" class="tail-action" :disabled="comparisonBusy" @click="loadComparison">刷新对照</el-button>
      </div>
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
    </details>
  </section>
</template>

<style scoped>
.tail-research, .tail-card { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-width: 0; }
.tail-card { padding: 14px; color: var(--color-text); }
.tail-card :is(h2, h3, p, dl) { margin: 0; }
.tail-card h2 { font-size: 17px; }
.tail-card h3 { font-size: 14px; }
.tail-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.tail-heading > span, .tail-schedule, .tail-summary dt, .tail-reason span, .tail-security span, .tail-context,
.tail-result-heading > span, .tail-field { color: var(--color-text-secondary); font-size: 13px; }
.tail-schedule, .tail-progress { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.tail-toolbar, .tail-links, .tail-result-heading, .tail-risk, .tail-risk > div {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0;
}
.tail-toolbar { align-items: end; }
.tail-field { display: grid; gap: 4px; min-width: 0; max-width: 100%; }
.tail-field select {
  min-height: 44px; max-width: 100%; border: 1px solid var(--color-border-strong); border-radius: var(--radius-sm);
  color: var(--color-text); background: var(--color-surface); padding: 4px 8px;
}
.tail-search { flex: 1 1 220px; }
.tail-search > div { display: flex; gap: 6px; min-width: 0; }
.tail-search .el-button, .tail-links .el-button { margin: 0; }
.tail-search .el-input { min-width: 80px; }
.tail-menu { margin-inline-start: auto; }
.tail-risk {
  background: var(--color-warning-soft, var(--color-surface-subtle)); border-radius: var(--radius-sm);
  color: var(--color-warning); justify-content: space-between; padding: 5px 10px; overflow-wrap: anywhere;
}
.tail-risk > div:empty { display: none; }
.tail-zero, .tail-results { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; }
.tail-zero { padding-block: 8px; overflow-wrap: anywhere; }
.tail-zero p { color: var(--color-text-secondary); }
.tail-links { gap: 4px 8px; }
.tail-categories .el-button { padding: 5px 8px; }
.tail-categories .el-button[aria-pressed="true"] { color: var(--color-primary); box-shadow: inset 0 -2px var(--color-primary); font-weight: 650; }
.tail-classifications summary { min-height: 44px; align-content: center; color: var(--color-text-secondary); cursor: pointer; font-size: 13px; }
.tail-disclosures { min-width: 0; }
.tail-disclosure { border-top: 1px solid var(--color-border); min-width: 0; overflow-wrap: anywhere; }
.tail-disclosure > summary {
  min-height: 44px; align-content: center; font-weight: 650; cursor: pointer;
}
.tail-disclosure[open] > :not(summary) { margin-block: 0 10px; }
.tail-comparison { display: block; padding-block: 4px; }
.tail-repair-summary { background: var(--color-surface-subtle); border-radius: var(--radius-sm); }
.tail-repair-summary summary { cursor: pointer; min-height: 44px; align-content: center; padding: 6px 10px; }
.tail-repair-summary summary:focus-visible { outline: 2px solid var(--color-primary); }
.tail-repair-detail { display: grid; gap: 6px; padding: 0 10px 10px; color: var(--color-text-secondary); font-size: 13px; }
.tail-repair-detail ul { margin: 4px 0 0; padding-inline-start: 20px; }
.tail-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 8px 16px; }
.tail-summary dd { margin: 3px 0 0; font-weight: 650; }
.tail-warning { border-inline-start: 3px solid var(--color-warning); background: var(--color-warning-soft, var(--color-surface-subtle)); padding: 7px 10px; margin: 0; }
.tail-up { color: var(--color-danger); }
.tail-down { color: var(--color-success); }
ul.tail-warning { padding-inline-start: 28px; }
.tail-action:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tail-scroll table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tail-scroll :is(th, td) { padding: 8px 9px; text-align: start; vertical-align: top; border-bottom: 1px solid var(--color-border); }
.tail-scroll thead th { background: var(--color-surface-subtle); white-space: nowrap; }
.tail-scroll .tail-number { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.tail-security { min-width: 92px; overflow-wrap: anywhere; }
.tail-security span, .tail-reason span, .tail-context { display: block; }
.tail-reason { min-width: 152px; overflow-wrap: anywhere; }
.tail-row-button {
  display: grid; align-content: center; gap: 2px; min-height: 44px; border: 0; padding: 0;
  background: transparent; color: var(--color-primary); text-align: start; cursor: pointer;
}
.tail-action { min-height: 44px; }
.tail-card .el-pagination { margin-block-start: 8px; }
@media (width < 768px) {
  .tail-optional { display: none; }
  .tail-toolbar { flex: 1 1 100%; }
  .tail-scroll :is(th, td) { padding-inline: 6px; }
}
</style>
