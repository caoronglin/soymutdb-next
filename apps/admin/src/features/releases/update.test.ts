import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { filterReleases, summarizeReleases } from "./model";
import { initReleasesModel, updateReleasesModel } from "./update";

describe("releases MVU update", () => {
  it("handles create modal open/close and release created invalidation effect", () => {
    const h = createMvuTestHarness(
      { init: initReleasesModel, update: updateReleasesModel },
      undefined,
    );
    h.send({ type: "OpenCreate", open: true });
    expect(h.model.createOpen).toBe(true);
    h.send({ type: "ReleaseCreated" });
    expect(h.model.createOpen).toBe(false);
    expect(h.drainEffects()).toEqual([{ type: "InvalidateReleaseList" }]);
  });

  it("filters and summarizes releases purely", () => {
    const rows = [
      {
        id: "rel-1",
        version: "v1.0",
        name: "Wm82 first",
        description: null,
        status: "published",
        variantCount: 100,
        geneCount: 50,
        mutantLineCount: 20,
        publishedAt: "2026-10-01T00:00:00Z",
        createdAt: null,
        updatedAt: null,
        isActive: true,
      },
      {
        id: "rel-2",
        version: "v2.0-draft",
        name: "Upcoming",
        description: null,
        status: "draft",
        variantCount: 0,
        geneCount: 0,
        mutantLineCount: 0,
        publishedAt: null,
        createdAt: null,
        updatedAt: null,
        isActive: false,
      },
    ];
    expect(filterReleases(rows, "v2.0", "all").map((r) => r.id)).toEqual(["rel-2"]);
    expect(filterReleases(rows, "", "published").map((r) => r.id)).toEqual(["rel-1"]);
    const summary = summarizeReleases(rows);
    expect(summary.activeRelease?.id).toBe("rel-1");
    expect(summary.publishedCount).toBe(1);
    expect(summary.draftCount).toBe(1);
  });
});
