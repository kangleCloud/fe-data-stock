import { flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { beforeEach, expect, it, vi } from "vitest";

import { createQuantJob, getQuantJob, getQuantJobs, getQuantRows } from "@/api/quant";
import QuantJobForm from "@/components/quant/QuantJobForm.vue";
import { useAuthStore } from "@/stores/auth";
import type { QuantDraft, QuantJob } from "@/types/quant";
import QuantWorkbench from "@/views/system/quant/research/index.vue";

vi.mock("@/components/market/BaseChart.vue", () => ({
  __esModule: true,
  default: { name: "BaseChart", props: ["accessibleLabel", "option"], template: '<div role="img" :aria-label="accessibleLabel" />' },
}));
vi.mock("@/api/quant", () => ({ createQuantJob: vi.fn(), getQuantJob: vi.fn(), getQuantJobs: vi.fn(), getQuantRows: vi.fn() }));

const job: QuantJob = {
  jobId: "1d0d760a-b659-44a9-b33d-25ca50457cd5",
  requestId: "5525864f-8ba7-4397-af98-cd179cb76878",
  kind: "RESEARCH",
  status: "SUCCEEDED",
  quality: "LIMITED",
  createdAt: "2026-11-27T10:01:00Z",
  updatedAt: "2026-11-27T10:08:00Z",
  result: { eligibleCount: 2, candidateCount: 5, replayable: true, reasons: ["缺少历史成交额"] },
};

function workbench(permissions: string[]) {
  const pinia = createPinia();
  useAuthStore(pinia).permissionCodes = permissions;
  return mount(QuantWorkbench, {
    global: {
      plugins: [pinia],
      directives: { loading: {} },
      stubs: {
        ElDrawer: { props: ["modelValue"], template: '<aside v-if="modelValue"><slot /></aside>' },
        QuantJobForm: true,
      },
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [job], total: 1 });
  vi.mocked(getQuantJob).mockResolvedValue(job);
  vi.mocked(getQuantRows).mockResolvedValue({ list: [], total: 0 });
});

it("allows read-only users to inspect a limited result without exposing run actions", async () => {
  const wrapper = workbench(["system:quant:view"]);
  await wrapper.get('nav button:last-child').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("已完成");
  expect(wrapper.text()).toContain("受限");
  expect(wrapper.text()).toContain("缺少历史成交额");
  expect(wrapper.text()).not.toContain("新建申请");
  expect(wrapper.text()).not.toContain("申请 AI 解读");
  expect(wrapper.text()).not.toContain("按原版本重跑");
  expect(getQuantRows).toHaveBeenCalledWith(job.jobId, { pageNum: 1, pageSize: 20, section: "candidates" });
  wrapper.unmount();
});

it("reuses the UUID after a submission error and creates a new UUID when the payload changes", async () => {
  vi.mocked(createQuantJob).mockRejectedValue(new Error("请求超时"));
  const wrapper = workbench(["system:quant:view", "system:quant:run"]);
  await flushPromises();
  const trigger = wrapper.findAll("button").find((button) => button.text() === "发起研究");
  expect(trigger).toBeDefined();
  await trigger!.trigger("click");
  const form = wrapper.getComponent(QuantJobForm);
  const draft: QuantDraft = { kind: "RESEARCH", parameters: { asOf: "2026-11-27", strategy: "short" } };
  form.vm.$emit("submit", draft);
  await flushPromises();
  form.vm.$emit("submit", draft);
  await flushPromises();
  form.vm.$emit("submit", { ...draft, parameters: { ...draft.parameters, strategy: "long" } });
  await flushPromises();
  const submissions = vi.mocked(createQuantJob).mock.calls.map(([input]) => input.requestId);
  expect(submissions).toHaveLength(3);
  expect(submissions[0]).toBe(submissions[1]);
  expect(submissions[2]).not.toBe(submissions[1]);
  wrapper.unmount();
});

it("submits the source job alone for an original-version replay and reuses the request UUID on retry", async () => {
  vi.mocked(createQuantJob).mockRejectedValue(new Error("请求超时"));
  const wrapper = workbench(["system:quant:view", "system:quant:run"]);
  await wrapper.get('nav button:last-child').trigger("click");
  await flushPromises();
  const replay = wrapper.findAll("button").find((button) => button.text() === "按原版本重跑")!;
  await replay.trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("请求超时");
  await replay.trigger("click");
  await flushPromises();
  const submissions = vi.mocked(createQuantJob).mock.calls.map(([input]) => input);
  expect(submissions).toHaveLength(2);
  expect(submissions[0]).toMatchObject({ kind: "RESEARCH", parameters: { replayJobId: job.jobId } });
  expect(submissions[0]).toEqual(submissions[1]);
  wrapper.unmount();
});

it("shows unavailable historical inputs while leaving the archived result readable", async () => {
  vi.mocked(getQuantJob).mockResolvedValue({ ...job, result: { ...job.result, replayable: false } });
  const wrapper = workbench(["system:quant:view", "system:quant:run"]);
  await wrapper.get('nav button:last-child').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("原始输入已到期或不可用，历史结果仍可查阅");
  expect(wrapper.text()).toContain("缺少历史成交额");
  expect(wrapper.text()).not.toContain("按原版本重跑");
  wrapper.unmount();
});

it("displays the first and last returned records for minute collection", async () => {
  const collection: QuantJob = {
    ...job,
    kind: "COLLECT",
    result: {
      dataType: "MINUTE", tradeDate: "2026-11-27",
      coverageFrom: "2026-11-27T13:20:00+08:00", coverageTo: "2026-11-27T14:55:00+08:00",
    },
  };
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [collection], total: 1 });
  vi.mocked(getQuantJob).mockResolvedValue(collection);
  const wrapper = workbench(["system:quant:view"]);
  await wrapper.get('nav button:last-child').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("实际首条记录2026-11-27 13:20:00+08:00");
  expect(wrapper.text()).toContain("实际末条记录2026-11-27 14:55:00+08:00");
  wrapper.unmount();
});

