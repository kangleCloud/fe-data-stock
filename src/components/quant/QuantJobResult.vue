<script setup lang="ts">
import { ChatDotRound, CircleCheck, RefreshRight, Warning } from "@element-plus/icons-vue";
import { computed, defineAsyncComponent, ref, watch } from "vue";

import { adminColors } from "@/charts/adminColors";
import QuantAiTradePlan from "@/components/quant/QuantAiTradePlan.vue";
import type { QuantJob, QuantRecord, QuantResultValue, QuantSection } from "@/types/quant";
import {
  formatQuantFactorContribution, formatQuantFactorDiagnostics, formatQuantFactorPercentile, formatQuantFactorValue,
  formatQuantSecurityName, formatQuantSource, formatQuantTime, isFundamentalsCollection, isOvernightDailyBacktest, isQuantWeakMarketObservation, QUANT_RESEARCH_COVERAGE_LABELS,
  QUANT_STATUSES, QUANT_STRATEGIES, QUANT_WARMUP_LABEL, quantCandidateStatus, quantExemptionReason,
  QUANT_TAIL_COMPARISON_GROUP_LABELS, QUANT_TAIL_COMPARISON_STATUS_LABELS, QUANT_TAIL_DECISION_LABELS, QUANT_TAIL_MARKET_LABELS,
  QUANT_TAIL_PATTERN_LABELS, QUANT_TAIL_PHASE_LABELS, QUANT_TAIL_WEAK_MARKET_COMPARISON_NOTE, QUANT_TAIL_WEAK_MARKET_LABEL, QUANT_TAIL_WEAK_MARKET_LIST,
  quantFactorLabel, quantFactorMissing, quantJobLabel, quantResearchDate,
} from "@/utils/quant";

const BaseChart = defineAsyncComponent(() => import("@/components/market/BaseChart.vue"));

const props = defineProps<{
  job: QuantJob;
  rows: QuantRecord[];
  total: number;
  page: number;
  pageSize: number;
  section: QuantSection;
  rowsBusy: boolean;
  rowsError: string;
  canRun: boolean;
  replayBusy: boolean;
  replayError: string;
  phaseMode?: boolean;
}>();

const emit = defineEmits<{
  sectionChange: [section: QuantSection];
  pageChange: [page: number];
  reloadRows: [];
  analyze: [jobId: string];
  customResearch: [];
  replay: [];
  relatedTask: [jobId: string];
}>();

const jobSections: Record<QuantJob["kind"], ReadonlyArray<{ key: QuantSection; label: string }>> = {
  COLLECT: [{ key: "coverage", label: "数据覆盖" }, { key: "marketData", label: "行情明细" }],
  RESEARCH: [{ key: "candidates", label: "隔夜候选" }, { key: "factors", label: "因子明细" }, { key: "coverage", label: "数据覆盖" }],
  TAIL_RESEARCH: [{ key: "candidates", label: "尾盘联合候选" }, { key: "comparison", label: "次日对照" }, { key: "evidence", label: "行情证据" }],
  BACKTEST: [{ key: "equity", label: "净值记录" }, { key: "trades", label: "交易明细" }, { key: "orders", label: "委托与未成交" }],
  AI_ANALYSIS: [],
};
const overnightSections = [
  { key: "trades", label: "模拟交易" }, { key: "coverage", label: "信号覆盖" }, { key: "evidence", label: "行情证据" },
] as const;
const phaseNames: Record<string, string> = { sampleIn: "样本内", validation: "验证", sampleOut: "样本外" };
const statusNames: Record<string, string> = {
  AVAILABLE: "可用", COMPLETE: "完整", LIMITED: "受限", UNAVAILABLE: "不可用", INVALID: "无效",
  FILLED: "已成交", UNFILLED: "未成交", BUY: "买入", SELL: "卖出",
  STOCK: "股票", INDEX: "基准指数", DAILY: "日线", MINUTE: "分钟 K 线", TRADES: "新浪大单成交明细", FUNDAMENTALS: "基本面",
  REQUESTED_DATE: "按交易日", LATEST_WINDOW: "最近窗口",
  READY: "排名可用", NO_SIGNAL: "无可用排名", LATE_SIGNAL: "排名晚到", INCOMPLETE_WINDOW: "交易窗口未满",
  ...phaseNames, ...QUANT_STRATEGIES,
};
const metricNames: Record<string, string> = {
  totalReturn: "扣费后收益", annualizedReturn: "年化收益", benchmarkReturn: "基准收益", excessReturn: "超额收益",
  maxDrawdown: "最大回撤", recoveryDays: "恢复天数", turnover: "换手", annualizedVolatility: "年化波动率",
  sharpe: "夏普比率", fees: "交易费用", trades: "交易次数",
  unfilledOrders: "未成交笔数", profitLossRatio: "盈亏比",
  tradeCount: "模拟成交笔数", winRate: "胜率", averageNetReturn: "平均单笔净收益", maxTradeLoss: "最大单笔亏损",
};
const percentFields = new Set([
  "totalReturn", "annualizedReturn", "benchmarkReturn", "excessReturn", "maxDrawdown", "turnover", "annualizedVolatility",
  "returnRate", "drawdown", "percentile", "weight", "winRate", "averageNetReturn", "maxTradeLoss", "netReturn",
  "buyCommission", "sellCommission", "sellTax",
  "shanghaiReturn", "peerUpRatio", "industryExcessReturn", "medianOpenPremium", "positiveOpenRate", "meanOpenToCloseReturn",
]);
const costRateFields = new Set(["buyCommission", "sellCommission", "sellTax"]);

