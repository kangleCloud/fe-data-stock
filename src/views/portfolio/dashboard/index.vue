<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { adminColors } from "@/charts/adminColors";
import { getPortfolioSummary } from "@/api/portfolio";
import BaseChart from "@/components/market/BaseChart.vue";
import PositionDetailDrawer from "@/components/portfolio/PositionDetailDrawer.vue";
import PortfolioTips from "@/components/portfolio/PortfolioTips.vue";
import { useAuthStore } from "@/stores/auth";
import { canAccess } from "@/utils/permission";
import { chartDataIndex, errorText, formatChartTick, formatMoney, formatTradeDate, signedMoney } from "@/utils/portfolio";
import type { PortfolioDashboard } from "@/types/portfolio";
import type { EntityId } from "@/types/api";
import "@/styles/portfolio.css";

const auth = useAuthStore();
const router = useRouter();
const summary = ref<PortfolioDashboard>();
const busy = ref(false);
const error = ref("");
const selected = ref<EntityId>();
const opened = ref(false);
const detailTab = ref("history");
const activeTab = ref("overview");
const positionPage = ref(1);
const closePage = ref(1);
const PAGE_SIZE = 10;
let epoch = 0;

async function load() {
  const own = ++epoch;
  busy.value = true;
  error.value = "";
  try {
    const result = await getPortfolioSummary();
    if (own === epoch) summary.value = result;
  } catch (caughtError) {
    if (own === epoch) error.value = errorText(caughtError);
  } finally {
    if (own === epoch) busy.value = false;
  }
}

onMounted(load);
const canView = computed(() => canAccess(auth.permissionCodes, "portfolio:position:view"));
const metrics = computed(() => summary.value
  ? [
      { name: "总成本", value: summary.value.totalCost, signed: false },
      { name: "总市值", value: summary.value.totalMarketValue, signed: false },
      { name: "持仓浮动盈亏", value: summary.value.totalUnrealizedPnl, signed: true },
      { name: "已实现盈亏", value: summary.value.totalRealizedPnl, signed: true },
      { name: "累计盈亏", value: summary.value.totalPnl, signed: true },
    ]
  : []);
const holdings = computed(() => summary.value?.positions.filter((item) => item.quantity > 0) ?? []);
const closes = computed(() => summary.value?.closes || []);
const visiblePositions = computed(() => holdings.value.slice((positionPage.value - 1) * PAGE_SIZE, positionPage.value * PAGE_SIZE));
const visibleCloses = computed(() => closes.value.slice((closePage.value - 1) * PAGE_SIZE, closePage.value * PAGE_SIZE));

watch([holdings, closes], ([currentPositions, currentCloses]) => {
  positionPage.value = Math.min(positionPage.value, Math.max(1, Math.ceil(currentPositions.length / PAGE_SIZE)));
  closePage.value = Math.min(closePage.value, Math.max(1, Math.ceil(currentCloses.length / PAGE_SIZE)));
});

const distribution = computed(() => holdings.value.filter((item) =>
  item.marketValue != null && /[1-9]/.test(item.marketValue)));
const distributionOption = computed(() => ({
  aria: { enabled: true, label: { description: distribution.value.map((item) => `${item.nameSnapshot}：${formatMoney(item.marketValue)}元`).join("；") } },
  tooltip: {
    ...adminColors.value.tooltip,
    trigger: "item",
    confine: true,
    renderMode: "richText",
    formatter: (params: unknown) => {
      const item = distribution.value[chartDataIndex(params)];
      return item ? `${item.nameSnapshot}\n总市值：${formatMoney(item.marketValue)} 元` : "—";
    },
  },
  color: adminColors.value.palette,
  series: [{ type: "pie", label: { color: adminColors.value.text }, radius: ["42%", "68%"], data: distribution.value.map((item) => ({ name: item.nameSnapshot, value: Number(item.marketValue) })) }],
}));
const incomeOption = computed(() => ({
  aria: { enabled: true, label: { description: holdings.value.map((item) => `${item.nameSnapshot}：持仓浮动盈亏${signedMoney(item.unrealizedPnl)}元`).join("；") } },
  tooltip: {
    ...adminColors.value.tooltip,
    trigger: "axis",
    confine: true,
    renderMode: "richText",
    formatter: (params: unknown) => {
      const item = holdings.value[chartDataIndex(params)];
      return item ? `${item.nameSnapshot}\n持仓浮动盈亏：${signedMoney(item.unrealizedPnl)} 元\n记录日：${formatTradeDate(item.tradeDate)}` : "—";
    },
  },
  grid: { left: 12, right: 20, top: 30, bottom: 20, containLabel: true },
  xAxis: { ...adminColors.value.axis, type: "category", data: holdings.value.map((item) => item.nameSnapshot), axisLabel: { color: adminColors.value.text, hideOverlap: true } },
  yAxis: { ...adminColors.value.axis, splitLine: adminColors.value.splitLine, type: "value", name: "元", axisLabel: { color: adminColors.value.text, formatter: formatChartTick } },
  series: [{
    type: "bar",
    barMaxWidth: 32,
    data: holdings.value.map((item) => ({
      value: Number(item.unrealizedPnl),
      itemStyle: { color: item.unrealizedPnl.startsWith("-") ? adminColors.value.fall : adminColors.value.rise },
    })),
  }],
}));