const evaluated: QuantJob = { ...job, result: { ...job.result, asOf: "2026-11-26" } };
const scored = {
  assetType: "STOCK", group: "MAIN", strategy: "short", symbol: "600000", eligible: true, rank: 1, score: 0.8,
  components: [{ factor: "return_5d", value: 0.02, percentile: 0.8, weight: 0.3 }],
};

it("keeps the previous result visible and filters the full paginated result while the latest job runs", async () => {
  const pending: QuantJob = { ...job, jobId: "pending", status: "RUNNING", quality: null, result: null };
  const first = [scored, ...Array.from({ length: 99 }, (_, index) => ({
    ...scored, assetType: "ETF", symbol: String(index),
  }))];
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [pending, evaluated], total: 2 });
  vi.mocked(getQuantJob).mockResolvedValue(evaluated);
  vi.mocked(getQuantRows).mockImplementation(async (_id, { pageNum }) => ({
    list: pageNum === 1 ? first : [
      { ...scored, symbol: "000001" },
      { ...scored, symbol: "600036", rank: null, score: null, eligible: false, reason: "缺少基准" },
      { ...scored, symbol: "001001", strategy: "medium" },
    ],
    total: 103,
  }));
  const wrapper = workbench(["system:quant:view"]);
  await flushPromises();

  expect(wrapper.text()).toContain("最新盘后任务运行中，当前显示 2026-11-26");
  expect(wrapper.text()).toContain("候选标的2");
  expect(wrapper.text()).toContain("已评估3");
  expect(wrapper.findAll('section[aria-label="候选列表"] tbody tr').map((row) => row.get("td").text())).toEqual(["1", "1"]);
  expect(wrapper.text()).toContain("2%");
  expect(wrapper.text()).toContain("80%");
  expect(wrapper.text()).toContain("30%");
  expect(getQuantRows).toHaveBeenCalledWith(evaluated.jobId, { pageNum: 2, pageSize: 100, section: "candidates" });

  await wrapper.findAll("button").find((button) => button.text().includes("查看未入选"))!.trigger("click");
  expect(wrapper.text()).toContain("数据不足");
  expect(wrapper.text()).toContain("缺少基准");

  await wrapper.findAll("select")[1]!.setValue("medium");
  expect(wrapper.text()).toContain("001001");
  expect(wrapper.text()).toContain("候选标的1");
  expect(wrapper.text()).not.toContain("000001");
  wrapper.unmount();
});

it("does not replace a zero-candidate evaluated batch with older results", async () => {
  const today = { ...evaluated, jobId: "today", result: { ...evaluated.result, asOf: "2026-11-27", eligibleCount: 0, candidateCount: 1 } };
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [today, evaluated], total: 2 });
  vi.mocked(getQuantJob).mockResolvedValue(today);
  vi.mocked(getQuantRows).mockImplementation(async (_id, { section }) => ({
    total: 1, list: section === "candidates" ? [{ ...scored, eligible: false, score: null, rank: null, components: [], reason: "未达到策略入选条件" }]
      : [{ assetType: "STOCK", group: "MAIN", symbol: "600000", factor: "amount_20d", value: null }],
  }));
  const wrapper = workbench(["system:quant:view"]);
  await flushPromises();
  expect(wrapper.text()).toContain("无合格候选");
  expect(wrapper.text()).toContain("候选标的0");
  expect(wrapper.text()).toContain("20 日平均成交额");
  expect(wrapper.text()).toContain("—");
  expect(getQuantJob).toHaveBeenCalledExactlyOnceWith("today");
  wrapper.unmount();
});

it("shows latest unavailable quality independently of an earlier readable result", async () => {
  const unavailable: QuantJob = { ...job, jobId: "unavailable", quality: "UNAVAILABLE", result: { asOf: "2026-11-27", candidateCount: 0 } };
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [unavailable, evaluated], total: 2 });
  vi.mocked(getQuantJob).mockResolvedValue(evaluated);
  vi.mocked(getQuantRows).mockResolvedValue({ list: [scored], total: 1 });
  const wrapper = workbench(["system:quant:view"]);
  await flushPromises();
  expect(wrapper.text()).toContain("最新盘后任务（2026-11-27）数据不可用，当前显示 2026-11-26");
  expect(wrapper.text()).toContain("600000");
  wrapper.unmount();
});

