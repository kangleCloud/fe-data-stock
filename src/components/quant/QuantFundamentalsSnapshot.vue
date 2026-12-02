<script setup lang="ts">
import { computed } from "vue";

import type { QuantAnnouncementKind, QuantFundamentalMetric, QuantFundamentalMetricKey, QuantFundamentalReport, QuantFundamentalsSnapshot } from "@/types/quant";
import { formatQuantTime } from "@/utils/quant";

const props = defineProps<{ data: QuantFundamentalsSnapshot; latestReport?: QuantFundamentalReport | null }>();

const metricLabels: ReadonlyArray<readonly [QuantFundamentalMetricKey, string]> = [
  ["revenue", "营业总收入"], ["revenue_yoy", "营业总收入同比"],
  ["net_profit", "净利润"], ["net_profit_yoy", "净利润同比"],
  ["roe", "净资产收益率（ROE）"], ["operating_cash_flow_per_share", "每股经营现金流"],
];
const announcementLabels: Record<QuantAnnouncementKind, string> = {
  REPORT: "定期报告", FORECAST: "业绩预告", FLASH: "业绩快报", CORRECTION: "更正公告", AUDIT: "审计意见",
};
const amount = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const perShare = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });

function formatMetric(metric?: QuantFundamentalMetric): string {
  if (!metric || !Number.isFinite(metric.value)) return "—";
  const { value, unit } = metric;
  if (unit === "PERCENT") return `${amount.format(value)}%`;
  if (unit === "CNY_PER_SHARE") return `${perShare.format(value)} 元/股`;
  if (Math.abs(value) >= 1e8) return `${amount.format(value / 1e8)} 亿元`;
  if (Math.abs(value) >= 1e4) return `${amount.format(value / 1e4)} 万元`;
  return `${amount.format(value)} 元`;
}

function externalLink(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function reportMetrics(report: QuantFundamentalReport | null) {
  const entries = new Map(report?.metrics.map((metric) => [metric.key, metric]));
  return metricLabels.map(([key, fallback]) => {
    const metric = entries.get(key);
    return { key, label: metric?.label || fallback, value: formatMetric(metric) };
  });
}

const financialSections = computed(() => {
  const reports = [{ title: "财务快照", report: props.data.report, latest: false }];
  if (!props.data.report && props.latestReport) reports.push({ title: "最近采集财务快照", report: props.latestReport, latest: true });
  return reports.map(({ title, report, latest }) => ({ title, report, latest, sourceLink: externalLink(report?.sourceUrl), metrics: reportMetrics(report) }));
});
const announcements = computed(() => (props.data.announcements ?? []).map((item) => ({ ...item, href: externalLink(item.url) })));
const risks = computed(() => (props.data.risks ?? []).map((item) => ({ ...item, href: externalLink(item.url) })));
</script>

<template>
  <div class="fundamentals">
    <section v-for="section in financialSections" :key="section.title" class="fundamentals-section" :aria-label="section.title">
      <h3>{{ section.title }}</h3>
      <p v-if="section.latest" class="fundamentals-latest-note" role="note">研究截止时尚不可用，仅供查看</p>
      <template v-if="section.report">
        <dl class="fundamentals-meta">
          <div><dt>报告期</dt><dd>{{ section.report.reportPeriod || "—" }}</dd></div>
          <div><dt>披露时间</dt><dd>{{ formatQuantTime(section.report.announcedAt ?? "") }}</dd></div>
          <div><dt>采集时间</dt><dd><time :datetime="section.report.capturedAt">{{ formatQuantTime(section.report.capturedAt) }}</time></dd></div>
          <div>
            <dt>来源</dt>
            <dd><a v-if="section.sourceLink" :href="section.sourceLink" target="_blank" rel="noopener noreferrer" aria-label="同花顺来源（新窗口打开）">同花顺</a><span v-else>同花顺</span></dd>
          </div>
        </dl>
        <dl class="fundamentals-metrics">
          <div v-for="metric in section.metrics" :key="metric.key"><dt>{{ metric.label }}</dt><dd>{{ metric.value }}</dd></div>
        </dl>
      </template>
      <p v-else class="fundamentals-context">暂无可核验数据</p>
    </section>
    <section class="fundamentals-section" aria-label="公告">
      <h3>公告</h3>
      <template v-if="announcements.length">
        <p v-if="announcements.some((item) => item.href)" class="fundamentals-context">点击标题查看公告原文。</p>
        <ul class="fundamentals-list">
          <li v-for="item in announcements" :key="item.id">
            <p>
              <a v-if="item.href" :href="item.href" target="_blank" rel="noopener noreferrer" :aria-label="`${item.title}（新窗口打开）`">{{ item.title }}</a>
              <span v-else>{{ item.title }}</span>
            </p>
            <p class="fundamentals-context">{{ announcementLabels[item.kind] }} · <time :datetime="item.announcedAt">{{ formatQuantTime(item.announcedAt) }}</time><span v-if="item.reportPeriod"> · {{ item.reportPeriod }}</span></p>
          </li>
        </ul>
      </template>
      <p v-else class="fundamentals-context">{{ data.announcementStatus === "AVAILABLE" ? "暂无已核验公告" : "暂无可核验公告" }}</p>
    </section>
    <section class="fundamentals-section" aria-label="风险提示">
      <h3>风险提示</h3>
      <ul v-if="risks.length" class="fundamentals-list">
        <li v-for="item in risks" :key="item.id">
          <div class="fundamentals-risk">
            <el-tag type="warning" effect="plain">{{ item.label }}</el-tag>
            <a v-if="item.href" :href="item.href" target="_blank" rel="noopener noreferrer" :aria-label="`查看公告：${item.title}（新窗口打开）`">{{ item.title }}</a>
            <span v-else>{{ item.title }}</span>
          </div>
          <p class="fundamentals-context"><time :datetime="item.announcedAt">{{ formatQuantTime(item.announcedAt) }}</time></p>
        </li>
      </ul>
      <p v-else class="fundamentals-context">{{ data.announcementStatus === "AVAILABLE" ? "暂无已核验的风险提示" : "暂无可核验数据" }}</p>
    </section>
  </div>
</template>

<style scoped>
.fundamentals, .fundamentals-section { display: grid; min-width: 0; gap: 8px; }
.fundamentals { gap: 12px; font-size: 13px; overflow-wrap: anywhere; }
.fundamentals h3, .fundamentals p, .fundamentals dl, .fundamentals dd { margin: 0; }
.fundamentals h3 { font-size: 14px; }
.fundamentals-context, .fundamentals dt { color: var(--color-text-secondary); }
.fundamentals-latest-note { padding: 6px 8px; border-inline-start: 3px solid var(--color-warning); background: var(--color-surface-subtle); }
.fundamentals-risk { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; }
.fundamentals-meta, .fundamentals-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.fundamentals-meta > div, .fundamentals-metrics > div { min-width: 0; }
.fundamentals-metrics > div { padding: 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-subtle); }
.fundamentals-metrics dd { color: var(--color-text); font-weight: 650; font-variant-numeric: tabular-nums; }
.fundamentals-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.fundamentals-list li { padding-block-start: 8px; border-block-start: 1px solid var(--color-border); }
.fundamentals a { color: var(--color-primary); text-decoration: underline; text-underline-offset: 2px; }
.fundamentals a:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
</style>
