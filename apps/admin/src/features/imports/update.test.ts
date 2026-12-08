import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { initImportsModel, updateImportsModel } from "./update";

describe("admin imports MVU update", () => {
  it("resets page to 1 when search changes and forwards pagination changes", () => {
    const harness = createMvuTestHarness(
      { init: initImportsModel, update: updateImportsModel },
      { initialSearch: "" },
    );

    harness.send({ type: "SearchInputChanged", value: "glyma" });
    expect(harness.model.searchDraft).toBe("glyma");
    expect(harness.effects).toEqual([
      { type: "ApplyImportSearch", search: "glyma", page: 1 },
    ]);

    harness.send({ type: "PageChanged", page: 3 });
    expect(harness.effects.at(-1)).toEqual({ type: "SetImportPage", page: 3 });
  });
});
