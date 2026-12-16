import type { PageQuery, PageResponse } from "@/types/api";

export type QuantJobKind = "COLLECT" | "RESEARCH" | "TAIL_RESEARCH" | "BACKTEST" | "AI_ANALYSIS";
export type QuantManualJobKind = Exclude<QuantJobKind, "TAIL_RESEARCH">;
export type QuantJobStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
export type QuantDailyAsset = "STOCK" | "INDEX";
export type QuantStrategy = "short" | "medium" | "long";
export type QuantDataType = "DAILY" | "MINUTE" | "TRADES";
export type QuantCollectMode = "FILL_GAPS" | "RECHECK";
export type QuantMinutePeriod = 1 | 5 | 15 | 30 | 60;
export type QuantSection = "coverage" | "candidates" | "factors" | "orders" | "trades" | "equity" | "marketData" | "evidence" | "comparison";

export interface QuantDates {
  startDate: string;
  endDate: string;
}

export interface QuantOvernightDailyCost {
  buyCommission: number;
  sellCommission: number;
  sellTax: number;
  slippagePerShare: number;
  minCommission: number;
}

export interface QuantOvernightDailyParameters {
  mode: "overnightDaily";
  assetType: "STOCK";
  group: "MAIN";
  strategy: "short";
  dateRange: QuantDates;
  costs: QuantOvernightDailyCost;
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
  } | { dataType: "FUNDAMENTALS"; assetType: "STOCK"; symbol: string };
  RESEARCH: { asOf: string; strategy?: QuantStrategy; assetType?: "STOCK" };
  BACKTEST: QuantOvernightDailyParameters;
  AI_ANALYSIS: { resultJobId: string; symbol?: string; strategy?: QuantStrategy };
}

export type QuantDraft = { [K in QuantManualJobKind]: { kind: K; parameters: QuantParameters[K] } }[QuantManualJobKind];
export interface QuantReplayDraft {
  kind: "RESEARCH" | "TAIL_RESEARCH";
  parameters: { replayJobId: string };
}

export interface QuantTailRecomputeDraft {
  kind: "TAIL_RESEARCH";
  parameters: { recomputeJobId: string } | { repairJobId: string };
}

export type QuantJobRequest = (QuantDraft | QuantReplayDraft | QuantTailRecomputeDraft) & { requestId: string };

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

export type QuantTailMarketStatus = "READY" | "WEAK" | "UNVERIFIED";
export type QuantTailDecision = "SELECTED" | "WATCH" | "EXCLUDED" | "UNVERIFIED";
export type QuantTailCandidateGroup = "RANKED" | "WATCH" | "UNVERIFIED" | "EXCLUDED";
export type QuantTailSignalStatus = "LATE_SIGNAL" | "ON_TIME" | "UNKNOWN";
export type QuantTailPattern = "BREAKOUT_PULLBACK" | "ABOVE_VWAP_RISE" | "VWAP_SUPPORT" | "BREAK_OPEN" | "FAILED_REBOUND" | "SIDEWAYS";
export type QuantTailComparisonGroup = "SHORT" | "SECTOR" | "TAIL";
export type QuantTailComparisonStatus = "PENDING" | "READY" | "LIMITED" | "LATE_SIGNAL" | "UNAVAILABLE";
export type QuantTailObservation = "dailyReturn" | "volumeRatio" | "turnoverRate" | "floatMarketCap";
export type QuantTailPhase = "INDUSTRY" | "WAIT_RESEARCH" | "STOCK_MINUTES" | "WAIT_PUBLISH" | "PUBLISHED";

export interface QuantTailProgress extends QuantRecord {
  industryReady?: number;
  industryTotal?: number;
  stockReady?: number;
  stockTotal?: number;
}

export interface QuantTailMinuteCoverage extends QuantRecord {
  reconciledCount: number;
  missingAnchorCount: number;
  missingContinuousCount: number;
  missingCloseCount: number;
  unverifiedIntradayCount: number;
  anchorFallbackCount?: number;
  continuousAcceptedCount?: number;
}

export interface QuantTailCandidateMinuteCoverage extends QuantRecord {
  anchorFallbackAt?: string;
  continuousEndAt?: string;
  continuousMissingTimes?: string[];
  continuousGapAccepted?: boolean;
}

export interface QuantTailSummary extends QuantRecord {
  candidateCount: number;
  sectorQualifiedCount: number;
  industryCount: number;
  fallingIndustryCount: number;
  ordinaryWatchCount: number;
  emptyReason: string | null;
  signalStatus: QuantTailSignalStatus;
}

