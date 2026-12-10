<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from "vue";

import { getQuantBacktestOptions, getQuantJobs } from "@/api/quant";
import type { QuantBacktestOption, QuantCollectMode, QuantCost, QuantDailyAsset, QuantDates, QuantDataType, QuantDraft, QuantJob, QuantManualJobKind, QuantMinutePeriod, QuantOvernightDailyCost, QuantStrategy } from "@/types/quant";
import { latestResearchDate, QUANT_KINDS, QUANT_MANUAL_KINDS, QUANT_MINUTE_PERIODS, QUANT_STRATEGIES, shanghaiDate, validateQuantDraft } from "@/utils/quant";

const props = defineProps<{
  busy: boolean;
  serverError: string;
  initialKind: QuantManualJobKind;
  initialResearchDate?: string;
  sourceJobId?: string;
  sourceSymbol?: string;
  sourceStrategy?: QuantStrategy;
}>();
const emit = defineEmits<{ submit: [draft: QuantDraft] }>();

const kind = ref<QuantManualJobKind>(props.initialKind);
const collect = reactive({
  dataType: "DAILY" as QuantDataType,
  assetType: "STOCK" as QuantDailyAsset,
  mode: "FILL_GAPS" as QuantCollectMode,
  symbol: "",
  startDate: "",
  endDate: "",
  tradeDate: shanghaiDate(),
  period: 5 as QuantMinutePeriod,
});
const lastClosedDate = latestResearchDate();
const lastClosedDay = new Date(`${lastClosedDate}T00:00:00`).getTime();

function isAfterLastClosedDay(day: Date): boolean {
  return day.getTime() > lastClosedDay;
}

const research = reactive({ asOf: props.initialResearchDate ?? lastClosedDate, strategy: "" as QuantStrategy | "" });
const backtest = reactive({
  mode: "formal" as "formal" | "overnightDaily",
  strategy: "short" as QuantStrategy,
  source: "job" as "job" | "symbols",
  sourceJobId: "",
  symbols: [] as string[],
  sampleIn: { startDate: "", endDate: "" },
  validation: { startDate: "", endDate: "" },
  sampleOut: { startDate: "", endDate: "" },
});
const overnightRange = reactive<QuantDates>({ startDate: "", endDate: "" });
const overnightMode = computed(() => backtest.mode === "overnightDaily");
const ai = reactive({ resultJobId: props.sourceJobId ?? "", symbol: props.sourceSymbol ?? "" });
const aiStrategy = computed(() => ai.symbol.trim() ? props.sourceStrategy : undefined);
type CostKey = keyof (QuantCost & QuantOvernightDailyCost);
const costs = reactive<Record<CostKey, string>>({
  buyCommission: "", sellCommission: "", sellTax: "", slippage: "", slippagePerShare: "", minCommission: "",
});
const overnightCosts = reactive<Record<CostKey, string>>({
  buyCommission: "0.0001", sellCommission: "0.0001", sellTax: "0.0005", slippage: "", slippagePerShare: "0.01", minCommission: "0",
});
const visibleCosts = computed(() => overnightMode.value ? overnightCosts : costs);
const costFields = computed<[CostKey, string][]>(() => [
  ["buyCommission", "买入佣金费率"], ["sellCommission", "卖出佣金费率"], ["sellTax", "卖出税率"],
  overnightMode.value ? ["slippagePerShare", "滑点（元/股）"] : ["slippage", "滑点"], ["minCommission", "最低佣金（元）"],
]);
const ranges: ["sampleIn" | "validation" | "sampleOut", string][] = [
  ["sampleIn", "样本内"], ["validation", "验证"], ["sampleOut", "样本外"],
];
const error = ref("");
const errorText = ref<HTMLElement>();

const SOURCE_PAGE_SIZE = 20;
const researchJobs = ref<QuantJob[]>([]);
const researchJobsBusy = ref(false);
const researchJobsError = ref(false);
const researchPage = ref(1);
const researchTotal = ref(0);
let researchVersion = 0;

