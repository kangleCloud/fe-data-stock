<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";

import { getQuantJobs, getQuantRows } from "@/api/quant";
import type { QuantTailCandidate, QuantTailComparison, QuantTailObservation, QuantTailResearchJob } from "@/types/quant";
import {
  formatQuantSecurityName, formatQuantTime, QUANT_STATUSES, QUANT_TAIL_COMPARISON_GROUP_LABELS,
  QUANT_TAIL_COMPARISON_STATUS_LABELS, QUANT_TAIL_DECISION_LABELS, QUANT_TAIL_MARKET_LABELS, QUANT_TAIL_PATTERN_LABELS,
} from "@/utils/quant";

const props = defineProps<{ sourceJobId: string; revision: number }>();
const emit = defineEmits<{ availability: [linked: boolean] }>();

const PAGE_SIZE = 20;
const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const signedPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
const referenceLabels: Record<QuantTailObservation, string> = {
  dailyReturn: "日涨幅", volumeRatio: "量比", turnoverRate: "换手率", floatMarketCap: "流通市值",
};

const job = shallowRef<QuantTailResearchJob>();
const jobBusy = ref(false);
const jobError = ref("");
const rows = shallowRef<QuantTailCandidate[]>([]);
const page = ref(1);
const total = ref(0);
const rowsBusy = ref(false);
const rowsError = ref("");
const comparisons = shallowRef<QuantTailComparison[]>([]);
const comparisonBusy = ref(false);
const comparisonError = ref("");

let batch: AbortController | undefined;
let rowsVersion = 0;
let comparisonVersion = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const result = computed(() => job.value?.result);
const inFlight = computed(() => job.value?.status === "QUEUED" || job.value?.status === "RUNNING");
const marketLabel = computed(() => result.value?.marketStatus ? QUANT_TAIL_MARKET_LABELS[result.value.marketStatus] : "—");
const reasons = computed(() => Array.from(new Set(result.value?.reasons ?? [])));
const nextTradeDate = computed(() => comparisons.value.find((row) => row.nextTradeDate)?.nextTradeDate);
const canRefreshComparison = computed(() => comparisons.value.some((row) => row.status === "PENDING" || row.status === "LIMITED"));

