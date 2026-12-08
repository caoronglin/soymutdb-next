import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type {
  VariantsEffect,
  VariantsFlags,
  VariantsModel,
  VariantsMsg,
} from "./model";

export function initVariantsModel(
  flags: VariantsFlags,
): UpdateResult<VariantsModel, VariantsEffect> {
  return [
    {
      cursorStack: [undefined],
      filterSignature: flags.initialFilterSignature,
    },
    Cmd.none(),
  ];
}

export function updateVariantsModel(
  model: VariantsModel,
  msg: VariantsMsg,
): UpdateResult<VariantsModel, VariantsEffect> {
  switch (msg.type) {
    case "SetAssembly":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            assembly: msg.value ?? "",
            cursor: undefined,
          },
        }),
      ];

    case "SetChromosome":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            chromosome: msg.value === "all" ? "" : msg.value,
            cursor: undefined,
          },
        }),
      ];

    case "SetVariantType":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            variant_type: msg.value,
            cursor: undefined,
          },
        }),
      ];

    case "SetImpact":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            impact: msg.value,
            cursor: undefined,
          },
        }),
      ];

    case "ClearMutantFilter":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            mutant_line_public_id: "",
            cursor: undefined,
          },
        }),
      ];

    case "ResetFilters":
      return [
        model,
        Cmd.of({
          type: "NavigateVariants",
          search: {
            assembly: msg.assembly,
            chromosome: "",
            variant_type: "",
            impact: "",
            mutant_line_public_id: "",
            cursor: undefined,
          },
        }),
      ];

    case "NextPage":
      return [
        {
          ...model,
          cursorStack: [...model.cursorStack, msg.nextCursor],
        },
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            cursor: msg.nextCursor,
          },
        }),
      ];

    case "PreviousPage":
      return [
        {
          ...model,
          cursorStack:
            model.cursorStack.length > 1
              ? model.cursorStack.slice(0, -1)
              : model.cursorStack,
        },
        Cmd.of({
          type: "NavigateVariants",
          search: {
            ...msg.current,
            cursor: msg.prevCursor,
          },
        }),
      ];

    case "SyncFilterSignature":
      return model.filterSignature === msg.filterSignature
        ? [model, Cmd.none()]
        : [
            {
              cursorStack: [undefined],
              filterSignature: msg.filterSignature,
            },
            Cmd.none(),
          ];

    case "RetryVariants":
      return [model, Cmd.of({ type: "RefetchVariants" })];
  }
}
