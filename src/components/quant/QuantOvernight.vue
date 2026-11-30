<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

import { getQuantJob, getQuantJobs } from "@/api/quant";
import type { QuantJob, QuantRecord, QuantStrategy } from "@/types/quant";
import { formatQuantTime, QUANT_STATUSES, QUANT_STRATEGIES, readQuantSection, shanghaiDate } from "@/utils/quant";

const props = defineProps<{
  canRun: boolean;
  revision: number;
  jobId?: string;
  aiSubmission?: { job: QuantJob; resultJobId: string; symbol?: string };
}>();
const emit = defineEmits<{ analyze: [jobId: string, symbol: string]; records: [] }>();
const latest = ref<QuantJob>();
const history = ref<QuantJob[]>([]);
const selectedId = ref("");
const strategy = ref<QuantStrategy>("short");
const busy = ref(false);
const detailBusy = ref(false);
const listError = ref("");
const detailError = ref("");
const detail = ref<QuantJob>();
const rows = ref<QuantRecord[]>([]);
const factorRows = ref<QuantRecord[]>([]);
const factorsBusy = ref(false);
const factorsError = ref(false);
let factorsVersion = 0;
const selectedKey = ref("");
const showExcluded = ref(false);
const activePanel = ref<"factors" | "ai">("factors");
const narrow = ref(false);
const drawer = ref(false);
const drawerReady = ref(false);
const detailsEl = ref<HTMLElement>();
const aiJobs = ref<Record<string, QuantJob>>({});
const aiErrors = ref<Record<string, string>>({});
let listVersion = 0;
let detailVersion = 0;
let userSelected = false;
let timer: ReturnType<typeof setInterval> | undefined;
let media: MediaQueryList | undefined;
let rowTrigger: HTMLElement | undefined;

const labels: Record<string, string> = {
  return_5d: "5 日动量", relative_20d: "20 日相对强度", relative_60d: "60 日相对强度",
  relative_120d: "120 日相对强度", trend_60d: "60 日趋势", trend_120d: "120 日趋势",
  amount_20d: "20 日平均成交额（元）", volatility_20d: "20 日波动率", volatility_60d: "60 日波动率",
  zero_amount_days_20d: "20 日零成交天数",
};
const qualities: Record<string, string> = { AVAILABLE: "可用", COMPLETE: "完整", LIMITED: "受限", UNAVAILABLE: "不可用" };

function dateOf(job: QuantJob): string {
  if (typeof job.result?.asOf === "string") return job.result.asOf;
  // An in-flight job has no result date in the public API.
  return job.result && Number.isFinite(Date.parse(job.createdAt)) ? shanghaiDate(new Date(job.createdAt)) : "";
}

function isEvaluated(job: QuantJob): boolean {
  const input = job.result?.runInput;
  const parameters = input && typeof input === "object" && !Array.isArray(input) ? input.parameters : undefined;
  const asset = parameters && typeof parameters === "object" && !Array.isArray(parameters) ? parameters.assetType : undefined;
  return job.status === "SUCCEEDED" && job.quality !== "UNAVAILABLE" && asset !== "ETF"
    && Number(job.result?.candidateCount ?? 0) > 0;
}

function keyOf(row: QuantRecord): string {
  return [row.assetType, row.group, row.symbol].join(":");
}

function stateOf(row: QuantRecord): string {
  if (row.eligible === true) return "入选";
  return /(?:缺少|缺失|缺口|不可用|未核验|不足|不齐)/.test(String(row.reason ?? "")) ? "数据不足" : "未入选";
}

