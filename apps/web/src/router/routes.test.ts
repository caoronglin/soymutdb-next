/**
 * The metadata table and the route directory must name the same pages.
 *
 * `/genome-view` shipped as a real route with no entry here, so the manifest,
 * the prerender planner and the route guard all treated it as unknown — the
 * page worked only because the SPA router resolved it by path. Nothing failed,
 * which is why the drift survived. This test makes the two sources agree.
 */
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

import { PORTAL_ROUTES } from "./routes";
import { isStandaloneRoute } from "../lib/standalone-routes";

const ROUTES_DIR = resolve(__dirname, "../routes");

/** Files that are not pages: the layout, the root index and the catch-all. */
const NOT_A_PAGE = new Set(["__root", "index", "$"]);

/** Top-level route files, excluding tests, the shell and non-page files. */
function routeFiles(): string[] {
  return readdirSync(ROUTES_DIR)
    .filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
    .map((name) => name.replace(/\.tsx$/, ""))
    .filter((name) => !NOT_A_PAGE.has(name));
}

describe("portal route table", () => {
  it("registers every top-level route file", () => {
    const registered = new Set(
      PORTAL_ROUTES.flatMap((route) => route.path.split("/").filter(Boolean)),
    );
    const missing = routeFiles().filter((name) => !registered.has(name));
    expect(missing, `route files with no PORTAL_ROUTES entry: ${missing.join(", ")}`).toEqual([]);
  });

  it("registers /genome-view, which the mutation-site table links to", () => {
    const paths = PORTAL_ROUTES.map((route) => route.path);
    expect(paths).toContain("/genome-view");
  });

  it("never prerenders a parameterised path", () => {
    const wrong = PORTAL_ROUTES.filter(
      (route) => route.path.includes(":") && route.meta.prerender,
    ).map((route) => route.path);
    expect(wrong, "a dynamic path cannot become one static document").toEqual([]);
  });

  it("renders /browser without the portal chrome that duplicates JBrowse's toolbar", () => {
    // The browser search params are not part of `location.pathname`, so query
    // deep links must stay on the same standalone layout.
    expect(isStandaloneRoute("/browser")).toBe(true);
    expect(isStandaloneRoute("/login")).toBe(true);
    expect(isStandaloneRoute("/genes")).toBe(false);
    expect(isStandaloneRoute("/browserish")).toBe(false);
  });
});
