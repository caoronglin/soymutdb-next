import { assemblyOptionLabel, resolveAssemblyParam, toAssemblyIdParam } from "../../lib/assembly-selection";

/** Result types the API accepts; unknown `?types=` values are ignored. */
export type SearchResultTypeValue =
  | "gene"
  | "variant"
  | "mutant_line"
  | "phenotype"
  | "publication";

export const SEARCH_RESULT_TYPES: readonly SearchResultTypeValue[] = [
  "gene",
  "variant",
  "mutant_line",
  "phenotype",
  "publication",
] as const;

/** URL search contract of `/search`. */
export interface SearchRouteParams {
  q?: string;
  types?: string[];
  cursor?: string;
  limit?: number;
  assembly?: string;
}

export interface SearchAssemblyEntry {
  id: string | number;
  name: string;
  species: string;
  version?: string | null;
  is_default?: boolean;
}

export interface SearchResultItem {
  type: SearchResultTypeValue | (string & {});
  id: string;
  public_id?: string | null;
  internal_id?: string | null;
  name?: string | null;
  description?: string | null;
  url?: string | null;
  source?: string | null;
  release_id?: number | null;
  assembly?: string | null;
  assembly_id?: string | number | null;
  match_type?: string | null;
}

export interface CatalogSearchPayload {
  results: SearchResultItem[];
  total_count?: number | null;
  next_cursor?: string | null;
  has_more?: boolean;
  ambiguous?: boolean;
  by_assembly?: Record<string, number> | null;
}

export interface InternalGeneHit {
  gene_id: string;
  internal_id?: string | null;
  name?: string | null;
  matched_field: string;
  match_type: string;
  url?: string | null;
  release_id?: number | null;
  assembly_id?: string | number | null;
}

export interface InternalMutantHit {
  public_id: string;
  internal_id?: string | null;
  name: string;
  matched_field: string;
  match_type: string;
  url?: string | null;
  release_id?: number | null;
}

export interface InternalDirectoryPayload {
  genes?: InternalGeneHit[];
  mutants?: InternalMutantHit[];
  total_count?: number | null;
}

/**
 * How the assembly context of the current request was resolved.
 */
export type AssemblyGate =
  | { kind: "unscoped" }
  | { kind: "pending" }
  | { kind: "blocked"; reason: "unknown" | "ambiguous" | "unavailable" }
  | { kind: "scoped"; id: number; assembly: SearchAssemblyEntry };

export interface CursorPathState {
  scope: string;
  cursors: (string | undefined)[];
  resetCursor?: string;
}

export interface SearchModel {
  input: string;
  cursorPath: CursorPathState;
}

export interface SearchFlags {
  initialQuery: string;
  initialScope: string;
  initialCursor?: string;
}

export type SearchMsg =
  | { type: "InputChanged"; value: string }
  | { type: "QuerySynced"; value: string }
  | {
      type: "SubmitSearch";
      raw: string;
      selectedTypes?: SearchResultTypeValue[];
      assembly?: string;
      limit?: number;
    }
  | {
      type: "UpdateTypes";
      values: SearchResultTypeValue[];
      q?: string;
      assembly?: string;
      limit?: number;
    }
  | {
      type: "SelectAssembly";
      value?: string;
      q?: string;
      selectedTypes?: SearchResultTypeValue[];
      limit?: number;
    }
  | {
      type: "NextPage";
      scope: string;
      nextCursor: string;
      currentScopedCursor: string | undefined;
      cursorIndex: number;
      q?: string;
      types?: string[];
      assembly?: string;
      limit?: number;
    }
  | {
      type: "PreviousPage";
      scope: string;
      cursorIndex: number;
      q?: string;
      types?: string[];
      assembly?: string;
      limit?: number;
    }
  | {
      type: "SyncScope";
      scope: string;
      isPortalSearchPage: boolean;
      cursor?: string;
      q?: string;
      types?: string[];
      assembly?: string;
      limit?: number;
    }
  | { type: "RetrySearch" }
  | { type: "RetryAssemblies" };

export type SearchEffect =
  | { type: "NavigateSearch"; replace?: boolean; search: SearchRouteParams }
  | { type: "RefetchSearch" }
  | { type: "RefetchAssemblies" };

export interface AssemblyBreakdownEntry {
  id: string;
  count: number;
  label: string;
}

export interface SearchViewState {
  isPortalSearchPage: boolean;
  internalSite: boolean;
  queryText?: string;
  input: string;
  types?: string[];
  selectedTypes?: SearchResultTypeValue[];
  assembly?: string;
  limit?: number;
  scope: string;
  scopedCursor?: string;
  cursorIndex: number;
  assembliesLoading: boolean;
  assemblyGate: AssemblyGate;
  assemblyOptions: Array<{ value: string; label: string }>;
  assemblyLabels: Map<string, string>;
  ambiguousMatches: string[];
  assemblyContextMissing: boolean;
  assemblyBreakdown: AssemblyBreakdownEntry[];
  crossAssembly: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  isRefreshing: boolean;
  requestId?: string;
  hasData: boolean;
  hasCatalog: boolean;
  hasDirectory: boolean;
  hasMore: boolean;
  nextCursor?: string;
  results: SearchResultItem[];
  totalCount: number | null;
}

