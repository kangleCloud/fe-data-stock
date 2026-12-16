<script setup lang="ts">
import { DataAnalysis, Plus, Refresh } from "@element-plus/icons-vue";
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";

import { createQuantJob, getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import QuantCoverageAudit from "@/components/quant/QuantCoverageAudit.vue";
import QuantJobForm from "@/components/quant/QuantJobForm.vue";
import QuantJobResult from "@/components/quant/QuantJobResult.vue";
import QuantMinuteArchive from "@/components/quant/QuantMinuteArchive.vue";
import QuantOvernight from "@/components/quant/QuantOvernight.vue";
import { useAuthStore } from "@/stores/auth";
import type { QuantAiCard, QuantDraft, QuantFundamentalsCollection, QuantJob, QuantJobKind, QuantJobQuery, QuantManualJobKind, QuantRecord, QuantReplayDraft, QuantSection, QuantStrategy } from "@/types/quant";
import { canAccess } from "@/utils/permission";
import { formatQuantTime, QUANT_KINDS, QUANT_STATUSES, isFundamentalsCollection, isOvernightDailyBacktest, quantAiCardKey, quantJobLabel, quantRequestId, quantResearchDate, readQuantSection } from "@/utils/quant";

const auth = useAuthStore();
const canView = computed(() => canAccess(auth.permissionCodes, "system:quant:view"));
const canRun = computed(() => canAccess(auth.permissionCodes, "system:quant:run"));

type WorkspaceTab = "overnight" | "backtest" | "coverage" | "tasks";
type CoverageView = "audit" | "minutes" | "COLLECT" | "RESEARCH";
const tabs: { key: WorkspaceTab; label: string }[] = [
  { key: "overnight", label: "选股" }, { key: "backtest", label: "回测" },
  { key: "coverage", label: "数据" }, { key: "tasks", label: "任务" },
];
const workspaceTab = ref<WorkspaceTab>("overnight");
const homeRevision = ref(0);
const homeJobId = ref("");
const homeResearchDate = ref<string>();
const fullTaskHistory = ref(false);
const coveragePanel = ref<{ reload: () => void }>();
const aiCards = ref<Record<string, QuantAiCard>>({});
const aiRefreshes = new Set<string>();
const fundamentalsCollections = ref<Record<string, QuantFundamentalsCollection>>({});
const fundamentalsRequestIds = new Map<string, string>();
const fundamentalsRefreshes = new Set<string>();
const coverageViews: { key: CoverageView; label: string }[] = [
  { key: "audit", label: "日线覆盖" }, { key: "minutes", label: "分钟 K 线" },
  { key: "COLLECT", label: "采集覆盖" }, { key: "RESEARCH", label: "研究证据" },
];
const coverageView = ref<CoverageView>("audit");
const coverageReader = computed(() => workspaceTab.value === "coverage" && (coverageView.value === "audit" || coverageView.value === "minutes"));
const scopedKind = computed(() => {
  if (workspaceTab.value === "backtest") return "BACKTEST";
  if (workspaceTab.value === "coverage" && (coverageView.value === "COLLECT" || coverageView.value === "RESEARCH")) return coverageView.value;
  return undefined;
});
const qualityText: Record<string, string> = { AVAILABLE: "可用", COMPLETE: "完整", LIMITED: "受限", UNAVAILABLE: "不可用" };

const query = reactive<QuantJobQuery>({ pageNum: 1, pageSize: 10 });
const jobs = ref<QuantJob[]>([]);
const total = ref(0);
const listBusy = ref(false);
const listError = ref("");
let listVersion = 0;
let listPending = false;

const detailPanel = ref<HTMLElement>();
const detail = ref<QuantJob>();
const phaseMode = computed(() => workspaceTab.value === "backtest" && !isOvernightDailyBacktest(detail.value));
const selectedId = ref("");
const detailBusy = ref(false);
const detailError = ref("");
let detailVersion = 0;
let detailPending = false;

const section = ref<QuantSection>("coverage");
const rowPage = ref(1);
const ROW_PAGE_SIZE = 20;
const rows = ref<QuantRecord[]>([]);
const rowsTotal = ref(0);
const rowsBusy = ref(false);
const rowsError = ref("");
let rowsVersion = 0;

const formOpen = ref(false);
const formKind = ref<QuantManualJobKind>("RESEARCH");
const initialResearchDate = ref<string>();
const sourceJobId = ref<string>();
const sourceSymbol = ref<string>();
const sourceStrategy = ref<QuantStrategy>();
const submitting = ref(false);
const submissionError = ref("");
const replayPendingId = ref("");
const replayFailure = ref<{ jobId: string; message: string }>();
const submitted = ref<QuantJob>();
let retry: { signature: string; requestId: string } | undefined;

const defaultSection: Record<QuantJobKind, QuantSection> = {
  COLLECT: "coverage", RESEARCH: "candidates", TAIL_RESEARCH: "candidates", BACKTEST: "equity", AI_ANALYSIS: "coverage",
};

function sectionFor(job: QuantJob): QuantSection {
  if (workspaceTab.value === "coverage") return "coverage";
  if (!isOvernightDailyBacktest(job)) return defaultSection[job.kind];
  const metrics = job.result?.metrics;
  return metrics && typeof metrics === "object" && !Array.isArray(metrics) && metrics.tradeCount === 0 ? "coverage" : "trades";
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function active(job?: QuantJob): boolean {
  return job?.status === "QUEUED" || job?.status === "RUNNING";
}

async function loadList(background = false): Promise<void> {
  if (!canView.value || workspaceTab.value === "overnight" || coverageReader.value) return;
  const version = ++listVersion;
  listPending = true;
  if (!background) listBusy.value = true;
  listError.value = "";
  try {
    const filters: QuantJobQuery = {
      ...query,
      kind: scopedKind.value ?? (query.kind || undefined),
      status: query.status || undefined,
      ...(workspaceTab.value === "tasks" && !fullTaskHistory.value ? { view: "COMPACT" } : {}),
    };
    const result = await getQuantJobs(filters);
    if (version !== listVersion) return;
    jobs.value = result.list.filter((job) => !scopedKind.value || job.kind === scopedKind.value);
    total.value = result.total;
    if (!selectedId.value && jobs.value[0]) {
      const best = workspaceTab.value === "backtest" && !query.status ? jobs.value.find((job) => job.status === "SUCCEEDED") : undefined;
      if (!best && workspaceTab.value === "backtest" && !query.status && result.total > query.pageSize) {
        const archived = await getQuantJobs({ ...filters, status: "SUCCEEDED", pageNum: 1, pageSize: 1 });
        if (version !== listVersion) return;
        void selectJob(archived.list[0] ?? jobs.value[0]);
      } else void selectJob(best ?? jobs.value[0]);
    }
  } catch (cause) {
    if (version === listVersion) listError.value = message(cause, "量化任务加载失败");
  } finally {
    if (version === listVersion) {
      listPending = false;
      listBusy.value = false;
    }
  }
}

async function loadRows(): Promise<void> {
  const current = detail.value;
  if (!canView.value || current?.status !== "SUCCEEDED" || current.kind === "AI_ANALYSIS" || isFundamentalsCollection(current)
    || (current.kind === "RESEARCH" && current.quality === "UNAVAILABLE")) return;
  const version = ++rowsVersion;
  rowsBusy.value = true;
  rowsError.value = "";
  try {
    const currentRequest = () => version === rowsVersion;
    if (phaseMode.value) {
      const records = await readQuantSection(current.jobId, section.value, currentRequest);
      if (!currentRequest()) return;
      rows.value = records;
      rowsTotal.value = records.length;
    } else {
      const result = await getQuantRows(current.jobId, { pageNum: rowPage.value, pageSize: ROW_PAGE_SIZE, section: section.value });
      if (!currentRequest()) return;
      rows.value = result.list;
      rowsTotal.value = result.total;
    }
  } catch (cause) {
    if (version === rowsVersion) rowsError.value = message(cause, "任务明细加载失败");
  } finally {
    if (version === rowsVersion) rowsBusy.value = false;
  }
}

function resetRows(): void {
  ++rowsVersion;
  rows.value = [];
  rowsTotal.value = 0;
  rowsBusy.value = false;
  rowsError.value = "";
}

async function loadDetail(loadInitialRows = false, background = false): Promise<void> {
  if (!canView.value || !selectedId.value) return;
  const jobId = selectedId.value;
  const version = ++detailVersion;
  detailPending = true;
  const previouslyComplete = detail.value?.status === "SUCCEEDED";
  if (!background) detailBusy.value = true;
  detailError.value = "";
  try {
    const result = await getQuantJob(jobId);
    if (version !== detailVersion) return;
    detail.value = result;
    if (isOvernightDailyBacktest(result) && section.value === "equity") section.value = sectionFor(result);
    if (result.status === "SUCCEEDED" && (loadInitialRows || !previouslyComplete)) void loadRows();
  } catch (cause) {
    if (version === detailVersion) detailError.value = message(cause, "量化任务详情加载失败");
  } finally {
    if (version === detailVersion) {
      detailPending = false;
      detailBusy.value = false;
    }
  }
}

async function selectJob(job: QuantJob, focus = false): Promise<void> {
  if (!canView.value) return;
  selectedId.value = job.jobId;
  detail.value = job;
  section.value = sectionFor(job);
  rowPage.value = 1;
  resetRows();
  void loadDetail(true);
  if (focus) {
    await nextTick();
    detailPanel.value?.focus({ preventScroll: true });
    detailPanel.value?.scrollIntoView({ block: "nearest" });
  }
}

async function openRelatedTask(jobId: string): Promise<void> {
  const source = selectedId.value;
  try {
    const linked = await getQuantJob(jobId);
    if (selectedId.value === source) void selectJob(linked, true);
  } catch (cause) {
    if (selectedId.value === source) detailError.value = message(cause, "关联任务读取失败");
  }
}

function changeSection(key: QuantSection): void {
  if (section.value === key) return;
  section.value = key;
  rowPage.value = 1;
  resetRows();
  void loadRows();
}

function changeRowPage(page: number): void {
  if (rowPage.value === page) return;
  rowPage.value = page;
  void loadRows();
}

function changeFilter(): void {
  resetWorkspace();
}

function changeTaskHistory(all: boolean): void {
  if (all === fullTaskHistory.value) return;
  fullTaskHistory.value = all;
  query.status = undefined;
  changeFilter();
}

function viewFailedTasks(): void {
  query.status = "FAILED";
  changeFilter();
}

function switchTab(tab: WorkspaceTab): void {
  if (tab === workspaceTab.value) return;
  workspaceTab.value = tab;
  query.kind = undefined;
  query.status = undefined;
  resetWorkspace();
}

function switchCoverage(view: CoverageView): void {
  if (coverageView.value === view) return;
  coverageView.value = view;
  if (!submitting.value) submissionError.value = "";
  resetWorkspace();
}

function resetWorkspace(): void {
  ++listVersion;
  ++detailVersion;
  listPending = false;
  detailPending = false;
  listBusy.value = false;
  detailBusy.value = false;
  selectedId.value = "";
  detail.value = undefined;
  jobs.value = [];
  total.value = 0;
  listError.value = "";
  detailError.value = "";
  query.pageNum = 1;
  resetRows();
  void loadList();
}

function openCandidates(): void {
  if (!detail.value || detail.value.quality === "UNAVAILABLE") return;
  homeJobId.value = detail.value.jobId;
  switchTab("overnight");
}

function openFundamentalsCollection(job: QuantJob): void {
  switchTab("tasks");
  void selectJob(job, true);
}

async function collectFundamentals(symbol: string): Promise<void> {
  const current = fundamentalsCollections.value[symbol];
  if (!canRun.value || current?.pending || active(current?.job)) return;
  const requestId = fundamentalsRequestIds.get(symbol) ?? quantRequestId();
  fundamentalsRequestIds.set(symbol, requestId);
  fundamentalsCollections.value[symbol] = { pending: true };
  try {
    const job = await createQuantJob({ kind: "COLLECT", parameters: { dataType: "FUNDAMENTALS", assetType: "STOCK", symbol }, requestId });
    fundamentalsRequestIds.delete(symbol);
    fundamentalsCollections.value[symbol] = { job };
  } catch (cause) {
    fundamentalsCollections.value[symbol] = { error: message(cause, "基本面采集申请提交失败，请重试") };
  }
}

async function refreshFundamentalsCollection(symbol: string, job: QuantJob): Promise<void> {
  if (fundamentalsRefreshes.has(job.jobId)) return;
  fundamentalsRefreshes.add(job.jobId);
  try {
    const updated = await getQuantJob(job.jobId);
    if (fundamentalsCollections.value[symbol]?.job?.jobId === job.jobId) fundamentalsCollections.value[symbol] = { job: updated };
  } catch {
    if (fundamentalsCollections.value[symbol]?.job?.jobId === job.jobId) {
      fundamentalsCollections.value[symbol] = { job, error: "入库任务状态暂不可读取" };
    }
  } finally {
    fundamentalsRefreshes.delete(job.jobId);
  }
}

function refresh(): void {
  if (workspaceTab.value === "overnight") {
    homeRevision.value += 1;
    return;
  }
  if (coverageReader.value) {
    coveragePanel.value?.reload();
    return;
  }
  void loadList();
  void loadDetail(true);
}

function openForm(kind: QuantManualJobKind = "RESEARCH", resultJobId?: string, symbol?: string, strategy?: QuantStrategy): void {
  if (!canRun.value || submitting.value) return;
  submissionError.value = "";
  formKind.value = kind;
  initialResearchDate.value = workspaceTab.value === "overnight" ? homeResearchDate.value : quantResearchDate(detail.value);
  initialResearchDate.value ??= quantResearchDate(submitted.value);
  sourceJobId.value = resultJobId;
  sourceSymbol.value = symbol;
  sourceStrategy.value = strategy;
  formOpen.value = true;
}

async function refreshAiCard(key: string, job: QuantJob): Promise<void> {
  if (aiRefreshes.has(job.jobId)) return;
  aiRefreshes.add(job.jobId);
  try {
    const updated = await getQuantJob(job.jobId);
    if (aiCards.value[key]?.job.jobId === job.jobId) aiCards.value[key] = { job: updated };
  } catch {
    if (aiCards.value[key]?.job.jobId === job.jobId) aiCards.value[key] = { job, error: "解读状态暂不可读取，稍后重试" };
  } finally {
    aiRefreshes.delete(job.jobId);
  }
}

function keepResearchSelection(job: QuantJob, explicit: boolean): void {
  homeResearchDate.value = quantResearchDate(job);
  if (explicit) homeJobId.value = job.jobId;
}

function replay(): void {
  const job = detail.value;
  if (!job || job.status !== "SUCCEEDED" || (job.kind !== "RESEARCH" && job.kind !== "TAIL_RESEARCH")
    || job.result?.replayable !== true) return;
  void submit({ kind: job.kind, parameters: { replayJobId: job.jobId } });
}

async function submit(draft: QuantDraft | QuantReplayDraft): Promise<void> {
  if (!canRun.value || submitting.value) return;
  const replayJobId = "replayJobId" in draft.parameters ? draft.parameters.replayJobId : "";
  const signature = JSON.stringify(draft);
  if (retry?.signature !== signature) retry = { signature, requestId: quantRequestId() };
  submitting.value = true;
  if (replayJobId) {
    replayPendingId.value = replayJobId;
    replayFailure.value = undefined;
  } else {
    submissionError.value = "";
  }
  try {
    const response = await createQuantJob({ ...draft, requestId: retry.requestId });
    const result = draft.kind === "RESEARCH" && "asOf" in draft.parameters
      ? { ...response, researchDate: response.researchDate ?? draft.parameters.asOf }
      : response;
    retry = undefined;
    submitted.value = result;
    if (draft.kind === "AI_ANALYSIS") {
      const { resultJobId, symbol, strategy } = draft.parameters;
      if (symbol && strategy) {
        const key = quantAiCardKey(resultJobId, symbol, strategy);
        aiCards.value[key] = { job: result };
        if (active(result)) void refreshAiCard(key, result);
      }
    }
    if (draft.kind === "RESEARCH") keepResearchSelection(result, true);
    homeRevision.value += 1;
    formOpen.value = false;
    query.kind = undefined;
    query.status = undefined;
    query.pageNum = 1;
    if (canView.value && workspaceTab.value !== "overnight") {
      if (coverageReader.value || (scopedKind.value && scopedKind.value !== result.kind)) switchTab("tasks");
      void selectJob(result);
      void loadList();
    }
  } catch (cause) {
    if (replayJobId) {
      replayFailure.value = { jobId: replayJobId, message: message(cause, "重跑申请失败，请重试") };
    } else {
      submissionError.value = message(cause, "申请提交失败，请重试");
    }
  } finally {
    replayPendingId.value = "";
    submitting.value = false;
  }
}

watch(canView, (allowed) => {
  if (allowed) {
    void loadList();
    return;
  }
  ++listVersion;
  ++detailVersion;
  jobs.value = [];
  total.value = 0;
  selectedId.value = "";
  detail.value = undefined;
  listPending = false;
  detailPending = false;
  listBusy.value = false;
  detailBusy.value = false;
  listError.value = "";
  detailError.value = "";
  resetRows();
}, { immediate: true });
watch(canRun, (allowed) => { if (!allowed) formOpen.value = false; });

let poll: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  poll = setInterval(() => {
    if (document.hidden) return;
    if (workspaceTab.value === "overnight") {
      if (canView.value) {
        for (const [key, { job }] of Object.entries(aiCards.value)) {
          if (active(job)) void refreshAiCard(key, job);
        }
      }
      if (!canRun.value) return;
      for (const [symbol, { job }] of Object.entries(fundamentalsCollections.value)) {
        if (job && active(job)) void refreshFundamentalsCollection(symbol, job);
      }
      return;
    }
    if (!(active(detail.value) || jobs.value.some(active))) return;
    if (!listPending) void loadList(true);
    if (active(detail.value) && !detailPending) void loadDetail(false, true);
  }, 5000);
});
onUnmounted(() => {
  clearInterval(poll);
  ++listVersion;
  ++detailVersion;
  ++rowsVersion;
});
</script>