function detail(id: EntityId) {
  detailTab.value = "history";
  selected.value = id;
  opened.value = true;
}

function openClose(id: EntityId) {
  detailTab.value = "closes";
  selected.value = id;
  opened.value = true;
}
</script>
<template>
  <section v-loading="busy" class="portfolio-page portfolio-dashboard">
    <header class="portfolio-header">
      <div>
        <h1 class="page-title">持仓驾驶舱</h1>
        <p class="page-description">最新收盘记录 · 人工总额 · 非实时行情</p>
      </div>
      <div class="portfolio-inline">
        <el-button @click="load">读取持仓</el-button>
        <el-button v-if="canView" type="primary" @click="router.push('/portfolio/positions')">维护我的持仓</el-button>
        <PortfolioTips
          title="汇总口径"
          content="汇总所有标的最新记录；持仓浮动盈亏=人工总市值−人工总成本，已实现盈亏来自清仓日的手工记录，累计盈亏为两者之和。不是券商当日盈亏，也不读取实时行情。"
        />
      </div>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template v-if="summary">
      <section class="portfolio-summary" aria-label="最新收盘汇总">
        <div class="portfolio-summary-heading">
          <h2>最新收盘汇总</h2>
          <div class="portfolio-inline">
            <span>全部标的 {{ summary.positionCount }}</span>
            <span>有持仓 {{ summary.holdingCount }}</span>
          </div>
        </div>
        <div class="portfolio-metrics">
          <article v-for="metric in metrics" :key="metric.name" class="page-panel portfolio-metric">
            <span>{{ metric.name }}（元）</span>
            <strong>{{ metric.signed ? signedMoney(metric.value) : formatMoney(metric.value) }}</strong>
          </article>
        </div>
      </section>
      <el-empty v-if="!summary.positionCount" description="尚无持仓，请先录入收盘记录" />
      <el-tabs v-else v-model="activeTab" class="portfolio-dashboard-tabs">
        <el-tab-pane label="总览" name="overview">
          <div v-if="activeTab === 'overview'" class="portfolio-overview">
            <div class="portfolio-charts">
              <section class="page-panel portfolio-panel">
                <h2>持仓市值分布</h2>
                <BaseChart v-if="distribution.length" :option="distributionOption" height="210px" accessible-label="当前持有标的的市值分布" />
                <el-empty v-else :image-size="64" description="暂无可绘制的市值" />
              </section>
              <section class="page-panel portfolio-panel">
                <h2>逐个持仓浮动盈亏</h2>
                <BaseChart v-if="holdings.length" :option="incomeOption" height="210px" accessible-label="逐个持仓浮动盈亏条图" />
                <el-empty v-else :image-size="64" description="暂无持仓盈亏" />
              </section>
            </div>
            <section class="page-panel portfolio-panel">
              <h2>股票 / ETF 分类</h2>
              <el-table flexible scrollbar-always-on :scrollbar-tabindex="0" role="region" aria-label="股票与 ETF 分类汇总" :data="summary.categories" size="small" class="admin-table">
                <el-table-column prop="name" label="类别" min-width="90" />
                <el-table-column prop="holdingCount" label="有持仓" width="82" align="right" />
                <el-table-column label="总成本（元）" align="right" min-width="126">
                  <template #default="{ row }">{{ formatMoney(row.totalCost) }}</template>
                </el-table-column>
                <el-table-column label="总市值（元）" align="right" min-width="126">
                  <template #default="{ row }">{{ formatMoney(row.totalMarketValue) }}</template>
                </el-table-column>
                <el-table-column label="持仓浮动盈亏（元）" align="right" min-width="126">
                  <template #default="{ row }">{{ signedMoney(row.totalUnrealizedPnl) }}</template>
                </el-table-column>
                <el-table-column label="已实现盈亏（元）" align="right" min-width="126">
                  <template #default="{ row }">{{ signedMoney(row.totalRealizedPnl) }}</template>
                </el-table-column>
                <el-table-column label="累计盈亏（元）" align="right" min-width="126">
                  <template #default="{ row }">{{ signedMoney(row.totalPnl) }}</template>
                </el-table-column>
              </el-table>
            </section>
          </div>
        </el-tab-pane>
        <el-tab-pane label="当前持仓" name="positions" lazy>
          <div class="page-panel portfolio-panel">
            <el-table flexible scrollbar-always-on :scrollbar-tabindex="0" role="region" aria-label="各持仓最新收盘记录" :data="visiblePositions" class="admin-table" row-key="id" empty-text="暂无当前持仓">
              <el-table-column prop="nameSnapshot" label="标的" min-width="140" />
              <el-table-column prop="quantity" label="数量" width="85" align="right" />
              <el-table-column label="总市值（元）" align="right" min-width="130">
                <template #default="{ row }">{{ formatMoney(row.marketValue) }}</template>
              </el-table-column>
              <el-table-column label="总成本（元）" align="right" min-width="130">
                <template #default="{ row }">{{ formatMoney(row.totalCost) }}</template>
              </el-table-column>
              <el-table-column label="持仓浮动盈亏（元）" align="right" min-width="175">
                <template #default="{ row }">{{ signedMoney(row.unrealizedPnl) }}</template>
              </el-table-column>
              <el-table-column label="最新记录日" min-width="125">
                <template #default="{ row }">{{ formatTradeDate(row.tradeDate) }}</template>
              </el-table-column>
              <el-table-column v-if="canView" label="操作" width="100">
                <template #default="{ row }">
                  <el-button link @click="detail(row.id)">查看详情</el-button>
                </template>
              </el-table-column>
            </el-table>
            <div v-if="holdings.length > PAGE_SIZE" class="pagination-bar" role="navigation" aria-label="当前持仓分页">
              <el-pagination v-model:current-page="positionPage" :page-size="PAGE_SIZE" :total="holdings.length" :pager-count="5" layout="prev, pager, next" />
            </div>
          </div>
        </el-tab-pane>
        <el-tab-pane label="清仓记录" name="closes" lazy>
          <div class="page-panel portfolio-panel">
            <div class="portfolio-inline portfolio-close-counts">
              <span>已清仓 {{ summary.closedCount }}</span>
              <span>待补利润 {{ summary.pendingCloseCount }}</span>
            </div>
            <el-table flexible scrollbar-always-on :scrollbar-tabindex="0" role="region" aria-label="清仓记录" :data="visibleCloses" class="admin-table" row-key="id" empty-text="暂无清仓记录">
              <el-table-column label="清仓日" min-width="120">
                <template #default="{ row }">{{ formatTradeDate(row.closeDate) }}</template>
              </el-table-column>
              <el-table-column prop="nameSnapshot" label="标的" min-width="140" />
              <el-table-column prop="closeQuantity" label="清仓前数量" width="110" align="right" />
              <el-table-column label="成本基数（元）" align="right" min-width="130">
                <template #default="{ row }">{{ formatMoney(row.costBasis) }}</template>
              </el-table-column>
              <el-table-column label="已实现盈亏（元）" align="right" min-width="145">
                <template #default="{ row }">
                  <el-tag v-if="row.realizedPnl == null" type="warning" effect="plain">待补录</el-tag>
                  <span v-else>{{ signedMoney(row.realizedPnl) }}</span>
                </template>
              </el-table-column>
              <el-table-column label="收益率" align="right" min-width="110">
                <template #default="{ row }">{{ row.realizedRate == null ? '—' : formatMoney(row.realizedRate) + '%' }}</template>
              </el-table-column>
              <el-table-column prop="remark" label="备注" min-width="140" />
              <el-table-column v-if="canView" label="操作" width="110">
                <template #default="{ row }">
                  <el-button link @click="openClose(row.positionId)">查看持仓</el-button>
                </template>
              </el-table-column>
            </el-table>
            <div v-if="closes.length > PAGE_SIZE" class="pagination-bar" role="navigation" aria-label="清仓记录分页">
              <el-pagination v-model:current-page="closePage" :page-size="PAGE_SIZE" :total="closes.length" :pager-count="5" layout="prev, pager, next" />
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>
    <PositionDetailDrawer v-if="canView" v-model="opened" :id="selected" :initial-tab="detailTab" @changed="load" />
  </section>
</template>
