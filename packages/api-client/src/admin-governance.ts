/** Typed client for the six admin governance modules. */

import { http } from "./auth";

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

export const adminGovernanceApi = {
  iamOverview: () => http.get<IamOverview>("/admin/iam/overview"),
  iamUsers: (params?: { q?: string; role?: string; page?: number }) =>
    http.get<{ items: AdminUser[]; total: number }>("/admin/iam/users", { params }),
  iamCreateUser: (body: {
    username: string;
    email: string;
    password: string;
    full_name?: string;
    role: string;
  }) => http.post<AdminUser>("/admin/iam/users", { json: body }),
  iamUpdateUser: (id: string, body: Record<string, unknown>) =>
    http.patch<AdminUser>(`/admin/iam/users/${encodeURIComponent(id)}`, { json: body }),
  iamResetPassword: (id: string, password: string) =>
    http.post<AdminUser>(`/admin/iam/users/${encodeURIComponent(id)}/password-reset`, {
      json: { password },
    }),

  seedRequests: () =>
    http.get<{ items: SeedRequest[]; total: number; pending: number }>(
      "/admin/seed-approvals/requests",
    ),
  seedDecision: (id: string, decision: "approve" | "reject", notes?: string) =>
    http.post<SeedRequest>(
      `/admin/seed-approvals/requests/${encodeURIComponent(id)}/decision`,
      { json: { decision, notes } },
    ),
  seedInventory: () =>
    http.get<{ items: SeedInventoryRow[]; total: number }>("/admin/seed-approvals/inventory"),

  queue: () => http.get<QueueCounts>("/admin/ops/queue"),
  jobs: (kind: "analysis" | "blast") =>
    http.get<{ items: AdminJob[]; total: number; counts: QueueCounts }>("/admin/ops/jobs", {
      params: { kind },
    }),
  blastDatabases: () =>
    http.get<{ items: AdminGovernanceBlastDatabase[]; total: number }>("/admin/ops/blast/databases"),
  cancelAnalysisJob: (id: string) =>
    http.post<AdminJob>(`/admin/ops/jobs/analysis/${encodeURIComponent(id)}/cancel`),
  toggleBlastDatabase: (id: number, isActive: boolean, reason?: string) =>
    http.patch<{ items: AdminGovernanceBlastDatabase[]; total: number }>(
      `/admin/ops/blast/databases/${id}`,
      { json: { is_active: isActive, reason } },
    ),

  entities: () =>
    http.get<{ items: EntityRow[]; total: number; hidden: number }>("/admin/entities/mutant-lines"),
  setEntityVisibility: (id: number, isPublic: boolean, reason?: string) =>
    http.patch<{ items: EntityRow[]; total: number; hidden: number }>(
      `/admin/entities/mutant-lines/${id}/visibility`,
      { json: { is_public: isPublic, reason } },
    ),

  tokens: () => http.get<{ items: TokenRow[]; total: number }>("/admin/tokens"),
  createToken: (name: string, scopes: string[]) =>
    http.post<{ id: string; name: string; prefix: string; token: string; scopes?: string[] }>("/admin/tokens", {
      json: { name, scopes },
    }),
  revokeToken: (id: string) =>
    http.post<TokenRow>(`/admin/tokens/${encodeURIComponent(id)}/revoke`),

  storageOverview: () =>
    http.get<{
      object_store_reachable: boolean | null;
      object_store_detail: string;
      assets_total: number;
      assets_ready: number;
      assets_archived: number;
      total_bytes: number;
      datasets_total: number;
      provenance_rows: number;
    }>("/admin/storage/overview"),
  storageObjects: () =>
    http.get<{ items: StorageObject[]; total: number; total_bytes: number }>(
      "/admin/storage/objects",
    ),
  setStorageObjectStatus: (id: string, status: "ready" | "archived", reason?: string) =>
    http.patch<StorageObject>(`/admin/storage/objects/${encodeURIComponent(id)}/status`, {
      json: { status, reason },
    }),
  storageBackups: () =>
    http.get<{ configured: boolean; items: unknown[]; detail: string }>(
      "/admin/storage/backups",
    ),
};
