import type { PageQuery } from "@/types/api";

export type QuantJobKind = "COLLECT" | "RESEARCH" | "BACKTEST" | "AI_ANALYSIS";
export type QuantJobStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
export type QuantAsset = "STOCK" | "ETF";
export type QuantStrategy = "short" | "medium" | "long";
export type QuantDataType = "DAILY" | "MINUTE" | "TRADES";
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
    assetType?: QuantAsset | "INDEX";
    symbol?: string;
    startDate?: string;
    endDate?: string;
    tradeDate?: string;
    period?: QuantMinutePeriod;
  };
  RESEARCH: { asOf: string; strategy?: QuantStrategy; assetType?: QuantAsset; group?: string };
  BACKTEST: {
    assetType: QuantAsset;
    group: string;
    strategy: QuantStrategy;
    sampleIn: QuantDates;
    validation: QuantDates;
    sampleOut: QuantDates;
    costs: QuantCost;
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
  result?: QuantRecord | null;
  error?: string | null;
}

export interface QuantJobQuery extends PageQuery {
  kind?: QuantJobKind;
  status?: QuantJobStatus;
}

export interface QuantRowsQuery extends PageQuery {
  section?: QuantSection;
}
