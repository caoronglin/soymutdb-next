import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { initMutantsModel, updateMutantsModel } from "./update";

describe("mutants MVU update", () => {
  it("applies drafts to page 1 and resets paging on release change", () => {
    const harness = createMvuTestHarness(
      { init: initMutantsModel, update: updateMutantsModel },
      { initialQuery: "old", initialMutagen: "EMS", initialReleaseId: "4" },
    );

    harness.send({ type: "QueryDraftChanged", value: "Jack" });
    harness.send({ type: "ApplyFilters" });
    expect(harness.effects.at(-1)).toEqual({
      type: "NavigateMutants",
      search: { q: "Jack", mutagen: "EMS", page: 1 },
    });

    harness.send({
      type: "SyncRelease",
      releaseId: "5",
      targetPage: 3,
      current: { q: "Jack", mutagen: "EMS", page: 3 },
    });
    expect(harness.model.trackedReleaseId).toBe("5");
    expect(harness.effects.at(-1)).toEqual({
      type: "NavigateMutants",
      search: { q: "Jack", mutagen: "EMS", page: 1 },
    });
  });

  it("clears both drafts and URL filters", () => {
    const harness = createMvuTestHarness(
      { init: initMutantsModel, update: updateMutantsModel },
      { initialQuery: "leaf", initialMutagen: "EMS", initialReleaseId: "4" },
    );

    harness.send({ type: "ClearFilters" });
    expect(harness.model.queryDraft).toBe("");
    expect(harness.model.mutagenDraft).toBe("");
    expect(harness.effects.at(-1)).toEqual({
      type: "NavigateMutants",
      search: { q: undefined, mutagen: "", page: 1 },
    });
  });
});
