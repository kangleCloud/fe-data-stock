import { getStockMonitorDashboard } from "@/api/market";
import { useSnapshotSse } from "@/composables/useSnapshotSse";
import { applyStockMonitorPatch } from "@/utils/stockMonitor";

export function useStockMonitorStream() {
  return useSnapshotSse({
    path: "/stock-monitor/v1/stream",
    label: "个股监控",
    get: getStockMonitorDashboard,
    id: (value) => value.stateId,
    apply: applyStockMonitorPatch,
    readyKey: "stateId",
  });
}
