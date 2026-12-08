import { http } from "./auth";
import type { components } from "./generated/openapi";

export type StaticPublication = components["schemas"]["app__schemas__publication__PublicationResponse"];
export type StaticPublicationTarget = components["schemas"]["PublicationTarget"];
export type StaticPublicationStatus = components["schemas"]["PublicationStatus"];
export type StaticPublicationRequest = components["schemas"]["PublicationRequest"];
export type StaticPublicationList = components["schemas"]["PublicationListResponse"];
export type StaticPublicationTargetList = components["schemas"]["PublicationTargetListResponse"];
export type StaticPublicationTargetInfo = components["schemas"]["PublicationTargetResponse"];

export function listStaticPublicationTargets(): Promise<StaticPublicationTargetList> {
  return http.get("/admin/publication/targets");
}

export function requestStaticPublication(
  body: StaticPublicationRequest,
): Promise<StaticPublication> {
  return http.post("/admin/publication/request", { json: body });
}

export function listStaticPublications(params?: {
  target?: string;
  page?: number;
  page_size?: number;
}): Promise<StaticPublicationList> {
  return http.get("/admin/publication", { params });
}

export function getStaticPublication(publicationId: number): Promise<StaticPublication> {
  return http.get(`/admin/publication/${publicationId}`);
}

export function rollbackStaticPublication(
  publicationId: number,
  reason: string,
): Promise<StaticPublication> {
  return http.post(`/admin/publication/${publicationId}/rollback`, {
    json: { reason },
  });
}
