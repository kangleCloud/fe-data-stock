import type { MarketDashboardSnapshot, SnapshotModule, SnapshotSectorItem } from "@/types/market";
import { formatDateTime } from "@/utils/market";

export function chinaDate(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function snapshotStatusLabel(module: SnapshotModule<unknown> | null): string {
  if (module?.status === "FRESH") return "更新成功";
  if (module?.status === "STALE") return "沿用上次";
  if (module?.status === "ERROR") return "采集失败";
  return "暂无数据";
}

export function snapshotGeneratedLabel(snapshot: MarketDashboardSnapshot | null): string {
  return snapshot ? `快照生成于 ${formatDateTime(snapshot.generatedAt)}` : "尚无市场快照";
}

export function sectorRankings(items: SnapshotSectorItem[]): {
  topRise: SnapshotSectorItem[];
  topFall: SnapshotSectorItem[];
  topInflow: SnapshotSectorItem[];
  topOutflow: SnapshotSectorItem[];
} {
  return {
    topRise: items.filter((item) => item.changePct !== null && item.changePct > 0)
      .sort((a, b) => b.changePct! - a.changePct!).slice(0, 10),
    topFall: items.filter((item) => item.changePct !== null && item.changePct < 0)
      .sort((a, b) => a.changePct! - b.changePct!).slice(0, 10),
    topInflow: items.filter((item) => item.netAmount !== null && item.netAmount > 0)
      .sort((a, b) => b.netAmount! - a.netAmount!).slice(0, 10),
    topOutflow: items.filter((item) => item.netAmount !== null && item.netAmount < 0)
      .sort((a, b) => a.netAmount! - b.netAmount!).slice(0, 10),
  };
}