const symbolOptions = ref<QuantBacktestOption[]>([]);
const symbolsBusy = ref(false);
const symbolsError = ref(false);
const symbolPage = ref(1);
const symbolTotal = ref(0);
const symbolKeyword = ref("");
let symbolVersion = 0;

const canQuerySymbols = computed(() => Boolean(backtest.sampleIn.startDate && backtest.sampleOut.endDate)
  && backtest.sampleIn.startDate <= backtest.sampleOut.endDate);
const canQueryResearchJobs = computed(() => Boolean(backtest.sampleIn.startDate));

function researchScopeMatches(job: QuantJob): boolean {
  const result = job.result;
  const revision = result?.universeRevisionId;
  return job.kind === "RESEARCH" && job.status === "SUCCEEDED" && typeof result?.asOf === "string"
    && result.asOf < backtest.sampleIn.startDate
    && typeof revision === "number" && Number.isSafeInteger(revision) && revision > 0
    && result.assetType === "STOCK" && result.group === "MAIN";
}

function jobLabel(job: QuantJob): string {
  return `${job.result?.asOf}${job.result?.recomputedAfterBackfill === true ? " · 补采后重算" : ""}`;
}

async function loadResearchJobs(): Promise<void> {
  if (!canQueryResearchJobs.value) return;
  const version = ++researchVersion;
  researchJobs.value = [];
  researchJobsBusy.value = true;
  researchJobsError.value = false;
  try {
    const result = await getQuantJobs({ kind: "RESEARCH", status: "SUCCEEDED", pageNum: researchPage.value, pageSize: SOURCE_PAGE_SIZE });
    if (version !== researchVersion) return;
    researchJobs.value = result.list.filter(researchScopeMatches);
    researchTotal.value = result.total;
  } catch {
    if (version === researchVersion) researchJobsError.value = true;
  } finally {
    if (version === researchVersion) researchJobsBusy.value = false;
  }
}

function changeResearchPage(page: number): void {
  if (page === researchPage.value) return;
  researchPage.value = page;
  void loadResearchJobs();
}

async function loadSymbols(): Promise<void> {
  if (!canQuerySymbols.value) return;
  const version = ++symbolVersion;
  symbolOptions.value = [];
  symbolsBusy.value = true;
  symbolsError.value = false;
  try {
    const result = await getQuantBacktestOptions({
      assetType: "STOCK",
      group: "MAIN",
      startDate: backtest.sampleIn.startDate,
      endDate: backtest.sampleOut.endDate,
      ...(symbolKeyword.value.trim() ? { keyword: symbolKeyword.value.trim() } : {}),
      pageNum: symbolPage.value,
      pageSize: SOURCE_PAGE_SIZE,
    });
    if (version !== symbolVersion) return;
    symbolOptions.value = result.list;
    symbolTotal.value = result.total;
  } catch {
    if (version === symbolVersion) symbolsError.value = true;
  } finally {
    if (version === symbolVersion) symbolsBusy.value = false;
  }
}

function changeSymbolPage(page: number): void {
  if (page === symbolPage.value) return;
  symbolPage.value = page;
  void loadSymbols();
}

function symbolOptionLabel(option: QuantBacktestOption): string {
  return [option.symbol, option.benchmark ? `基准 ${option.benchmark}` : "", option.startDate && option.endDate ? `${option.startDate} ~ ${option.endDate}` : ""]
    .filter(Boolean).join(" · ");
}

function symbolGapNote(option: QuantBacktestOption): string {
  if (!backtest.sampleIn.startDate || !backtest.sampleOut.endDate) return "";
  if (option.startDate > backtest.sampleIn.startDate || option.endDate < backtest.sampleOut.endDate) return "覆盖不完整";
  return "";
}