const fieldNames: Record<string, string> = {
  asOf: "研究日期", signalAt: "证据截止", assetType: "资产", symbol: "证券代码", securityName: "证券名称", group: "可比组", strategy: "策略",
  dataType: "数据类型", mode: "采集方式", tradeDate: "交易日期", startDate: "覆盖开始", endDate: "覆盖结束", rowCount: "记录数",
  checkedAt: "核对时间", financials: "财务来源", announcements: "公告来源", reportCount: "财务报告数", announcementCount: "公告数",
  requestedStartDate: "请求开始日期", requestedEndDate: "请求结束日期",
  source: "来源", sourceFunction: "来源接口", selectionMethod: "选日方式",
  amountSource: "成交额来源", sourceCounts: "来源分布", amountSupplementCount: "成交额补齐", remainingGapCount: "剩余缺口",
  amountSourceVolume: "腾讯成交量（股）", amountVolumeDifference: "量差（腾讯减新浪，股）",
  amountObservedAt: "成交额证据时间", fallbackFailures: "补采异常",
  sourceWindowFrom: "源窗口开始", sourceWindowTo: "源窗口结束",
  coverageFrom: "实际首条记录", coverageTo: "实际末条记录",
  dataVersion: "数据版本", factorVersion: "因子版本", universeCount: "研究池标的", verifiedCount: "通过资格核验",
  riskCount: "风险", warmupCount: QUANT_WARMUP_LABEL, insufficientDataCount: "数据不足", candidateCount: "策略评估记录", eligibleCount: "合格候选",
  benchmark: "基准", status: "状态", coverageStatus: "状态", reason: "说明", rank: "名次", score: "综合分", eligible: "入选",
  factor: "因子", value: "数值", diagnostics: "指标明细", phase: "验证区间", date: "日期", time: "时间", side: "方向",
  buyDate: "买入日期", sellDate: "卖出日期", price: "价格", shares: "数量", fee: "费用",
  buyPrice: "买价", sellPrice: "卖价", pnl: "盈亏", returnRate: "收益率", equity: "组合净值", drawdown: "回撤",
  benchmarkClose: "基准收盘", cash: "现金", paused: "暂停买入", open: "开盘", high: "最高", low: "最低",
  close: "收盘", volume: "成交量", amount: "成交额", turnover: "换手率", model: "模型", resultJobId: "来源任务", sourceJobId: "来源研究批次", provider: "服务商",
  key: "证据", id: "编号", replayedFromJobId: "原任务", recomputedFromJobId: "重算来源任务", repairedFromJobId: "补证来源任务", backtestVersion: "回测引擎版本",
  signalDate: "信号日", sourceSignalAt: "证据截止", sourceFinishedAt: "排名完成",
  sourceReasons: "原排名限制", rankingStatus: "排名状态",
  fillBuyPrice: "模拟成交买价", fillSellPrice: "模拟成交卖价", netReturn: "净收益率",
  commission: "佣金（元）", exitReason: "卖出原因", revisionIds: "行情版本编号",
  signalCount: "可用信号日数", lateSignalCount: "排名晚到日数", incompleteSignalCount: "未满交易窗口日数",
  noEntryCount: "未触发买入", unfilledExitCount: "卖出未成交", lateCandidateCount: "晚到入选记录",
  evaluatedCandidateCount: "已评估入选记录", sourceCandidateCount: "原排名入选记录",
  tradeCount: "模拟成交笔数",
  marketStatus: "市场判断", shanghaiReturn: "上证指数涨跌幅", strategyVersion: "策略版本", selectedCount: "联合入选", upCount: "上涨家数", downCount: "下跌家数", unknownCount: "待核验家数",
  weakMarketRank: "弱市观察排名", weakMarketWatchCount: QUANT_TAIL_WEAK_MARKET_LIST, watchCount: "观察合计", excludedCount: "联合排除", unverifiedCount: "联合待核验",
  shortRank: "原短期排名", industryName: "申万一级行业", peerUpCount: "已核验同业上涨", peerCount: "已核验同业", peerUpRatio: "已核验同业上涨占比", peerUnknownCount: "待核验同业",
  industryExcessReturn: "较行业超额", pattern: "尾盘形态", decision: "联合结论", nextTradeDate: "次日交易日", sampleCount: "有效样本",
  medianOpenPremium: "开盘溢价中位数", positiveOpenRate: "正开盘溢价比例", meanOpenToCloseReturn: "开盘至收盘平均收益",
  scheduledPublishAt: "计划发布时间", evidenceCutoff: "证据截止", repairEvidenceCutoff: "补证截止",
};

const overnightLabels: Record<string, string> = {
  startDate: "回测开始", endDate: "回测结束", candidateCount: "入选记录数",
  insufficientDataCount: "行情不足", buyPrice: "触发买价", sellPrice: "触发卖价", sellTax: "印花税（元）",
};

const summaryFields: Record<QuantJob["kind"], string[]> = {
  COLLECT: ["dataType", "mode", "tradeDate", "requestedStartDate", "requestedEndDate", "source", "sourceFunction", "selectionMethod", "sourceWindowFrom", "sourceWindowTo", "coverageFrom", "coverageTo", "rowCount", "sourceCounts", "amountSupplementCount", "remainingGapCount", "dataVersion"],
  RESEARCH: ["universeCount", "verifiedCount", "riskCount", "warmupCount", "insufficientDataCount", "candidateCount", "eligibleCount", "sourceCounts", "amountSupplementCount", "remainingGapCount", "dataVersion", "factorVersion", "replayedFromJobId"],
  TAIL_RESEARCH: ["phase", "scheduledPublishAt", "evidenceCutoff", "repairEvidenceCutoff", "marketStatus", "benchmarkReturn", "shanghaiReturn", "upCount", "downCount", "unknownCount", "selectedCount", "weakMarketWatchCount", "watchCount", "excludedCount", "unverifiedCount", "sourceJobId", "strategyVersion", "dataVersion", "replayedFromJobId", "recomputedFromJobId", "repairedFromJobId"],
  BACKTEST: ["assetType", "group", "strategy", "benchmark", "universeCount", "sourceJobId", "backtestVersion", "dataVersion", "factorVersion", "replayedFromJobId"],
  AI_ANALYSIS: ["model", "resultJobId", "symbol", "strategy"],
};

