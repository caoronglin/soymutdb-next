export interface IamOverview {
  users_total: number;
  users_active: number;
  users_locked: number;
  roles: Array<{ name: string; grants: string[]; user_count: number }>;
  organizations: Array<{ id: number; name: string; user_count: number }>;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  full_name?: string | null;
  role?: string | null;
  effective_roles: string[];
  organization?: string | null;
  is_active: boolean;
  is_superuser: boolean;
  locked_until?: string | null;
  last_login_at?: string | null;
  created_at?: string | null;
}

export interface SeedRequest {
  id: string;
  requester_name: string;
  requester_email: string;
  requester_institution: string;
  mutant_line?: string | null;
  purpose: string;
  quantity_requested?: number | null;
  status: string;
  reviewer?: string | null;
  reviewed_at?: string | null;
  tracking_number?: string | null;
  notes?: string | null;
  created_at?: string | null;
}

export interface SeedInventoryRow {
  id: number;
  mutant_line?: string | null;
  seed_lot: string;
  quantity_grams: number;
  location?: string | null;
  harvest_date?: string | null;
  viability_pct?: number | null;
  notes?: string | null;
}

export interface QueueCounts {
  analysis_queued: number;
  analysis_running: number;
  analysis_succeeded: number;
  analysis_failed: number;
  blast_queued: number;
  blast_running: number;
  blast_succeeded: number;
  blast_failed: number;
}

export interface AdminJob {
  id: string;
  kind: "analysis" | "blast";
  analysis_type: string;
  status: string;
  user?: string | null;
  created_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  error_message?: string | null;
}

export interface AdminGovernanceBlastDatabase {
  id: number;
  name: string;
  db_type: string;
  engine: string;
  sequence_type?: string | null;
  assembly_id?: number | null;
  is_active: boolean;
  is_default: boolean;
  build_status?: string | null;
  sequence_count: number;
  total_length: number;
  source_url?: string | null;
  annotation_version?: string | null;
}

export interface EntityRow {
  kind: "mutant_line";
  id: number;
  public_id?: string | null;
  name: string;
  is_public: boolean;
  release_id?: number | null;
  assembly?: string | null;
  created_at?: string | null;
}

export interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_by?: string | null;
  created_at?: string | null;
  last_used_at?: string | null;
  expires_at?: string | null;
  revoked_at?: string | null;
  is_active: boolean;
}

export interface StorageObject {
  id: string;
  object_key: string;
  original_filename: string;
  purpose: string;
  content_type: string;
  size_bytes: number;
  checksum_sha256: string;
  status: string;
  alt_text?: string | null;
  uploaded_by?: string | null;
  created_at?: string | null;
}

export type GovernanceModuleKey =
  | "iam"
  | "seedApprovals"
  | "ops"
  | "entities"
  | "tokens"
  | "storage";

export const TOKEN_SCOPE_OPTIONS = [
  "reads:public",
  "reads:internal",
  "imports:write",
  "releases:publish",
  "governance:admin",
] as const;

export const IAM_ROLE_OPTIONS = [
  "administrator",
  "data_manager",
  "seed_manager",
  "blast_manager",
  "viewer",
] as const;

export interface GovernanceModel {
  module: GovernanceModuleKey;
  search: string;
  opsKind: "analysis" | "blast";
  pendingId: string | null;
  iamCreateOpen: boolean;
  iamEditUser: AdminUser | null;
  iamResetUser: AdminUser | null;
  tokenCreateOpen: boolean;
  createdToken: string | null;
}

