import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { deriveScopedCursor, resolveSearchAssemblyContext } from "./model";
import { initSearchModel, updateSearchModel } from "./update";

describe("search MVU update & domain helpers", () => {
  it("clears stale cursor when scope changes and restores history on back navigation", () => {
    const harness = createMvuTestHarness(
      { init: initSearchModel, update: updateSearchModel },
      { initialQuery: "leaf", initialScope: "scope-1", initialCursor: "c1" },
    );

    harness.send({
      type: "NextPage",
      scope: "scope-1",
      nextCursor: "c2",
      currentScopedCursor: "c1",
      cursorIndex: 0,
      q: "leaf",
    });

    expect(harness.model.cursorPath.cursors).toEqual(["c1", "c2"]);
    expect(harness.effects).toEqual([
      {
        type: "NavigateSearch",
        search: {
          q: "leaf",
          types: undefined,
          assembly: undefined,
          limit: undefined,
          cursor: "c2",
        },
      },
    ]);

    harness.send({
      type: "SyncScope",
      scope: "scope-2",
      isPortalSearchPage: true,
      cursor: "c2",
      q: "leaf",
    });

    expect(harness.model.cursorPath).toEqual({
      scope: "scope-2",
      cursors: [undefined],
      resetCursor: "c2",
    });
    expect(
      deriveScopedCursor(harness.model.cursorPath, "scope-2", "c2", false),
    ).toBeUndefined();
    expect(harness.effects.at(-1)).toMatchObject({
      type: "NavigateSearch",
      replace: true,
      search: { q: "leaf", cursor: undefined },
    });
  });

  it("blocks ambiguous v4/v5 assembly name instead of silently collapsing", () => {
    const context = resolveSearchAssemblyContext({
      internalSite: false,
      assemblyParam: "Wm82",
      assemblies: [
        { id: 7, name: "Wm82", species: "Glycine max", version: "v4.0" },
        { id: 8, name: "Wm82", species: "Glycine max", version: "v5.0" },
      ],
      assembliesIsError: false,
      assembliesIsSuccess: true,
    });

    expect(context.assemblyGate).toEqual({
      kind: "blocked",
      reason: "ambiguous",
    });
    expect(context.ambiguousMatches).toEqual(["Wm82 v4.0", "Wm82 v5.0"]);
  });
});
