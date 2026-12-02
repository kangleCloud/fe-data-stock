import type { PageQuery, PageResponse } from "@/types/api";

export type QuantJobKind = "COLLECT" | "RESEARCH" | "BACKTEST" | "AI_ANALYSIS";
export type QuantJobStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
export type QuantDailyAsset = "STOCK" | "INDEX";
export type QuantStrategy = "short" | "medium" | "long";
export type QuantDataType = "DAILY" | "MINUTE" | "TRADES";
export type QuantCollectMode = "FILL_GAPS" | "RECHECK";
export type QuantMinutePeriod = 1 | 5 | 15 | 30 | 60;
export type QuantSection = "coverage" | "candidates" | "factors" | "orders" | "trades" | "equity" | "marketData";

export interface QuantDates {
  startDate: string;
  endDate: string;
}

export interface QuantCost {
  buyCommission: number;
  sellCommission: number;
  sellTax: number;
  slippage: number;
  minCommission: number;
}

export interface QuantParameters {
  COLLECT: {
    dataType: QuantDataType;
    mode?: QuantCollectMode;
    assetType?: QuantDailyAsset;
    symbol?: string;
    symbols?: string[];
    startDate?: string;
    endDate?: string;
    tradeDate?: string;
    period?: QuantMinutePeriod;
  };
  RESEARCH: { asOf: string; strategy?: QuantStrategy; assetType?: "STOCK" };
  BACKTEST: {
    assetType: "STOCK";
    group: "MAIN";
    strategy: QuantStrategy;
    sampleIn: QuantDates;
    validation: QuantDates;
    sampleOut: QuantDates;
    costs: QuantCost;
    sourceJobId?: string;
    symbols?: string[];
  };
  AI_ANALYSIS: { resultJobId: string; symbol?: string };
}

export type QuantDraft = { [K in QuantJobKind]: { kind: K; parameters: QuantParameters[K] } }[QuantJobKind];
export interface QuantReplayDraft {
  kind: "RESEARCH" | "BACKTEST";
  parameters: { replayJobId: string };
}

export type QuantJobRequest = (QuantDraft | QuantReplayDraft) & { requestId: string };

export type QuantResultValue = string | number | boolean | null | QuantResultValue[] | QuantRecord;
export interface QuantRecord { [field: string]: QuantResultValue | undefined }

export interface QuantJob {
  jobId: string;
  requestId: string;
  kind: QuantJobKind;
  status: QuantJobStatus;
  quality?: string | null;
  createdAt: string;
  updatedAt: string;
  researchDate?: string | null;
  result?: QuantRecord | null;
  error?: string | null;
}

export interface QuantJobQuery extends PageQuery {
  kind?: QuantJobKind;
  status?: QuantJobStatus;
}

export interface QuantRowsQuery extends PageQuery {
  section?: QuantSection;
  strategy?: QuantStrategy;
  symbol?: string;
}

export interface QuantBacktestOption {
  symbol: string;
  assetType: "STOCK";
  group: "MAIN";
  benchmark: string;
  startDate: string;
  endDate: string;
}

export interface QuantBacktestOptionsQuery extends PageQuery {
  assetType: "STOCK";
  group: "MAIN";
  startDate: string;
  endDate: string;
  keyword?: string;
}

export type QuantAuditStatus = "COVERED" | "EXEMPT" | "GAP" | "UNVERIFIED" | "RISK";
export type QuantAuditScopeStatus = "READY" | "CALENDAR_UNVERIFIED" | "NON_TRADING_DAY" | "UNIVERSE_UNVERIFIED";

export interface QuantCoverageAuditQuery extends PageQuery {
  tradeDate: string;
  assetType: "STOCK";
  group: "MAIN";
  status?: QuantAuditStatus;
}

export interface QuantAuditRow {
  assetType: QuantDailyAsset;
  symbol: string;
  securityName?: string;
  status: QuantAuditStatus;
  reason: string | null;
  benchmark?: string | null;
}

export interface QuantCoverageAuditPage extends PageResponse<QuantAuditRow> {
  tradeDate: string;
  scopeStatus: QuantAuditScopeStatus;
}

export interface QuantMinuteArchiveQuery extends PageQuery {
  symbol: string;
  tradeDate: string;
  period: QuantMinutePeriod;
}

export interface QuantMinuteBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface QuantMinuteArchivePage extends PageResponse<QuantMinuteBar> {
  tradeDate: string;
  symbol: string;
  period: QuantMinutePeriod;
  source: string | null;
  coverageFrom: string | null;
  coverageTo: string | null;
  quality: "LIMITED" | "UNAVAILABLE";
}
