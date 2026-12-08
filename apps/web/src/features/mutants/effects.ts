import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { listMutantLines, type MutantLineResponse } from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { useReleaseId } from "../../lib/release-scope";
import { queryKeys } from "../../lib/query-keys";
import { SITE_VARIANT } from "../../lib/site-variant";
import {
  MUTANTS_PAGE_SIZE,
  type MutantLineRow,
  type MutantsEffect,
  type MutantsFlags,
  type MutantsModel,
  type MutantsMsg,
  type MutantsSearchParams,
  type MutantsViewState,
} from "./model";
import { initMutantsModel, updateMutantsModel } from "./update";
import { MutantsView } from "./view";

const mutantsProgram: MvuProgram<
  MutantsFlags,
  MutantsModel,
  MutantsMsg,
  MutantsEffect
> = {
  init: initMutantsModel,
  update: updateMutantsModel,
};

export type MutantsNavigator = (options: {
  to: "/mutants";
  search: MutantsSearchParams;
}) => unknown;

export function MutantsPageFeature({
  useSearchParams,
  useRouteNavigate,
}: {
  useSearchParams: () => MutantsSearchParams;
  useRouteNavigate: () => MutantsNavigator;
}) {
  const search = useSearchParams();
  const navigate = useRouteNavigate();
  const releaseId = useReleaseId();

  const queryText = search.q ?? "";
  const targetPage = search.page ?? 1;
  const hasFilters = Boolean(queryText || search.mutagen);
  const offset = (targetPage - 1) * MUTANTS_PAGE_SIZE;

  const handlersRef = React.useRef<{
    navigate: (nextSearch: MutantsSearchParams) => void;
    refetch: () => void;
  }>({
    navigate: (nextSearch) => {
      void navigate({ to: "/mutants", search: nextSearch });
    },
    refetch: () => undefined,
  });

  const interpretEffect = React.useCallback((effect: MutantsEffect) => {
    switch (effect.type) {
      case "NavigateMutants":
        handlersRef.current.navigate(effect.search);
        break;
      case "RefetchMutants":
        handlersRef.current.refetch();
        break;
    }
  }, []);

  const initialFlags = React.useMemo<MutantsFlags>(
    () => ({
      initialQuery: search.q ?? "",
      initialMutagen: search.mutagen,
      initialReleaseId: releaseId,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const { model, dispatch } = useMvu(
    mutantsProgram,
    interpretEffect,
    initialFlags,
  );

  const query = useQuery({
    queryKey: [
      ...queryKeys.mutants.all(),
      "list",
      queryText || null,
      search.mutagen || null,
      MUTANTS_PAGE_SIZE,
      offset,
      releaseId,
      SITE_VARIANT,
    ],
    queryFn: () =>
      listMutantLines({
        q: queryText || undefined,
        mutagen: search.mutagen || undefined,
        limit: MUTANTS_PAGE_SIZE + 1,
        offset,
      }),
  });

  React.useEffect(() => {
    handlersRef.current = {
      navigate: (nextSearch) => {
        void navigate({ to: "/mutants", search: nextSearch });
      },
      refetch: () => {
        void query.refetch();
      },
    };
  });

  React.useEffect(() => {
    dispatch({
      type: "SyncUrlDrafts",
      query: search.q ?? "",
      mutagen: search.mutagen,
    });
  }, [dispatch, search.q, search.mutagen]);

  React.useEffect(() => {
    dispatch({
      type: "SyncRelease",
      releaseId,
      targetPage,
      current: search,
    });
  }, [dispatch, releaseId, targetPage, search]);

  const lines = (query.data ?? []).slice(0, MUTANTS_PAGE_SIZE);
  const hasNextPage = (query.data?.length ?? 0) > MUTANTS_PAGE_SIZE;

  const state: MutantsViewState<MutantLineResponse> = {
    queryDraft: model.queryDraft,
    mutagenDraft: model.mutagenDraft,
    hasFilters,
    targetPage,
    offset,
    rows: lines,
    hasNextPage,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    hasData: Boolean(query.data),
  };

  return React.createElement(MutantsView<MutantLineRow & MutantLineResponse>, {
    state,
    search,
    dispatch,
  });
}
