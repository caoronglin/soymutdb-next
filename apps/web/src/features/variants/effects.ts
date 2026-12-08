import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { searchVariants, type VariantSummary } from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { useSiteContent } from "../../lib/site-content-react";
import { queryKeys } from "../../lib/query-keys";
import { SITE_VARIANT } from "../../lib/site-variant";
import { useReleaseId } from "../../lib/release-scope";
import { assembliesQueryOptions } from "../../lib/query-options";
import {
  VARIANTS_PAGE_SIZE,
  computeVariantsFilterSignature,
  countActiveVariantFilters,
  resolveVariantsAssemblyState,
  type VariantsEffect,
  type VariantsFlags,
  type VariantsModel,
  type VariantsMsg,
  type VariantsSearchParams,
  type VariantsViewState,
} from "./model";
import { initVariantsModel, updateVariantsModel } from "./update";
import { VariantsView } from "./view";

const variantsProgram: MvuProgram<
  VariantsFlags,
  VariantsModel,
  VariantsMsg,
  VariantsEffect
> = {
  init: initVariantsModel,
  update: updateVariantsModel,
};

export function VariantsPageFeature({
  useSearchParams,
  rowKey,
}: {
  useSearchParams: () => VariantsSearchParams;
  rowKey: (row: VariantSummary) => string;
}) {
  const { get } = useSiteContent();
  const search = useSearchParams();
  const navigate = useNavigate();
  const releaseId = useReleaseId();

  const filterSignature = computeVariantsFilterSignature({
    search,
    releaseId,
    siteVariant: SITE_VARIANT,
  });

  const handlersRef = React.useRef<{
    navigate: (search: VariantsSearchParams) => void;
    refetch: () => void;
  }>({
    navigate: (nextSearch) => {
      void navigate({ to: "/variants", search: nextSearch });
    },
    refetch: () => undefined,
  });

  const interpretEffect = React.useCallback((effect: VariantsEffect) => {
    switch (effect.type) {
      case "NavigateVariants":
        handlersRef.current.navigate(effect.search);
        break;
      case "RefetchVariants":
        handlersRef.current.refetch();
        break;
    }
  }, []);

  const initialFlags = React.useMemo<VariantsFlags>(
    () => ({ initialFilterSignature: filterSignature }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const { model, dispatch } = useMvu(
    variantsProgram,
    interpretEffect,
    initialFlags,
  );

  const assembliesQuery = useQuery(
    assembliesQueryOptions({
      releaseId,
      siteVariant: SITE_VARIANT,
    }),
  );
  const assemblies = assembliesQuery.data ?? [];
  const {
    assemblyStatus,
    selectedAssembly,
    ambiguousMatchesText,
    assemblyOptions,
  } = resolveVariantsAssemblyState({
    assemblies,
    assemblyParam: search.assembly,
  });
  const assemblyName = selectedAssembly?.name ?? "";

  const query = useQuery({
    queryKey: queryKeys.variants.list({
      assemblyId: selectedAssembly ? String(selectedAssembly.id) : null,
      releaseId,
      siteVariant: SITE_VARIANT,
      page: model.cursorStack.length - 1,
      cursor: search.cursor,
      chromosome: search.chromosome || null,
      impact: search.impact || null,
      variantType: search.variant_type || null,
      mutantLinePublicId: search.mutant_line_public_id || null,
    }),
    queryFn: () =>
      searchVariants({
        assembly: assemblyName || undefined,
        chromosome: search.chromosome || undefined,
        variant_type: search.variant_type ? search.variant_type : undefined,
        impact: search.impact ? search.impact : undefined,
        mutant_line_public_id: search.mutant_line_public_id || undefined,
        cursor: search.cursor,
        limit: VARIANTS_PAGE_SIZE,
      }),
    enabled: Boolean(selectedAssembly),
  });

  React.useEffect(() => {
    handlersRef.current = {
      navigate: (nextSearch) => {
        void navigate({ to: "/variants", search: nextSearch });
      },
      refetch: () => {
        void query.refetch();
      },
    };
  });

  React.useEffect(() => {
    dispatch({ type: "SyncFilterSignature", filterSignature });
  }, [dispatch, filterSignature]);

  const prevCursor =
    model.cursorStack.length > 1
      ? model.cursorStack[model.cursorStack.length - 2]
      : undefined;

  const state: VariantsViewState<VariantSummary> = {
    search,
    releaseId,
    assemblyName,
    selectedAssemblyId: selectedAssembly
      ? String(selectedAssembly.id)
      : undefined,
    assembliesLoading: assembliesQuery.isLoading,
    assembliesIsError: assembliesQuery.isError,
    assemblyOptions,
    assemblyStatus,
    ambiguousMatchesText,
    activeFilters: countActiveVariantFilters(search),
    rows: query.data?.items ?? [],
    totalCount: query.data?.total_count ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    atFirstPage: search.cursor == null,
    prevCursor,
    hasMore: Boolean(query.data?.has_more),
    nextCursor: query.data?.next_cursor ?? undefined,
    rowKey,
    getContent: get,
  };

  return React.createElement(VariantsView<VariantSummary>, {
    state,
    dispatch,
  });
}