function clearSymbolOptions(): void {
  ++symbolVersion;
  symbolsBusy.value = false;
  symbolsError.value = false;
  symbolOptions.value = [];
  symbolTotal.value = 0;
  symbolPage.value = 1;
}

function clearResearchJobs(): void {
  ++researchVersion;
  researchJobsBusy.value = false;
  researchJobsError.value = false;
  researchJobs.value = [];
  researchTotal.value = 0;
  researchPage.value = 1;
}

watch(() => [props.initialKind, props.sourceJobId, props.sourceSymbol] as const, ([initialKind, sourceJobId, sourceSymbol]) => {
  kind.value = initialKind;
  ai.resultJobId = sourceJobId ?? "";
  error.value = "";
  ai.symbol = sourceSymbol ?? "";
});
watch(() => [kind.value, backtest.mode], () => { error.value = ""; });
watch(() => [kind.value, backtest.mode, backtest.source, backtest.sampleIn.startDate] as const, ([currentKind, mode, source]) => {
  clearResearchJobs();
  if (currentKind === "BACKTEST" && mode === "formal" && source === "job") void loadResearchJobs();
}, { immediate: true });
watch(() => backtest.sampleIn.startDate, () => { backtest.sourceJobId = ""; });
watch(() => [backtest.sampleIn.startDate, backtest.sampleOut.endDate] as const, () => {
  backtest.symbols = [];
});
watch(() => [kind.value, backtest.mode, backtest.source, backtest.sampleIn.startDate, backtest.sampleOut.endDate, symbolKeyword.value] as const,
  ([currentKind, mode, source]) => {
    clearSymbolOptions();
    if (currentKind === "BACKTEST" && mode === "formal" && source === "symbols") void loadSymbols();
  });
onUnmounted(() => {
  ++researchVersion;
  ++symbolVersion;
});

function rangeOf(range: QuantDates): QuantDates {
  return { startDate: range.startDate, endDate: range.endDate };
}

function readCost(input: string): number {
  return input.trim() ? Number(input) : Number.NaN;
}

function readBaseCosts(state: Record<CostKey, string>): Omit<QuantCost, "slippage"> {
  return {
    buyCommission: readCost(state.buyCommission), sellCommission: readCost(state.sellCommission),
    sellTax: readCost(state.sellTax), minCommission: readCost(state.minCommission),
  };
}

function collectDraft(): QuantDraft {
  const symbol = collect.symbol.trim().toLowerCase();
  if (collect.dataType === "DAILY") {
    return { kind: "COLLECT", parameters: {
      dataType: "DAILY",
      mode: collect.mode,
      assetType: collect.assetType,
      ...(symbol ? { symbol } : {}),
      ...(collect.startDate ? { startDate: collect.startDate } : {}),
      ...(collect.endDate ? { endDate: collect.endDate } : {}),
    } };
  }
  return { kind: "COLLECT", parameters: {
    dataType: collect.dataType, assetType: "STOCK", symbol, tradeDate: collect.tradeDate,
    ...(collect.dataType === "MINUTE" ? { period: collect.period } : {}),
  } };
}