const tableFields: Record<QuantSection, string[]> = {
  coverage: ["symbol", "securityName", "assetType", "group", "status", "startDate", "endDate", "rowCount", "reason", "fallbackFailures"],
  candidates: ["symbol", "securityName", "assetType", "group", "strategy", "rank", "score", "eligible", "coverageStatus", "reason"],
  factors: ["symbol", "securityName", "group", "factor", "value", "diagnostics", "status"],
  orders: ["phase", "date", "symbol", "securityName", "side", "status", "price", "shares", "fee", "reason"],
  trades: ["phase", "symbol", "securityName", "buyDate", "sellDate", "buyPrice", "sellPrice", "shares", "pnl", "returnRate"],
  equity: ["phase", "date", "value", "benchmarkClose", "cash", "drawdown", "paused"],
  marketData: ["symbol", "securityName", "assetType", "time", "open", "high", "low", "close", "price", "volume", "amount", "turnover", "direction", "source", "sourceFunction", "amountSource", "amountSourceVolume", "amountVolumeDifference", "amountObservedAt"],
  evidence: ["revisionIds"],
  comparison: ["group", "status", "nextTradeDate", "candidateCount", "sampleCount", "medianOpenPremium", "positiveOpenRate", "meanOpenToCloseReturn", "reason"],
};
const tailValueLabels: Readonly<Partial<Record<string, Readonly<Partial<Record<string, string>>>>>> = {
  marketStatus: QUANT_TAIL_MARKET_LABELS,
  phase: QUANT_TAIL_PHASE_LABELS,
  pattern: QUANT_TAIL_PATTERN_LABELS,
  decision: QUANT_TAIL_DECISION_LABELS,
  group: QUANT_TAIL_COMPARISON_GROUP_LABELS,
  status: QUANT_TAIL_COMPARISON_STATUS_LABELS,
};
const tailCandidateFields = ["symbol", "securityName", "rank", "shortRank", "industryName", "peerUpCount", "peerCount", "peerUpRatio", "peerUnknownCount", "industryExcessReturn", "score", "pattern", "decision", "reason"];
const overnightTableFields: Partial<Record<QuantSection, string[]>> = {
  coverage: ["signalDate", "buyDate", "sellDate", "status", "candidateCount", "tradeCount", "noEntryCount",
    "insufficientDataCount", "unfilledExitCount", "reason", "sourceCandidateCount", "sourceReasons", "sourceSignalAt", "sourceFinishedAt", "sourceJobId"],
  trades: ["symbol", "securityName", "signalDate", "rank", "buyDate", "sellDate", "buyPrice", "sellPrice",
    "fillBuyPrice", "fillSellPrice", "netReturn", "commission", "sellTax", "exitReason", "sourceJobId"],
};
const overnightSummaryFields = ["strategy", "startDate", "endDate", "signalCount", "candidateCount", "evaluatedCandidateCount",
  "lateSignalCount", "lateCandidateCount", "incompleteSignalCount"];
const overnightMetrics = ["tradeCount", "winRate", "averageNetReturn", "maxTradeLoss"];
const relatedJobFields = new Set(["sourceJobId", "resultJobId", "replayedFromJobId", "recomputedFromJobId", "repairedFromJobId"]);
const archiveFields = new Set(["dataVersion", "factorVersion", "backtestVersion", ...relatedJobFields]);

const selectedPhase = ref("sampleOut");
const localPage = ref(1);
watch(() => props.job.jobId, () => { selectedPhase.value = "sampleOut"; localPage.value = 1; });
watch(() => props.section, () => { localPage.value = 1; });
const result = computed(() => props.job.result);
const isFundamentals = computed(() => isFundamentalsCollection(props.job));
const isOvernightDaily = computed(() => isOvernightDailyBacktest(props.job));
const isTailResearch = computed(() => props.job.kind === "TAIL_RESEARCH");
const weakMarketObservation = computed(() => isTailResearch.value && isQuantWeakMarketObservation(result.value));
const tailSummary = computed(() => isTailResearch.value ? record(result.value?.tailSummary) : undefined);
const tailLate = computed(() => tailSummary.value?.signalStatus === "LATE_SIGNAL");
const isBigTrades = computed(() => props.job.kind === "COLLECT" && result.value?.dataType === "TRADES");
const sections = computed(() => {
  if (isFundamentals.value) return [];
  if (isOvernightDaily.value) return overnightSections;
  if (isBigTrades.value) return [{ key: "coverage", label: "数据覆盖" }, { key: "marketData", label: "大单成交明细" }] as const;
  return jobSections[props.job.kind];
});
const summary = computed(() => (isFundamentals.value
  ? ["dataType", "symbol", "checkedAt", "financials", "reportCount", "announcements", "announcementCount"]
  : isOvernightDaily.value ? overnightSummaryFields : summaryFields[props.job.kind]).flatMap((key) => {
  const value = key === "financials" || key === "announcements" ? record(result.value?.sourceStatus)?.[key] : result.value?.[key];
  if (key === "weakMarketWatchCount" && !weakMarketObservation.value) return [];
  const label = columnLabel(key);
  if (key === "strategy" && !value && props.job.kind === "AI_ANALYSIS" && result.value?.tradePlan) return [{ key, label, value: "综合" }];
  if (key === "sourceCounts") {
    const counts = Object.entries(record(value) ?? {})
      .filter(([, count]) => typeof count === "number")
      .sort(([left], [right]) => left.localeCompare(right));
    return counts.length ? [{
      key, label, value: counts.map(([source, count]) => `${formatQuantSource(source)} ${formatValue(count)}`).join(" · "),
    }] : [];
  }
  return value === undefined || value === null ? [] : [{ key, label, value: formatValue(value, key) }];
}));
const visibleSummary = computed(() => summary.value.filter(({ key }) => !archiveFields.has(key)));
const archiveSummary = computed(() => summary.value.filter(({ key }) => archiveFields.has(key)));
const dailyMetrics = computed(() => {
  const metrics = record(result.value?.metrics);
  return !isOvernightDaily.value || !metrics ? [] : overnightMetrics.map((field) => ({
    field, label: metricNames[field], value: formatValue(metrics[field], field),
  }));
});
const dailyCosts = computed(() => isOvernightDaily.value ? record(result.value?.costs) : undefined);
const dailyReferenceQuantity = computed(() => record(result.value?.metrics)?.referenceQuantity);
const reasons = computed(() => readStrings(result.value?.reasons)
  .filter((reason) => !weakMarketObservation.value || reason !== result.value?.marketReason));
