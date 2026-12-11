import type { PageResponse } from "@/types/api";
import type { QuantBacktestOptionsQuery, QuantBacktestOption, QuantCoverageAuditPage, QuantCoverageAuditQuery, QuantFundamentalsPreview, QuantFundamentalsResponse, QuantJob, QuantJobQuery, QuantJobRequest, QuantMinuteArchivePage, QuantMinuteArchiveQuery, QuantRecord, QuantRowsQuery } from "@/types/quant";
import { request } from "@/utils/request";

const jobs = "/system/quant/jobs";

export function createQuantJob<T extends QuantJob = QuantJob>(data: QuantJobRequest): Promise<T> {
  return request({ method: "POST", url: jobs, data, silentError: true });
}

export function getQuantJobs<T extends QuantJob = QuantJob>(params: QuantJobQuery, signal?: AbortSignal): Promise<PageResponse<T>> {
  return request({ method: "GET", url: jobs, params, signal, silentError: true });
}

export function getQuantJob<T extends QuantJob = QuantJob>(jobId: string, signal?: AbortSignal): Promise<T> {
  return request({ method: "GET", url: `${jobs}/${encodeURIComponent(jobId)}`, signal, silentError: true });
}

export function getQuantBacktestOptions(params: QuantBacktestOptionsQuery): Promise<PageResponse<QuantBacktestOption>> {
  return request({ method: "GET", url: `${jobs}/backtest-options`, params, silentError: true });
}

export function getQuantCoverageAudit(params: QuantCoverageAuditQuery): Promise<QuantCoverageAuditPage> {
  return request({ method: "GET", url: `${jobs}/coverage-audit`, params, silentError: true });
}

export function getQuantMinuteArchive(params: QuantMinuteArchiveQuery): Promise<QuantMinuteArchivePage> {
  return request({ method: "GET", url: `${jobs}/minute-archive`, params, silentError: true });
}

export function getQuantRows<T extends QuantRecord = QuantRecord>(jobId: string, params: QuantRowsQuery, signal?: AbortSignal): Promise<PageResponse<T>> {
  return request({ method: "GET", url: `${jobs}/${encodeURIComponent(jobId)}/rows`, params, signal, silentError: true });
}

export function getQuantFundamentals(jobId: string, symbol: string, signal?: AbortSignal): Promise<QuantFundamentalsResponse> {
  return request({ method: "GET", url: `${jobs}/${encodeURIComponent(jobId)}/fundamentals`, params: { symbol }, signal, silentError: true });
}

export function getQuantFundamentalsPreview(symbol: string, signal?: AbortSignal): Promise<QuantFundamentalsPreview> {
  return request({ method: "GET", url: `${jobs}/fundamentals/preview`, params: { symbol }, signal, timeout: 20_000, silentError: true });
}
