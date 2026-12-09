export interface AdminReleaseDetailSummary {
  assembly?: string | null;
  manifest?: unknown;
  readiness: Record<string, boolean>;
  datasets: Array<{ id: number | string; type: string; status: string }>;
}
import type { ReleaseRow } from "../../routes/releases/release-rows";

export const RELEASE_STATUS_ORDER = [
  "published",
  "ready",
  "validated",
  "draft",
  "rolled_back",
] as const;

export interface ReleasesModel {
  createOpen: boolean;
  selectedId: string | null;
  search: string;
  statusFilter: string;
}

export type ReleasesMsg =
  | { type: "OpenCreate"; open: boolean }
  | { type: "SelectRelease"; id: string | null }
  | { type: "SearchChanged"; value: string }
  | { type: "StatusFilterChanged"; status: string }
  | { type: "RefreshList" }
  | { type: "RetryActive" }
  | { type: "RetryDetail" }
  | { type: "ReleaseCreated" };

export type ReleasesEffect =
  | { type: "RefetchReleases" }
  | { type: "RefetchActiveRelease" }
  | { type: "RefetchReleaseDetail" }
  | { type: "InvalidateReleaseList" };

export interface ReleasesViewState {
  canManageReleases: boolean;
  listPending: boolean;
  listFetching: boolean;
  listError: boolean;
  activeFetching: boolean;
  activeError: boolean;
  detailPending: boolean;
  detailFetching: boolean;
  detailError: boolean;
  releases: ReleaseRow[];
  detail: ReleaseRow | null;
  adminDetail: AdminReleaseDetailSummary | undefined;
}

export function presentReleaseStatuses(releases: readonly ReleaseRow[]): string[] {
  const present = new Set(releases.map((release) => release.status));
  return RELEASE_STATUS_ORDER.filter((status) => present.has(status));
}

export function filterReleases(
  releases: readonly ReleaseRow[],
  search: string,
  statusFilter: string,
): ReleaseRow[] {
  const needle = search.trim().toLocaleLowerCase();
  return releases.filter((release) => {
    if (statusFilter !== "all" && release.status !== statusFilter) return false;
    if (!needle) return true;
    return [release.id, release.name, release.version]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase()
      .includes(needle);
  });
}

export function summarizeReleases(releases: readonly ReleaseRow[]) {
  return {
    activeRelease: releases.find((release) => release.isActive) ?? null,
    publishedCount: releases.filter((release) => release.status === "published").length,
    draftCount: releases.filter((release) => release.status === "draft").length,
  };
}