function objects(value: unknown): QuantRecord[] {
  return Array.isArray(value) ? value.filter((item): item is QuantRecord => item !== null && typeof item === "object" && !Array.isArray(item)) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function valueOf(value: unknown, percent = false): string {
  return typeof value === "number" && Number.isFinite(value)
    ? new Intl.NumberFormat("zh-CN", percent ? { style: "percent", maximumFractionDigits: 2 } : { maximumFractionDigits: 6 }).format(value)
    : "—";
}

function factorValue(factor: QuantRecord): string {
  return valueOf(factor.value, /^(return|relative|trend|volatility|drawdown)_/.test(String(factor.factor)));
}

function referenceText(reference: QuantRecord): string {
  return Object.values(reference).filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
}

function inFlight(job?: QuantJob): boolean { return job?.status === "QUEUED" || job?.status === "RUNNING"; }

const presentStrategies = computed(() => (Object.keys(QUANT_STRATEGIES) as QuantStrategy[])
  .filter((item) => rows.value.some((row) => row.strategy === item && row.assetType === "STOCK")));
const assessed = computed(() => rows.value.filter((row) => row.assetType === "STOCK" && row.strategy === strategy.value));
const admitted = computed(() => assessed.value.filter((row) => row.eligible === true)
  .sort((left, right) => Number(left.rank ?? Infinity) - Number(right.rank ?? Infinity)));
const excluded = computed(() => assessed.value.filter((row) => row.eligible !== true));
const selected = computed(() => assessed.value.find((row) => keyOf(row) === selectedKey.value));
const factors = computed(() => {
  const row = selected.value;
  if (!row) return [];
  const scored = objects(row.components);
  return scored.length ? scored : factorRows.value.filter((item) => keyOf(item) === keyOf(row));
});
const aiKey = computed(() => detail.value && selected.value ? detail.value.jobId + ":" + String(selected.value.symbol) : "");
const aiJob = computed(() => aiJobs.value[aiKey.value]);
const reasons = computed(() => strings(detail.value?.result?.reasons));
const latestNotice = computed(() => {
  const job = latest.value;
  if (!job || job.jobId === detail.value?.jobId || isEvaluated(job)) return "";
  const date = dateOf(job);
  const status = job.quality === "UNAVAILABLE" ? "数据不可用" : QUANT_STATUSES[job.status];
  return `最新盘后任务${date ? "（" + date + "）" : ""}${status}${detail.value ? "，当前显示 " + dateOf(detail.value) : ""}`;
});

async function loadDetail(id: string): Promise<void> {
  const version = ++detailVersion;
  const current = () => version === detailVersion;
  detailBusy.value = true;
  detailError.value = "";
  detail.value = undefined;
  rows.value = [];
  factorRows.value = [];
  factorsBusy.value = false;
  factorsError.value = false;
  selectedKey.value = "";
  drawer.value = false;
  try {
    const job = await getQuantJob(id);
    if (!current()) return;
    const candidates = await readQuantSection(id, "candidates", current);
    if (!current()) return;
    detail.value = job;
    if (!history.value.some((item) => item.jobId === id)) history.value = [...history.value, job];
    rows.value = candidates;
    if (presentStrategies.value.length && !presentStrategies.value.includes(strategy.value)) {
      strategy.value = presentStrategies.value[0]!;
    }
    selectDefault();
  } catch (cause) {
    if (current()) detailError.value = cause instanceof Error ? cause.message : "候选结果读取失败";
  } finally {
    if (current()) detailBusy.value = false;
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
    for (let pageNum = 2; !entries.some(isEvaluated) && (pageNum - 1) * 10 < first.total; pageNum += 1) {
      const page = await getQuantJobs({ kind: "RESEARCH", pageNum, pageSize: 10 });
      if (version !== listVersion) return;
      if (!page.list.length) break;
      entries.push(...page.list.filter((job) => job.kind === "RESEARCH"));
    }
    const loaded = entries.filter(isEvaluated);
    const shown = detail.value;
    history.value = shown && userSelected && !loaded.some((item) => item.jobId === shown.jobId) ? [...loaded, shown] : loaded;
    const best = history.value[0];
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
  if (selectedId.value) void loadDetail(selectedId.value);
}

function selectDefault(): void {
  const first = admitted.value[0] ?? excluded.value[0];
  selectedKey.value = first ? keyOf(first) : "";
  if (first && !objects(first.components).length) void loadFactors();
}

async function loadFactors(): Promise<void> {
  if (factorRows.value.length || factorsBusy.value || !detail.value) return;
  const version = detailVersion;
  const requestVersion = ++factorsVersion;
  factorsBusy.value = true;
  factorsError.value = false;
  try {
    const result = await readQuantSection(detail.value.jobId, "factors", () => version === detailVersion);
    if (version === detailVersion) factorRows.value = result;
  } catch {
    if (version === detailVersion) factorsError.value = true;
  } finally {
    if (requestVersion === factorsVersion) factorsBusy.value = false;
  }
}

function selectRow(row: QuantRecord, event: MouseEvent): void {
  selectedKey.value = keyOf(row);
  activePanel.value = "factors";
  if (!objects(row.components).length) void loadFactors();
  if (narrow.value) {
    rowTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    drawer.value = true;
  }
}

function restoreFocus(): void {
  if (rowTrigger?.isConnected) rowTrigger.focus({ preventScroll: true });
}

function changeStrategy(): void { showExcluded.value = false; selectDefault(); }

function updateNarrow(): void {
  narrow.value = media?.matches ?? false;
  if (!narrow.value) drawer.value = false;
}

async function refreshAi(key: string, job: QuantJob): Promise<void> {
  try {
    const updated = await getQuantJob(job.jobId);
    if (aiJobs.value[key]?.jobId === job.jobId) {
      aiJobs.value[key] = updated;
      delete aiErrors.value[key];
    }
  } catch {
    if (aiJobs.value[key]?.jobId === job.jobId) aiErrors.value[key] = "解读状态暂不可读取，稍后重试";
  }
}

watch(() => props.aiSubmission, (value) => {
  if (!value?.symbol) return;
  const key = value.resultJobId + ":" + value.symbol;
  aiJobs.value[key] = value.job;
  delete aiErrors.value[key];
  if (inFlight(value.job)) void refreshAi(key, value.job);
}, { immediate: true });
watch(() => props.revision, () => void loadHistory());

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
    for (const [key, job] of Object.entries(aiJobs.value)) {
      if (inFlight(job)) void refreshAi(key, job);
    }
  }, 5000);
});
onUnmounted(() => {
  listVersion += 1;
  detailVersion += 1;
  clearInterval(timer);
  media?.removeEventListener?.("change", updateNarrow);
});
</script>

