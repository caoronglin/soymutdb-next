import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type { SearchEffect, SearchFlags, SearchModel, SearchMsg } from "./model";

export function initSearchModel(
  flags: SearchFlags,
): UpdateResult<SearchModel, SearchEffect> {
  return [
    {
      input: flags.initialQuery,
      cursorPath: {
        scope: flags.initialScope,
        cursors: [flags.initialCursor],
      },
    },
    Cmd.none(),
  ];
}

export function updateSearchModel(
  model: SearchModel,
  msg: SearchMsg,
): UpdateResult<SearchModel, SearchEffect> {
  switch (msg.type) {
    case "InputChanged":
      return [{ ...model, input: msg.value }, Cmd.none()];

    case "QuerySynced":
      return model.input === msg.value
        ? [model, Cmd.none()]
        : [{ ...model, input: msg.value }, Cmd.none()];

    case "SubmitSearch": {
      const next = msg.raw.trim();
      return [
        model,
        Cmd.of({
          type: "NavigateSearch",
          search: {
            q: next || undefined,
            types: msg.selectedTypes,
            cursor: undefined,
            assembly: msg.assembly,
            limit: msg.limit,
          },
        }),
      ];
    }

    case "UpdateTypes":
      return [
        model,
        Cmd.of({
          type: "NavigateSearch",
          search: {
            q: msg.q,
            assembly: msg.assembly,
            limit: msg.limit,
            types: msg.values.length ? msg.values : undefined,
            cursor: undefined,
          },
        }),
      ];

    case "SelectAssembly":
      return [
        model,
        Cmd.of({
          type: "NavigateSearch",
          search: {
            q: msg.q,
            types: msg.selectedTypes,
            limit: msg.limit,
            assembly: msg.value,
            cursor: undefined,
          },
        }),
      ];

    case "NextPage": {
      const prefix =
        msg.cursorIndex >= 0
          ? model.cursorPath.cursors.slice(0, msg.cursorIndex + 1)
          : [msg.currentScopedCursor];
      return [
        {
          ...model,
          cursorPath: {
            ...model.cursorPath,
            scope: msg.scope,
            cursors: [...prefix, msg.nextCursor],
          },
        },
        Cmd.of({
          type: "NavigateSearch",
          search: {
            q: msg.q,
            types: msg.types,
            assembly: msg.assembly,
            limit: msg.limit,
            cursor: msg.nextCursor,
          },
        }),
      ];
    }

    case "PreviousPage": {
      const previous =
        msg.cursorIndex > 0
          ? model.cursorPath.cursors[msg.cursorIndex - 1]
          : undefined;
      const nextModel: SearchModel =
        msg.cursorIndex > 0
          ? {
              ...model,
              cursorPath: {
                ...model.cursorPath,
                scope: msg.scope,
                cursors: model.cursorPath.cursors.slice(0, msg.cursorIndex),
              },
            }
          : model;
      return [
        nextModel,
        Cmd.of({
          type: "NavigateSearch",
          search: {
            q: msg.q,
            types: msg.types,
            assembly: msg.assembly,
            limit: msg.limit,
            cursor: previous,
          },
        }),
      ];
    }

    case "SyncScope": {
      if (!msg.isPortalSearchPage || model.cursorPath.scope === msg.scope) {
        return [model, Cmd.none()];
      }
      const nextModel: SearchModel = {
        ...model,
        cursorPath: {
          scope: msg.scope,
          cursors: [undefined],
          resetCursor: msg.cursor,
        },
      };
      return [
        nextModel,
        Cmd.when(Boolean(msg.cursor), {
          type: "NavigateSearch",
          replace: true,
          search: {
            q: msg.q,
            types: msg.types,
            assembly: msg.assembly,
            limit: msg.limit,
            cursor: undefined,
          },
        }),
      ];
    }

    case "RetrySearch":
      return [model, Cmd.of({ type: "RefetchSearch" })];

    case "RetryAssemblies":
      return [model, Cmd.of({ type: "RefetchAssemblies" })];
  }
}
