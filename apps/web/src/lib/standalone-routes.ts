/**
 * Pure route classification shared by the portal shell and its unit tests.
 *
 * Keeping this out of `__root.tsx` matters: the shell imports browser-only
 * build globals and lazy components that cannot be loaded in a Node Vitest
 * worker. A test that imports the shell just to ask whether `/browser` renders
 * the portal chrome would fail before reaching the assertion.
 */

/** Routes that deliberately render without the portal header/footer. */
export const STANDALONE_ROUTE_PREFIXES = ["/login", "/browser"] as const;

/**
 * `/browser` embeds JBrowse 2, whose own toolbar supplies assembly, locus,
 * track, share and back-to-portal controls. Rendering the portal SiteHeader
 * above it produced the double top bar recorded in the Phase 2 audit.
 */
export function isStandaloneRoute(pathname: string): boolean {
  return STANDALONE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
