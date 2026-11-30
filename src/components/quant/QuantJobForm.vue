<script setup lang="ts">
import { nextTick, reactive, ref, watch } from "vue";

import type { QuantAsset, QuantCost, QuantDates, QuantDataType, QuantDraft, QuantJobKind, QuantMinutePeriod, QuantStrategy } from "@/types/quant";
import { QUANT_KINDS, QUANT_STRATEGIES, shanghaiDate, validateQuantDraft } from "@/utils/quant";

const props = defineProps<{ busy: boolean; serverError: string; initialKind: QuantJobKind; sourceJobId?: string; sourceSymbol?: string }>();
const emit = defineEmits<{ submit: [draft: QuantDraft] }>();

const kind = ref<QuantJobKind>(props.initialKind);
const collect = reactive({
  dataType: "DAILY" as QuantDataType,
  assetType: "STOCK" as QuantAsset | "INDEX",
  symbol: "",
  startDate: "",
  endDate: "",
  tradeDate: shanghaiDate(),
  period: 5 as QuantMinutePeriod,
});
const research = reactive({ asOf: shanghaiDate(), strategy: "" as QuantStrategy | "", assetType: "STOCK" as QuantAsset | "", group: "" });
const backtest = reactive({
  assetType: "STOCK" as QuantAsset,
  strategy: "short" as QuantStrategy,
  group: "",
  sampleIn: { startDate: "", endDate: "" },
  validation: { startDate: "", endDate: "" },
  sampleOut: { startDate: "", endDate: "" },
});
const ai = reactive({ resultJobId: props.sourceJobId ?? "", symbol: props.sourceSymbol ?? "" });
const costs = reactive<Record<keyof QuantCost, string>>({ buyCommission: "", sellCommission: "", sellTax: "", slippage: "", minCommission: "" });
const costFields: [keyof QuantCost, string][] = [
  ["buyCommission", "买入佣金费率"], ["sellCommission", "卖出佣金费率"], ["sellTax", "卖出税率"], ["slippage", "滑点"], ["minCommission", "最低佣金（元）"],
];
const ranges: ["sampleIn" | "validation" | "sampleOut", string][] = [
  ["sampleIn", "样本内"], ["validation", "验证"], ["sampleOut", "样本外"],
];
const error = ref("");
const errorText = ref<HTMLElement>();

watch(() => [props.initialKind, props.sourceJobId, props.sourceSymbol] as const, ([initialKind, sourceJobId, sourceSymbol]) => {
  kind.value = initialKind;
  ai.resultJobId = sourceJobId ?? "";
  error.value = "";
  ai.symbol = sourceSymbol ?? "";
});
watch(kind, () => { error.value = ""; });

function rangeOf(range: QuantDates): QuantDates {
  return { startDate: range.startDate, endDate: range.endDate };
}

function readCost(input: string): number {
  return input.trim() ? Number(input) : Number.NaN;
}

