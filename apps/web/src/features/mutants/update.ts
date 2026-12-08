import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type {
  MutantsEffect,
  MutantsFlags,
  MutantsModel,
  MutantsMsg,
} from "./model";

export function initMutantsModel(
  flags: MutantsFlags,
): UpdateResult<MutantsModel, MutantsEffect> {
  return [
    {
      queryDraft: flags.initialQuery,
      mutagenDraft: flags.initialMutagen,
      trackedReleaseId: flags.initialReleaseId,
    },
    Cmd.none(),
  ];
}

export function updateMutantsModel(
  model: MutantsModel,
  msg: MutantsMsg,
): UpdateResult<MutantsModel, MutantsEffect> {
  switch (msg.type) {
    case "QueryDraftChanged":
      return [{ ...model, queryDraft: msg.value }, Cmd.none()];

    case "MutagenDraftChanged":
      return [{ ...model, mutagenDraft: msg.value }, Cmd.none()];

    case "SyncUrlDrafts":
      if (model.queryDraft === msg.query && model.mutagenDraft === msg.mutagen) {
        return [model, Cmd.none()];
      }
      return [
        {
          ...model,
          queryDraft: msg.query,
          mutagenDraft: msg.mutagen,
        },
        Cmd.none(),
      ];

    case "ApplyFilters":
      return [
        model,
        Cmd.of({
          type: "NavigateMutants",
          search: {
            q: model.queryDraft || undefined,
            mutagen: model.mutagenDraft,
            page: 1,
          },
        }),
      ];

    case "ClearFilters":
      return [
        {
          ...model,
          queryDraft: "",
          mutagenDraft: "",
        },
        Cmd.of({
          type: "NavigateMutants",
          search: { q: undefined, mutagen: "", page: 1 },
        }),
      ];

    case "ChangePage":
      return [
        model,
        Cmd.of({
          type: "NavigateMutants",
          search: { ...msg.current, page: msg.page },
        }),
      ];

    case "SyncRelease": {
      if (model.trackedReleaseId === msg.releaseId) {
        return [model, Cmd.none()];
      }
      return [
        { ...model, trackedReleaseId: msg.releaseId },
        Cmd.when(msg.targetPage !== 1, {
          type: "NavigateMutants",
          search: { ...msg.current, page: 1 },
        }),
      ];
    }

    case "RetryMutants":
      return [model, Cmd.of({ type: "RefetchMutants" })];
  }
}