export interface QuantTailResearchResult extends QuantRecord {
  sourceJobId?: string | null;
  asOf: string;
  signalAt?: string | null;
  scheduledPublishAt?: string | null;
  evidenceCutoff?: string | null;
  repairEvidenceCutoff?: string | null;
  phase?: QuantTailPhase;
  progress?: QuantTailProgress;
  strategyVersion?: string;
  dataVersion?: string;
  marketStatus?: QuantTailMarketStatus;
  marketReason?: string | null;
  benchmarkReturn?: number | null;
  shanghaiReturn?: number | null;
  upCount?: number;
  downCount?: number;
  unknownCount?: number;
  selectedCount?: number;
  weakMarketWatchCount?: number;
  watchCount?: number;
  excludedCount?: number;
  unverifiedCount?: number;
  minuteCoverage?: QuantTailMinuteCoverage;
  reasons?: string[];
  nonMinuteReasons?: string[];
  recomputedFromJobId?: string;
  repairedFromJobId?: string;
  repairable?: boolean;
  tailSummary?: QuantTailSummary;
}

export interface QuantTailResearchJob extends QuantJob {
  kind: "TAIL_RESEARCH";
  result?: QuantTailResearchResult | null;
}

export interface QuantTailCandidate extends QuantRecord {
  symbol: string;
  securityName?: string | null;
  rank?: number | null;
  weakMarketRank?: number | null;
  shortRank?: number | null;
  industryCode?: string | null;
  industryName?: string | null;
  score?: number | null;
  sectorQualifiedRank?: number | null;
  peerUpCount?: number | null;
  peerCount?: number | null;
  peerUpRatio?: number | null;
  peerUnknownCount?: number | null;
  industryExcessReturn?: number | null;
  stockIndustryReturn5d?: number | null;
  stockIndustryReturn20d?: number | null;
  industryBenchmarkReturn20d?: number | null;
  industryTailReturn?: number | null;
  vwap?: number | null;
  supportPrice?: number | null;
  observationMetrics?: Partial<Record<QuantTailObservation, number | null>> | null;
  referenceHits?: QuantTailObservation[];
  minuteCoverage?: QuantTailCandidateMinuteCoverage;
  pattern?: QuantTailPattern | null;
  decision: QuantTailDecision;
  reason?: string | null;
}

export interface QuantTailComparison extends QuantRecord {
  group: QuantTailComparisonGroup;
  status: QuantTailComparisonStatus;
  nextTradeDate?: string | null;
  candidateCount: number;
  sampleCount: number;
  medianOpenPremium?: number | null;
  positiveOpenRate?: number | null;
  meanOpenToCloseReturn?: number | null;
  reason?: string | null;
}

export interface QuantAiCard {
  job: QuantJob;
  error?: string;
}

export type QuantTradePlanStatus = "CONDITIONAL" | "WAIT" | "INSUFFICIENT";

export interface QuantTradePlan {
  minDays: number;
  maxDays: number;
  status: QuantTradePlanStatus;
  entry?: { low: number; high: number };
  entryCondition?: string;
  exit?: number;
  exitCondition?: string;
  invalidation?: number;
  invalidationCondition?: string;
  reason?: string;
  evidenceIds: string[];
}

export interface QuantJobQuery extends PageQuery {
  kind?: QuantJobKind;
  status?: QuantJobStatus;
  sourceJobId?: string;
  researchDate?: string;
  view?: "COMPACT";
}

export interface QuantRowsQuery extends PageQuery {
  section?: QuantSection;
  strategy?: QuantStrategy;
  symbol?: string;
  keyword?: string;
  candidateGroup?: QuantTailCandidateGroup;
}

export type QuantFundamentalMetricKey = "revenue" | "revenue_yoy" | "net_profit" | "net_profit_yoy" | "roe" | "operating_cash_flow_per_share";

export interface QuantFundamentalMetric {
  key: QuantFundamentalMetricKey;
  label: string;
  value: number;
  unit: "CNY" | "CNY_PER_SHARE" | "PERCENT";
}

export interface QuantFundamentalReport {
  reportPeriod: string;
  announcedAt: string | null;
  capturedAt: string;
  source: "ths";
  sourceUrl?: string;
  metrics: QuantFundamentalMetric[];
}

export type QuantAnnouncementKind = "REPORT" | "FORECAST" | "FLASH" | "CORRECTION" | "AUDIT";

export interface QuantAnnouncement {
  id: string;
  title: string;
  url: string;
  announcedAt: string;
  kind: QuantAnnouncementKind;
  reportPeriod?: string | null;
}

export interface QuantFundamentalRisk {
  id: string;
  label: string;
  title: string;
  url: string;
  announcedAt: string;
}

export type QuantFundamentalsSourceStatus = "AVAILABLE" | "UNAVAILABLE";

export interface QuantFundamentalsSnapshot {
  symbol: string;
  report: QuantFundamentalReport | null;
  announcementStatus: QuantFundamentalsSourceStatus;
  announcements: QuantAnnouncement[];
  risks: QuantFundamentalRisk[];
}

export interface QuantFundamentalsResponse extends QuantFundamentalsSnapshot {
  signalAt: string;
  latestReport?: QuantFundamentalReport | null;
}

export interface QuantFundamentalsPreview extends QuantFundamentalsSnapshot {
  checkedAt: string;
  sourceStatus: { financials: QuantFundamentalsSourceStatus; announcements: QuantFundamentalsSourceStatus };
}

export interface QuantFundamentalsCollection {
  pending?: boolean;
  job?: QuantJob;
  error?: string;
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