function buildDraft(): QuantDraft {
  switch (kind.value) {
    case "COLLECT": return collectDraft();
    case "RESEARCH": return { kind: "RESEARCH", parameters: {
      asOf: research.asOf,
      ...(research.strategy ? { strategy: research.strategy } : {}),
      assetType: "STOCK",
    } };
    case "BACKTEST":
      if (overnightMode.value) return { kind: "BACKTEST", parameters: {
        mode: "overnightDaily", assetType: "STOCK", group: "MAIN", strategy: "short",
        dateRange: rangeOf(overnightRange),
        costs: { ...readBaseCosts(overnightCosts), slippagePerShare: readCost(overnightCosts.slippagePerShare) },
      } };
      return { kind: "BACKTEST", parameters: {
        assetType: "STOCK",
        group: "MAIN",
        strategy: backtest.strategy,
        sampleIn: rangeOf(backtest.sampleIn),
        validation: rangeOf(backtest.validation),
        sampleOut: rangeOf(backtest.sampleOut),
        costs: { ...readBaseCosts(costs), slippage: readCost(costs.slippage) },
        ...(backtest.source === "job" && backtest.sourceJobId ? { sourceJobId: backtest.sourceJobId } : {}),
        ...(backtest.source === "symbols" && backtest.symbols.length ? { symbols: [...backtest.symbols] } : {}),
      } };
    case "AI_ANALYSIS": return { kind: "AI_ANALYSIS", parameters: {
      resultJobId: ai.resultJobId.trim(),
      ...(ai.symbol.trim() ? { symbol: ai.symbol.trim().toLowerCase() } : {}),
      ...(aiStrategy.value ? { strategy: aiStrategy.value } : {}),
    } };
  }
}

async function submit() {
  if (props.busy) return;
  const draft = buildDraft();
  error.value = validateQuantDraft(draft);
  if (error.value) {
    await nextTick();
    errorText.value?.focus();
    return;
  }
  emit("submit", draft);
}
</script>

