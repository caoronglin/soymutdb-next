import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { initBrowserModel, updateBrowserModel } from "./update";

describe("browser workbench MVU update", () => {
  it("parses locus queries and emits URL sync + Go reanalyze effects", () => {
    const h = createMvuTestHarness(
      { init: initBrowserModel, update: updateBrowserModel },
      { assembly: "Wm82.a4.v1", locus: "chr06:12000000-18000000", release: "4" },
    );
    expect(h.model.ready).toBe(true);
    expect(h.model.focusRegion).toEqual({ chr: "chr06", start: 12_000_000, end: 18_000_000 });
    expect(h.drainEffects()[0]?.type).toBe("ExecuteReanalyze");

    h.send({ type: "LocusInputChanged", value: "chr10:34000000-38000000" });
    h.send({ type: "SubmitLocus" });
    expect(h.model.focusRegion).toEqual({ chr: "chr10", start: 34_000_000, end: 38_000_000 });
    expect(h.drainEffects().map((e) => e.type)).toEqual(["ExecuteSyncUrl", "ExecuteReanalyze"]);
  });

  it("reorders tracks and updates IGV display modes cleanly", () => {
    const h = createMvuTestHarness(
      { init: initBrowserModel, update: updateBrowserModel },
      { assembly: "Wm82.a4.v1", locus: "", release: "4" },
    );
    h.drainEffects();
    h.send({ type: "SetDisplayMode", mode: "squished" });
    expect(h.model.displayMode).toBe("squished");

    h.send({ type: "MoveTrack", trackId: "variants", delta: -1 });
    expect(h.model.trackOrder).toEqual(["variants", "genes"]);

    h.send({ type: "SetAnalysisType", analysisType: "qtl_seq" });
    expect(h.model.analysisType).toBe("qtl_seq");
    expect(h.drainEffects()[0]?.type).toBe("ExecuteReanalyze");
  });
});
