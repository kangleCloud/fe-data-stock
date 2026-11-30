import { getEtfMonitorDashboard } from "@/api/etf";
import { useSnapshotSse } from "@/composables/useSnapshotSse";
import { applyEtfMonitorPatch } from "@/utils/etfMonitor";

export function useEtfMonitorStream() {
  return useSnapshotSse({
    path: "/etf-monitor/v1/stream",
    label: "ETF 监控",
    get: getEtfMonitorDashboard,
    id: (value) => value.stateId,
    apply: applyEtfMonitorPatch,
    readyKey: "stateId",
  });
}
