import type { PageResponse } from "@/types/api";
import type { QuantBacktestOptionsQuery, QuantBacktestOption, QuantJob, QuantJobQuery, QuantJobRequest, QuantRecord, QuantRowsQuery, QuantUniverse } from "@/types/quant";
import { request } from "@/utils/request";

const jobs = "/system/quant/jobs";

export function createQuantJob(data: QuantJobRequest): Promise<QuantJob> {
  return request({ method: "POST", url: jobs, data, silentError: true });
}

export function getQuantJobs(params: QuantJobQuery): Promise<PageResponse<QuantJob>> {
  return request({ method: "GET", url: jobs, params, silentError: true });
}

export function getQuantJob(jobId: string): Promise<QuantJob> {
  return request({ method: "GET", url: `${jobs}/${encodeURIComponent(jobId)}`, silentError: true });
}

export function getQuantUniverse(): Promise<QuantUniverse> {
  return request({ method: "GET", url: `${jobs}/universe`, silentError: true });
}

export function getQuantBacktestOptions(params: QuantBacktestOptionsQuery): Promise<PageResponse<QuantBacktestOption>> {
  return request({ method: "GET", url: `${jobs}/backtest-options`, params, silentError: true });
}

export function getQuantRows(jobId: string, params: QuantRowsQuery): Promise<PageResponse<QuantRecord>> {
  return request({ method: "GET", url: `${jobs}/${encodeURIComponent(jobId)}/rows`, params, silentError: true });
}
