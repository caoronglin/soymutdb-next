import { describe, expect, it } from "vitest";

import { ZOOM_IN_FACTOR, ZOOM_OUT_FACTOR, zoomFactorFor } from "./genome-view-zoom";

describe("genome-view zoom wiring", () => {
  // `zoomViewport(viewport, factor)` multiplies the visible span by `factor`,
  // so the direction of the buttons depends entirely on which side of 1 the
  // factor sits. Wired the other way round, "zoom in" widened the window — the
  // defect this module exists to prevent.
  it("narrows the span when zooming in", () => {
    expect(ZOOM_IN_FACTOR).toBeLessThan(1);
  });

  it("widens the span when zooming out", () => {
    expect(ZOOM_OUT_FACTOR).toBeGreaterThan(1);
  });

  it("zooms in and out by the same step", () => {
    expect(ZOOM_IN_FACTOR * ZOOM_OUT_FACTOR).toBeCloseTo(1, 10);
  });

  it("maps each direction to the matching factor", () => {
    expect(zoomFactorFor("in")).toBe(ZOOM_IN_FACTOR);
    expect(zoomFactorFor("out")).toBe(ZOOM_OUT_FACTOR);
    expect(zoomFactorFor("in")).not.toBe(zoomFactorFor("out"));
  });
});
