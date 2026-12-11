import { getQuantRows } from "@/api/quant";
import type { QuantDates, QuantDraft, QuantJob, QuantJobKind, QuantJobStatus, QuantManualJobKind, QuantRecord, QuantSection, QuantStrategy, QuantTailComparisonGroup, QuantTailComparisonStatus, QuantTailDecision, QuantTailMarketStatus, QuantTailPattern, QuantTailPhase } from "@/types/quant";

export const QUANT_KINDS: Record<QuantJobKind, string> = {
  COLLECT: "行情采集", RESEARCH: "盘后排名", TAIL_RESEARCH: "尾盘联合研究", BACKTEST: "策略回测", AI_ANALYSIS: "DeepSeek 解读",
};

export const QUANT_MANUAL_KINDS = ["COLLECT", "RESEARCH", "BACKTEST", "AI_ANALYSIS"] as const satisfies readonly QuantManualJobKind[];

export const QUANT_TAIL_MARKET_LABELS: Record<QuantTailMarketStatus, string> = {
  READY: "可评估", WEAK: "市场偏弱，等待", UNVERIFIED: "市场证据待核验",
};

export const QUANT_TAIL_PHASE_LABELS: Record<QuantTailPhase, string> = {
  INDUSTRY: "准备行业证据", WAIT_RESEARCH: "等待原短期排名", STOCK_MINUTES: "验证个股分钟行情", WAIT_PUBLISH: "等待定时发布", PUBLISHED: "已发布",
};

export const QUANT_TAIL_DECISION_LABELS: Record<QuantTailDecision, string> = {
  SELECTED: "入选", WATCH: "观察", EXCLUDED: "排除", UNVERIFIED: "待核验",
};

export const QUANT_TAIL_PATTERN_LABELS: Record<QuantTailPattern, string> = {
  BREAKOUT_PULLBACK: "突破新高后缩量企稳", ABOVE_VWAP_RISE: "拉升守均价线", VWAP_SUPPORT: "冲高回撤获支撑",
  BREAK_OPEN: "冲高跌破开盘", FAILED_REBOUND: "反弹未收复开盘", SIDEWAYS: "横盘",
};

export const QUANT_TAIL_COMPARISON_GROUP_LABELS: Record<QuantTailComparisonGroup, string> = {
  SHORT: "原短期排名", SECTOR: "板块联合初筛", TAIL: "尾盘确认",
};

export const QUANT_TAIL_COMPARISON_STATUS_LABELS: Record<QuantTailComparisonStatus, string> = {
  PENDING: "等待次日行情", READY: "可对照", LIMITED: "有效样本不足", LATE_SIGNAL: "信号晚到", UNAVAILABLE: "不可对照",
};

export function isFundamentalsCollection(job: QuantJob): boolean {
  return job.kind === "COLLECT" && job.result?.dataType === "FUNDAMENTALS";
}

export function isOvernightDailyBacktest(job?: QuantJob): boolean {
  return job?.kind === "BACKTEST" && job.result?.mode === "overnightDaily";
}

export function quantJobLabel(job: QuantJob): string {
  if (isFundamentalsCollection(job)) return "基本面采集";
  if (isOvernightDailyBacktest(job)) return "隔夜回测 · 日线模拟";
  return QUANT_KINDS[job.kind];
}

export function quantAiCardKey(resultJobId: string, symbol: string, strategy: QuantStrategy): string {
  return JSON.stringify([resultJobId, symbol, strategy]);
}

export const QUANT_STATUSES: Record<QuantJobStatus, string> = {
  QUEUED: "排队中", RUNNING: "运行中", SUCCEEDED: "已完成", FAILED: "失败",
};

export const QUANT_MINUTE_PERIODS = [1, 5, 15, 30, 60] as const;

export const QUANT_STRATEGIES: Record<QuantStrategy, string> = {
  short: "短期 · 1–5 日", medium: "中期 · 6–60 日", long: "长期 · 61–250 日",
};

export const QUANT_WARMUP_LABEL = "数据正常 · 观察期未满";

export const QUANT_RESEARCH_COVERAGE_LABELS: Readonly<Partial<Record<string, string>>> = {
  RISK: "风险", WARMUP: QUANT_WARMUP_LABEL, LIMITED: "数据不足", NOT_ELIGIBLE: "不参评", EXEMPT: "免采",
};