const researchDate = computed(() => quantResearchDate(props.job));
const unavailable = computed(() => props.job.status === "SUCCEEDED" && props.job.quality === "UNAVAILABLE");
const originalShortCount = computed(() => {
  const archived = tailSummary.value?.candidateCount;
  if (typeof archived === "number") return archived;
  if (!weakMarketObservation.value || unavailable.value) return undefined;
  const counts = [result.value?.selectedCount, result.value?.watchCount, result.value?.excludedCount, result.value?.unverifiedCount];
  if (counts.every((value) => typeof value === "number")) return counts.reduce((sum, value) => sum + value, 0);
  if (props.section === "candidates" && !props.rowsBusy && !props.rowsError) return props.total;
  return undefined;
});
const limitations = computed(() => readStrings(result.value?.limitations));
const references = computed(() => Array.isArray(result.value?.references)
  ? result.value.references.map(referenceText).filter(Boolean) : []);
const phases = computed(() => Object.entries(phaseNames).flatMap(([key, label]) => {
  const phase = record(result.value?.phases)?.[key];
  const values = record(phase);
  const metrics = record(values?.metrics);
  return !values ? [] : [{
    key, label,
    status: statusNames[String(values.status)] ?? String(values.status ?? "—"),
    reasons: readStrings(values.reasons),
    figures: Object.entries(metrics ?? {}).map(([field, value]) => ({ field, label: metricNames[field] ?? field, value: formatValue(value, field) })),
  }];
}));
const currentPhase = computed(() => phases.value.find((phase) => phase.key === selectedPhase.value));
const phaseRows = computed(() => props.phaseMode ? props.rows.filter((row) => row.phase === selectedPhase.value) : props.rows);
const displayedRows = computed(() => props.phaseMode
  ? phaseRows.value.slice((localPage.value - 1) * props.pageSize, localPage.value * props.pageSize) : props.rows);
const displayedTotal = computed(() => props.phaseMode ? phaseRows.value.length : props.total);

function selectPhase(key: string): void {
  selectedPhase.value = key;
  localPage.value = 1;
  if (props.section !== "equity") emit("sectionChange", "equity");
}

function changePage(page: number): void {
  if (props.phaseMode) localPage.value = page;
  else emit("pageChange", page);
}

const curve = computed(() => {
  if (!props.phaseMode || props.section !== "equity" || currentPhase.value?.status === "无效") return undefined;
  const points = phaseRows.value.filter((row) => typeof row.date === "string" && typeof row.value === "number" && Number.isFinite(row.value));
  const first = points[0];
  if (points.length < 2 || typeof first?.value !== "number" || first.value <= 0) return undefined;
  const base = first.value;
  const benchmark = first.benchmarkClose;
  return {
    color: adminColors.value.palette,
    tooltip: { ...adminColors.value.tooltip, trigger: "axis", valueFormatter: (value: number) => formatValue(value, "returnRate") },
    legend: { textStyle: { color: adminColors.value.text }, data: ["组合", "基准"] },
    grid: { left: 62, right: 18, top: 34, bottom: 34 },
    xAxis: { ...adminColors.value.axis, type: "category", data: points.map((point) => point.date), axisLabel: { color: adminColors.value.text, hideOverlap: true } },
    yAxis: { ...adminColors.value.axis, splitLine: adminColors.value.splitLine, type: "value", axisLabel: { color: adminColors.value.text, formatter: (value: number) => formatValue(value, "returnRate") } },
    series: [
      { name: "组合", type: "line", showSymbol: false, data: points.map((point) => Number(point.value) / base - 1) },
      { name: "基准", type: "line", showSymbol: false, lineStyle: { type: "dashed" },
        data: points.map((point) => typeof benchmark === "number" && benchmark > 0 && typeof point.benchmarkClose === "number"
          ? point.benchmarkClose / benchmark - 1 : null) },
    ],
  };
});
const columns = computed(() => {
  const configured = isTailResearch.value && props.section === "candidates" ? tailCandidateFields
    : (isOvernightDaily.value ? overnightTableFields[props.section] : undefined) ?? tableFields[props.section];
  const hasCandidateStatus = props.section === "candidates" && displayedRows.value.some((row) => typeof row.coverageStatus === "string");
  return configured.map((key) => weakMarketObservation.value && props.section === "candidates" && key === "rank" ? "weakMarketRank" : key).filter((key) => {
    if ((props.phaseMode && key === "phase") || (hasCandidateStatus && key === "eligible")) return false;
    if (key === "coverageStatus") return hasCandidateStatus;
    if (key === "securityName") return displayedRows.value.some((row) => Object.hasOwn(row, "symbol"));
    if (key === "diagnostics") return displayedRows.value.some((row) => !!formatQuantFactorDiagnostics(row));
    if (key === "source" || key === "sourceFunction" || key === "amountSource" || key === "amountObservedAt") {
      return displayedRows.value.some((row) => typeof row[key] === "string" && row[key] !== "");
    }
    if (key === "fallbackFailures") return displayedRows.value.some((row) => Array.isArray(row[key]) && row[key].length > 0);
    return displayedRows.value.some((row) => Object.hasOwn(row, key));
  });
});
const eligibleForAi = computed(() => {
  if (isOvernightDaily.value || !props.canRun || props.job.status !== "SUCCEEDED" || unavailable.value || !result.value?.dataVersion) return false;
  if (props.job.kind === "RESEARCH") return Number(result.value.candidateCount) > 0;
  if (props.job.kind === "COLLECT") return Number(result.value.rowCount) > 0;
  return props.job.kind === "BACKTEST";
});
const replayKind = computed(() => props.job.status === "SUCCEEDED"
  && (props.job.kind === "RESEARCH" || props.job.kind === "TAIL_RESEARCH"));
