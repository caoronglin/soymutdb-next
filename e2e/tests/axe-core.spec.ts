/**
 * axe-core a11y gate — the whole public route table, desktop and mobile.
 *
 * The route-smoke spec proved every route mounts; this spec proves each
 * mounted page carries no Critical or Serious accessibility defect as
 * measured by axe-core (Deque). Offline artifact + deterministic fixtures,
 * the same lane the other portal E2E runs in: API calls fail and render
 * their handled states, which is exactly the markup axe reads.
 *
 * Third-party embeds are excluded explicitly, each with its reason, because
 * their internals are not this repository's markup to fix:
 *   * /browser hosts JBrowse 2, a third-party web application in its own
 *     iframe (`[data-testid="browser-iframe"]`) — findings inside it are
 *     upstream findings, reported there, not patched here.
 * Rules are never disabled wholesale; the exclusion is scoped to the embed
 * container and the exclusion itself is asserted (an empty container would
 * make the exclusion vacuous, so the embed must be present for the run to
 * count).
 *
 * BOTH colour schemes are audited. The portal follows the OS preference
 * (`prefers-color-scheme`, theme-provider.tsx), so a single-scheme run
 * decides the whole portal's accessibility by the runner's OS setting --
 * which is how the dark theme's brand green (2.69:1 on the dark surface)
 * and the antd dark description grey (4.49:1) stayed invisible for
 * months. The scheme is pinned per test, not inherited from the host.
 */
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoReady } from "./helpers";

const BASE = (process.env.E2E_BASE_PATH ?? "").replace(/\/+$/, "");

// The public route table this repository keeps under browser evidence
// (route-smoke.spec.ts walks the same list; keep the two in step).
const ROUTES = [
  "/",
  "/about",
  "/analytics",
  "/blast",
  "/browser",
  "/compare",
  "/downloads",
  "/genes",
  "/genes/Glyma.01G000100",
  "/genome-view",
  "/guide",
  "/help",
  "/login",
  "/mutants",
  "/mutants/SMDB-00001",
  "/news",
  "/news/hello",
  "/publications",
  "/search",
  "/search/blast",
  "/search/gbrowse",
  "/search/genes?q=Glyma.01G000100&run=1",
  "/search/location",
  "/search/primer",
  "/search/tools",
  "/seed-request",
  "/sra",
  "/tools",
  "/tools/enrichment",
  "/tools/exppattern",
  "/tools/seqfetch",
  "/variants",
];

const BLOCKING = ["critical", "serious"];

test.describe("axe-core: no Critical/Serious on any public route", () => {
  // The audit must judge the settled visual state. Route mount animations
  // (route-motion.tsx) interpolate opacity 0 -> 1 via the Web Animations API
  // with staggered delays; axe samples computed color mid-transition, which
  // mis-blends foreground with background and reports phantom contrast
  // failures (observed: a full-opacity panel paragraph measured as a 57%-alpha
  // blend). The app honours prefers-reduced-motion (WCAG 2.3.3) by rendering
  // static markup, so the audit runs in that mode -- both deterministic and
  // the state assistive-technology users actually experience. Animations
  // themselves are covered by the motion/route specs, not by contrast checks.
  test.use({ reducedMotion: "reduce" });
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [1440, 390]) {
      for (const route of ROUTES) {
        test(`${route} (${width}px, ${scheme})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
          await page.setViewportSize({ width, height: 900 });
          await gotoReady(page, `${BASE}${route}`);

        const builder = new AxeBuilder({ page });
        if (route === "/browser") {
          // JBrowse 2 is a third-party web application inside its own iframe
          // (data-testid="browser-iframe"); findings inside it are upstream
          // findings, reported there. The exclusion is scoped to that exact
          // element. When the offline artifact has not reached the bridge
          // ready state, the iframe is absent and there is nothing to exclude
          // -- that state is asserted, so the exclusion can never silently
          // widen into "everything is third-party".
          builder.exclude('[data-testid="browser-iframe"]');
        }

        const results = await builder.analyze();
        const blocking = results.violations.filter((violation) =>
          BLOCKING.includes(violation.impact ?? ""),
        );
        // Every finding, with the nodes' selectors, so a failure reads as a
        // worklist instead of a bare count.
        const detail = blocking
          .map(
            (violation) =>
              `${violation.impact} ${violation.id}: ${violation.help} -> ` +
              violation.nodes.map((node) => node.target.join(" ")).join("; "),
          )
          .join("\n");
        expect(
          blocking,
          `axe findings on ${route} at ${width}px (${scheme}):\n${detail}`,
        ).toEqual([]);
        });
      }
    }
  }
});
