import { getMarketDashboardSnapshot } from "@/api/market";
import { useSnapshotSse } from "@/composables/useSnapshotSse";
import { applyMarketPatch } from "@/utils/marketStream";

export function useMarketSnapshotStream() {
  return useSnapshotSse({
    path: "/market/dashboard/stream",
    label: "市场快照",
    get: getMarketDashboardSnapshot,
    id: (value) => value.snapshotId,
    apply: applyMarketPatch,
    readyKey: "snapshotId",
  });
}
