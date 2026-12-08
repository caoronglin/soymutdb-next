/**
 * Zoom-button wiring, kept out of the route so the direction is testable.
 *
 * `zoomViewport(viewport, factor)` multiplies the visible span by `factor`, so
 * a factor below 1 narrows the window (zoom in) and a factor above 1 widens it
 * (zoom out). The buttons were wired the other way round — "zoom in" passed the
 * widening factor — which is why the direction lives here with a test rather
 * than as two inline expressions in JSX.
 */

// One zoom click, symmetric so in and out are exact inverses. Only the two
// direction constants are exported: a third export of the same value reads as a
// duplicate to `knip`, and nothing outside needed the step itself.
const ZOOM_STEP = 1.5;

/** Zoom in: a smaller span. */
export const ZOOM_IN_FACTOR = 1 / ZOOM_STEP;

/** Zoom out: a larger span. */
export const ZOOM_OUT_FACTOR = ZOOM_STEP;

export type ZoomDirection = "in" | "out";

/** The factor a control must pass for the requested direction. */
export function zoomFactorFor(direction: ZoomDirection): number {
  return direction === "in" ? ZOOM_IN_FACTOR : ZOOM_OUT_FACTOR;
}
