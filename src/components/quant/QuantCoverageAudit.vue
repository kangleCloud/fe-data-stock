<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from "vue";

import { createQuantJob, getQuantCoverageAudit, getQuantUniverse } from "@/api/quant";
import type { QuantAuditRow, QuantAuditScopeStatus, QuantAuditStatus, QuantCoverageAuditPage, QuantCoverageAuditQuery, QuantDailyAsset, QuantEtfGroup } from "@/types/quant";
import { latestResearchDate, quantRequestId } from "@/utils/quant";

const props = defineProps<{ canRun: boolean }>();
const emit = defineEmits<{ tasks: [] }>();
const PAGE_SIZE = 20;
const assets: Record<QuantDailyAsset, string> = { STOCK: "股票", ETF: "ETF", INDEX: "指数" };
const statuses: Record<QuantAuditStatus, { label: string; tag: "success" | "info" | "danger" | "warning" }> = {
  COVERED: { label: "已覆盖", tag: "success" },
  EXEMPT: { label: "免采", tag: "info" },
  RISK: { label: "风险", tag: "warning" },
  GAP: { label: "缺口", tag: "danger" },
  UNVERIFIED: { label: "待核验", tag: "warning" },
};
const scopeMessages: Record<QuantAuditScopeStatus, string> = {
  READY: "",
  CALENDAR_UNVERIFIED: "缺少已核验的交易日历资料",
  NON_TRADING_DAY: "所选日期为非交易日",
  UNIVERSE_UNVERIFIED: "缺少所选日期的证券池归档",
};

const filters = reactive<Pick<QuantCoverageAuditQuery, "tradeDate" | "assetType" | "status"> & { group: string }>({
  tradeDate: latestResearchDate(), assetType: "STOCK", group: "",
});
const etfGroups = ref<QuantEtfGroup[]>();
const groupsBusy = ref(false);
const groupsError = ref(false);
const result = ref<QuantCoverageAuditPage>();
const page = ref(1);
const busy = ref(false);
const error = ref("");
const selection = reactive(new Map<string, QuantAuditRow>());
const submitting = ref(false);
const submissionError = ref("");
const acceptedCount = ref(0);
const retryIds = new Map<string, string>();
const canQuery = computed(() => Boolean(filters.tradeDate && (filters.assetType === "STOCK" || filters.group)));
let version = 0;

async function loadGroups(): Promise<void> {
  if (etfGroups.value || groupsBusy.value) return;
  groupsBusy.value = true;
  groupsError.value = false;
  try {
    etfGroups.value = (await getQuantUniverse()).etfGroups;
  } catch {
    groupsError.value = true;
  } finally {
    groupsBusy.value = false;
  }
}

watch(() => filters.assetType, (asset) => {
  if (asset === "ETF") void loadGroups();
});
watch(filters, () => {
  ++version;
  busy.value = false;
  result.value = undefined;
  error.value = "";
  page.value = 1;
  selection.clear();
  acceptedCount.value = 0;
  submissionError.value = "";
});
watch(() => props.canRun, (allowed) => {
  if (!allowed) selection.clear();
});
onUnmounted(() => { ++version; });

async function load(next = 1): Promise<void> {
  if (!canQuery.value) return;
  const requestVersion = ++version;
  busy.value = true;
  error.value = "";
  try {
    const response = await getQuantCoverageAudit({
      ...filters, group: filters.assetType === "STOCK" ? "MAIN" : filters.group, status: filters.status || undefined,
      pageNum: next, pageSize: PAGE_SIZE,
    });
    if (requestVersion !== version) return;
    result.value = response;
    page.value = next;
    for (const row of response.list) {
      if (row.status !== "GAP") selection.delete(rowKey(row));
    }
    if (response.scopeStatus !== "READY") selection.clear();
  } catch (cause) {
    if (requestVersion === version) error.value = cause instanceof Error && cause.message
      ? cause.message : "对账读取失败，请重试";
  } finally {
    if (requestVersion === version) busy.value = false;
  }
}

function rowKey(row: QuantAuditRow): string {
  return `${row.assetType}:${row.symbol}`;
}

function select(row: QuantAuditRow, checked: boolean): void {
  if (checked) selection.set(rowKey(row), row);
  else selection.delete(rowKey(row));
}