export function filterKnownResultTypes(
  types?: readonly string[],
): SearchResultTypeValue[] | undefined {
  if (!types || types.length === 0) return undefined;
  const known = SEARCH_RESULT_TYPES.filter((value) => types.includes(value));
  return known.length > 0 ? known : undefined;
}

export function isCatalogSearch(
  data: CatalogSearchPayload | InternalDirectoryPayload,
): data is CatalogSearchPayload {
  return "results" in data;
}

export function isInternalDirectory(
  data: CatalogSearchPayload | InternalDirectoryPayload,
): data is InternalDirectoryPayload {
  return "mutants" in data || "genes" in data;
}

export function normalizeInternalResults(
  data: InternalDirectoryPayload,
): SearchResultItem[] {
  const genes: SearchResultItem[] = (data.genes ?? []).map((item) => ({
    type: "gene",
    id: item.gene_id,
    public_id: item.gene_id,
    internal_id: item.internal_id,
    name: item.name ?? item.gene_id,
    description: `${item.matched_field} · ${item.match_type}`,
    url: item.url ?? undefined,
    source: "internal",
    release_id: item.release_id,
    assembly_id: item.assembly_id,
    match_type: item.match_type,
  }));
  const mutants: SearchResultItem[] = (data.mutants ?? []).map((item) => ({
    type: "mutant_line",
    id: item.public_id,
    public_id: item.public_id,
    internal_id: item.internal_id,
    name: item.name,
    description: `${item.matched_field} · ${item.match_type}`,
    url: item.url ?? undefined,
    source: "internal",
    release_id: item.release_id,
    match_type: item.match_type,
  }));
  return [...genes, ...mutants];
}

export function computeSearchScope(params: {
  q?: string;
  selectedTypes?: readonly SearchResultTypeValue[];
  assembly?: string;
  releaseId?: string;
  resultLimit: number;
  siteVariant: string;
}): string {
  return JSON.stringify([
    params.q,
    params.selectedTypes,
    params.assembly,
    params.releaseId,
    params.resultLimit,
    params.siteVariant,
  ]);
}

export function deriveScopedCursor(
  cursorPath: CursorPathState,
  scope: string,
  urlCursor: string | undefined,
  internalSite: boolean,
): string | undefined {
  if (internalSite) return undefined;
  if (cursorPath.scope !== scope) return undefined;
  if (urlCursor && urlCursor === cursorPath.resetCursor) return undefined;
  return urlCursor;
}

export function deriveCursorIndex(
  cursorPath: CursorPathState,
  scope: string,
  scopedCursor: string | undefined,
): number {
  return cursorPath.scope === scope
    ? cursorPath.cursors.lastIndexOf(scopedCursor)
    : -1;
}

export function resolveSearchAssemblyContext(params: {
  internalSite: boolean;
  assemblyParam?: string;
  assemblies: readonly SearchAssemblyEntry[];
  assembliesIsError: boolean;
  assembliesIsSuccess: boolean;
}): {
  assemblyGate: AssemblyGate;
  ambiguousMatches: string[];
  assemblyOptions: Array<{ value: string; label: string }>;
  assemblyLabels: Map<string, string>;
} {
  const {
    internalSite,
    assemblyParam,
    assemblies,
    assembliesIsError,
    assembliesIsSuccess,
  } = params;
  const resolution = resolveAssemblyParam(assemblies, assemblyParam);

  let assemblyGate: AssemblyGate;
  if (internalSite || !assemblyParam) {
    assemblyGate = { kind: "unscoped" };
  } else if (assembliesIsError) {
    assemblyGate = { kind: "blocked", reason: "unavailable" };
  } else if (resolution.status === "resolved") {
    const id = toAssemblyIdParam(resolution.assembly.id);
    assemblyGate =
      id === undefined
        ? { kind: "blocked", reason: "unavailable" }
        : { kind: "scoped", id, assembly: resolution.assembly };
  } else if (resolution.status === "ambiguous") {
    assemblyGate = { kind: "blocked", reason: "ambiguous" };
  } else if (resolution.status === "unknown") {
    assemblyGate = assembliesIsSuccess
      ? { kind: "blocked", reason: "unknown" }
      : { kind: "pending" };
  } else {
    assemblyGate = { kind: "unscoped" };
  }

  const assemblyOptions = assemblies.map((candidate) => ({
    value: String(candidate.id),
    label: assemblyOptionLabel({
      id: candidate.id,
      name: candidate.name,
      species: candidate.species,
      version: candidate.version ?? "",
      is_default: Boolean(candidate.is_default),
    }),
  }));

  const assemblyLabels = new Map<string, string>();
  for (const option of assemblyOptions) {
    assemblyLabels.set(option.value, option.label);
  }

  const ambiguousMatches =
    resolution.status === "ambiguous"
      ? resolution.matches.map((candidate) =>
          assemblyOptionLabel({
            id: candidate.id,
            name: candidate.name,
            species: candidate.species,
            version: candidate.version ?? "",
            is_default: Boolean(candidate.is_default),
          }),
        )
      : [];

  return {
    assemblyGate,
    ambiguousMatches,
    assemblyOptions,
    assemblyLabels,
  };
}
