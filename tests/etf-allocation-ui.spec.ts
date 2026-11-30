import { flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

import { getEtfMonitorDashboard, getEtfProfileDetail, getEtfProfilePage, refreshEtfAllocation } from "@/api/etf";
import { useAuthStore } from "@/stores/auth";
import type { EtfProfile, EtfProfileDetail } from "@/types/etf";
import EtfProfileView from "@/views/system/etfProfile/index.vue";

vi.mock("@/api/etf", () => ({
  getEtfProfilePage: vi.fn(), getEtfProfileDetail: vi.fn(), getEtfMonitorDashboard: vi.fn(), refreshEtfAllocation: vi.fn(),
}));

it("opens the requested ETF and reloads asset percentages after synchronizing the chosen report period", async () => {
  const pinia = createPinia();
  const auth = useAuthStore(pinia);
  auth.credential = { tokenName: "Authorization", tokenValue: "test", tokenPrefix: "Bearer", expiresAt: Date.now() + 60_000 };
  auth.permissionCodes = ["system:etf-monitor:refresh"];
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: EtfProfileView }] });
  const symbol = "SH510300";
  await router.push(`/?symbol=${symbol}`);
  const profile: EtfProfile = {
    fullName: null, fundType: null, investmentType: null, fundManager: null, establishedDate: null,
    performanceBenchmark: null, source: null, exchange: null, etfType: null, listingStatus: null,
    listingDate: null, manager: null, custodian: null, shareCount: null, shareDate: null, trackingIndexCode: null,
    trackingIndexName: null, updatedAt: null,
  };
  const detail: EtfProfileDetail = {
    ...profile, symbol, code: "510300", name: "样本 ETF", market: "SH",
    assetAllocation: { source: "XQ_DANJUAN", requestedReportPeriod: "2026-06-30", collectedAt: "2026-07-01T09:00:00+08:00",
      categories: [{ category: "股票", percent: 95 }] },
  };
  vi.mocked(getEtfProfilePage).mockResolvedValue({ list: [], total: 0 });
  vi.mocked(getEtfProfileDetail).mockResolvedValueOnce(detail).mockResolvedValueOnce({
    ...detail, assetAllocation: { source: "XQ_DANJUAN", requestedReportPeriod: "2026-09-30",
      collectedAt: "2026-11-30T10:10:00+08:00", categories: [{ category: "现金", percent: 7 }] },
  });
  vi.mocked(getEtfMonitorDashboard).mockResolvedValue({ schemaVersion: 1, stateId: null, xqEnabled: true, tradeDate: null,
    etfs: [{ symbol, code: detail.code, name: detail.name, market: "SH", sortOrder: 0, profile,
      quote: null, series: [], effectiveTradeDate: null, dataStatus: "NO_DATA", closeConfirmed: false,
      assetAllocation: null, assetAllocationStatus: "NOT_SYNCED" }] });
  vi.mocked(refreshEtfAllocation).mockResolvedValue({ status: "SUCCESS", startedAt: null, finishedAt: null, message: null });

  const wrapper = mount(EtfProfileView, { global: {
    plugins: [pinia, router], directives: { loading: {} },
    stubs: {
      ElDrawer: { props: ["modelValue"], template: '<aside v-if="modelValue"><slot /></aside>' },
      ElForm: { emits: ["submit"], template: `<form @submit="$emit('submit', $event)"><slot /></form>` },
      ElFormItem: { template: "<div><slot /></div>" },
      ElButton: { props: ["nativeType", "disabled"], template: '<button :type="nativeType" :disabled="disabled"><slot /></button>' },
      ElDatePicker: { name: "ReportPeriodPicker", emits: ["update:modelValue"], template: "<input />" },
      ElTable: { props: ["data"], template: '<div><span v-for="item in data" :key="item.category">{{ item.category }} {{ item.percent }}%</span></div>' },
      ElInput: true, ElPagination: true,
    },
  } });
  await flushPromises();
  expect(getEtfProfileDetail).toHaveBeenCalledWith(symbol);
  const drawer = wrapper.get("aside");
  expect(drawer.text()).toContain("资产类别占比");
  expect(drawer.text()).toContain("2026-06-30");
  expect(drawer.text()).toContain("股票 95%");

  drawer.getComponent({ name: "ReportPeriodPicker" }).vm.$emit("update:modelValue", "20260930");
  await drawer.get(".allocation-sync-form").trigger("submit");
  await flushPromises();

  expect(refreshEtfAllocation, drawer.text()).toHaveBeenCalledExactlyOnceWith(symbol, "20260930");
  expect(getEtfProfileDetail).toHaveBeenCalledTimes(2);
  expect(drawer.text()).toContain("2026-09-30");
  expect(drawer.text()).toContain("现金 7%");
  expect(drawer.text()).toContain("同步成功");
  wrapper.unmount();
});