<template>
  <form class="quant-form" :aria-busy="busy" novalidate @submit.prevent="submit">
    <fieldset :disabled="busy" class="quant-form-fields">
      <div class="quant-field">
        <label for="quant-job-kind">任务类型</label>
        <el-select size="large" id="quant-job-kind" v-model="kind" :disabled="busy" aria-label="任务类型">
          <el-option v-for="key in QUANT_MANUAL_KINDS" :key="key" :value="key" :label="key === 'RESEARCH' ? '自定义研究' : QUANT_KINDS[key]" />
        </el-select>
      </div>

      <template v-if="kind === 'COLLECT'">
        <div class="quant-form-grid">
          <div class="quant-field">
            <label for="quant-collect-data-type">数据类型</label>
            <el-select size="large" id="quant-collect-data-type" v-model="collect.dataType" :disabled="busy" aria-label="数据类型">
              <el-option value="DAILY" label="历史日线" />
              <el-option value="MINUTE" label="分钟 K 线" />
              <el-option value="TRADES" label="新浪大单成交明细" />
            </el-select>
          </div>
          <div v-if="collect.dataType === 'DAILY'" class="quant-field">
            <label for="quant-asset-type">资产类型</label>
            <el-select size="large" id="quant-asset-type" v-model="collect.assetType" :disabled="busy" aria-label="资产类型">
              <el-option value="STOCK" label="沪深主板 A 股" />
              <el-option value="INDEX" label="基准指数" />
            </el-select>
          </div>
          <div v-if="collect.dataType === 'DAILY'" class="quant-field">
            <label for="quant-collect-mode">采集方式</label>
            <el-select size="large" id="quant-collect-mode" v-model="collect.mode" :disabled="busy" aria-label="采集方式">
              <el-option value="FILL_GAPS" label="补齐缺口" />
              <el-option value="RECHECK" label="重新校验" />
            </el-select>
          </div>
          <label class="quant-field">
            <span>证券代码{{ collect.dataType === "DAILY" && collect.assetType !== "INDEX" ? "（可选）" : "" }}</span>
            <el-input v-model.trim="collect.symbol" size="large" :disabled="busy" aria-label="证券代码" :placeholder="collect.dataType === 'DAILY' && collect.assetType === 'INDEX' ? 'sh000300' : '600000'" />
          </label>
          <template v-if="collect.dataType === 'DAILY'">
            <label class="quant-field"><span>开始日期</span><el-date-picker id="quant-collect-start-date" v-model="collect.startDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="开始日期" value-on-clear="" /></label>
            <label class="quant-field"><span>结束日期</span><el-date-picker id="quant-collect-end-date" v-model="collect.endDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="结束日期" value-on-clear="" /></label>
          </template>
          <template v-else>
            <label class="quant-field"><span>交易日期</span><el-date-picker id="quant-collect-trade-date" v-model="collect.tradeDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="交易日期" value-on-clear="" /></label>
            <div v-if="collect.dataType === 'MINUTE'" class="quant-field">
              <label for="quant-minute-period">分钟周期</label>
              <el-select size="large" id="quant-minute-period" v-model="collect.period" :disabled="busy" aria-label="分钟周期">
                <el-option v-for="period in QUANT_MINUTE_PERIODS" :key="period" :value="period" :label="period + ' 分钟'" />
              </el-select>
            </div>
          </template>
        </div>
        <p v-if="collect.dataType === 'DAILY'" class="quant-form-hint">起止日期同时填写，留空使用默认范围。</p>
        <p v-else-if="collect.dataType === 'MINUTE'" class="quant-form-hint">采集新浪最近窗口，结果展示所选日期。</p>
        <p v-else class="quant-form-hint">新浪提供近期大单成交，成交量单位为股。</p>
      </template>

      <div v-else-if="kind === 'RESEARCH'" class="quant-form-grid">
        <div class="quant-field">
          <label for="quant-research-date">研究日期</label>
          <el-date-picker id="quant-research-date" :disabled-date="isAfterLastClosedDay" :clearable="false" v-model="research.asOf" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="研究日期" aria-describedby="quant-research-date-hint" />
        </div>
        <div class="quant-field">
          <label for="quant-job-strategy">策略</label>
          <el-select size="large" id="quant-job-strategy" v-model="research.strategy" :disabled="busy" :empty-values="[null, undefined]" aria-label="策略">
            <el-option value="" label="全部策略" />
            <el-option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key" :label="label" />
          </el-select>
        </div>
        <p id="quant-research-date-hint" class="quant-form-hint quant-research-date-hint">按所选日期研究，使用北京时间。当天研究在收盘后开放。</p>
      </div>

      <template v-else-if="kind === 'BACKTEST'">
        <fieldset class="quant-form-group">
          <legend>回测模式</legend>
          <el-radio-group v-model="backtest.mode" size="large" :disabled="busy" aria-label="回测模式">
            <el-radio-button value="formal">三段式回测</el-radio-button>
            <el-radio-button value="overnightDaily">单区间日线模拟</el-radio-button>
          </el-radio-group>
        </fieldset>
        <fieldset v-if="overnightMode" class="quant-form-group">
          <legend>回测区间</legend>
          <p class="quant-form-hint">短期 · 1–5 日，使用区间内已归档的全部短期入选候选。T+1 回踩确认买入，T+2 卖出。成交价由日线模拟。</p>
          <div class="quant-form-grid">
            <label class="quant-field"><span>开始日期</span><el-date-picker id="quant-overnight-start-date" v-model="overnightRange.startDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" :disabled-date="isAfterLastClosedDay" aria-label="回测开始日期" value-on-clear="" /></label>
            <label class="quant-field"><span>结束日期</span><el-date-picker id="quant-overnight-end-date" v-model="overnightRange.endDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" :disabled-date="isAfterLastClosedDay" aria-label="回测结束日期" value-on-clear="" /></label>
          </div>
        </fieldset>
        <template v-else>
          <div class="quant-form-grid">
            <div class="quant-field">
              <label for="quant-job-strategy">策略</label>
              <el-select size="large" id="quant-job-strategy" v-model="backtest.strategy" :disabled="busy" aria-label="策略">
                <el-option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key" :label="label" />
              </el-select>
            </div>
          </div>
          <fieldset v-for="[key, label] in ranges" :key="key" class="quant-form-group">
            <legend>{{ label }}</legend>
            <div class="quant-form-grid">
              <label class="quant-field"><span>开始日期</span><el-date-picker :id="`quant-${key}-start-date`" v-model="backtest[key].startDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="开始日期" value-on-clear="" /></label>
              <label class="quant-field"><span>结束日期</span><el-date-picker :id="`quant-${key}-end-date`" v-model="backtest[key].endDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" aria-label="结束日期" value-on-clear="" /></label>
            </div>
          </fieldset>
        </template>
        <fieldset class="quant-form-group">
          <legend>交易成本</legend>
          <p class="quant-form-hint">{{ overnightMode ? "默认万一免五。费率 0.0001 表示 0.01%，滑点按每股金额填写。" : "按小数填写费率，例如 0.001 表示 0.1%。" }}</p>
          <div class="quant-form-grid">
            <label v-for="[key, label] in costFields" :key="key" class="quant-field">
              <span>{{ label }}</span><el-input v-model.trim="visibleCosts[key]" size="large" inputmode="decimal" :disabled="busy" :aria-label="label" />
            </label>
          </div>
        </fieldset>
        <fieldset v-if="!overnightMode" class="quant-form-group">
          <legend>回测来源</legend>
          <el-radio-group v-model="backtest.source" class="quant-source-toggle" :disabled="busy" aria-label="回测来源">
            <el-radio-button value="job">研究任务</el-radio-button>
            <el-radio-button value="symbols">自定义标的</el-radio-button>
          </el-radio-group>
          <template v-if="backtest.source === 'job'">
            <p v-if="researchJobsError" class="quant-form-error" role="alert">已完成研究任务读取失败 <el-button text @click="loadResearchJobs">重试</el-button></p>
            <div v-else class="quant-source-list" :aria-busy="researchJobsBusy">
              <el-radio-group v-if="researchJobs.length" v-model="backtest.sourceJobId" class="quant-source-list" :disabled="busy" aria-label="选择研究任务">
                <el-radio v-for="job in researchJobs" :key="job.jobId" class="quant-source-option" :value="job.jobId">
                  {{ jobLabel(job) }}
                </el-radio>
              </el-radio-group>
              <p v-if="!researchJobs.length && !researchJobsBusy" class="quant-form-hint" role="status">
                {{ canQueryResearchJobs ? "本页没有早于样本内开始日期的合格研究任务。" : "请先填写样本内开始日期。" }}
              </p>
              <p v-if="researchJobsBusy" class="quant-form-hint" role="status">正在读取已完成研究任务…</p>
            </div>
            <div v-if="researchTotal > SOURCE_PAGE_SIZE" class="quant-source-pagination">
              <el-button :disabled="researchPage <= 1" @click="changeResearchPage(researchPage - 1)">上一页</el-button>
              <span>第 {{ researchPage }} 页</span>
              <el-button :disabled="researchPage * SOURCE_PAGE_SIZE >= researchTotal" @click="changeResearchPage(researchPage + 1)">下一页</el-button>
            </div>
          </template>
          <template v-else>
            <label class="quant-field">
              <span>搜索标的</span>
              <el-input v-model.trim="symbolKeyword" size="large" placeholder="证券代码" aria-label="搜索标的" :disabled="busy || !canQuerySymbols" />
            </label>
            <p v-if="!canQuerySymbols" class="quant-form-hint" role="status">请先填写有效的样本内开始日期和样本外结束日期。</p>
            <p v-if="backtest.symbols.length" class="quant-form-hint" role="status">已选 {{ backtest.symbols.length }} 只标的</p>
            <p v-if="canQuerySymbols && symbolsError" class="quant-form-error" role="alert">标的列表读取失败 <el-button text @click="loadSymbols">重试</el-button></p>
            <div v-else-if="canQuerySymbols" class="quant-source-list" :aria-busy="symbolsBusy">
              <el-checkbox-group v-if="symbolOptions.length" v-model="backtest.symbols" class="quant-source-list" :disabled="busy" aria-label="选择证券">
                <el-checkbox v-for="option in symbolOptions" :key="option.symbol" class="quant-source-option" :value="option.symbol">
                  <span class="quant-source-option-main">{{ symbolOptionLabel(option) }}<span v-if="symbolGapNote(option)" class="quant-source-option-gap">{{ symbolGapNote(option) }}</span></span>
                </el-checkbox>
              </el-checkbox-group>
              <p v-if="!symbolOptions.length && !symbolsBusy" class="quant-form-hint" role="status">未发现符合条件的标的。</p>
              <p v-if="symbolsBusy" class="quant-form-hint" role="status">正在读取标的…</p>
            </div>
            <div v-if="symbolTotal > SOURCE_PAGE_SIZE" class="quant-source-pagination">
              <el-button :disabled="symbolPage <= 1" @click="changeSymbolPage(symbolPage - 1)">上一页</el-button>
              <span>第 {{ symbolPage }} 页</span>
              <el-button :disabled="symbolPage * SOURCE_PAGE_SIZE >= symbolTotal" @click="changeSymbolPage(symbolPage + 1)">下一页</el-button>
            </div>
          </template>
        </fieldset>
      </template>

      <div v-else class="quant-form-grid">
        <label class="quant-field"><span>来源任务 ID</span><el-input v-model.trim="ai.resultJobId" size="large" :disabled="busy" aria-label="来源任务 ID" /></label>
        <label class="quant-field"><span>证券代码（可选）</span><el-input v-model.trim="ai.symbol" size="large" :disabled="busy" aria-label="证券代码（可选）" /></label>
        <div v-if="sourceStrategy" class="quant-field" role="group" aria-label="解读策略">
          <span>解读策略</span><p class="quant-form-hint">{{ aiStrategy ? QUANT_STRATEGIES[aiStrategy] : "综合" }}</p>
        </div>
      </div>
    </fieldset>
    <p v-if="error || serverError" ref="errorText" role="alert" tabindex="-1" class="quant-form-error">{{ error || serverError }}</p>
    <el-button type="primary" native-type="submit" :loading="busy" :disabled="busy">{{ kind === "RESEARCH" ? "提交研究" : "提交申请" }}</el-button>
  </form>
