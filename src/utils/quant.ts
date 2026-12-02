import { getQuantRows } from "@/api/quant";
import type { QuantDates, QuantDraft, QuantJob, QuantJobKind, QuantJobStatus, QuantRecord, QuantSection, QuantStrategy } from "@/types/quant";

export const QUANT_KINDS: Record<QuantJobKind, string> = {
  COLLECT: "行情采集", RESEARCH: "盘后排名", BACKTEST: "策略回测", AI_ANALYSIS: "DeepSeek 解读",
};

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
  if (job?.kind !== "RESEARCH") return undefined;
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
