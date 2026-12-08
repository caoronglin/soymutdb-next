import * as React from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  globalSearch,
  internalSearch,
  type InternalSearchResponse,
  type SearchResponse,
} from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { queryKeys } from "../../lib/query-keys";
import { SITE_VARIANT } from "../../lib/site-variant";
import { useReleaseId } from "../../lib/release-scope";
import { assembliesQueryOptions } from "../../lib/query-options";
import { assemblyOptionLabel } from "../../lib/assembly-selection";
import {
  computeSearchScope,
  deriveCursorIndex,
  deriveScopedCursor,
  filterKnownResultTypes,
  isCatalogSearch,
  isInternalDirectory,
  normalizeInternalResults,
  resolveSearchAssemblyContext,
  type AssemblyBreakdownEntry,
  type SearchEffect,
  type SearchFlags,
  type SearchModel,
  type SearchMsg,
  type SearchRouteParams,
  type SearchViewState,
} from "./model";
import { initSearchModel, updateSearchModel } from "./update";
import { SearchView } from "./view";

const searchProgram: MvuProgram<SearchFlags, SearchModel, SearchMsg, SearchEffect> = {
  init: initSearchModel,
  update: updateSearchModel,
};

export function SearchPageFeature({
  useSearchParams,
}: {
  useSearchParams: () => SearchRouteParams;
}) {
  const { q, types, cursor, limit, assembly } = useSearchParams();
  const selectedTypes = React.useMemo(
    () => filterKnownResultTypes(types),
    [types],
  );

  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const isPortalSearchPage = pathname === "/search" || pathname === "/search/";

  const releaseId = useReleaseId();
  const internalSite = SITE_VARIANT === "internal";
  const resultLimit = limit ?? 20;
  const releaseNumber =
    releaseId && /^\d+$/.test(releaseId) ? Number(releaseId) : undefined;

  const scope = React.useMemo(
    () =>
      computeSearchScope({
        q,
        selectedTypes,
        assembly,
        releaseId: releaseId ?? undefined,
        resultLimit,
        siteVariant: SITE_VARIANT,
      }),
    [q, selectedTypes, assembly, releaseId, resultLimit],
  );

  const handlersRef = React.useRef<{
    navigate: (options: { to: string; replace?: boolean; search: SearchRouteParams }) => void;
    refetchSearch: () => void;
    refetchAssemblies: () => void;
  }>({
    navigate: (options) => {
      void navigate(options as Parameters<typeof navigate>[0]);
    },
    refetchSearch: () => undefined,
    refetchAssemblies: () => undefined,
  });

  const interpretEffect = React.useCallback((effect: SearchEffect) => {
    switch (effect.type) {
      case "NavigateSearch":
        handlersRef.current.navigate({
          to: "/search",
          replace: effect.replace,
          search: effect.search,
        });
        break;
      case "RefetchSearch":
        handlersRef.current.refetchSearch();
        break;
      case "RefetchAssemblies":
        handlersRef.current.refetchAssemblies();
        break;
    }
  }, []);

  const initialFlags = React.useMemo<SearchFlags>(
    () => ({
      initialQuery: q ?? "",
      initialScope: scope,
      initialCursor: cursor,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const { model, dispatch } = useMvu(searchProgram, interpretEffect, initialFlags);

  const assembliesQuery = useQuery({
    ...assembliesQueryOptions({ releaseId, siteVariant: SITE_VARIANT }),
    enabled: !internalSite,
  });

  const assemblies = React.useMemo(
    () => assembliesQuery.data ?? [],
    [assembliesQuery.data],
  );
  const assemblyParam = assembly?.trim() ? assembly.trim() : undefined;

  const {
    assemblyGate,
    ambiguousMatches,
    assemblyOptions,
    assemblyLabels,
  } = React.useMemo(
    () =>
      resolveSearchAssemblyContext({
        internalSite,
        assemblyParam,
        assemblies,
        assembliesIsError: assembliesQuery.isError,
        assembliesIsSuccess: assembliesQuery.isSuccess,
      }),
    [
      internalSite,
      assemblyParam,
      assemblies,
      assembliesQuery.isError,
      assembliesQuery.isSuccess,
    ],
  );

  const requestAssemblyId =
    assemblyGate.kind === "scoped" ? assemblyGate.id : undefined;
  const assemblyContextMissing =
    assemblyGate.kind === "blocked" || assemblyGate.kind === "pending";

  const scopedCursor = deriveScopedCursor(
    model.cursorPath,
    scope,
    cursor,
    internalSite,
  );
  const cursorIndex = deriveCursorIndex(model.cursorPath, scope, scopedCursor);

  const query = useQuery<SearchResponse | InternalSearchResponse>({
    queryKey: queryKeys.search.global({
      query: q,
      types: selectedTypes,
      cursor: scopedCursor,
      limit: resultLimit,
      assemblyId:
        requestAssemblyId != null ? String(requestAssemblyId) : undefined,
      releaseId,
      siteVariant: SITE_VARIANT,
    }),
    queryFn: () => {
      if (!internalSite && assemblyContextMissing) {
        return Promise.reject(new Error("Assembly context is unresolved"));
      }
      return internalSite
        ? internalSearch(q!, { limit: resultLimit })
        : globalSearch({
            q: q!,
            types: selectedTypes,
            cursor: scopedCursor,
            limit: resultLimit,
            assembly_id: requestAssemblyId,
            release_id: releaseNumber,
          });
    },
    enabled: isPortalSearchPage && Boolean(q?.trim()) && !assemblyContextMissing,
    staleTime: 60_000,
  });

  React.useEffect(() => {
    handlersRef.current = {
      navigate: (options) => {
        void navigate(options as Parameters<typeof navigate>[0]);
      },
      refetchSearch: () => {
        void query.refetch();
      },
      refetchAssemblies: () => {
        void assembliesQuery.refetch();
      },
    };
  });

  React.useEffect(() => {
    dispatch({ type: "QuerySynced", value: q ?? "" });
  }, [dispatch, q]);

  React.useEffect(() => {
    dispatch({
      type: "SyncScope",
      scope,
      isPortalSearchPage,
      cursor,
      q,
      types,
      assembly,
      limit,
    });
  }, [
    dispatch,
    scope,
    isPortalSearchPage,
    cursor,
    q,
    types,
    assembly,
    limit,
  ]);

  const data = query.data;
  const catalog = data && isCatalogSearch(data) ? data : undefined;
  const directory = data && isInternalDirectory(data) ? data : undefined;
  const results =
    catalog?.results ?? (directory ? normalizeInternalResults(directory) : []);
  const totalCount = catalog?.total_count ?? directory?.total_count ?? null;
  const isRefreshing = Boolean(data) && query.isFetching;

  const assemblyBreakdown: AssemblyBreakdownEntry[] = Object.entries(
    catalog?.by_assembly ?? {},
  )
    .map(([id, count]) => {
      const candidate = assemblies.find((entry) => String(entry.id) === id);
      return candidate
        ? { id, count, label: assemblyOptionLabel(candidate) }
        : null;
    })
    .filter((entry): entry is AssemblyBreakdownEntry => entry !== null)
    .sort((left, right) => right.count - left.count);

  const crossAssembly =
    catalog !== undefined &&
    (catalog.ambiguous === true ||
      Object.keys(catalog.by_assembly ?? {}).length > 1);

  const state: SearchViewState = {
    isPortalSearchPage,
    internalSite,
    queryText: q,
    input: model.input,
    types,
    selectedTypes,
    assembly,
    limit,
    scope,
    scopedCursor,
    cursorIndex,
    assembliesLoading: assembliesQuery.isLoading,
    assemblyGate,
    assemblyOptions,
    assemblyLabels,
    ambiguousMatches,
    assemblyContextMissing,
    assemblyBreakdown,
    crossAssembly,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    isRefreshing,
    requestId: (query.error as { request_id?: string } | undefined)?.request_id,
    hasData: Boolean(data),
    hasCatalog: Boolean(catalog),
    hasDirectory: Boolean(directory),
    hasMore: Boolean(catalog?.has_more),
    nextCursor: catalog?.next_cursor ?? undefined,
    results,
    totalCount,
  };

  return React.createElement(SearchView, { state, dispatch });
}
