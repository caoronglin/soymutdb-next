/**
 * Genome browser route — Native Fused Genome & SNP-index Workbench.
 *
 * Keeps explicit assembly + release context validation (`browserContextMissing`)
 * and same-site returnTo safety (`safeReturnTo`), while rendering our native
 * `@soymutdb/genome-view` Canvas2D/SVG workbench inline (no JBrowse iframe).
 */
import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BrowserFeature } from "../features/browser";
import { resolveJbrowseBaseUrl } from "../lib/deployment";

export interface BrowserSearchParams {
  assembly: string;
  locus: string;
  tracks?: string[];
  release?: string;
  returnTo?: string;
}

const JBROWSE_BASE = resolveJbrowseBaseUrl(import.meta.env.VITE_JBROWSE_URL);
const URL_BASE = typeof window !== "undefined" ? window.location.href : "http://localhost/";
const CONFIGURED_RELEASE = import.meta.env.VITE_SOYMUTDB_RELEASE_ID?.trim() || undefined;

export const Route = createFileRoute("/browser")({
  component: BrowserComponent,
  validateSearch: (search: Record<string, unknown>): BrowserSearchParams => {
    const rawLocus = search.locus ?? search.loc;
    const rawTracks = search.tracks;
    const tracks = Array.isArray(rawTracks)
      ? rawTracks.map(String).filter(Boolean)
      : rawTracks == null
        ? undefined
        : String(rawTracks)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
    return {
      assembly: search.assembly == null ? "" : String(search.assembly).trim(),
      locus: rawLocus == null ? "" : String(rawLocus),
      tracks: tracks && tracks.length > 0 ? tracks : undefined,
      release: search.release == null ? CONFIGURED_RELEASE : String(search.release),
      returnTo: search.returnTo == null ? undefined : String(search.returnTo),
    };
  },
});

export function safeReturnTo(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !/^[a-z][a-z0-9+.-]*:/i.test(value)
  ) {
    return value;
  }
  console.warn(`[Browser] Ignoring unsafe returnTo value: ${value}`);
  return undefined;
}

export function browserContextMissing(params: {
  assembly?: string | null;
  release?: string | null;
}): boolean {
  return !(params.assembly ?? "").trim() || !(params.release ?? "").trim();
}

function buildStandaloneShellUrl(params: BrowserSearchParams): string {
  const url = new URL(JBROWSE_BASE, URL_BASE);
  url.searchParams.set("assembly", params.assembly);
  if (params.locus) url.searchParams.set("locus", params.locus);
  if (params.tracks && params.tracks.length > 0) {
    url.searchParams.set("tracks", params.tracks.join(","));
  }
  if (params.release) url.searchParams.set("release", params.release);
  return url.toString();
}

function BrowserComponent() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const contextMissing = browserContextMissing(search);
  const safeReturn = React.useMemo(() => safeReturnTo(search.returnTo), [search.returnTo]);
  const newTabHref = React.useMemo(() => buildStandaloneShellUrl(search), [search]);

  return (
    <BrowserFeature
      search={search}
      contextMissing={contextMissing}
      safeReturnTo={safeReturn}
      newTabHref={newTabHref}
      onSyncUrl={(locus, tracks) => {
        void navigate({
          to: "/browser",
          replace: true,
          search: {
            ...search,
            locus,
            ...(tracks ? { tracks } : {}),
          },
        });
      }}
      onPickAssembly={(assembly) => {
        void navigate({
          to: "/browser",
          search: (previous) =>
            ({
              ...previous,
              assembly: assembly.name,
              locus: previous.locus ?? "",
              release:
                assembly.release_id != null
                  ? String(assembly.release_id)
                  : previous.release,
            }) as BrowserSearchParams,
        });
      }}
    />
  );
}