function number(value: number | null | undefined, formatter = integer): string {
  return typeof value === "number" && Number.isFinite(value) ? formatter.format(value) : "—";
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

function resetResult(): void {
  ++rowsVersion;
  ++comparisonVersion;
  rows.value = [];
  page.value = 1;
  total.value = 0;
  rowsBusy.value = false;
  rowsError.value = "";
  comparisons.value = [];
  comparisonBusy.value = false;
  comparisonError.value = "";
}

async function loadJob(): Promise<void> {
  const signal = batch?.signal;
  if (!signal || signal.aborted || jobBusy.value) return;
  jobBusy.value = true;
  jobError.value = "";
  try {
    const pageResult = await getQuantJobs<QuantTailResearchJob>({
      kind: "TAIL_RESEARCH", sourceJobId: props.sourceJobId, pageNum: 1, pageSize: 1,
    }, signal);
    if (signal.aborted) return;
    const previous = job.value;
    const child = pageResult.list.find((item) => item.kind === "TAIL_RESEARCH");
    if (previous?.jobId !== child?.jobId) resetResult();
    job.value = child;
    emit("availability", Boolean(child));
    if (child?.status === "SUCCEEDED" && (previous?.jobId !== child.jobId || previous.status !== child.status)) {
      void loadRows();
      void loadComparison();
    }
  } catch (cause) {
    if (!signal.aborted) jobError.value = message(cause, "尾盘联合任务读取失败");
  } finally {
    if (!signal.aborted) jobBusy.value = false;
  }
}

async function loadRows(): Promise<void> {
  const signal = batch?.signal;
  const currentJob = job.value;
  if (!signal || signal.aborted || currentJob?.status !== "SUCCEEDED") return;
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
  if (!signal || signal.aborted || comparisonBusy.value || currentJob?.status !== "SUCCEEDED") return;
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

watch(() => props.sourceJobId, (_, __, onCleanup) => {
  const controller = new AbortController();
  batch = controller;
  onCleanup(() => controller.abort());
  job.value = undefined;
  jobBusy.value = false;
  jobError.value = "";
  resetResult();
  emit("availability", false);
  void loadJob();
}, { immediate: true });

watch(() => props.revision, () => {
  void loadJob();
  if (job.value?.status === "SUCCEEDED") {
    void loadRows();
    void loadComparison();
  }
});

onMounted(() => {
  timer = setInterval(() => {
    if (!document.hidden && inFlight.value) void loadJob();
  }, 5000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <section class="tail-research" aria-label="尾盘联合排名" :aria-busy="jobBusy && !job">
    <section class="page-panel tail-card" aria-labelledby="tail-ranking-title">
      <header class="tail-heading">
        <h2 id="tail-ranking-title">尾盘联合排名</h2>
        <span v-if="result?.signalAt">发布时间 <time :datetime="result.signalAt">{{ formatQuantTime(result.signalAt) }}</time></span>
      </header>
      <p v-if="jobError" role="alert" class="tail-warning">{{ jobError }} <el-button link type="primary" class="tail-action" @click="loadJob">重试</el-button></p>
      <p v-if="!job && jobBusy" role="status">正在读取联合研究任务…</p>
      <p v-else-if="!job && !jobError" role="status">所选研究批次暂无尾盘联合研究。</p>
      <p v-else-if="inFlight && job" role="status">联合研究{{ QUANT_STATUSES[job.status] }}</p>
      <p v-else-if="job?.status === 'FAILED'" role="alert" class="tail-warning">{{ job.error || "联合研究执行失败" }}</p>
      <template v-else-if="job?.status === 'SUCCEEDED'">
        <dl class="tail-summary" aria-label="市场及联合入选概况">
          <div><dt>市场判断</dt><dd>{{ marketLabel }}</dd></div>
          <div><dt>沪深 300 涨跌幅</dt><dd>{{ number(result?.benchmarkReturn, signedPercent) }}</dd></div>
          <div v-if="result?.shanghaiReturn != null"><dt>上证指数涨跌幅</dt><dd>{{ number(result.shanghaiReturn, signedPercent) }}</dd></div>
          <div><dt>主板上涨 / 下跌</dt><dd>{{ number(result?.upCount) }} / {{ number(result?.downCount) }}</dd></div>
          <div><dt>主板待核验</dt><dd>{{ number(result?.unknownCount) }}</dd></div>
          <div><dt>联合入选</dt><dd>{{ number(result?.selectedCount) }}</dd></div>
        </dl>
        <ul v-if="reasons.length || job.quality === 'LIMITED' || job.quality === 'UNAVAILABLE'" class="tail-warning" aria-label="联合研究数据说明">
          <li v-if="job.quality === 'LIMITED'">数据覆盖受限。</li>
          <li v-if="job.quality === 'UNAVAILABLE'">联合研究数据不可用。</li>
          <li v-for="reason in reasons" :key="reason">{{ reason }}</li>
        </ul>
        <div :aria-busy="rowsBusy">
          <p v-if="rowsError" class="tail-warning" role="alert">{{ rowsError }} <el-button link type="primary" class="tail-action" @click="loadRows">重试</el-button></p>
          <p v-else-if="rowsBusy" role="status">正在读取联合候选…</p>
          <p v-else-if="!rows.length && job.quality !== 'UNAVAILABLE' && result?.marketStatus !== 'WEAK'" role="status">
            {{ result?.marketStatus === "UNVERIFIED" || job.quality === "LIMITED" ? "证据不足，暂无可确认的联合候选。" : "该批次没有符合联合条件的候选。" }}
          </p>
          <p v-else-if="rows.length && result?.selectedCount === 0" role="status">该批次无联合入选，表内列明各标的结论。</p>
          <div v-if="rows.length" class="tail-scroll" role="region" aria-label="尾盘联合候选表" tabindex="0">
            <table>
              <thead>
                <tr>
                  <th scope="col">联合排名</th><th scope="col">原短期排名</th><th scope="col">证券</th><th scope="col">申万一级行业</th>
                  <th scope="col">已核验同业上涨（剔除该股）</th><th scope="col">较行业超额</th><th scope="col">联合分</th>
                  <th scope="col">尾盘形态</th><th scope="col">结论及原因</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.symbol">
                  <td class="tail-number">{{ number(row.rank) }}</td><td class="tail-number">{{ number(row.shortRank) }}</td>
                  <th scope="row" class="tail-security">{{ formatQuantSecurityName(row.securityName) }} <span>{{ row.symbol }}</span></th>
                  <td>{{ row.industryName || row.industryCode || "—" }}</td>
                  <td class="tail-number">{{ peerLabel(row) }}<span v-if="row.peerUnknownCount" class="tail-context">{{ number(row.peerUnknownCount) }} 只待核验</span></td>
                  <td class="tail-number">{{ number(row.industryExcessReturn, signedPercent) }}</td>
                  <td class="tail-number">{{ number(row.score, decimal) }}</td><td>{{ row.pattern ? QUANT_TAIL_PATTERN_LABELS[row.pattern] : "—" }}</td>
                  <td class="tail-reason">
                    <strong>{{ QUANT_TAIL_DECISION_LABELS[row.decision] }}</strong><span v-if="row.reason">{{ row.reason }}</span>
                    <span v-if="row.industryTailReturn != null">行业尾盘 {{ number(row.industryTailReturn, signedPercent) }}</span>
                    <span v-if="row.supportPrice != null">参考支撑 {{ number(row.supportPrice, decimal) }} 元</span>
                    <ul v-if="row.referenceHits?.length" class="tail-reference-hits" aria-label="参考区间命中">
                      <li v-for="hit in row.referenceHits" :key="hit">{{ observationLabel(hit, row.observationMetrics?.[hit]) }}</li>
                    </ul>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <el-pagination
            v-if="total > PAGE_SIZE" :current-page="page" :page-size="PAGE_SIZE" :total="total" :pager-count="5"
            layout="prev, pager, next" aria-label="联合候选分页" @current-change="changePage"
          />
        </div>
      </template>
    </section>

    <section v-if="job?.status === 'SUCCEEDED'" class="page-panel tail-card" aria-labelledby="tail-comparison-title" :aria-busy="comparisonBusy">
      <header class="tail-heading">
        <h2 id="tail-comparison-title">次日对照</h2>
        <span v-if="nextTradeDate">交易日 <time :datetime="nextTradeDate">{{ nextTradeDate }}</time></span>
        <el-button v-if="canRefreshComparison && !comparisonError" link type="primary" class="tail-action" :disabled="comparisonBusy" @click="loadComparison">刷新对照</el-button>
      </header>
      <p v-if="comparisonError" class="tail-warning" role="alert">{{ comparisonError }} <el-button link type="primary" class="tail-action" @click="loadComparison">重试</el-button></p>
      <p v-else-if="comparisonBusy && !comparisons.length" role="status">正在读取次日对照…</p>
      <p v-else-if="!comparisons.length" role="status">暂无次日对照结果。</p>
      <div v-if="comparisons.length" class="tail-scroll" role="region" aria-label="次日三组对照表" tabindex="0">
        <table>
          <thead>
            <tr>
              <th scope="col">对照组</th><th scope="col">有效样本 / 候选</th><th scope="col">开盘溢价中位数</th>
              <th scope="col">正开盘溢价比例</th><th scope="col">开盘至收盘平均收益</th><th scope="col">状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in comparisons" :key="row.group">
              <th scope="row">{{ QUANT_TAIL_COMPARISON_GROUP_LABELS[row.group] }}</th>
              <td class="tail-number">{{ number(row.sampleCount) }} / {{ number(row.candidateCount) }}</td>
              <td class="tail-number">{{ number(row.medianOpenPremium, signedPercent) }}</td>
              <td class="tail-number">{{ number(row.positiveOpenRate, percent) }}</td>
              <td class="tail-number">{{ number(row.meanOpenToCloseReturn, signedPercent) }}</td>
              <td class="tail-reason"><strong>{{ QUANT_TAIL_COMPARISON_STATUS_LABELS[row.status] }}</strong><span v-if="row.reason">{{ row.reason }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<style scoped>
.tail-research, .tail-card { display: grid; gap: 12px; min-width: 0; }
.tail-card { padding: 14px; color: var(--color-text); }
.tail-card :is(h2, p, dl) { margin: 0; }
.tail-card h2 { font-size: 17px; }
.tail-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.tail-heading > span, .tail-summary dt, .tail-reason span, .tail-security span, .tail-context { color: var(--color-text-secondary); font-size: 13px; }
.tail-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 120px), 1fr)); gap: 8px 16px; }
.tail-summary dd { margin: 3px 0 0; font-weight: 650; }
.tail-warning { border-inline-start: 3px solid var(--color-warning); background: var(--color-warning-soft, var(--color-surface-subtle)); padding: 7px 10px; margin: 0; }
ul.tail-warning { padding-inline-start: 28px; }
.tail-scroll { overflow-x: auto; }
.tail-scroll:focus-visible, .tail-action:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.tail-scroll table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tail-scroll :is(th, td) { padding: 8px 9px; text-align: start; vertical-align: top; border-bottom: 1px solid var(--color-border); }
.tail-scroll thead th { background: var(--color-surface-subtle); white-space: nowrap; }
.tail-scroll .tail-number { white-space: nowrap; font-variant-numeric: tabular-nums; }
.tail-security { min-width: 92px; overflow-wrap: anywhere; }
.tail-security span, .tail-reason span, .tail-context { display: block; }
.tail-reason { min-width: 152px; overflow-wrap: anywhere; }
.tail-reference-hits { display: flex; flex-wrap: wrap; gap: 4px; list-style: none; margin: 5px 0 0; padding: 0; }
.tail-reference-hits li { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 1px 5px; background: var(--color-surface-subtle); }
.tail-action { min-height: 44px; }
.tail-card .el-pagination { margin-block-start: 8px; }
</style>