</template>

<style scoped>
.quant-form { display: grid; align-content: start; justify-items: start; gap: 18px; color: var(--color-text); }
.quant-form-fields { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 16px; width: 100%; }
.quant-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.quant-form-group { min-width: 0; margin: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 12px; }
.quant-form-group legend { padding: 0 6px; color: var(--color-text); font-size: 13px; font-weight: 650; }
.quant-field { display: grid; align-content: start; gap: 5px; min-width: 0; width: 100%; font-size: 13px; }
.quant-field > span, .quant-field > label { font-weight: 600; }
.quant-field > .el-select, .quant-field > .el-input, .quant-field > :deep(.el-date-editor) { min-width: 0; width: 100%; }
.quant-form-hint { margin: 0; color: var(--color-text-secondary); font-size: 13px; }
.quant-research-date-hint { grid-column: 1 / -1; }
.quant-form-group .quant-form-hint { margin-bottom: 8px; }
.quant-form-error { margin: 0; color: var(--color-danger); font-size: 14px; }
.quant-source-toggle { margin-bottom: 10px; }
.quant-source-list { display: grid; gap: 6px; max-height: 240px; overflow: auto; }
.quant-source-option { display: flex; height: auto; min-height: 36px; margin-right: 0; align-items: center; gap: 8px; padding: 7px 9px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-subtle); font-size: 13px; cursor: pointer; }
.quant-source-option:hover { border-color: var(--color-primary); }
.quant-source-option > :deep(.el-radio__label), .quant-source-option > :deep(.el-checkbox__label) { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
.quant-source-option-main { min-width: 0; overflow-wrap: anywhere; }
.quant-source-option-gap { margin-left: 8px; color: var(--color-warning, var(--color-text-secondary)); font-size: 12px; }
.quant-source-pagination { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 13px; color: var(--color-text-secondary); }
@media (max-width: 480px) { .quant-form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