<template>
  <section class="overnight" aria-label="隔夜候选">
    <div class="overnight-filters">
      <label>研究日期
        <select v-model="selectedId" :disabled="!history.length" @change="selectBatch">
          <option disabled value="">选择盘后批次</option>
          <option v-for="item in history" :key="item.jobId" :value="item.jobId">{{ dateOf(item) }} · {{ formatQuantTime(item.createdAt) }}</option>
        </select>
      </label>
      <label>策略周期
        <select v-model="strategy" @change="changeStrategy">
          <option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <span class="overnight-scope">沪深主板</span>
    </div>
    <p v-if="latestNotice" class="overnight-warning" role="status">{{ latestNotice }}</p>
    <p v-if="listError || detailError" class="overnight-warning" role="alert">
      {{ listError || detailError }}
      <button type="button" class="overnight-button" @click="detailError && selectedId ? loadDetail(selectedId) : loadHistory()">重试</button>
    </p>
    <template v-if="detail">
      <dl class="overnight-summary">
        <div class="page-panel"><dt>候选标的</dt><dd>{{ admitted.length }}</dd></div>
        <div class="page-panel"><dt>已评估</dt><dd>{{ assessed.length }}</dd></div>
        <div class="page-panel"><dt>数据质量</dt><dd>{{ qualities[detail.quality ?? ""] ?? "—" }}</dd></div>
      </dl>
      <ul v-if="reasons.length" class="overnight-warning" aria-label="结果质量说明">
        <li v-for="reason in reasons" :key="reason">{{ reason }}</li>
      </ul>
      <div class="overnight-layout">
        <section class="page-panel overnight-card" aria-label="候选列表">
          <h2>隔夜候选</h2>
          <p v-if="!admitted.length" role="status">{{ assessed.length ? "无合格候选" : "该批次没有此策略的评估结果" }}</p>
          <div class="overnight-scroll">
            <table v-if="admitted.length || (showExcluded && excluded.length)">
              <thead><tr><th scope="col">排名</th><th scope="col">证券代码</th><th scope="col">综合分</th><th scope="col">状态</th></tr></thead>
              <tbody>
                <tr v-for="row in admitted.concat(showExcluded ? excluded : [])" :key="keyOf(row)" :class="{ 'overnight-selected': selectedKey === keyOf(row) }">
                  <td>{{ valueOf(row.rank) }}</td>
                  <td><button class="overnight-button overnight-symbol" type="button" :aria-pressed="selectedKey === keyOf(row)" @click="selectRow(row, $event)">{{ row.symbol }}</button></td>
                  <td>{{ valueOf(row.score) }}</td>
                  <td>{{ stateOf(row) }}<span v-if="row.eligible !== true && row.reason" class="overnight-reason">{{ row.reason }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
          <button v-if="excluded.length" type="button" class="overnight-button" :aria-expanded="showExcluded" @click="showExcluded = !showExcluded">
            {{ showExcluded ? "收起未入选" : "查看未入选" }}（{{ excluded.length }}）
          </button>
        </section>

        <el-drawer v-if="narrow" v-model="drawer" title="标的详情" size="min(460px, 96vw)" @close="drawerReady = false" @closed="restoreFocus" @opened="drawerReady = true; nextTick(() => detailsEl?.focus())">
          <div id="quant-overnight-drawer" />
        </el-drawer>
        <Teleport defer to="#quant-overnight-drawer" :disabled="!narrow" v-if="selected && (!narrow || drawerReady)">
          <section ref="detailsEl" tabindex="-1" class="page-panel overnight-card" aria-label="标的详情">
            <h2>{{ selected.symbol }}</h2>
            <p v-if="selected.eligible !== true && selected.reason" class="overnight-reason">{{ selected.reason }}</p>
            <div role="group" aria-label="标的详情类型" class="overnight-panel-actions">
              <button type="button" class="overnight-button" :aria-pressed="activePanel === 'factors'" @click="activePanel = 'factors'">因子明细</button>
              <button type="button" class="overnight-button" :aria-pressed="activePanel === 'ai'" @click="activePanel = 'ai'">AI 解读</button>
            </div>
            <div v-if="activePanel === 'factors'" class="overnight-scroll">
              <table v-if="factors.length">
                <thead><tr><th scope="col">因子</th><th scope="col">原始值</th><th scope="col">百分位</th><th scope="col">权重</th></tr></thead>
                <tbody>
                  <tr v-for="factor in factors" :key="String(factor.factor)">
                    <td>{{ labels[String(factor.factor)] ?? factor.factor }}</td><td>{{ factorValue(factor) }}</td>
                    <td>{{ valueOf(factor.percentile, true) }}</td><td>{{ valueOf(factor.weight, true) }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-else-if="factorsBusy" role="status">正在读取因子明细…</p>
              <p v-else-if="factorsError" role="alert">因子明细读取失败 <button type="button" class="overnight-button" @click="loadFactors">重试</button></p>
              <p v-else>暂无可用因子明细</p>
            </div>
            <div v-else class="overnight-ai">
              <p v-if="aiJob" role="status">{{ QUANT_STATUSES[aiJob.status] }}</p>
              <p v-if="aiJob?.error || aiErrors[aiKey]" role="alert">{{ aiJob?.error || aiErrors[aiKey] }}</p>
              <p v-if="aiJob?.result?.summary">{{ aiJob.result.summary }}</p>
              <template v-if="strings(aiJob?.result?.limitations).length">
                <h3>证据缺口</h3><ul><li v-for="item in strings(aiJob?.result?.limitations)" :key="item">{{ item }}</li></ul>
              </template>
              <template v-if="objects(aiJob?.result?.references).length">
                <h3>引用证据</h3><ul><li v-for="(item, index) in objects(aiJob?.result?.references)" :key="index">{{ referenceText(item) }}</li></ul>
              </template>
              <el-button v-if="canRun && typeof selected.symbol === 'string'" type="primary" :disabled="inFlight(aiJob)" @click="emit('analyze', detail.jobId, selected.symbol)">生成解读</el-button>
              <p v-else-if="!aiJob">暂无已加载的解读</p>
            </div>
          </section>
        </Teleport>
      </div>
    </template>
    <p v-else-if="busy || detailBusy" role="status">正在读取盘后候选…</p>
    <div v-else-if="!listError && !detailError" class="page-panel overnight-card">
      <p role="status">暂无可查看的盘后评估结果</p>
      <button type="button" class="overnight-button" @click="emit('records')">查看任务记录</button>
    </div>
  </section>
</template>

<style scoped>
.overnight { display: grid; gap: 14px; min-width: 0; }
.overnight-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 10px 16px; }
.overnight-filters label { display: grid; gap: 4px; color: var(--color-text-secondary); font-size: 13px; }
.overnight-filters select, .overnight-scope { min-height: 36px; padding: 6px 9px; background: var(--color-surface); color: var(--color-text); border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.overnight-scope { display: inline-flex; align-items: center; }
.overnight-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 0; }
.overnight-summary > div, .overnight-card { padding: 14px; min-width: 0; }
.overnight-summary dt, .overnight-reason { color: var(--color-text-secondary); font-size: 13px; }
.overnight-summary dd { color: var(--color-text); font-size: 21px; font-weight: 650; margin: 3px 0 0; }
.overnight-warning { color: var(--color-text); background: var(--color-warning-soft, var(--color-surface-subtle)); border-inline-start: 3px solid var(--color-warning, var(--color-border-strong)); margin: 0; padding: 8px 12px; }
ul.overnight-warning { padding-inline-start: 30px; }
.overnight-layout { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); align-items: start; gap: 14px; }
.overnight-card { display: grid; gap: 10px; color: var(--color-text); }
.overnight-card h2, .overnight-card h3, .overnight-card p { margin: 0; }
.overnight-card h2 { font-size: 17px; }
.overnight-card h3 { font-size: 14px; }
.overnight-scroll { overflow-x: auto; }
.overnight-scroll table { width: 100%; border-collapse: collapse; font-size: 13px; }
.overnight-scroll th, .overnight-scroll td { padding: 7px 9px; text-align: left; border-bottom: 1px solid var(--color-border); vertical-align: top; }
.overnight-scroll th { white-space: nowrap; background: var(--color-surface-subtle); }
.overnight-selected { background: var(--color-primary-soft); }
.overnight-reason { display: block; overflow-wrap: anywhere; }
.overnight-button { justify-self: start; min-height: 36px; padding: 3px 7px; border: 0; background: transparent; color: var(--color-primary); cursor: pointer; text-align: left; }
.overnight-button[aria-pressed="true"] { font-weight: 650; box-shadow: inset 0 -2px var(--color-primary); }
.overnight-button:focus-visible, .overnight-filters select:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.overnight-panel-actions { display: flex; gap: 10px; border-bottom: 1px solid var(--color-border); }
.overnight-ai { display: grid; gap: 8px; overflow-wrap: anywhere; }
.overnight-ai ul { margin: 0; padding-inline-start: 20px; }
.overnight-ai .el-button { justify-self: start; }
@media (max-width: 900px) { .overnight-layout { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .overnight-summary > div, .overnight-card { padding: 9px; } .overnight-summary dd { font-size: 17px; } }
</style>