it("keeps the selected candidate and factors readable after a symbol-specific AI failure", async () => {
  const ai: QuantJob = { ...job, jobId: "ai", kind: "AI_ANALYSIS", status: "FAILED", error: "DeepSeek 请求失败" };
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [evaluated], total: 1 });
  vi.mocked(getQuantJob).mockResolvedValue(evaluated);
  vi.mocked(getQuantRows).mockResolvedValue({ list: [scored], total: 1 });
  vi.mocked(createQuantJob).mockResolvedValue(ai);
  const wrapper = workbench(["system:quant:view", "system:quant:run"]);
  await flushPromises();
  await wrapper.findAll("button").find((button) => button.text() === "AI 解读")!.trigger("click");
  await wrapper.findAll("button").find((button) => button.text() === "生成解读")!.trigger("click");

  const form = wrapper.getComponent(QuantJobForm);
  expect(form.props("sourceJobId")).toBe(evaluated.jobId);
  expect(form.props("sourceSymbol")).toBe("600000");
  form.vm.$emit("submit", { kind: "AI_ANALYSIS", parameters: { resultJobId: evaluated.jobId, symbol: "600000" } });
  await flushPromises();
  expect(wrapper.text()).toContain("DeepSeek 请求失败");
  await wrapper.findAll("button").find((button) => button.text() === "因子明细")!.trigger("click");
  expect(wrapper.text()).toContain("5 日动量");
  expect(wrapper.text()).toContain("600000");
  wrapper.unmount();
});

it("defaults to the evidence-blocked out-of-sample period and switches to the validation results", async () => {
  const backtest: QuantJob = {
    ...job, kind: "BACKTEST",
    result: { phases: {
      sampleIn: { status: "LIMITED", metrics: { totalReturn: 0.08 } },
      validation: { status: "LIMITED", metrics: { totalReturn: 0.03, fees: 14 } },
      sampleOut: { status: "INVALID", reasons: ["缺少开盘可成交量证据"] },
    } },
  };
  vi.mocked(getQuantJobs).mockResolvedValue({ list: [backtest], total: 1 });
  vi.mocked(getQuantJob).mockResolvedValue(backtest);
  vi.mocked(getQuantRows).mockResolvedValue({ total: 2, list: [
    { phase: "validation", date: "2026-11-24", value: 10000, benchmarkClose: 3900 },
    { phase: "validation", date: "2026-11-25", value: 10300, benchmarkClose: 3910 },
  ] });
  const wrapper = workbench(["system:quant:view"]);
  await wrapper.get('nav button:nth-child(2)').trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("缺少开盘可成交量证据");
  expect(wrapper.find('[aria-label="所选回测区间组合与基准累计收益"]').exists()).toBe(false);
  expect(wrapper.text()).not.toContain("扣费后收益");
  await wrapper.findAll("button").find((button) => button.text() === "验证")!.trigger("click");
  expect(wrapper.text()).toContain("3%");
  expect(wrapper.text()).toContain("交易费用");
  await vi.waitFor(() => expect(wrapper.find('[aria-label="所选回测区间组合与基准累计收益"]').exists()).toBe(true));
  wrapper.unmount();
});

it("moves narrow-screen details into a drawer and restores focus to the candidate", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const root = document.createElement("div");
  document.body.append(root);
  try {
    const pinia = createPinia();
    useAuthStore(pinia).permissionCodes = ["system:quant:view"];
    vi.mocked(getQuantJobs).mockResolvedValue({ list: [evaluated], total: 1 });
    vi.mocked(getQuantJob).mockResolvedValue(evaluated);
    vi.mocked(getQuantRows).mockResolvedValue({ list: [scored], total: 1 });
    const wrapper = mount(QuantWorkbench, {
      attachTo: root,
      global: {
        plugins: [pinia],
        directives: { loading: {} },
        stubs: {
          ElDrawer: {
            props: ["modelValue"],
            emits: ["opened", "closed", "close", "update:modelValue"],
            watch: { modelValue(value: boolean) { this.$nextTick(() => this.$emit(value ? "opened" : "closed")); } },
            template: `<aside v-if="modelValue"><button type="button" @click="$emit('close'); $emit('update:modelValue', false)">关闭详情</button><slot /></aside>`,
          },
        },
      },
    });
    await flushPromises();
    const candidate = wrapper.get<HTMLButtonElement>("button.overnight-symbol");
    candidate.element.focus();
    expect(document.querySelector('[aria-label="标的详情"]')).toBeNull();
    await candidate.trigger("click");
    await flushPromises();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("标的详情");
    await wrapper.get("aside button").trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(candidate.element);
    wrapper.unmount();
  } finally {
    root.remove();
    vi.unstubAllGlobals();
  }
});
