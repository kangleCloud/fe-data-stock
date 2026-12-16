<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from "vue";

import type { QuantCollectMode, QuantDailyAsset, QuantDates, QuantDataType, QuantDraft, QuantManualJobKind, QuantMinutePeriod, QuantOvernightDailyCost, QuantStrategy } from "@/types/quant";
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
const emit = defineEmits<{ submit: [draft: QuantDraft]; cancel: [] }>();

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
const overnightRange = reactive<QuantDates>({ startDate: "", endDate: "" });
const ai = reactive({ resultJobId: props.sourceJobId ?? "", symbol: props.sourceSymbol ?? "" });
const aiStrategy = computed(() => ai.symbol.trim() ? props.sourceStrategy : undefined);
type CostKey = keyof QuantOvernightDailyCost;
const DEFAULT_COSTS: Record<CostKey, string> = {
  buyCommission: "0.01", sellCommission: "0.01", sellTax: "0.05", slippagePerShare: "0.01", minCommission: "0",
};
const costs = reactive({ ...DEFAULT_COSTS });
const costFields: [CostKey, string][] = [
  ["buyCommission", "买入佣金（%）"], ["sellCommission", "卖出佣金（%）"], ["sellTax", "卖出税率（%）"],
  ["slippagePerShare", "滑点（元/股）"], ["minCommission", "最低佣金（元）"],
];
const defaultCommission = computed(() => costs.buyCommission === DEFAULT_COSTS.buyCommission
  && costs.sellCommission === DEFAULT_COSTS.sellCommission && costs.minCommission === DEFAULT_COSTS.minCommission);
const customCosts = ref<HTMLDetailsElement>();
const error = ref("");
const errorText = ref<HTMLElement>();

watch(() => [props.initialKind, props.sourceJobId, props.sourceSymbol] as const, ([initialKind, sourceJobId, sourceSymbol]) => {
  kind.value = initialKind;
  ai.resultJobId = sourceJobId ?? "";
  error.value = "";
  ai.symbol = sourceSymbol ?? "";
});
watch(kind, () => { error.value = ""; });

function readCost(input: string): number {
  return input.trim() ? Number(input) : Number.NaN;
}

function readCosts(): QuantOvernightDailyCost {
  return {
    buyCommission: readCost(costs.buyCommission) / 100, sellCommission: readCost(costs.sellCommission) / 100,
    sellTax: readCost(costs.sellTax) / 100, minCommission: readCost(costs.minCommission),
    slippagePerShare: readCost(costs.slippagePerShare),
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
    case "BACKTEST": return { kind: "BACKTEST", parameters: {
      mode: "overnightDaily", assetType: "STOCK", group: "MAIN", strategy: "short",
      dateRange: { ...overnightRange },
      costs: readCosts(),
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
    if (draft.kind === "BACKTEST" && customCosts.value && /交易成本|费率/.test(error.value)) customCosts.value.open = true;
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
      <div v-if="initialKind !== 'BACKTEST'" class="quant-field">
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
          <legend>回测区间</legend>
          <p class="quant-form-hint">使用已归档的短期入选候选。T 为盘后信号日，T+1 回踩确认后模拟买入，T+2 模拟卖出，日期按交易日顺延。</p>
          <div class="quant-form-grid">
            <label class="quant-field"><span>开始日期</span><el-date-picker id="quant-overnight-start-date" v-model="overnightRange.startDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" :disabled-date="isAfterLastClosedDay" aria-label="回测开始日期" value-on-clear="" /></label>
            <label class="quant-field"><span>结束日期</span><el-date-picker id="quant-overnight-end-date" v-model="overnightRange.endDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="busy" :disabled-date="isAfterLastClosedDay" aria-label="回测结束日期" value-on-clear="" /></label>
          </div>
        </fieldset>
        <fieldset class="quant-form-group">
          <legend>交易成本</legend>
          <p class="quant-form-hint">
            {{ defaultCommission ? "万一免五（买入、卖出各 0.01%，最低佣金 0 元）" : `买入 ${costs.buyCommission}% · 卖出 ${costs.sellCommission}% · 最低佣金 ${costs.minCommission} 元` }}
            · 卖出税率 {{ costs.sellTax }}% · 滑点 {{ costs.slippagePerShare }} 元/股
          </p>
          <details ref="customCosts" class="quant-cost-details">
            <summary>自定义交易成本</summary>
            <div class="quant-form-grid">
              <label v-for="[key, label] in costFields" :key="key" class="quant-field">
                <span>{{ label }}</span><el-input v-model.trim="costs[key]" size="large" inputmode="decimal" :disabled="busy" :aria-label="label" />
              </label>
            </div>
            <el-button class="quant-reset-cost" :disabled="busy" @click="Object.assign(costs, DEFAULT_COSTS)">恢复默认</el-button>
          </details>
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
    <div class="quant-form-actions">
      <el-button v-if="kind === 'BACKTEST'" :disabled="busy" @click="emit('cancel')">取消</el-button>
      <el-button type="primary" native-type="submit" :loading="busy" :disabled="busy">
        {{ kind === "RESEARCH" ? "提交研究" : kind === "BACKTEST" ? "开始回测" : "提交申请" }}
      </el-button>
    </div>
  </form>
</template>

<style scoped>
.quant-form { display: grid; align-content: start; justify-items: start; gap: 18px; color: var(--color-text); }
.quant-form-fields { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 16px; width: 100%; }
.quant-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.quant-form-group { min-width: 0; margin: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 12px; }
.quant-form-group legend { padding: 0 6px; color: var(--color-text); font-size: 13px; font-weight: 650; }
.quant-cost-details summary { min-height: 44px; align-content: center; cursor: pointer; font-weight: 650; font-size: 13px; }
.quant-reset-cost { margin-block: 10px 0; }
.quant-form-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.quant-form-actions .el-button { margin: 0; min-height: 44px; }
.quant-field { display: grid; align-content: start; gap: 5px; min-width: 0; width: 100%; font-size: 13px; }
.quant-field > span, .quant-field > label { font-weight: 600; }
.quant-field > .el-select, .quant-field > .el-input, .quant-field > :deep(.el-date-editor) { min-width: 0; width: 100%; }
.quant-form-hint { margin: 0; color: var(--color-text-secondary); font-size: 13px; }
.quant-research-date-hint { grid-column: 1 / -1; }
.quant-form-group .quant-form-hint { margin-bottom: 8px; }
.quant-form-error { margin: 0; color: var(--color-danger); font-size: 14px; }
@media (max-width: 480px) { .quant-form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
