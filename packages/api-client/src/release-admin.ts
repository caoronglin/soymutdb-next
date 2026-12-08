import { http } from "./auth";
import type { components } from "./generated/openapi";

export interface AdminReleaseDataset {
  id: number;
  type: string;
  status: string;
  release_id: number | null;
  source_object_count: number;
  created_at: string | null;
}

export interface AdminReleaseDatasetList {
  items: AdminReleaseDataset[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminReleaseDetail {
  id: number;
  version: string;
  name: string;
  description: string | null;
  assembly: string | null;
  status: components["schemas"]["ReleaseStatus"];
  manifest: Record<string, unknown> | null;
  readiness: Record<string, boolean>;
  active_release_id: number | null;
  datasets: Array<{
    id: number;
    type: string;
    status: string;
    source_objects: Array<Record<string, unknown>>;
    provenance: Record<string, unknown>;
  }>;
  audit_action: string;
}

export type AdminReleaseCreateRequest = components["schemas"]["ReleaseCreateRequest"];
export type AdminReleaseReadyRequest = components["schemas"]["ReleaseReadyRequest"];

export function listAdminReleaseDatasets(params?: {
  status?: string;
  page?: number;
  page_size?: number;
}): Promise<AdminReleaseDatasetList> {
  return http.get("/admin/releases/datasets", { params });
}

export function createAdminRelease(body: AdminReleaseCreateRequest): Promise<AdminReleaseDetail> {
  return http.post("/admin/releases", { json: body });
}

export function getAdminReleaseDetail(releaseId: string | number): Promise<AdminReleaseDetail> {
  return http.get(`/admin/releases/${encodeURIComponent(String(releaseId))}`);
}

export function validateAdminRelease(releaseId: string | number): Promise<AdminReleaseDetail> {
  return http.post(`/admin/releases/${encodeURIComponent(String(releaseId))}/validate`);
}

export function readyAdminRelease(
  releaseId: string | number,
  body: AdminReleaseReadyRequest,
): Promise<AdminReleaseDetail> {
  return http.post(`/admin/releases/${encodeURIComponent(String(releaseId))}/ready`, {
    json: body,
  });
}

export function publishAdminRelease(
  releaseId: string | number,
  reason: string,
): Promise<AdminReleaseDetail> {
  return http.post(`/admin/releases/${encodeURIComponent(String(releaseId))}/publish`, {
    json: { confirm: true, reason },
  });
}

export function rollbackAdminRelease(
  releaseId: string | number,
  reason: string,
): Promise<AdminReleaseDetail> {
  return http.post(`/admin/releases/${encodeURIComponent(String(releaseId))}/rollback`, {
    json: { confirm: true, reason },
  });
}