const quantFactorLabels: Readonly<Partial<Record<string, string>>> = {
  return_5d: "5 日动量", relative_20d: "20 日相对强度", relative_60d: "60 日相对强度",
  relative_120d: "120 日相对强度", trend_60d: "60 日趋势", trend_120d: "120 日趋势",
  amount_20d: "20 日平均成交额（元）", volatility_20d: "20 日收益波动率", volatility_60d: "60 日收益波动率",
  yang_zhang_20d: "Yang–Zhang 20 日波动率", yang_zhang_60d: "Yang–Zhang 60 日波动率",
  zero_amount_days_20d: "20 日零成交天数", macd_confirmation: "MACD 趋势确认", kdj_confirmation: "KDJ 动量确认",
  volume_confirmation: "成交量确认", turnover_confirmation: "换手率确认",
};

const quantFactorDiagnostics: Readonly<Partial<Record<string, readonly [key: string, label: string, unit?: "percent" | "ratio"][]>>> = {
  macd_confirmation: [["dif", "DIF"], ["dea", "DEA"]],
  kdj_confirmation: [["k", "K"], ["d", "D"], ["j", "J"]],
  volume_confirmation: [["volumeRatio", "量比", "ratio"]],
  turnover_confirmation: [["turnoverRate", "换手率", "percent"], ["turnoverRatio", "换手率比值", "ratio"]],
};

const quantFactorNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 });
const quantFactorPercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });

export function quantFactorLabel(value: unknown): string {
  return typeof value === "string" ? quantFactorLabels[value] ?? value : "—";
}

export function quantFactorMissing(factor: QuantRecord): boolean {
  return factor.missing === true || (factor.status === "UNAVAILABLE"
    && typeof factor.factor === "string" && Object.hasOwn(quantFactorDiagnostics, factor.factor));
}

export function formatQuantFactorValue(factor: QuantRecord): string {
  if (quantFactorMissing(factor) || typeof factor.value !== "number" || !Number.isFinite(factor.value)) return "—";
  const percent = typeof factor.factor === "string" && /^(return|relative|trend|volatility|yang_zhang|drawdown)_/.test(factor.factor);
  return (percent ? quantFactorPercent : quantFactorNumber).format(factor.value);
}

export function formatQuantFactorPercentile(factor: QuantRecord): string {
  if (typeof factor.percentile !== "number" || !Number.isFinite(factor.percentile)) return "—";
  const percentile = quantFactorPercent.format(factor.percentile);
  return quantFactorMissing(factor) ? `${percentile}（中性）` : percentile;
}

export function formatQuantFactorContribution(factor: QuantRecord): string {
  if (typeof factor.contribution === "number" && Number.isFinite(factor.contribution)) {
    return quantFactorNumber.format(factor.contribution);
  }
  if (!quantFactorMissing(factor) && typeof factor.percentile === "number" && typeof factor.weight === "number") {
    const contribution = factor.percentile * factor.weight;
    if (Number.isFinite(contribution)) return quantFactorNumber.format(contribution);
  }
  return "—";
}

export function formatQuantFactorDiagnostics(factor: QuantRecord): string {
  const diagnostics = factor.diagnostics;
  if (typeof factor.factor !== "string" || !diagnostics || typeof diagnostics !== "object" || Array.isArray(diagnostics)) return "";
  const fields = quantFactorDiagnostics[factor.factor];
  if (!fields) return "";
  return fields.flatMap(([key, label, unit]) => {
    const value = diagnostics[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return [];
    const formatted = (unit === "percent" ? quantFactorPercent : quantFactorNumber).format(value);
    return [`${label} ${formatted}${unit === "ratio" ? " 倍" : ""}`];
  }).join(" · ");
}

export function quantExemptionReason(status: unknown, reason: unknown): string | undefined {
  if ((status !== "EXEMPT" && status !== "NOT_ELIGIBLE") || typeof reason !== "string") return undefined;
  if (/^(研究日|所选区间)?尚未上市$/.test(reason)) return "尚未上市";
  if (/^(已有)?全天停牌(证据)?$/.test(reason)) return "全天停牌";
  return undefined;
}

export function quantCandidateStatus(row: QuantRecord): string {
  if (row.eligible === true) return "入选";
  const exemption = quantExemptionReason(row.coverageStatus, row.reason);
  if (exemption) return `免采 · ${exemption}`;
  if (typeof row.coverageStatus === "string") {
    const label = QUANT_RESEARCH_COVERAGE_LABELS[row.coverageStatus];
    if (label) return label;
    if (row.coverageStatus === "AVAILABLE") return "未入选";
  }
  return /(?:缺少|缺失|缺口|不可用|未核验|不足|不齐)/.test(String(row.reason ?? "")) ? "数据不足" : "未入选";
}

const chinaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
const chinaDateTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" });
const chinaClock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23" });

export function shanghaiDate(date = new Date()): string {
  return chinaDate.format(date);
}

export function latestResearchDate(now = new Date()): string {
  return shanghaiDate(chinaClock.format(now) > "15:00:00.000" ? now : new Date(now.getTime() - 86_400_000));
}

export function quantResearchDate(job?: QuantJob): string | undefined {
  if (job?.kind !== "RESEARCH" && job?.kind !== "TAIL_RESEARCH") return undefined;
  const asOf = job?.result?.asOf;
  return (typeof asOf === "string" ? asOf : job.researchDate) || undefined;
}

export function formatQuantTime(value: string): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) || !/([Zz]|[+-]\d{2}:\d{2})$/.test(value) ? value : chinaDateTime.format(parsed);
}