const replayAvailable = computed(() => props.canRun && replayKind.value && result.value?.replayable === true);
const replayExpired = computed(() => replayKind.value && result.value?.replayable === false);

function record(value: QuantResultValue | undefined): QuantRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

function readStrings(value: QuantResultValue | undefined): string[] {
  if (typeof value === "string") return value ? [value] : [];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && !!item) : [];
}

function referenceText(value: QuantResultValue): string {
  if (typeof value === "string") return value;
  const fields = record(value);
  if (!fields) return "";
  return Object.entries(fields)
    .filter(([, item]) => item !== null && item !== undefined && typeof item !== "object")
    .map(([key, item]) => `${fieldNames[key] ?? key} · ${formatValue(item, key)}`).join(" · ");
}

function getComponents(row: QuantRecord): QuantRecord[] {
  return Array.isArray(row.components) ? row.components.flatMap((item) => {
    const component = record(item);
    return component ? [component] : [];
  }) : [];
}

function formatValue(value: QuantResultValue | undefined, field = ""): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "number") {
    if (percentFields.has(field)) return new Intl.NumberFormat("zh-CN", {
      style: "percent", maximumFractionDigits: costRateFields.has(field) ? 8 : 2,
    }).format(value);
    return new Intl.NumberFormat("zh-CN", {
      maximumFractionDigits: field === "score" ? 4 : 6,
      signDisplay: field === "amountVolumeDifference" ? "exceptZero" : "auto",
    }).format(value);
  }
  if (typeof value !== "string") return "—";
  if (["signalAt", "amountObservedAt", "checkedAt", "sourceSignalAt", "sourceFinishedAt", "scheduledPublishAt", "evidenceCutoff", "repairEvidenceCutoff"].includes(field)) return formatQuantTime(value);
  if (["coverageFrom", "coverageTo", "sourceWindowFrom", "sourceWindowTo"].includes(field)) return value.replace("T", " ");
  if (field === "source" || field === "amountSource") return formatQuantSource(value);
  if (field === "factor") return quantFactorLabel(value);
  if (field === "mode") return value === "RECHECK" ? "重新校验" : "补齐缺口";
  if (weakMarketObservation.value && field === "marketStatus") return "偏弱";
  if (weakMarketObservation.value && field === "group" && value === "TAIL") return QUANT_TAIL_WEAK_MARKET_LIST;
  if (isTailResearch.value && (field !== "status" || props.section === "comparison")) {
    const label = tailValueLabels[field]?.[value];
    if (label) return label;
  }
  return statusNames[value] ?? value;
}

function formatRowValue(row: QuantRecord, field: string): string {
  if (weakMarketObservation.value && field === "decision" && typeof row.weakMarketRank === "number") return "弱市观察";
  if (field === "securityName") return formatQuantSecurityName(row.securityName);
  if (field === "diagnostics") return formatQuantFactorDiagnostics(row) || "—";
  if (props.section === "factors" && field === "status" && quantFactorMissing(row)) return "缺失";
  if (field === "value" && typeof row.factor === "string") return formatQuantFactorValue(row);
  if (field === "sourceReasons") return readStrings(row.sourceReasons).join("；") || "—";
  if (field === "sellTax" && typeof row.sellTax === "number") {
    return formatValue(row.sellTax);
  }
  if (field === "fallbackFailures" && Array.isArray(row.fallbackFailures)) {
    return row.fallbackFailures.flatMap((item) => {
      const failure = record(item);
      return failure ? [[failure.tradeDate, failure.reason].filter((value) => typeof value === "string" && value).join(" · ")] : [];
    }).filter(Boolean).join("；") || "—";
  }
  if (field === "coverageStatus") return quantCandidateStatus(row);
  if (field === "reason" && ((props.section === "candidates" && row.eligible === true)
    || quantExemptionReason(row.coverageStatus ?? row.status, row.reason))) return "—";
  if (props.section === "coverage" && field === "status" && typeof row.status === "string") {
    const exemption = quantExemptionReason(row.status, row.reason);
    if (exemption) return `免采 · ${exemption}`;
    const label = QUANT_RESEARCH_COVERAGE_LABELS[row.status];
    if (label && (row.status !== "LIMITED" || props.job.kind === "RESEARCH")) return label;
  }
  return formatValue(row[field], field);
}