async function submitRecheck(): Promise<void> {
  if (!props.canRun || !result.value || !selection.size || submitting.value) return;
  const tradeDate = result.value.tradeDate;
  const groups = new Map<QuantDailyAsset, QuantAuditRow[]>();
  for (const row of selection.values()) {
    const rows = groups.get(row.assetType);
    if (rows) rows.push(row);
    else groups.set(row.assetType, [row]);
  }
  submitting.value = true;
  acceptedCount.value = 0;
  submissionError.value = "";
  try {
    const responses = await Promise.allSettled([...groups].map(async ([assetType, rows]) => {
      const symbols = [...new Set(rows.map((row) => row.symbol))].sort();
      const parameters = {
        dataType: "DAILY", mode: "RECHECK", assetType, symbols, startDate: tradeDate, endDate: tradeDate,
        ...(assetType === "ETF" ? { group: filters.group } : {}),
      } as const;
      const key = JSON.stringify(parameters);
      const requestId = retryIds.get(key) ?? quantRequestId();
      retryIds.set(key, requestId);
      await createQuantJob({ kind: "COLLECT", parameters, requestId });
      retryIds.delete(key);
      return rows;
    }));
    const failures: string[] = [];
    for (const response of responses) {
      if (response.status === "fulfilled") {
        acceptedCount.value += 1;
        for (const row of response.value) selection.delete(rowKey(row));
      } else {
        const error = response.reason;
        failures.push(error instanceof Error && error.message ? error.message : "补采提交失败");
      }
    }
    submissionError.value = [...new Set(failures)].join("；");
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="page-panel quant-read-panel" aria-labelledby="quant-audit-title">
    <div class="quant-read-heading">
      <h2 id="quant-audit-title">按日对账</h2>
      <span v-if="result">共 {{ result.total }} 项</span>
    </div>
    <form novalidate class="quant-read-filters" @submit.prevent="load()">
      <label class="quant-read-field">
        <span>交易日期</span>
        <el-date-picker v-model="filters.tradeDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" :disabled="submitting" aria-label="交易日期" value-on-clear="" />
      </label>
      <label class="quant-read-field">
        <span>资产范围</span>
        <el-select v-model="filters.assetType" size="large" :disabled="submitting" aria-label="资产范围">
          <el-option value="STOCK" label="沪深主板 A 股" />
          <el-option value="ETF" label="ETF" />
        </el-select>
      </label>
      <label v-if="filters.assetType === 'ETF'" class="quant-read-field">
        <span>ETF 类别</span>
        <el-select v-model="filters.group" size="large" :loading="groupsBusy" :disabled="submitting" aria-label="ETF 类别">
          <el-option v-for="group in etfGroups" :key="group.value" :value="group.value" :label="group.label" />
        </el-select>
      </label>
      <label class="quant-read-field">
        <span>覆盖状态</span>
        <el-select v-model="filters.status" size="large" clearable placeholder="全部状态" :disabled="submitting" aria-label="覆盖状态">
          <el-option v-for="(status, key) in statuses" :key="key" :value="key" :label="status.label" />
        </el-select>
      </label>
      <el-button type="primary" native-type="submit" :disabled="!canQuery || submitting" :loading="busy">查询</el-button>
    </form>
    <p v-if="filters.assetType === 'ETF' && groupsError" class="quant-read-error" role="alert">
      ETF 类别加载失败 <el-button link type="primary" @click="loadGroups">重试</el-button>
    </p>
    <p v-if="error" class="quant-read-error" role="alert">{{ error }} <el-button link type="primary" @click="load(page)">重试</el-button></p>

    <template v-if="result">
      <div v-if="canRun && result.scopeStatus === 'READY'" class="quant-read-actions">
        <span v-if="selection.size" role="status">已选 {{ selection.size }} 项缺口</span>
        <el-button type="primary" :disabled="!selection.size || busy" :loading="submitting" @click="submitRecheck">提交补采</el-button>
      </div>
      <p v-if="acceptedCount" class="quant-read-actions" role="status">
        已提交 {{ acceptedCount }} 项补采申请
        <el-button link type="primary" @click="emit('tasks')">查看任务记录</el-button>
      </p>
      <p v-if="submissionError" class="quant-read-error" role="alert">{{ submissionError }}</p>
      <p v-if="result.scopeStatus !== 'READY'" class="quant-read-empty" role="status">{{ scopeMessages[result.scopeStatus] }}</p>
      <template v-else>
        <div class="quant-read-scroll" role="region" aria-label="对账明细" tabindex="0" :aria-busy="busy">
          <el-table v-loading="busy" :data="result.list" :row-key="rowKey" stripe empty-text="暂无符合条件的记录" class="quant-audit-table">
            <el-table-column v-if="canRun" label="补采" width="70">
              <template #default="{ row }">
                <el-checkbox v-if="row.status === 'GAP'" :model-value="selection.has(rowKey(row as QuantAuditRow))" :disabled="busy || submitting" :aria-label="'补采 ' + row.symbol" @change="select(row as QuantAuditRow, $event === true)" />
              </template>
            </el-table-column>
            <el-table-column prop="symbol" label="证券代码" min-width="110" />
            <el-table-column label="资产" width="82">
              <template #default="{ row }">{{ assets[(row as QuantAuditRow).assetType] }}</template>
            </el-table-column>
            <el-table-column prop="benchmark" label="基准" min-width="104">
              <template #default="{ row }">{{ row.benchmark || "—" }}</template>
            </el-table-column>
            <el-table-column label="状态" width="96">
              <template #default="{ row }">
                <el-tag size="small" :type="statuses[(row as QuantAuditRow).status].tag">{{ statuses[(row as QuantAuditRow).status].label }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="reason" label="说明" min-width="200">
              <template #default="{ row }">{{ row.reason || "—" }}</template>
            </el-table-column>
          </el-table>
        </div>
        <el-pagination
          v-if="result.total > PAGE_SIZE" class="quant-read-pagination" aria-label="对账分页"
          :current-page="page" :page-size="PAGE_SIZE" :total="result.total" :disabled="busy || submitting"
          :pager-count="5" layout="prev, pager, next" @current-change="load"
        />
      </template>
    </template>
    <p v-else-if="busy" class="quant-read-empty" role="status">正在读取对账数据…</p>
  </section>
</template>