export type GovernanceMsg =
  | { type: "SearchChanged"; value: string }
  | { type: "OpsKindChanged"; kind: "analysis" | "blast" }
  | { type: "OpenIamCreate"; open: boolean }
  | { type: "OpenIamEditRole"; user: AdminUser | null }
  | { type: "OpenIamResetPassword"; user: AdminUser | null }
  | {
      type: "SubmitIamCreate";
      values: { username: string; email: string; password: string; role: string };
    }
  | { type: "SubmitIamUpdateRole"; id: string; role: string }
  | { type: "ToggleIamActive"; id: string; isActive: boolean }
  | { type: "SubmitIamResetPassword"; id: string; password: string }
  | { type: "SubmitSeedDecision"; id: string; decision: "approve" | "reject" }
  | { type: "CancelAnalysisJob"; id: string }
  | { type: "ToggleBlastDatabase"; id: number; active: boolean }
  | { type: "SetEntityVisibility"; id: number; isPublic: boolean }
  | { type: "OpenTokenCreate"; open: boolean }
  | { type: "SubmitTokenCreate"; name: string; scopes: string[] }
  | { type: "RevokeToken"; id: string }
  | { type: "TokenCreated"; token: string }
  | { type: "CopyToken"; token: string }
  | { type: "SetStorageStatus"; id: string; status: "ready" | "archived" }
  | { type: "ActionSettled"; closeModal?: "iamCreate" | "iamEdit" | "iamReset" | "tokenCreate" }
  | { type: "RefetchModule" };

export type GovernanceEffect =
  | {
      type: "ExecuteIamCreate";
      values: { username: string; email: string; password: string; role: string };
    }
  | { type: "ExecuteIamUpdate"; id: string; changes: Record<string, unknown>; toastKey: string; closeEdit?: boolean }
  | { type: "ExecuteIamResetPassword"; id: string; password: string }
  | { type: "ExecuteSeedDecision"; id: string; decision: "approve" | "reject" }
  | { type: "ExecuteCancelJob"; id: string }
  | { type: "ExecuteToggleBlastDb"; id: number; active: boolean }
  | { type: "ExecuteEntityVisibility"; id: number; isPublic: boolean }
  | { type: "ExecuteTokenCreate"; name: string; scopes: string[] }
  | { type: "ExecuteTokenRevoke"; id: string }
  | { type: "ExecuteCopyToken"; token: string }
  | { type: "ExecuteStorageStatus"; id: string; status: "ready" | "archived" }
  | { type: "ExecuteRefetch" };

export interface GovernanceQuerySlice<T> {
  data: T | undefined;
  isLoading: boolean;
  error: unknown;
  refetch: () => unknown;
}

export interface BackupSnapshotRow {
  id?: string;
  backup_id?: string;
  created_at?: string;
  size_bytes?: number;
  status?: string;
}

export interface GovernanceViewState {
  allowed: boolean;
  iam?: {
    users: GovernanceQuerySlice<{ items: AdminUser[]; total: number }>;
    overview: GovernanceQuerySlice<IamOverview>;
  };
  seedApprovals?: {
    requests: GovernanceQuerySlice<{ items: SeedRequest[]; total: number; pending: number }>;
    inventory: GovernanceQuerySlice<{ items: SeedInventoryRow[]; total: number }>;
  };
  ops?: {
    queue: GovernanceQuerySlice<QueueCounts>;
    jobs: GovernanceQuerySlice<{ items: AdminJob[]; total: number; counts: QueueCounts }>;
    databases: GovernanceQuerySlice<{ items: AdminGovernanceBlastDatabase[]; total: number }>;
  };
  entities?: {
    entities: GovernanceQuerySlice<{ items: EntityRow[]; total: number; hidden: number }>;
  };
  tokens?: {
    tokens: GovernanceQuerySlice<{ items: TokenRow[]; total: number }>;
  };
  storage?: {
    overview: GovernanceQuerySlice<{
      object_store_reachable: boolean | null;
      object_store_detail: string;
      assets_total: number;
      assets_ready: number;
      assets_archived: number;
      total_bytes: number;
      datasets_total: number;
      provenance_rows: number;
    }>;
    objects: GovernanceQuerySlice<{ items: StorageObject[]; total: number; total_bytes: number }>;
    backups: GovernanceQuerySlice<{ configured: boolean; items: BackupSnapshotRow[]; detail: string }>;
  };
}

export function filterBySearch<T>(
  items: readonly T[],
  search: string,
  pick: (item: T) => Array<string | number | null | undefined>,
): T[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...items];
  return items.filter((item) =>
    pick(item)
      .filter((v) => v !== null && v !== undefined && v !== "")
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}