function columnLabel(field: string): string {
  if (field === "value" && props.section === "equity") return "组合净值";
  if (field === "volume" && isBigTrades.value) return "成交量（股）";
  if (isTailResearch.value && field === "phase") return "发布阶段";
  if (isTailResearch.value && field === "benchmarkReturn") return "沪深 300 涨跌幅";
  if (isTailResearch.value && field === "candidateCount") return "对照候选数";
  if (weakMarketObservation.value && field === "selectedCount") return "正式入选";
  if (isOvernightDaily.value && overnightLabels[field]) return overnightLabels[field];
  return fieldNames[field] ?? field;
}

const numericColumns = new Set([
  "rank", "weakMarketRank", "score", "rowCount", "open", "high", "low", "close", "price", "volume", "amount", "turnover",
  "amountSourceVolume", "amountVolumeDifference", "quantity", "returnRate",
]);

const columnWidths: Partial<Record<string, number>> = {
  securityName: 128, date: 135, time: 135, reason: 180, status: 132, coverageStatus: 132, sourceFunction: 165,
  amountSourceVolume: 142, amountVolumeDifference: 177, amountObservedAt: 155, fallbackFailures: 245, diagnostics: 200,
  signalDate: 116, buyDate: 116, sellDate: 116, sourceSignalAt: 168, sourceFinishedAt: 168, sourceJobId: 280,
  sourceReasons: 205, revisionIds: 300,
};
</script>

