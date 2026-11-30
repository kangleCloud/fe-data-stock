import { AxiosHeaders } from "axios";
import { afterEach, expect, it } from "vitest";

import { createQuantJob, getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import { buildDynamicRoutes, menuComponentPaths } from "@/router/dynamic";
import type { QuantDraft } from "@/types/quant";
import { quantRequestId, shanghaiDate, validateQuantDraft } from "@/utils/quant";
import { httpClient } from "@/utils/request";

const adapter = httpClient.defaults.adapter;
afterEach(() => { httpClient.defaults.adapter = adapter; });

it("sends quant requests to the admin job routes and uses the common result", async () => {
  const jobId = "994fc3ed-67cc-4c33-92b8-a955d746bed2";
  const input = { requestId: quantRequestId(), kind: "RESEARCH", parameters: { asOf: "2026-11-27", strategy: "short" } } as const;
  const job = { jobId, requestId: input.requestId, kind: input.kind, status: "QUEUED" };
  const calls: { url?: string; method?: string; data: unknown; params: unknown }[] = [];

  httpClient.defaults.adapter = async (config) => {
    calls.push({ url: config.url, method: config.method, params: config.params, data: config.data ? JSON.parse(config.data) : undefined });
    const content = config.method === "post" || config.url?.endsWith(jobId) ? job : { list: [], total: 0 };
    return { data: { success: true, code: 200, content }, status: 200, statusText: "OK", headers: new AxiosHeaders(), config };
  };

  await expect(createQuantJob(input)).resolves.toEqual(job);
  await expect(getQuantJobs({ pageNum: 2, pageSize: 10, status: "RUNNING" })).resolves.toEqual({ list: [], total: 0 });
  await expect(getQuantJob(jobId)).resolves.toEqual(job);
  await expect(getQuantRows(jobId, { pageNum: 1, pageSize: 20, section: "candidates" })).resolves.toEqual({ list: [], total: 0 });
  expect(calls).toEqual([
    { url: "/system/quant/jobs", method: "post", data: input },
    { url: "/system/quant/jobs", method: "get", params: { pageNum: 2, pageSize: 10, status: "RUNNING" } },
    { url: `/system/quant/jobs/${jobId}`, method: "get" },
    { url: `/system/quant/jobs/${jobId}/rows`, method: "get", params: { pageNum: 1, pageSize: 20, section: "candidates" } },
  ]);
  expect(input.requestId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
});

it("registers the workbench through the backend menu path", () => {
  const component = "system/quant/research/index";
  expect(menuComponentPaths).toContain(component);
  const [route] = buildDynamicRoutes([{
    path: "/system/quant/research",
    routeName: "quantResearch",
    hidden: false,
    component,
    meta: { menuName: "量化研究" },
  }]);
  expect(route?.meta?.loadError).toBeUndefined();
  expect(typeof route?.component).toBe("function");
});

it("uses Shanghai research dates and validates ordered, explicit backtest inputs", () => {
  expect(shanghaiDate(new Date("2026-11-27T16:05:00Z"))).toBe("2026-11-28");
  const draft: QuantDraft = {
    kind: "BACKTEST",
    parameters: {
      assetType: "STOCK", group: "主板", strategy: "short",
      sampleIn: { startDate: "2024-01-01", endDate: "2024-06-30" },
      validation: { startDate: "2024-07-01", endDate: "2025-06-30" },
      sampleOut: { startDate: "2025-07-01", endDate: "2026-06-30" },
      costs: { buyCommission: 0.001, sellCommission: 0.001, sellTax: 0.003, minCommission: 5, slippage: 0 },
    },
  };
  expect(validateQuantDraft(draft)).toBe("");
  draft.parameters.sampleOut.startDate = "2025-06-30";
  expect(validateQuantDraft(draft)).toContain("互不重叠");
  draft.parameters.sampleOut.startDate = "2025-07-01";
  draft.parameters.costs.minCommission = Number.NaN;
  expect(validateQuantDraft(draft)).toContain("全部非负交易成本");
});

it("allows pool-wide daily collection and requires a stock and date for intraday records", () => {
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "DAILY" } })).toBe("");
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "DAILY", assetType: "INDEX", symbol: "sh000300" } })).toBe("");
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "DAILY", startDate: "2026-11-27" } })).toContain("同时填写");
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "DAILY", startDate: "2026-11-27", endDate: "2026-11-29" } })).toBe("");
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "MINUTE", assetType: "STOCK", symbol: "600000", period: 5 } })).toContain("交易日期");
  expect(validateQuantDraft({ kind: "COLLECT", parameters: { dataType: "TRADES", assetType: "STOCK", symbol: "600000", tradeDate: "2026-11-27" } })).toBe("");
});
