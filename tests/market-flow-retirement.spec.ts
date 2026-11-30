import { mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import { ref } from "vue";

import { useMarketSnapshotStream } from "@/composables/useMarketSnapshotStream";
import type { MarketDashboardSnapshot } from "@/types/market";
import { applyEtfMonitorPatch, parseEtfMonitorDashboard } from "@/utils/etfMonitor";
import { applyMarketPatch, parseMarketSnapshot } from "@/utils/marketStream";
import { applyStockMonitorPatch, parseStockMonitorDashboard } from "@/utils/stockMonitor";
import MarketOverview from "@/views/market/overview/index.vue";

vi.mock("@/composables/useMarketSnapshotStream", () => ({ useMarketSnapshotStream: vi.fn() }));
vi.mock("@/components/market/BaseChart.vue", () => ({
  default: { name: "BaseChart", template: '<div role="img" />' },
}));

const tradeDate = "2026-11-30";
const collectedAt = `${tradeDate}T10:15:00+08:00`;
const lastAttemptAt = `${tradeDate}T10:30:00+08:00`;
const moduleFields = {
  status: "FRESH", tradeDate, tradeDateBasis: "CALENDAR", lastSuccessAt: collectedAt,
  lastAttemptAt: collectedAt, message: null,
} as const;
const funding = {
  ...moduleFields,
  data: {
    source: "THS_INDIVIDUAL_AGGREGATE",
    latest: { collectedAt, inflow: 125_000_000, outflow: 0, riseCount: 7, fallCount: 1, flatCount: 2, stockCount: 10 },
  },
} as const;
const base = {
  snapshotId: "market-1", schemaVersion: 1, provider: "akshare", generatedAt: collectedAt,
  modules: {
    coreIndices: { ...moduleFields, data: { source: "SINA_INDEX", sourceTime: null, items: [] } },
    industrySectors: { ...moduleFields, data: { source: "THS", period: "INTRADAY", items: [] } },
  },
};

it("reads the retained market modules and adds only the new funding payload over SSE", () => {
  const snapshot = parseMarketSnapshot(base);
  expect(snapshot.modules.marketFundFlow).toBeUndefined();
  expect(Object.keys(snapshot.modules)).toEqual(["coreIndices", "industrySectors"]);
  const patch = { baseSnapshotId: "market-1", snapshotId: "market-2", generatedAt: lastAttemptAt,
    modules: { marketFundFlow: funding } };
  const updated = applyMarketPatch(snapshot, patch);
  expect(updated).toMatchObject({ modules: { ...base.modules, marketFundFlow: funding } });
  expect(parseMarketSnapshot({ ...base, modules: { ...base.modules, marketFundFlow: funding } }))
    .toMatchObject({ modules: { marketFundFlow: funding } });
});

it("rejects obsolete, unknown or invalid market data", () => {
  const obsolete = { ...funding, data: { ...funding.data, series: [] } };
  const obsoleteLatest = { ...funding, data: { ...funding.data, latest: { ...funding.data.latest, netAmount: 3 } } };
  const malformed = [{ inflow: null }, { outflow: Infinity }, { flatCount: -2 }, { riseCount: 0.5 }, { stockCount: 9 }]
    .map((override) => ({ marketFundFlow: { ...funding, data: {
      ...funding.data, latest: { ...funding.data.latest, ...override },
    } } }));
  for (const modules of [{ marketFundFlow: obsolete }, { marketFundFlow: obsoleteLatest },
    ...malformed, { ...base.modules, unknown: funding }, {}]) {
    expect(() => parseMarketSnapshot({ ...base, modules })).toThrow("市场快照结构或版本无效");
  }
});

it("advances an empty market patch and rejects invalid changes without updating the baseline", () => {
  const snapshot = parseMarketSnapshot(base);
  const patch = { baseSnapshotId: "market-1", snapshotId: "market-2", generatedAt: lastAttemptAt };
  expect(applyMarketPatch(snapshot, { ...patch, modules: {} })).toMatchObject({
    snapshotId: "market-2", modules: base.modules,
  });
  expect(() => applyMarketPatch(snapshot, { ...patch, modules: {
    marketFundFlow: funding, conceptSectors: { ...moduleFields, data: null },
  } })).toThrow("市场增量模块无效");
  expect(() => applyMarketPatch(snapshot, { ...patch, modules: { unknown: funding } }))
    .toThrow("市场增量模块无效");
  expect(snapshot.snapshotId).toBe("market-1");
  expect(snapshot.modules.marketFundFlow).toBeUndefined();
});

it("shows the last published funding after a collection failure and uses placeholders without data", async () => {
  const snapshot = ref<MarketDashboardSnapshot>(parseMarketSnapshot({
    ...base, modules: { ...base.modules, marketFundFlow: funding },
  }));
  vi.mocked(useMarketSnapshotStream).mockReturnValue({
    snapshot, loading: ref(false), loadError: ref(""), manualRefresh: vi.fn(),
  });
  const wrapper = mount(MarketOverview);
  const status = wrapper.get('[aria-label="采集模块状态"]');
  const flow = wrapper.get('[aria-labelledby="market-flow-title"]');
  expect(status.findAll("article")).toHaveLength(4);
  expect(status.text()).toContain("更新成功");
  expect(status.find("details").exists()).toBe(false);
  expect(flow.findAll(".snapshot-market-metrics dd").map((item) => item.text())).toEqual(["1.25亿元", "0元"]);
  expect(flow.find('[role="img"]').exists()).toBe(false);

  snapshot.value = parseMarketSnapshot({
    ...base, modules: { ...base.modules, marketFundFlow: { ...funding,
      status: "STALE", lastAttemptAt, message: "数据源冷却中" } },
  });
  await wrapper.vm.$nextTick();
  expect(status.get("summary").text()).toContain("查看异常原因");
  expect(status.get("details").element.open).toBe(false);
  expect(status.get("details p").text()).toBe("数据源冷却中");
  expect(flow.text()).toContain("本轮采集失败，沿用上次成功数据");
  expect(flow.text()).toContain("10:15:00");
  expect(flow.text()).not.toContain("10:30:00");
  expect(flow.findAll(".snapshot-market-metrics dd").map((item) => item.text())).toEqual(["1.25亿元", "0元"]);

  snapshot.value = parseMarketSnapshot({ ...base, modules: { ...base.modules, marketFundFlow: {
    ...moduleFields, status: "ERROR", lastSuccessAt: null, lastAttemptAt, message: "源响应异常", data: null,
  } } });
  await wrapper.vm.$nextTick();
  expect(status.text()).toContain("采集失败");
  expect(status.get("details p").text()).toBe("源响应异常");
  expect(flow.findAll(".snapshot-market-metrics dd").map((item) => item.text())).toEqual(["—", "—"]);

  snapshot.value = parseMarketSnapshot(base);
  await wrapper.vm.$nextTick();
  expect(status.text()).toContain("暂无数据");
  expect(flow.findAll("dd").map((item) => item.text())).toEqual(["—", "—", "—", "—"]);
  expect(flow.find('[role="status"]').exists()).toBe(false);
  wrapper.unmount();
});

it("updates stock prices without stock funding attributes", () => {
  const stock = {
    symbol: "SH600000", code: "600000", name: "样本股票", market: "SH", sortOrder: 0,
    effectiveTradeDate: tradeDate, dataStatus: "CURRENT", closeConfirmed: false,
    profile: { industry: null, listingDate: null, marketCap: null, updatedAt: null },
    quote: { source: "XQ", sourceTime: collectedAt, collectedAt, tradeDate,
      price: 10, changePercent: 1, amount: 1000, low: null, high: null, open: null,
      limitUp: null, limitDown: null, averagePrice: null, volume: null, previousClose: null,
      status: "FRESH" },
    series: [{ time: collectedAt, price: 10 }],
  };
  const snapshot = parseStockMonitorDashboard({
    schemaVersion: 1, stateId: "stock-1", xqEnabled: true, tradeDate, stocks: [stock],
  });
  expect(snapshot.stocks[0]?.series).toEqual(stock.series);
  const newSeries = [...stock.series, { time: lastAttemptAt, price: 10.2 }];
  const patched = applyStockMonitorPatch(snapshot, {
    stateId: "stock-2", baseStateId: "stock-1",
    stocks: [{ ...stock, series: newSeries, quote: { ...stock.quote, price: 10.2 } }],
  });
  expect(patched).toMatchObject({ stateId: "stock-2", stocks: [{ series: newSeries, quote: { price: 10.2 } }] });
  const patch = { stateId: "stock-2", baseStateId: "stock-1" };
  expect(() => applyStockMonitorPatch(snapshot, { ...patch, stocks: [stock, stock] })).toThrow("增量股票重复");
  expect(() => applyStockMonitorPatch(snapshot, { ...patch, stocks: [{ ...stock, market: "SZ" }] })).toThrow("股票信息无效");
  expect(snapshot.stocks[0]?.series).toEqual(stock.series);
  expect(() => parseStockMonitorDashboard({
    schemaVersion: 1, stateId: "stock-1", xqEnabled: true, tradeDate,
    stocks: [{ ...stock, quote: { ...stock.quote, previousClose: undefined } }],
  })).toThrow("个股监控数值无效");
});

it("preserves ETF asset categories on a price-only SSE patch", () => {
  const allocation = {
    source: "XQ_DANJUAN", requestedReportPeriod: "2026-09-30", collectedAt,
    categories: [{ category: "股票", percent: 96 }],
  };
  const etf = {
    symbol: "SH510300", code: "510300", name: "样本ETF", market: "SH", sortOrder: 0,
    effectiveTradeDate: tradeDate, dataStatus: "CURRENT", closeConfirmed: false,
    profile: { exchange: null, etfType: null, listingStatus: null, listingDate: null, manager: null, custodian: null,
      shareCount: null, shareDate: null, trackingIndexCode: null, trackingIndexName: null, updatedAt: null },
    quote: null, series: [{ collectedAt, price: 4.2 }],
  };
  const snapshot = parseEtfMonitorDashboard({
    schemaVersion: 1, stateId: "etf-1", xqEnabled: true, tradeDate,
    etfs: [{ ...etf, assetAllocation: allocation, assetAllocationStatus: "AVAILABLE" }],
  });
  const newSeries = [...etf.series, { collectedAt: lastAttemptAt, price: 4.21 }];
  const patched = applyEtfMonitorPatch(snapshot, {
    stateId: "etf-2", baseStateId: "etf-1", etfs: [{ ...etf, series: newSeries }],
  });
  expect(patched).toMatchObject({
    stateId: "etf-2", etfs: [{ series: newSeries, assetAllocation: allocation, assetAllocationStatus: "AVAILABLE" }],
  });
  const patch = { stateId: "etf-2", baseStateId: "etf-1" };
  expect(() => applyEtfMonitorPatch(snapshot, { ...patch, etfs: [etf, etf] })).toThrow("增量代码重复");
  expect(() => applyEtfMonitorPatch(snapshot, { ...patch, etfs: [{ ...etf, code: "510301" }] })).toThrow("监控条目无效");
  expect(snapshot.etfs[0]?.series).toEqual(etf.series);

  const quoted = {
    ...etf,
    quote: { source: "SINA_ETF", sourceTime: null, tradeDate, collectedAt, price: 4.2,
      change: null, changePercent: null, previousClose: null, open: null, high: null, low: null,
      buyPrice: null, sellPrice: 4.21, volume: null, amount: null, status: "FRESH" },
  };
  const withQuote = parseEtfMonitorDashboard({
    schemaVersion: 1, stateId: "etf-1", xqEnabled: true, tradeDate, etfs: [quoted],
  });
  expect(withQuote.etfs[0]?.quote).toMatchObject({ buyPrice: null, sellPrice: 4.21 });
  expect(() => parseEtfMonitorDashboard({
    schemaVersion: 1, stateId: "etf-1", xqEnabled: true, tradeDate,
    etfs: [{ ...quoted, quote: { ...quoted.quote, buyPrice: undefined } }],
  })).toThrow("ETF 买卖价无效");
});