<template>
  <section class="quant-detail" aria-labelledby="quant-detail-title">
    <div class="quant-detail-heading">
      <div class="quant-detail-key">
        <h2 id="quant-detail-title">{{ quantJobLabel(job) }}</h2>
        <span v-if="researchDate" class="quant-research-date">研究日 <time :datetime="researchDate">{{ researchDate }}</time></span>
      </div>
      <div v-if="eligibleForAi || replayAvailable" class="quant-detail-actions">
        <el-button v-if="replayAvailable" :icon="RefreshRight" :loading="replayBusy" @click="emit('replay')">按原版本重跑</el-button>
        <el-button v-if="eligibleForAi" :icon="ChatDotRound" @click="emit('analyze', job.jobId)">申请 AI 解读</el-button>
      </div>
    </div>
    <div class="quant-detail-status">
      <el-tag :type="job.status === 'FAILED' ? 'danger' : job.status === 'SUCCEEDED' ? 'success' : 'info'" size="small">{{ QUANT_STATUSES[job.status] }}</el-tag>
      <el-tag v-if="job.quality" :type="unavailable || job.quality === 'LIMITED' ? 'warning' : 'info'" size="small" effect="plain">数据{{ formatValue(job.quality, "status") }}</el-tag>
      <el-tag v-if="result?.recomputedAfterBackfill === true" size="small" effect="plain">补采后重算</el-tag>
      <time v-if="job.kind === 'RESEARCH' && typeof result?.signalAt === 'string'" :datetime="result.signalAt">证据截止 {{ formatQuantTime(result.signalAt) }}</time>
      <time v-if="isTailResearch && typeof result?.signalAt === 'string'" :datetime="result.signalAt">发布时间 {{ formatQuantTime(result.signalAt) }}</time>
      <time :datetime="job.updatedAt">更新于 {{ formatQuantTime(job.updatedAt) }}</time>
      <details class="quant-task-id"><summary>任务编号</summary><code>{{ job.jobId }}</code></details>
    </div>

    <p v-if="job.error" class="quant-notice quant-notice-danger" role="alert"><el-icon><Warning /></el-icon>{{ job.error }}</p>
    <p v-else-if="job.status === 'QUEUED' || job.status === 'RUNNING'" class="quant-notice" role="status">任务处理中，结果将在完成后显示。</p>

    <p v-if="replayError" class="quant-notice quant-notice-danger" role="alert"><el-icon><Warning /></el-icon>{{ replayError }}</p>
    <p v-if="replayExpired" class="quant-notice">原始输入已到期或不可用，历史结果仍可查阅。</p>
    <p v-if="weakMarketObservation || tailLate" class="quant-notice quant-weak-market" role="status">
      <strong v-if="tailLate">信号晚到 · 仅供复盘</strong>
      <strong v-else>{{ QUANT_TAIL_WEAK_MARKET_LABEL }}</strong>
      <span v-if="typeof result?.marketReason === 'string' && result.marketReason">{{ result.marketReason }}</span>
    </p>

    <section v-if="unavailable && job.kind === 'RESEARCH'" class="quant-unavailable" aria-label="不可用研究结果">
      <el-alert
        type="warning" show-icon :closable="false"
        :title="researchDate ? researchDate + ' 研究数据不可用' : '研究数据不可用'"
        :description="reasons.join('；') || '该批次没有可供评估的数据。'"
      />
      <el-button v-if="canRun" type="primary" plain @click="emit('customResearch')">调整研究日期</el-button>
    </section>
    <dl v-else-if="!isOvernightDaily && visibleSummary.length" class="quant-summary">
      <div v-for="item in visibleSummary" :key="item.key">
        <dt>{{ item.label }}</dt><dd>{{ item.value }}</dd>
      </div>
      <div v-if="originalShortCount != null">
        <dt>原短期候选</dt><dd>{{ formatValue(originalShortCount) }}</dd>
      </div>
    </dl>
    <details v-if="archiveSummary.length" class="quant-detail-disclosure">
      <summary>版本与关联任务</summary>
      <dl class="quant-summary">
        <div v-for="item in archiveSummary" :key="item.key">
          <dt>{{ item.label }}</dt>
          <dd>
            <el-button v-if="relatedJobFields.has(item.key)" link type="primary" @click="emit('relatedTask', item.value)">查看任务</el-button>
            <code>{{ item.value }}</code>
          </dd>
        </div>
      </dl>
    </details>

    <section v-if="isOvernightDaily && result" class="quant-phase" aria-label="单区间日线模拟结果">
      <div class="quant-phase-heading"><h3>日线模拟</h3><span>T+1 买入 · T+2 卖出</span></div>
      <dl v-if="dailyMetrics.length" class="quant-phase-metrics">
        <div v-for="item in dailyMetrics" :key="item.field"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
      </dl>
      <details class="quant-detail-disclosure">
        <summary>回测区间与交易成本</summary>
        <p v-if="dailyCosts" class="quant-daily-costs">
          买入佣金 {{ formatValue(dailyCosts.buyCommission, "buyCommission") }} · 卖出佣金 {{ formatValue(dailyCosts.sellCommission, "sellCommission") }} · 最低佣金 {{ formatValue(dailyCosts.minCommission) }} 元 · 卖出税率 {{ formatValue(dailyCosts.sellTax, "sellTax") }} · 滑点 {{ formatValue(dailyCosts.slippagePerShare) }} 元/股<span v-if="typeof dailyReferenceQuantity === 'number'"> · 每笔按 {{ formatValue(dailyReferenceQuantity) }} 股测算</span>
        </p>
        <dl v-if="visibleSummary.length" class="quant-summary">
          <div v-for="item in visibleSummary" :key="item.key"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
        </dl>
      </details>
    </section>

    <ul v-if="reasons.length && !(unavailable && job.kind === 'RESEARCH')" class="quant-reasons" aria-label="结果质量说明">
      <li v-for="(reason, index) in reasons" :key="index">{{ reason }}</li>
    </ul>

    <div v-if="phases.length" class="quant-phases">
      <div v-if="phaseMode" class="quant-section-actions" role="group" aria-label="回测区间">
        <el-button v-for="phase in phases" :key="phase.key" :aria-pressed="phase.key === selectedPhase" :type="phase.key === selectedPhase ? 'primary' : 'default'" @click="selectPhase(phase.key)">{{ phase.label }}</el-button>
      </div>
      <section v-for="phase in (phaseMode ? phases.filter((item) => item.key === selectedPhase) : phases)" :key="phase.key" class="quant-phase">
        <div class="quant-phase-heading"><h3>{{ phase.label }}</h3><span>{{ phase.status }}</span></div>
        <dl v-if="phase.figures.length" class="quant-phase-metrics">
          <div v-for="figure in phase.figures" :key="figure.field"><dt>{{ figure.label }}</dt><dd>{{ figure.value }}</dd></div>
        </dl>
        <ul v-if="phase.reasons.length" class="quant-reasons"><li v-for="(reason, index) in phase.reasons" :key="index">{{ reason }}</li></ul>
      </section>
    </div>

    <section v-if="job.kind === 'AI_ANALYSIS' && result" class="quant-ai" aria-label="AI 解读">
      <div v-if="typeof result.summary === 'string' && result.summary" class="quant-ai-summary">
        <h3>解读摘要</h3><p>{{ result.summary }}</p>
      </div>
      <QuantAiTradePlan :value="result.tradePlan" />
      <div v-if="limitations.length"><h3>适用限制</h3><ul><li v-for="(limit, index) in limitations" :key="index">{{ limit }}</li></ul></div>
      <div v-if="references.length"><h3>引用证据</h3><ul><li v-for="(reference, index) in references" :key="index">{{ reference }}</li></ul></div>
    </section>

    <section v-if="sections.length && job.status === 'SUCCEEDED' && !(unavailable && job.kind === 'RESEARCH') && (!phaseMode || currentPhase?.status !== '无效')" class="quant-data-section" aria-label="结果明细">
      <div class="quant-section-actions" role="group" aria-label="结果明细类型">
        <el-button
          v-for="tab in sections" :key="tab.key" :type="tab.key === section ? 'primary' : 'default'"
          :plain="tab.key === section" :aria-pressed="tab.key === section" @click="emit('sectionChange', tab.key)"
        >
          {{ tab.label }}
        </el-button>
      </div>
      <p v-if="weakMarketObservation && section === 'comparison'" class="quant-detail-empty">{{ QUANT_TAIL_WEAK_MARKET_COMPARISON_NOTE }}</p>
      <p
        v-if="weakMarketObservation && section === 'candidates' && result?.weakMarketWatchCount === 0
          && !unavailable && !reasons.length && !result.unverifiedCount"
        class="quant-detail-empty" role="status"
      >
        本批次暂无弱市观察标的。
      </p>
      <div v-if="rowsError" class="quant-notice quant-notice-danger" role="alert">
        <el-icon><Warning /></el-icon><span>{{ rowsError }}</span><el-button text @click="emit('reloadRows')">重试</el-button>
      </div>
      <template v-else>
        <BaseChart v-if="curve && !rowsBusy" :option="curve" accessible-label="所选回测区间组合与基准累计收益" height="240px" />
        <el-table flexible scrollbar-always-on :scrollbar-tabindex="0" role="region" aria-label="任务明细" v-if="columns.length" v-loading="rowsBusy" :data="displayedRows" stripe class="admin-table">
          <el-table-column v-if="section === 'candidates' && !isTailResearch" type="expand">
            <template #default="{ row }">
              <p v-if="!getComponents(row).length" class="quant-detail-empty">暂无计分项</p>
              <ul v-else class="quant-factor-list" aria-label="分项得分">
                <li v-for="(component, index) in getComponents(row)" :key="index">
                  <strong>{{ formatValue(component.factor, "factor") }}</strong>
                  <span>原始值 {{ quantFactorMissing(component) ? "缺失" : formatQuantFactorValue(component) }}</span>
                  <span v-if="formatQuantFactorDiagnostics(component)">{{ formatQuantFactorDiagnostics(component) }}</span>
                  <span>百分位 {{ formatQuantFactorPercentile(component) }}</span>
                  <span>权重 {{ formatValue(component.weight, "weight") }}</span>
                  <span>评分贡献 {{ formatQuantFactorContribution(component) }}</span>
                </li>
              </ul>
            </template>
          </el-table-column>
          <el-table-column
            v-for="field in columns" :key="field" :label="columnLabel(field)"
            :min-width="columnWidths[field] ?? 94"
            :align="numericColumns.has(field) ? 'right' : 'left'"
          >
            <template #default="{ row }">
              <details v-if="field === 'revisionIds' && Array.isArray(row.revisionIds)" class="quant-revision-list">
                <summary>{{ row.revisionIds.length }} 条版本</summary><code>{{ row.revisionIds.join("、") }}</code>
              </details>
              <template v-else>{{ formatRowValue(row, field) }}</template>
            </template>
          </el-table-column>
        </el-table>
        <p v-else-if="rowsBusy" class="quant-detail-empty" role="status">正在读取明细…</p>
        <el-empty v-else description="暂无明细" :image-size="52" />
      </template>
      <div v-if="displayedTotal > pageSize" class="pagination-bar">
        <el-pagination
          :current-page="phaseMode ? localPage : page" :page-size="pageSize" :total="displayedTotal" :pager-count="5"
          layout="prev, pager, next" aria-label="任务明细分页" @current-change="changePage"
        />
      </div>
    </section>
    <p v-else-if="job.status === 'SUCCEEDED' && !result" class="quant-notice"><el-icon><CircleCheck /></el-icon>任务已完成，暂无可展示结果。</p>
  </section>
