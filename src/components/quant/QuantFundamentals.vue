<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";

import { getQuantFundamentals, getQuantFundamentalsPreview } from "@/api/quant";
import QuantFundamentalsSnapshot from "@/components/quant/QuantFundamentalsSnapshot.vue";
import type { QuantFundamentalsCollection, QuantFundamentalsPreview, QuantFundamentalsResponse, QuantJob } from "@/types/quant";
import { formatQuantTime, QUANT_STATUSES } from "@/utils/quant";
import { ApiError } from "@/utils/request";

const props = defineProps<{ jobId: string; symbol: string; canRun?: boolean; collection?: QuantFundamentalsCollection }>();
const emit = defineEmits<{ collect: [symbol: string]; viewCollection: [job: QuantJob] }>();
const data = ref<QuantFundamentalsResponse>();
const state = ref<"loading" | "ready" | "failed">("loading");
const attempt = ref(0);
const preview = ref<QuantFundamentalsPreview>();
const previewBusy = ref(false);
const previewError = ref("");
let previewController: AbortController | undefined;

watch([() => props.jobId, () => props.symbol, attempt], async ([jobId, symbol], _old, onCleanup) => {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  data.value = undefined;
  state.value = "loading";
  try {
    const result = await getQuantFundamentals(jobId, symbol, controller.signal);
    if (controller.signal.aborted) return;
    if (result.symbol !== symbol) {
      state.value = "failed";
      return;
    }
    data.value = result;
    state.value = "ready";
  } catch {
    if (!controller.signal.aborted) state.value = "failed";
  }
}, { immediate: true });

function resetPreview(): void {
  previewController?.abort();
  previewController = undefined;
  preview.value = undefined;
  previewBusy.value = false;
  previewError.value = "";
}

watch([() => props.jobId, () => props.symbol, () => props.canRun], resetPreview);
onUnmounted(resetPreview);

async function checkPreview(): Promise<void> {
  if (!props.canRun || previewBusy.value) return;
  const { jobId, symbol } = props;
  const controller = new AbortController();
  const isCurrent = () => previewController === controller && props.jobId === jobId && props.symbol === symbol && props.canRun;
  previewController = controller;
  previewBusy.value = true;
  previewError.value = "";
  try {
    const result = await getQuantFundamentalsPreview(symbol, controller.signal);
    if (!isCurrent()) return;
    if (result.symbol !== symbol) throw new Error("Unexpected symbol in fundamentals preview");
    preview.value = result;
  } catch (cause) {
    if (!isCurrent()) return;
    previewError.value = cause instanceof ApiError ? cause.message : "临时核对失败，请重试";
  } finally {
    if (isCurrent()) {
      previewController = undefined;
      previewBusy.value = false;
    }
  }
}
</script>

<template>
  <section class="fundamentals" aria-label="基本面">
    <section v-if="canRun" class="fundamentals-panel" aria-label="基本面操作">
      <div class="fundamentals-actions">
        <el-button
          :loading="collection?.pending" :disabled="collection?.job?.status === 'QUEUED' || collection?.job?.status === 'RUNNING'"
          @click="emit('collect', symbol)"
        >
          采集入库
        </el-button>
        <el-button :loading="previewBusy" @click="checkPreview">临时核对</el-button>
      </div>
      <div v-if="collection?.job" class="fundamentals-actions">
        <p role="status">入库任务 · {{ QUANT_STATUSES[collection.job.status] }}</p>
        <el-button link type="primary" @click="emit('viewCollection', collection.job)">查看任务记录</el-button>
      </div>
      <p v-if="collection?.error || collection?.job?.error" class="fundamentals-error" role="alert">{{ collection?.error || collection?.job?.error }}</p>
      <p v-if="previewBusy" role="status">正在临时核对…</p>
      <p v-if="previewError" class="fundamentals-error" role="alert">{{ previewError }}</p>
      <section v-if="preview" class="fundamentals-panel fundamentals-preview" aria-label="临时核对结果">
        <h3>临时核对结果</h3>
        <p class="fundamentals-context">核对时间 <time :datetime="preview.checkedAt">{{ formatQuantTime(preview.checkedAt) }}</time></p>
        <div class="fundamentals-actions">
          <el-tag :type="preview.sourceStatus.financials === 'AVAILABLE' ? 'success' : 'warning'" effect="plain">财务来源 · {{ preview.sourceStatus.financials === 'AVAILABLE' ? '可用' : '不可用' }}</el-tag>
          <el-tag :type="preview.sourceStatus.announcements === 'AVAILABLE' ? 'success' : 'warning'" effect="plain">公告来源 · {{ preview.sourceStatus.announcements === 'AVAILABLE' ? '可用' : '不可用' }}</el-tag>
        </div>
        <QuantFundamentalsSnapshot :data="preview" />
      </section>
    </section>
    <section class="fundamentals-panel" aria-label="研究批次基本面" :aria-busy="state === 'loading'">
      <p v-if="state === 'loading'" role="status">正在读取基本面…</p>
      <div v-else-if="state === 'failed'" class="fundamentals-actions" role="alert">
        <span>基本面读取失败</span>
        <el-button link type="primary" @click="attempt += 1">重试</el-button>
      </div>
      <template v-else-if="data">
        <p class="fundamentals-context">证据截止 <time :datetime="data.signalAt">{{ formatQuantTime(data.signalAt) }}</time></p>
        <QuantFundamentalsSnapshot :data="data" :latest-report="data.latestReport" />
      </template>
    </section>
  </section>
</template>

<style scoped>
.fundamentals, .fundamentals-panel { display: grid; min-width: 0; gap: 12px; }
.fundamentals { font-size: 13px; overflow-wrap: anywhere; }
.fundamentals h3, .fundamentals p { margin: 0; }
.fundamentals h3 { font-size: 14px; }
.fundamentals-context { color: var(--color-text-secondary); }
.fundamentals-error { color: var(--color-danger); }
.fundamentals-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.fundamentals-actions > .el-button { min-height: 44px; margin-inline-start: 0; }
.fundamentals-preview { padding: 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
</style>