<template>
  <section class="quant-page" aria-labelledby="quant-page-title">
    <header class="quant-page-heading">
      <div>
        <h1 id="quant-page-title" class="page-title">量化研究</h1>
      </div>
      <div class="quant-actions">
        <el-button v-if="canView" :icon="Refresh" :loading="listBusy" @click="refresh">刷新</el-button>
        <el-button v-if="canRun && workspaceTab === 'backtest'" type="primary" :icon="Plus" @click="openForm('BACKTEST')">新建隔夜回测</el-button>
        <el-dropdown v-if="canRun" trigger="click">
          <el-button>更多操作</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="openForm('RESEARCH')">自定义研究</el-dropdown-item>
              <el-dropdown-item v-if="workspaceTab !== 'backtest'" @click="openForm('BACKTEST')">新建隔夜回测</el-dropdown-item>
              <el-dropdown-item @click="openForm('COLLECT')">补齐数据</el-dropdown-item>
              <el-dropdown-item v-if="workspaceTab === 'tasks'" @click="openForm('AI_ANALYSIS')">新建 AI 解读</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>

    <el-alert
      v-if="submitted" type="success" show-icon :closable="false"
      :title="quantResearchDate(submitted) ? '已提交 ' + quantResearchDate(submitted) + ' 的盘后研究申请' : '已提交' + QUANT_KINDS[submitted.kind] + '申请'"
      :description="canView ? undefined : submitted.jobId"
    />
    <nav v-if="canView" class="quant-tabs" aria-label="量化研究视图">
      <el-button v-for="tab in tabs" :key="tab.key" text :aria-pressed="workspaceTab === tab.key" @click="switchTab(tab.key)">{{ tab.label }}</el-button>
    </nav>
    <nav v-if="canView && workspaceTab === 'coverage'" class="quant-tabs" aria-label="覆盖类型">
      <el-button v-for="view in coverageViews" :key="view.key" text :aria-pressed="coverageView === view.key" @click="switchCoverage(view.key)">{{ view.label }}</el-button>
    </nav>
    <div v-if="!canView" class="quant-no-access page-panel" role="status">当前账号没有量化任务查看权限。</div>
    <QuantOvernight
      v-else-if="workspaceTab === 'overnight'" :can-run="canRun" :revision="homeRevision" :job-id="homeJobId"
      :ai-cards="aiCards" @selection="keepResearchSelection" @records="switchTab('tasks')"
      :fundamentals-collections="fundamentalsCollections" @collect-fundamentals="collectFundamentals" @collection-record="openFundamentalsCollection"
      @custom-research="openForm()" @analyze="(id, symbol, strategy) => openForm('AI_ANALYSIS', id, symbol, strategy)"
    />
    <QuantCoverageAudit v-else-if="coverageReader && coverageView === 'audit'" ref="coveragePanel" :can-run="canRun" @tasks="switchTab('tasks')" />
    <QuantMinuteArchive
      v-else-if="coverageReader && coverageView === 'minutes'" ref="coveragePanel" :can-run="canRun"
      :submitting="submitting" :submission-error="submissionError" @collect="submit"
    />
    <div v-else class="quant-workspace">
      <section class="page-panel quant-jobs" aria-labelledby="quant-list-title">
        <div class="quant-list-heading"><h2 id="quant-list-title">{{ scopedKind ? QUANT_KINDS[scopedKind] : "研究任务" }}</h2><span>{{ total }} 项</span></div>
        <div v-if="workspaceTab === 'tasks'" class="quant-task-views" role="group" aria-label="任务记录视图">
          <el-button text :aria-pressed="!fullTaskHistory" @click="changeTaskHistory(false)">精简记录</el-button>
          <el-button text :aria-pressed="fullTaskHistory" @click="changeTaskHistory(true)">全部记录</el-button>
          <el-button v-if="query.status !== 'FAILED'" link type="primary" @click="viewFailedTasks">查看失败</el-button>
        </div>
        <div class="quant-filters">
          <el-select size="large" v-if="!scopedKind" v-model="query.kind" clearable placeholder="全部类型" aria-label="筛选任务类型" @change="changeFilter">
            <el-option v-for="(label, key) in QUANT_KINDS" :key="key" :label="label" :value="key" />
          </el-select>
          <el-select size="large" v-model="query.status" clearable placeholder="全部状态" aria-label="筛选任务状态" @change="changeFilter">
            <el-option v-for="(label, key) in QUANT_STATUSES" :key="key" :label="label" :value="key" />
          </el-select>
        </div>
        <p v-if="listError" class="quant-panel-error" role="alert">{{ listError }} <el-button text @click="loadList()">重试</el-button></p>
        <ul v-loading="listBusy" class="quant-job-list" aria-label="任务列表">
          <li v-for="job in jobs" :key="job.jobId">
            <el-button class="quant-job-link" :aria-current="selectedId === job.jobId ? 'true' : undefined" :title="job.jobId" @click="selectJob(job, true)">
              <span class="quant-job-label">
                <strong>{{ quantJobLabel(job) }}</strong>
                <span v-if="quantResearchDate(job)">研究日 <time :datetime="quantResearchDate(job)">{{ quantResearchDate(job) }}</time></span>
                <time v-else :datetime="job.createdAt">{{ formatQuantTime(job.createdAt) }}</time>
                <span v-if="job.kind === 'TAIL_RESEARCH' && job.result?.repairedFromJobId">补证版</span>
                <span v-if="job.kind === 'TAIL_RESEARCH' && typeof job.result?.signalAt === 'string'">发布 {{ formatQuantTime(job.result.signalAt) }}</span>
              </span>
              <span class="quant-job-tags">
                <el-tag size="small" :type="job.status === 'FAILED' ? 'danger' : job.status === 'SUCCEEDED' ? 'success' : 'info'">{{ QUANT_STATUSES[job.status] }}</el-tag>
                <el-tag v-if="job.quality && qualityText[job.quality]" size="small" effect="plain" :type="['LIMITED', 'UNAVAILABLE'].includes(job.quality) ? 'warning' : 'info'">数据{{ qualityText[job.quality] }}</el-tag>
              </span>
            </el-button>
          </li>
          <li v-if="!jobs.length && !listBusy && !listError" class="quant-empty">暂无符合条件的量化任务</li>
        </ul>
        <el-pagination
          v-if="total > query.pageSize" :current-page="query.pageNum" :page-size="query.pageSize" :total="total"
          :pager-count="5" layout="prev, pager, next" class="quant-list-pagination"
          @current-change="query.pageNum = $event; loadList()"
        />
      </section>

      <div ref="detailPanel" tabindex="-1" class="page-panel quant-result-panel" aria-label="任务详情" :aria-busy="detailBusy">
        <p v-if="detailError" class="quant-panel-error" role="alert">{{ detailError }} <el-button text @click="loadDetail(true)">重试</el-button></p>
        <el-button v-if="workspaceTab === 'tasks' && detail?.kind === 'RESEARCH' && detail.status === 'SUCCEEDED' && detail.quality !== 'UNAVAILABLE'" link type="primary" class="quant-open-result" @click="openCandidates">在隔夜候选中查看</el-button>
        <QuantJobResult
          v-if="detail" :job="detail" :rows="rows" :total="rowsTotal" :page="rowPage" :page-size="ROW_PAGE_SIZE"
          :section="section" :phase-mode="phaseMode" :rows-busy="rowsBusy" :rows-error="rowsError" :can-run="canRun" @analyze="openForm('AI_ANALYSIS', $event)"
          :replay-busy="replayPendingId === detail.jobId" :replay-error="replayFailure?.jobId === detail.jobId ? replayFailure.message : ''"
          @replay="replay" @custom-research="openForm()" @section-change="changeSection" @page-change="changeRowPage"
          @reload-rows="loadRows" @related-task="openRelatedTask"
        />
        <div v-else-if="!detailError" class="quant-placeholder" role="status">
          <el-icon :size="25"><DataAnalysis /></el-icon>
          <p>{{ detailBusy ? "正在读取任务详情…" : "选择任务查看研究结果" }}</p>
        </div>
      </div>
    </div>

    <el-drawer
      v-if="canRun" v-model="formOpen" destroy-on-close :title="formKind === 'BACKTEST' ? '新建隔夜回测' : formKind === 'RESEARCH' ? '自定义研究' : '新建量化申请'"
      size="min(540px, 95vw)" :close-on-click-modal="!submitting" :close-on-press-escape="!submitting" :show-close="!submitting"
    >
      <QuantJobForm
        :busy="submitting" :server-error="submissionError" :initial-kind="formKind" :initial-research-date="initialResearchDate"
        :source-job-id="sourceJobId" :source-symbol="sourceSymbol" :source-strategy="sourceStrategy" @submit="submit" @cancel="formOpen = false"
      />
    </el-drawer>
  </section>