</template>

<style scoped>
.quant-detail { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; min-width: 0; }
.quant-detail-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.quant-detail-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.quant-detail-actions > .el-button { margin: 0; min-height: 44px; }
.quant-detail-key { display: grid; gap: 4px; min-width: 0; }
.quant-detail-key h2 { margin: 0; font-size: 19px; line-height: 1.35; }
.quant-research-date, .quant-detail-status time { color: var(--color-text-secondary); font-size: 13px; }
.quant-detail-status { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.quant-task-id { color: var(--color-text-secondary); font-size: 13px; overflow-wrap: anywhere; }
.quant-task-id summary { cursor: pointer; }
.quant-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); margin: 0; gap: 1px; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-border); }
.quant-summary div { display: grid; gap: 3px; padding: 9px 11px; min-width: 0; background: var(--color-surface-subtle); }
.quant-summary dt, .quant-phase-metrics dt { color: var(--color-text-secondary); font-size: 12px; }
.quant-summary dd, .quant-phase-metrics dd { margin: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.quant-unavailable { display: grid; justify-items: start; gap: 12px; }
.quant-notice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; padding: 10px 12px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface-subtle); font-size: 13px; }
.quant-notice-danger { color: var(--color-danger); }
.quant-reasons { margin: 0; padding: 8px 12px 8px 30px; border-left: 3px solid var(--color-warning); background: var(--color-surface-subtle); color: var(--color-text); font-size: 13px; }
.quant-reasons li + li { margin-top: 3px; }
.quant-weak-market { display: grid; gap: 3px; overflow-wrap: anywhere; }
.quant-detail-disclosure { min-width: 0; }
.quant-detail-disclosure summary { min-height: 44px; align-content: center; cursor: pointer; font-weight: 650; }
.quant-detail-disclosure code { display: block; overflow-wrap: anywhere; }
.quant-detail-disclosure .quant-daily-costs { margin-block: 4px 10px; }
.quant-phases { display: grid; gap: 9px; }
.quant-phase { overflow: hidden; display: grid; gap: 8px; padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); }
.quant-phase-heading { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.quant-phase-heading h3, .quant-ai h3 { margin: 0; font-size: 14px; }
.quant-phase-heading span { color: var(--color-text-secondary); font-size: 13px; }
.quant-phase-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 6px 10px; margin: 0; }
.quant-daily-costs { margin: 0; color: var(--color-text-secondary); font-size: 13px; }
.quant-revision-list summary { cursor: pointer; }
.quant-revision-list code { white-space: normal; overflow-wrap: anywhere; }
.quant-data-section, .quant-ai { display: grid; gap: 10px; min-width: 0; }
.quant-section-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.quant-section-actions > .el-button { margin: 0; min-height: 44px; }
.quant-factor-list { margin: 0; padding: 10px 14px; display: grid; list-style: none; gap: 6px; font-size: 12px; }
.quant-factor-list li { display: flex; flex-wrap: wrap; gap: 6px 14px; }
.quant-detail-empty { margin: 0; padding: 10px 14px; color: var(--color-text-secondary); }
.quant-ai { padding: 12px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
.quant-ai-summary p { white-space: pre-wrap; overflow-wrap: anywhere; }
.quant-ai p, .quant-ai ul { margin: 4px 0 0; font-size: 14px; }
.quant-ai ul { padding-left: 20px; }
.quant-ai li { overflow-wrap: anywhere; }
</style>
