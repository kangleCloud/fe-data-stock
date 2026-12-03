<script setup lang="ts">
import { computed } from "vue";

import type { QuantRecord, QuantResultValue, QuantTradePlan, QuantTradePlanStatus } from "@/types/quant";

const props = defineProps<{ value?: QuantResultValue }>();

const statusLabels: Record<QuantTradePlanStatus, string> = {
  CONDITIONAL: "条件观察", WAIT: "观望", INSUFFICIENT: "证据不足",
};
const priceFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function record(value?: QuantResultValue): QuantRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

function readPrice(value?: QuantResultValue): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function fieldText(value?: QuantResultValue): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function readPlan(value?: QuantResultValue): QuantTradePlan | undefined {
  const plan = record(value);
  if (!plan) return undefined;
  const { status, minDays, maxDays } = plan;
  if ((status !== "CONDITIONAL" && status !== "WAIT" && status !== "INSUFFICIENT")
    || typeof minDays !== "number" || typeof maxDays !== "number") return undefined;
  const entry = record(plan.entry);
  const low = readPrice(entry?.low);
  const high = readPrice(entry?.high);
  return {
    status, minDays, maxDays,
    entry: low === undefined || high === undefined ? undefined : { low, high },
    exit: readPrice(plan.exit),
    invalidation: readPrice(plan.invalidation),
    entryCondition: fieldText(plan.entryCondition),
    exitCondition: fieldText(plan.exitCondition),
    invalidationCondition: fieldText(plan.invalidationCondition),
    reason: fieldText(plan.reason),
    evidenceIds: Array.isArray(plan.evidenceIds) ? plan.evidenceIds.filter((item): item is string => typeof item === "string" && !!item) : [],
  };
}

function priceLevels(plan: QuantTradePlan) {
  if (plan.status !== "CONDITIONAL") return [];
  return [
    { label: "买入观察", price: plan.entry && `${priceFormat.format(plan.entry.low)}–${priceFormat.format(plan.entry.high)} 元`, condition: plan.entryCondition },
    { label: "卖出观察", price: plan.exit === undefined ? undefined : `${priceFormat.format(plan.exit)} 元`, condition: plan.exitCondition },
    { label: "失效位", price: plan.invalidation === undefined ? undefined : `${priceFormat.format(plan.invalidation)} 元`, condition: plan.invalidationCondition },
  ].filter(({ price, condition }) => price !== undefined || condition !== undefined);
}

const plans = computed(() => {
  const result = record(props.value);
  return ([{ label: "主策略", value: result?.primary }, { label: "波段", value: result?.swing }]).flatMap(({ label, value }) => {
    const plan = readPlan(value);
    return plan ? [{ ...plan, label, levels: priceLevels(plan) }] : [];
  });
});
</script>

<template>
  <section v-if="plans.length" class="quant-trade-plan" aria-label="交易计划">
    <h3>交易计划</h3>
    <div class="quant-trade-plan-grid">
      <section v-for="plan in plans" :key="plan.label" class="quant-trade-plan-card" :aria-label="`${plan.label}计划`">
        <div class="quant-trade-plan-heading">
          <h4>{{ plan.label }}</h4>
          <span class="quant-trade-plan-window">{{ plan.minDays }}–{{ plan.maxDays }} 个交易日</span>
          <el-tag :type="plan.status === 'WAIT' ? 'warning' : 'info'" effect="plain">{{ statusLabels[plan.status] }}</el-tag>
        </div>
        <p v-if="plan.reason">{{ plan.reason }}</p>
        <dl v-if="plan.levels.length || plan.evidenceIds.length">
          <div v-for="level in plan.levels" :key="level.label">
            <dt>{{ level.label }}</dt>
            <dd>
              <strong v-if="level.price">{{ level.price }}</strong>
              <span v-if="level.condition" class="quant-trade-plan-condition">{{ level.condition }}</span>
            </dd>
          </div>
          <div v-if="plan.evidenceIds.length">
            <dt>证据编号</dt>
            <dd><ul><li v-for="id in plan.evidenceIds" :key="id"><code>{{ id }}</code></li></ul></dd>
          </div>
        </dl>
      </section>
    </div>
  </section>
</template>

<style scoped>
.quant-trade-plan, .quant-trade-plan-card, .quant-trade-plan-grid { display: grid; min-width: 0; gap: 8px; }
.quant-trade-plan { overflow-wrap: anywhere; }
.quant-trade-plan-grid { grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); align-items: start; }
.quant-trade-plan-card { padding: 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-subtle); }
.quant-trade-plan-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.quant-trade-plan h3, .quant-trade-plan h4, .quant-trade-plan p, .quant-trade-plan dl, .quant-trade-plan dd { margin: 0; }
.quant-trade-plan h3, .quant-trade-plan h4 { font-size: 14px; }
.quant-trade-plan-window, .quant-trade-plan dt { color: var(--color-text-secondary); font-size: 13px; }
.quant-trade-plan dl { display: grid; gap: 6px; }
.quant-trade-plan dd { font-variant-numeric: tabular-nums; }
.quant-trade-plan-condition { display: block; }
.quant-trade-plan ul { margin: 0; padding: 0; list-style: none; }
</style>