</template>

<style scoped>
.quant-page { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-width: 0; }
.quant-page-heading, .quant-list-heading { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.quant-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.quant-actions .el-button { margin: 0; min-height: 44px; }
.quant-tabs { display: flex; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid var(--color-border); }
.quant-tabs .el-button { min-height: 44px; margin: 0; padding: 6px 12px; border: 0; background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.quant-tabs .el-button[aria-pressed="true"] { color: var(--color-primary); font-weight: 650; box-shadow: inset 0 -2px var(--color-primary); }
.quant-tabs .el-button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.quant-open-result { justify-self: start; }
.quant-workspace { display: grid; grid-template-columns: minmax(265px, 0.78fr) minmax(0, 1.9fr); gap: 16px; align-items: start; }
.quant-jobs, .quant-result-panel, .quant-no-access { padding: 16px; min-width: 0; }
.quant-jobs, .quant-result-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.quant-task-views { display: flex; flex-wrap: wrap; gap: 4px; }
.quant-task-views .el-button { min-height: 44px; margin: 0; }
.quant-task-views .el-button[aria-pressed="true"] { color: var(--color-primary); font-weight: 650; box-shadow: inset 0 -2px var(--color-primary); }
.quant-list-heading h2 { font-size: 17px; margin: 0; }
.quant-list-heading span, .quant-job-label time, .quant-job-label > span { color: var(--color-text-secondary); font-size: 13px; }
.quant-panel-error { margin: 0; }
.quant-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.quant-job-list { list-style: none; display: grid; gap: 4px; min-width: 0; margin: 0; padding: 0; }
.quant-job-link { display: flex; min-height: 60px; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; width: 100%; height: auto; text-align: left; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); cursor: pointer; }
.quant-job-link > :deep(span) { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.quant-job-link:hover, .quant-job-link[aria-current="true"] { background: var(--color-primary-soft); border-color: var(--color-primary); }
.quant-job-link[aria-current="true"] { box-shadow: inset 3px 0 var(--color-primary); }
.quant-job-label { display: grid; gap: 2px; min-width: 0; line-height: 1.35; }
.quant-job-label strong { font-size: 14px; }
.quant-job-tags { display: flex; flex-wrap: wrap; justify-content: end; gap: 4px; }
.quant-panel-error { padding: 8px 10px; background: var(--color-surface-subtle); border-radius: var(--radius-sm); color: var(--color-danger); font-size: 13px; overflow-wrap: anywhere; }
.quant-list-pagination { justify-content: center; }
.quant-empty, .quant-placeholder { color: var(--color-text-secondary); font-size: 14px; }
.quant-empty { text-align: center; padding: 18px 8px; }
.quant-placeholder { min-height: 170px; display: grid; gap: 4px; align-content: center; justify-items: center; }
.quant-placeholder p { margin: 0; }
.quant-read-panel { display: grid; gap: 12px; min-width: 0; padding: 16px; }
.quant-read-panel :deep(.quant-read-heading),
.quant-read-panel :deep(.quant-read-actions) { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0; }
.quant-read-panel :deep(.quant-read-heading h2) { margin: 0; font-size: 17px; }
.quant-read-panel :deep(.quant-read-heading span),
.quant-read-panel :deep(.quant-read-empty) { color: var(--color-text-secondary); font-size: 14px; }
.quant-read-panel :deep(.quant-read-filters) { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; }
.quant-read-panel :deep(.quant-read-field) { display: grid; gap: 4px; width: min(156px, 100%); font-size: 13px; }
.quant-read-panel :deep(.quant-read-field .el-date-editor) { width: 100%; }
.quant-read-panel :deep(.el-button) { min-height: 44px; margin: 0; }
.quant-read-panel :deep(.quant-read-pagination) { justify-content: end; }
.quant-read-panel :deep(.quant-read-error) { margin: 0; color: var(--color-danger); overflow-wrap: anywhere; }
.quant-read-panel :deep(.quant-read-empty) { margin: 0; padding: 14px 0; }
.quant-read-panel :deep(.quant-read-facts) { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 0; }
.quant-read-panel :deep(.quant-read-facts dt) { color: var(--color-text-secondary); font-size: 13px; }
.quant-read-panel :deep(.quant-read-facts dd) { margin: 2px 0 0; font-weight: 600; }
@media (max-width: 1023px) { .quant-workspace { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 520px) {
  .quant-page-heading { flex-wrap: wrap; gap: 4px 8px; }
  .quant-page-heading .page-title { font-size: 20px; }
  .quant-actions { gap: 4px; }
  .quant-actions .el-button { padding-inline: 8px; }
  .quant-jobs, .quant-result-panel, .quant-no-access, .quant-read-panel { padding: 12px; }
}
</style>