function collectDraft(): QuantDraft {
  const symbol = collect.symbol.trim().toLowerCase();
  if (collect.dataType === "DAILY") {
    return { kind: "COLLECT", parameters: {
      dataType: "DAILY",
      ...(symbol ? { symbol, assetType: collect.assetType } : {}),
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
      ...(research.assetType ? { assetType: research.assetType } : {}),
      ...(research.group.trim() ? { group: research.group.trim() } : {}),
    } };
    case "BACKTEST": return { kind: "BACKTEST", parameters: {
      assetType: backtest.assetType,
      group: backtest.group.trim(),
      strategy: backtest.strategy,
      sampleIn: rangeOf(backtest.sampleIn),
      validation: rangeOf(backtest.validation),
      sampleOut: rangeOf(backtest.sampleOut),
      costs: {
        buyCommission: readCost(costs.buyCommission), sellCommission: readCost(costs.sellCommission),
        sellTax: readCost(costs.sellTax), slippage: readCost(costs.slippage), minCommission: readCost(costs.minCommission),
      },
    } };
    case "AI_ANALYSIS": return { kind: "AI_ANALYSIS", parameters: {
      resultJobId: ai.resultJobId.trim(),
      ...(ai.symbol.trim() ? { symbol: ai.symbol.trim().toLowerCase() } : {}),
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
      <label class="quant-field">
        <span>任务类型</span>
        <select v-model="kind"><option v-for="(label, key) in QUANT_KINDS" :key="key" :value="key">{{ label }}</option></select>
      </label>

      <template v-if="kind === 'COLLECT'">
        <div class="quant-form-grid">
          <label class="quant-field">
            <span>数据类型</span>
            <select v-model="collect.dataType"><option value="DAILY">历史日线</option><option value="MINUTE">分钟 K 线</option><option value="TRADES">日内成交明细</option></select>
          </label>
          <label v-if="collect.dataType === 'DAILY'" class="quant-field">
            <span>资产类型</span>
            <select v-model="collect.assetType"><option value="STOCK">股票</option><option value="ETF">ETF</option><option value="INDEX">指数</option></select>
          </label>
          <label class="quant-field">
            <span>证券代码{{ collect.dataType === "DAILY" ? "（可选）" : "" }}</span>
            <input v-model.trim="collect.symbol" type="text" :placeholder="collect.dataType === 'DAILY' && collect.assetType === 'INDEX' ? 'sh000300' : '600000'" />
          </label>
          <template v-if="collect.dataType === 'DAILY'">
            <label class="quant-field"><span>开始日期（可选）</span><input v-model="collect.startDate" type="date" /></label>
            <label class="quant-field"><span>结束日期（可选）</span><input v-model="collect.endDate" type="date" /></label>
          </template>
          <template v-else>
            <label class="quant-field"><span>交易日期</span><input v-model="collect.tradeDate" type="date" required /></label>
            <label v-if="collect.dataType === 'MINUTE'" class="quant-field">
              <span>周期</span>
              <select v-model.number="collect.period"><option v-for="period in [1, 5, 15, 30, 60]" :key="period" :value="period">{{ period }} 分钟</option></select>
            </label>
          </template>
        </div>
        <p class="quant-form-hint">{{ collect.dataType === "DAILY" ? "证券代码留空时按已配置的研究池采集。自选日期范围须填写起止日期。" : "按新浪实际可用范围返回，用于盘后复盘。" }}</p>
      </template>

      <div v-else-if="kind === 'RESEARCH'" class="quant-form-grid">
        <label class="quant-field"><span>研究日期</span><input v-model="research.asOf" type="date" required /></label>
        <label class="quant-field">
          <span>策略</span>
          <select v-model="research.strategy"><option value="">全部策略</option><option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key">{{ label }}</option></select>
        </label>
        <label class="quant-field">
          <span>资产类型</span>
          <select v-model="research.assetType"><option value="">股票与 ETF 分开计算</option><option value="STOCK">股票</option><option value="ETF">ETF</option></select>
        </label>
        <label class="quant-field"><span>可比组（可选）</span><input v-model.trim="research.group" type="text" /></label>
      </div>

      <template v-else-if="kind === 'BACKTEST'">
        <div class="quant-form-grid">
          <label class="quant-field"><span>资产类型</span><select v-model="backtest.assetType"><option value="STOCK">股票</option><option value="ETF">ETF</option></select></label>
          <label class="quant-field"><span>策略</span><select v-model="backtest.strategy"><option v-for="(label, key) in QUANT_STRATEGIES" :key="key" :value="key">{{ label }}</option></select></label>
          <label class="quant-field"><span>可比组</span><input v-model.trim="backtest.group" type="text" required /></label>
        </div>
        <fieldset v-for="[key, label] in ranges" :key="key" class="quant-form-group">
          <legend>{{ label }}</legend>
          <div class="quant-form-grid">
            <label class="quant-field"><span>开始日期</span><input v-model="backtest[key].startDate" type="date" required /></label>
            <label class="quant-field"><span>结束日期</span><input v-model="backtest[key].endDate" type="date" required /></label>
          </div>
        </fieldset>
        <fieldset class="quant-form-group">
          <legend>交易成本</legend>
          <p class="quant-form-hint">按小数填写费率，例如 0.001 表示 0.1%。</p>
          <div class="quant-form-grid">
            <label v-for="[key, label] in costFields" :key="key" class="quant-field">
              <span>{{ label }}</span><input v-model.trim="costs[key]" type="text" inputmode="decimal" required />
            </label>
          </div>
        </fieldset>
      </template>

      <div v-else class="quant-form-grid">
        <label class="quant-field"><span>来源任务 ID</span><input v-model.trim="ai.resultJobId" type="text" required /></label>
        <label class="quant-field"><span>证券代码（可选）</span><input v-model.trim="ai.symbol" type="text" /></label>
      </div>
    </fieldset>
    <p v-if="error || serverError" ref="errorText" role="alert" tabindex="-1" class="quant-form-error">{{ error || serverError }}</p>
    <el-button type="primary" native-type="submit" :loading="busy" :disabled="busy">提交申请</el-button>
  </form>
</template>

<style scoped>
.quant-form { display: grid; align-content: start; justify-items: start; gap: 18px; color: var(--color-text); }
.quant-form-fields { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 16px; width: 100%; }
.quant-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.quant-form-group { min-width: 0; margin: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 12px; }
.quant-form-group legend { padding: 0 6px; color: var(--color-text); font-size: 13px; font-weight: 650; }
.quant-field { display: grid; align-content: start; gap: 5px; min-width: 0; width: 100%; font-size: 13px; }
.quant-field span { font-weight: 600; }
.quant-field input, .quant-field select { width: 100%; min-width: 0; min-height: 44px; border: 1px solid var(--color-border-strong); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); padding: 0 10px; }
.quant-form-hint { margin: 0; color: var(--color-text-secondary); font-size: 13px; }
.quant-form-group .quant-form-hint { margin-bottom: 8px; }
.quant-form-error { margin: 0; color: var(--color-danger); font-size: 14px; }
@media (max-width: 480px) { .quant-form-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
