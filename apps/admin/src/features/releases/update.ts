import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type { ReleasesEffect, ReleasesModel, ReleasesMsg } from "./model";

export function initReleasesModel(): UpdateResult<ReleasesModel, ReleasesEffect> {
  return [
    {
      createOpen: false,
      selectedId: null,
      search: "",
      statusFilter: "all",
    },
    Cmd.none(),
  ];
}

export function updateReleasesModel(
  model: ReleasesModel,
  msg: ReleasesMsg,
): UpdateResult<ReleasesModel, ReleasesEffect> {
  switch (msg.type) {
    case "OpenCreate":
      return [{ ...model, createOpen: msg.open }, Cmd.none()];

    case "SelectRelease":
      return [{ ...model, selectedId: msg.id }, Cmd.none()];

    case "SearchChanged":
      return [{ ...model, search: msg.value }, Cmd.none()];

    case "StatusFilterChanged":
      return [{ ...model, statusFilter: msg.status }, Cmd.none()];

    case "RefreshList":
      return [model, Cmd.of({ type: "RefetchReleases" })];

    case "RetryActive":
      return [model, Cmd.of({ type: "RefetchActiveRelease" })];

    case "RetryDetail":
      return [model, Cmd.of({ type: "RefetchReleaseDetail" })];

    case "ReleaseCreated":
      return [{ ...model, createOpen: false }, Cmd.of({ type: "InvalidateReleaseList" })];
  }
}
