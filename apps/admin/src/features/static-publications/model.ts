export type StaticPublicationTargetName =
  | "local"
  | "github_pages"
  | "cloudflare_pages"
  | (string & {});

export interface StaticPublicationTargetEntry {
  target: StaticPublicationTargetName;
  description: string;
  is_configured: boolean;
  supports_rollback?: boolean;
}

export interface StaticPublicationRow {
  id: number;
  publication_id: number;
  target: StaticPublicationTargetName;
  status: string;
  release_id: number;
  page_definition_version?: number | null;
  manifest_digest?: string | null;
  artifact_url?: string | null;
  build_artifact_url?: string | null;
  remote_id?: string | null;
  error_message?: string | null;
  rollback_status: string | null;
  is_live: boolean;
  created_at: string;
}

export interface AdminReleaseOption {
  id: string;
  version: string;
  name: string;
  status: string;
}

export const ACTIVE_PUBLICATION_STATUSES: ReadonlySet<string> = new Set([
  "requested",
  "building",
  "validating",
  "deploying",
]);

export const PENDING_ROLLBACK_STATUSES: ReadonlySet<string> = new Set([
  "requested",
  "running",
]);

export interface StaticPublicationsModel {
  requestOpen: boolean;
  target: StaticPublicationTargetName;
  releaseId: string;
  pageVersion: string;
  artifactUrl: string;
  requestError: string | null;
  selectedId: number | null;
  selectedSnapshot: StaticPublicationRow | null;
  rollbackTarget: StaticPublicationRow | null;
  rollbackReason: string;
  rollbackError: string | null;
}

export type StaticPublicationsMsg =
  | { type: "OpenRequestModal" }
  | { type: "CloseRequestModal" }
  | { type: "SetTarget"; target: StaticPublicationTargetName }
  | { type: "SetReleaseId"; releaseId: string }
  | { type: "SetPageVersion"; pageVersion: string }
  | { type: "SetArtifactUrl"; artifactUrl: string }
  | { type: "SubmitRequest" }
  | { type: "RequestSucceeded"; publication: StaticPublicationRow }
  | { type: "RequestFailed"; message: string }
  | { type: "SelectPublication"; publication: StaticPublicationRow }
  | { type: "CloseDetail" }
  | {
      type: "OpenRollbackModal";
      publication: StaticPublicationRow;
      rollbackSupported: boolean;
    }
  | { type: "CloseRollbackModal" }
  | { type: "SetRollbackReason"; reason: string }
  | { type: "SubmitRollback"; rollbackSupported: boolean }
  | { type: "RollbackSucceeded"; publication: StaticPublicationRow }
  | { type: "RollbackFailed"; message: string }
  | { type: "RefreshPublications" }
  | { type: "RetryTargets" }
  | { type: "RetryDetail" };

export type StaticPublicationsEffect =
  | {
      type: "ExecutePublicationRequest";
      target: StaticPublicationTargetName;
      releaseId: number;
      pageDefinitionVersion: number | null;
      buildArtifactUrl: string;
    }
  | {
      type: "ExecutePublicationRollback";
      publicationId: number;
      reason: string;
    }
  | { type: "RefetchPublications" }
  | { type: "RefetchTargets" }
  | { type: "RefetchDetail" };

export interface StaticPublicationsViewState<
  TRow extends StaticPublicationRow = StaticPublicationRow,
> {
  allowed: boolean;
  requestOpen: boolean;
  target: StaticPublicationTargetName;
  releaseId: string;
  pageVersion: string;
  artifactUrl: string;
  requestError: string | null;
  requestPending: boolean;
  canRequest: boolean;
  configuredTargets: StaticPublicationTargetEntry[];
  targetsPending: boolean;
  targetsError: boolean;
  targetsSuccess: boolean;
  releases: AdminReleaseOption[];
  publications: TRow[];
  publicationsPending: boolean;
  publicationsFetching: boolean;
  publicationsError: boolean;
  publicationsSuccess: boolean;
  activeCount: number;
  publishedCount: number;
  failedCount: number;
  selected: TRow | null;
  detail: TRow | undefined;
  detailPending: boolean;
  detailError: boolean;
  rollbackTarget: TRow | null;
  rollbackReason: string;
  rollbackError: string | null;
  rollbackPendingState: boolean;
  canRollbackRow: (row: TRow) => boolean;
}

export function isRollbackPending(
  row: Pick<StaticPublicationRow, "rollback_status">,
): boolean {
  return (
    row.rollback_status !== null &&
    PENDING_ROLLBACK_STATUSES.has(row.rollback_status)
  );
}

export function isPositiveIntegerText(value: string): boolean {
  if (!/^[1-9]\d*$/.test(value)) return false;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0;
}

export function publicationStatusTone(status: string): string {
  if (status === "published") return "green";
  if (status === "failed") return "red";
  if (status === "rolled_back" || status === "superseded") return "orange";
  return "blue";
}

export function canRollbackTarget(
  targetName: StaticPublicationTargetName,
  targets: readonly StaticPublicationTargetEntry[],
): boolean {
  const entry = targets.find((candidate) => candidate.target === targetName);
  if (entry && typeof entry.supports_rollback === "boolean") {
    return entry.supports_rollback;
  }
  return targetName === "local";
}