export function formatQuantSource(source: string): string {
  if (source === "akshare:sina") return "AKShare · 新浪";
  if (source === "tencent:securities") return "腾讯证券";
  return source;
}

export function formatQuantSecurityName(name: unknown): string {
  const label = typeof name === "string" ? name.trim() : "";
  return label || "—";
}

function validRange(range: QuantDates): boolean {
  return !!range.startDate && !!range.endDate && range.startDate <= range.endDate;
}

export function validateQuantDraft(draft: QuantDraft): string {
  switch (draft.kind) {
    case "COLLECT": {
      const params = draft.parameters;
      if (params.dataType === "FUNDAMENTALS") return /^\d{6}$/.test(params.symbol) ? "" : "请输入六位股票代码";
      if (params.dataType !== "DAILY") {
        return !params.symbol || !/^\d{6}$/.test(params.symbol) || !params.tradeDate
          ? "请输入六位股票代码和交易日期"
          : "";
      }
      if (params.symbol && (!params.assetType || !(params.assetType === "INDEX" ? /^(sh|sz)\d{6}$/ : /^\d{6}$/).test(params.symbol))) {
        return "请输入与资产类型匹配的证券代码";
      }
      if (params.assetType === "INDEX" && !params.symbol) return "请输入指数代码";
      if (Boolean(params.startDate) !== Boolean(params.endDate)) return "开始日期和结束日期须同时填写";
      if (params.startDate && params.endDate && params.startDate > params.endDate) return "开始日期须早于或等于结束日期";
      return "";
    }
    case "RESEARCH":
      if (!draft.parameters.asOf) return "请选择研究日期";
      if (draft.parameters.asOf > latestResearchDate()) return "请选择已收盘的研究日期（北京时间）";
      return "";
    case "BACKTEST": {
      if (draft.parameters.mode === "overnightDaily") {
        const { dateRange, costs } = draft.parameters;
        if (!validRange(dateRange)) return "请选择有效的回测起止日期";
        if (dateRange.endDate > latestResearchDate()) return "请选择已收盘的回测日期（北京时间）";
        if (Object.values(costs).some((value) => !Number.isFinite(value) || value < 0)) return "请填写全部非负交易成本";
        if ([costs.buyCommission, costs.sellCommission, costs.sellTax].some((rate) => rate >= 1)) return "费率须小于 100%";
        return "";
      }
      const { sampleIn, validation, sampleOut, costs, sourceJobId, symbols } = draft.parameters;
      if (![sampleIn, validation, sampleOut].every(validRange)) return "请填写每个回测区间的起止日期";
      if (sampleIn.endDate >= validation.startDate || validation.endDate >= sampleOut.startDate) return "样本内、验证、样本外区间须按时间递进且互不重叠";
      const hasSourceJob = Boolean(sourceJobId);
      const hasSymbols = Array.isArray(symbols) && symbols.length > 0;
      if (hasSourceJob === hasSymbols) {
        return hasSourceJob ? "回测来源只能选择研究任务或自定义标的之一" : "请选择研究任务或自定义标的";
      }
      if (Object.values(costs).some((value) => !Number.isFinite(value) || value < 0)) return "请填写全部非负交易成本";
      if (costs.buyCommission >= 1 || costs.sellCommission >= 1 || costs.sellTax >= 1 || costs.slippage >= 1) {
        return "费率和滑点须小于 100%";
      }
      return "";
    }
    case "AI_ANALYSIS":
      return draft.parameters.resultJobId ? "" : "请输入已有结果的任务 ID";
  }
}

export function quantRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export async function readQuantSection(jobId: string, section: QuantSection, current: () => boolean): Promise<QuantRecord[]> {
  const rows: QuantRecord[] = [];
  for (let pageNum = 1; current(); pageNum += 1) {
    const page = await getQuantRows(jobId, { section, pageNum, pageSize: 100 });
    if (!current()) break;
    rows.push(...page.list);
    if (rows.length >= page.total) break;
    if (!page.list.length) throw new Error("结果分页不完整，请重试");
  }
  return rows;
}
