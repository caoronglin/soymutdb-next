import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { resolveVariantsAssemblyState } from "./model";
import { initVariantsModel, updateVariantsModel } from "./update";

describe("variants MVU update & domain helpers", () => {
  it("tracks cursor stack across Next/Previous and resets when filter signature changes", () => {
    const baseSearch = {
      assembly: "1",
      chromosome: "",
      variant_type: "" as const,
      impact: "" as const,
      mutant_line_public_id: "",
      cursor: undefined,
    };

    const harness = createMvuTestHarness(
      { init: initVariantsModel, update: updateVariantsModel },
      { initialFilterSignature: "sig-1" },
    );

    harness.send({
      type: "NextPage",
      nextCursor: "c2",
      current: baseSearch,
    });
    expect(harness.model.cursorStack).toEqual([undefined, "c2"]);
    expect(harness.effects.at(-1)).toEqual({
      type: "NavigateVariants",
      search: { ...baseSearch, cursor: "c2" },
    });

    harness.send({
      type: "PreviousPage",
      prevCursor: undefined,
      current: { ...baseSearch, cursor: "c2" },
    });
    expect(harness.model.cursorStack).toEqual([undefined]);

    harness.send({
      type: "NextPage",
      nextCursor: "c2",
      current: baseSearch,
    });
    harness.send({
      type: "SyncFilterSignature",
      filterSignature: "sig-2",
    });
    expect(harness.model).toEqual({
      cursorStack: [undefined],
      filterSignature: "sig-2",
    });
  });

  it("reports ambiguous assembly parameter cleanly", () => {
    const resolved = resolveVariantsAssemblyState({
      assemblies: [
        { id: 1, name: "Wm82", version: "v4" },
        { id: 2, name: "Wm82", version: "v5" },
      ],
      assemblyParam: "Wm82",
    });
    expect(resolved.assemblyStatus).toBe("ambiguous");
    expect(resolved.ambiguousMatchesText).toBe("Wm82 v4, Wm82 v5");
  });
});
