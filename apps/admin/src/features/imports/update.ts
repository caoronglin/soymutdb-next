import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type {
  ImportsEffect,
  ImportsFlags,
  ImportsModel,
  ImportsMsg,
} from "./model";

export function initImportsModel(
  flags: ImportsFlags,
): UpdateResult<ImportsModel, ImportsEffect> {
  return [{ searchDraft: flags.initialSearch }, Cmd.none()];
}

export function updateImportsModel(
  model: ImportsModel,
  msg: ImportsMsg,
): UpdateResult<ImportsModel, ImportsEffect> {
  switch (msg.type) {
    case "SearchInputChanged":
      return [
        { ...model, searchDraft: msg.value },
        Cmd.of({ type: "ApplyImportSearch", search: msg.value, page: 1 }),
      ];

    case "PageChanged":
      return [model, Cmd.of({ type: "SetImportPage", page: msg.page })];

    case "SyncSearchFromStore":
      return model.searchDraft === msg.value
        ? [model, Cmd.none()]
        : [{ ...model, searchDraft: msg.value }, Cmd.none()];
  }
}
