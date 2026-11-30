import { defineComponent } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";

const streams = vi.hoisted(() => ({
  get: vi.fn(),
  requestStream: vi.fn(),
  readEventStream: vi.fn(),
}));

vi.mock("@/utils/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/request")>()),
  requestStream: streams.requestStream,
}));
vi.mock("@/utils/sse", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/sse")>()),
  readEventStream: streams.readEventStream,
}));

import { useSnapshotSse } from "@/composables/useSnapshotSse";

type Snapshot = { snapshotId: string };

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

it("re-reads the snapshot and only then reconnects after the event stream ends", async () => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  streams.get
    .mockResolvedValueOnce({ snapshotId: "s1" })
    .mockResolvedValueOnce({ snapshotId: "s2" })
    .mockResolvedValue({ snapshotId: "s2" });
  streams.requestStream.mockResolvedValue({ body: { cancel: vi.fn() } });
  let stream = 0;
  streams.readEventStream.mockImplementation(async (
    _response: Response,
    onFrame: (frame: { event: string; data: string }) => void,
  ) => {
    stream += 1;
    if (stream === 1) {
      onFrame({ event: "ready", data: JSON.stringify({ snapshotId: "s1" }) });
      onFrame({
        event: "patch",
        data: JSON.stringify({ baseSnapshotId: "s1", snapshotId: "s2", generatedAt: "2026-11-30T10:15:00+08:00" }),
      });
      return;
    }
    onFrame({ event: "ready", data: JSON.stringify({ snapshotId: "s2" }) });
    await new Promise(() => undefined);
  });

  let state!: ReturnType<typeof useSnapshotSse<Snapshot>>;
  const Harness = defineComponent({
    setup() {
      state = useSnapshotSse<Snapshot>({
        path: "/market/dashboard/stream",
        label: "市场快照",
        get: streams.get,
        id: (value) => value.snapshotId,
        apply: (current, patch) => ({ ...current, ...(patch as Partial<Snapshot>) }),
        readyKey: "snapshotId",
      });
      return () => null;
    },
  });
  const wrapper = mount(Harness);
  await flushPromises();
  expect(streams.get).toHaveBeenCalledTimes(1);
  expect(streams.requestStream).toHaveBeenCalledTimes(1);
  expect(state.snapshot.value?.snapshotId).toBe("s2");

  await vi.advanceTimersByTimeAsync(1_000);
  await flushPromises();
  expect(streams.get).toHaveBeenCalledTimes(2);
  expect(streams.requestStream).toHaveBeenCalledTimes(2);
  expect(state.snapshot.value?.snapshotId).toBe("s2");
  wrapper.unmount();
});
