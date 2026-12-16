<script setup lang="ts">
import { onUnmounted, reactive, ref, watch } from "vue";

import { getQuantMinuteArchive } from "@/api/quant";
import type { QuantDraft, QuantMinuteArchivePage, QuantMinutePeriod } from "@/types/quant";
import { formatQuantSource, formatQuantTime, QUANT_MINUTE_PERIODS, shanghaiDate, validateQuantDraft } from "@/utils/quant";

defineProps<{ canRun: boolean; submitting: boolean; submissionError: string }>();
const emit = defineEmits<{ collect: [draft: QuantDraft] }>();
const PAGE_SIZE = 20;
const filters = reactive({ symbol: "", tradeDate: shanghaiDate(), period: 5 as QuantMinutePeriod });
const result = ref<QuantMinuteArchivePage>();
const page = ref(1);
const busy = ref(false);
const error = ref("");
let version = 0;
defineExpose({ reload: () => { if (filters.symbol) void load(page.value); } });

watch(filters, () => {
  ++version;
  page.value = 1;
  result.value = undefined;
  busy.value = false;
  error.value = "";
});
onUnmounted(() => { ++version; });

function draft(): QuantDraft {
  return { kind: "COLLECT", parameters: { ...filters, assetType: "STOCK", dataType: "MINUTE" } };
}

async function load(next = 1): Promise<void> {
  error.value = validateQuantDraft(draft());
  if (error.value) return;
  const requestVersion = ++version;
  busy.value = true;
  try {
    const response = await getQuantMinuteArchive({ ...filters, pageNum: next, pageSize: PAGE_SIZE });
    if (requestVersion !== version) return;
    result.value = response;
    page.value = next;
  } catch (cause) {
    if (requestVersion === version) error.value = cause instanceof Error && cause.message
      ? cause.message : "分钟归档读取失败，请重试";
  } finally {
    if (requestVersion === version) busy.value = false;
  }
}

function collect(): void {
  const parameters = draft();
  error.value = validateQuantDraft(parameters);
  if (!error.value) emit("collect", parameters);
}
</script>

<template>
  <section class="page-panel quant-read-panel" aria-labelledby="quant-minute-title">
    <div class="quant-read-heading">
      <h2 id="quant-minute-title">分钟 K 线</h2>
      <span v-if="result">共 {{ result.total }} 条</span>
    </div>
    <form novalidate class="quant-read-filters" @submit.prevent="load()">
      <label class="quant-read-field">
        <span>股票代码</span>
        <el-input v-model.trim="filters.symbol" size="large" inputmode="numeric" placeholder="如 600000" aria-label="股票代码" />
      </label>
      <label class="quant-read-field">
        <span>交易日期</span>
        <el-date-picker v-model="filters.tradeDate" size="large" type="date" format="YYYY-MM-DD" value-format="YYYY-MM-DD" aria-label="交易日期" value-on-clear="" />
      </label>
      <label class="quant-read-field">
        <span>分钟周期</span>
        <el-select v-model="filters.period" size="large" aria-label="分钟周期">
          <el-option v-for="period in QUANT_MINUTE_PERIODS" :key="period" :value="period" :label="period + ' 分钟'" />
        </el-select>
      </label>
      <div class="quant-read-actions">
        <el-button type="primary" native-type="submit" :loading="busy">查询已归档交易日</el-button>
        <el-button v-if="canRun" :loading="submitting" @click="collect">采集最近窗口</el-button>
      </div>
    </form>
    <p v-if="error" class="quant-read-error" role="alert">{{ error }}</p>
    <p v-if="submissionError" class="quant-read-error" role="alert">{{ submissionError }}</p>
    <template v-if="result">
      <dl class="quant-read-facts">
        <div><dt>请求日期</dt><dd>{{ result.tradeDate }}</dd></div>
        <div><dt>来源</dt><dd>{{ result.source ? formatQuantSource(result.source) : "—" }}</dd></div>
        <div><dt>数据质量</dt><dd>{{ result.quality === "LIMITED" ? "受限" : "不可用" }}</dd></div>
        <div v-if="result.coverageFrom"><dt>实际首条</dt><dd>{{ formatQuantTime(result.coverageFrom) }}</dd></div>
        <div v-if="result.coverageTo"><dt>实际末条</dt><dd>{{ formatQuantTime(result.coverageTo) }}</dd></div>
      </dl>
      <p v-if="!result.total" class="quant-read-empty" role="status">所选日期暂无可用分钟归档</p>
      <el-table flexible scrollbar-always-on :scrollbar-tabindex="0" role="region" aria-label="分钟 K 线明细" v-else :aria-busy="busy" v-loading="busy" :data="result.list" row-key="time" stripe class="admin-table">
        <el-table-column label="北京时间" min-width="155">
          <template #default="{ row }">{{ formatQuantTime(row.time) }}</template>
        </el-table-column>
        <el-table-column prop="open" label="开盘" width="90" align="right" />
        <el-table-column prop="high" label="最高" width="90" align="right" />
        <el-table-column prop="low" label="最低" width="90" align="right" />
        <el-table-column prop="close" label="收盘" width="90" align="right" />
        <el-table-column prop="volume" label="成交量" min-width="110" align="right" />
      </el-table>
      <el-pagination
        v-if="result.total > PAGE_SIZE" class="quant-read-pagination" aria-label="分钟归档分页"
        :current-page="page" :page-size="PAGE_SIZE" :total="result.total" :disabled="busy"
        :pager-count="5" layout="prev, pager, next" @current-change="load"
      />
    </template>
    <p v-else-if="busy" class="quant-read-empty" role="status">正在读取分钟归档…</p>
  </section>
</template>
