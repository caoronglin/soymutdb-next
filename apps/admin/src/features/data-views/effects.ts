import * as React from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  createAdminDataView,
  deleteAdminDataView,
  fetchDataViewRows,
  listAdminDataViews,
  listDataViewSources,
  updateAdminDataView,
  type AdminDataView,
  type AdminDataViewInput,
  type AdminDataViewPatch,
  type DataViewRowPage,
  type DataViewSource,
} from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { App } from "@/lib/antd";
import {
  draftFilters,
  type AdminDataViewList,
  type DataViewRecord,
  type DataViewsEffect,
  type DataViewsModel,
  type DataViewsMsg,
  type DataViewsViewState,
  type Row,
} from "./model";
import { initDataViewsModel, updateDataViewsModel } from "./update";
import { DataViewsView } from "./view";

const DATA_VIEWS_KEY = ["admin", "data-views"] as const;
const DATA_VIEWS_LIST_KEY = ["admin", "data-views", "list"] as const;

function viewsListKey(source: DataViewSource, includeHidden: boolean) {
  return [...DATA_VIEWS_LIST_KEY, source, includeHidden] as const;
}

function rowsKey(view: DataViewRecord | null, page: number | "cursor") {
  return [
    ...DATA_VIEWS_KEY,
    "rows",
    view?.id ?? null,
    view?.filters ?? null,
    view?.sort_field ?? null,
    view?.sort_dir ?? null,
    view?.page_size ?? null,
    page,
  ] as const;
}

const dataViewsProgram: MvuProgram<undefined, DataViewsModel, DataViewsMsg, DataViewsEffect> = {
  init: () => initDataViewsModel(),
  update: updateDataViewsModel,
};

export function DataViewsFeature() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const dispatchRef = React.useRef<(msg: DataViewsMsg) => void>(() => undefined);
  const handlersRef = React.useRef<(effect: DataViewsEffect) => void>(() => undefined);

  const interpretEffect = React.useCallback((effect: DataViewsEffect) => {
    handlersRef.current(effect);
  }, []);

  const { model, dispatch } = useMvu(dataViewsProgram, interpretEffect, undefined);
  dispatchRef.current = dispatch;

  const sourcesQuery = useQuery({
    queryKey: [...DATA_VIEWS_KEY, "sources"],
    queryFn: listDataViewSources,
    staleTime: Infinity,
  });

  const viewsQuery = useQuery({
    queryKey: viewsListKey(model.source, model.showHidden),
    queryFn: () =>
      listAdminDataViews(
        model.showHidden ? { source: model.source, includeHidden: true } : { source: model.source },
      ),
    staleTime: 15_000,
  });

  const views = React.useMemo(() => viewsQuery.data?.items ?? [], [viewsQuery.data]);
  const sourceInfo = sourcesQuery.data?.items.find((item) => item.source === model.source);

  const activeView = React.useMemo(() => {
    const selected = views.find((view) => view.id === model.activeViewId);
    if (selected) return selected;
    return views.find((view) => view.is_default) ?? views[0] ?? null;
  }, [views, model.activeViewId]);

  const prevActiveIdRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    const nextId = activeView?.id ?? null;
    if (prevActiveIdRef.current !== null && prevActiveIdRef.current !== nextId) {
      dispatch({ type: "ActiveViewChanged", viewId: nextId });
    }
    prevActiveIdRef.current = nextId;
  }, [activeView?.id, dispatch]);

  const pagedRowsQuery = useQuery({
    queryKey: rowsKey(activeView, model.page),
    queryFn: () => fetchDataViewRows(activeView as AdminDataView, { page: model.page }),
    enabled: Boolean(activeView) && activeView?.source !== "variants",
    staleTime: 15_000,
  });

  const cursorRowsQuery = useInfiniteQuery({
    queryKey: rowsKey(activeView, "cursor"),
    queryFn: ({ pageParam }) =>
      fetchDataViewRows(activeView as AdminDataView, { cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: DataViewRowPage) => (last.hasMore ? last.nextCursor : undefined),
    enabled: Boolean(activeView) && activeView?.source === "variants",
    staleTime: 15_000,
  });

  const rows: Row[] = React.useMemo(() => {
    if (!activeView) return [];
    if (activeView.source === "variants") {
      return cursorRowsQuery.data?.pages.flatMap((item) => item.items) ?? [];
    }
    return pagedRowsQuery.data?.items ?? [];
  }, [activeView, pagedRowsQuery.data, cursorRowsQuery.data]);

  const invalidateDataViews = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: DATA_VIEWS_KEY });
  }, [queryClient]);

  const patchViewMutation = useMutation({
    mutationFn: ({ view, patch }: { view: DataViewRecord; patch: AdminDataViewPatch }) =>
      updateAdminDataView(view.id, patch),
    onMutate: async ({ view, patch }) => {
      const queryKey = viewsListKey(view.source, model.showHidden);
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<AdminDataViewList>(queryKey);
      queryClient.setQueryData<AdminDataViewList>(queryKey, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === view.id ? { ...item, ...patch } : item,
              ),
            }
          : current,
      );
      return { queryKey, previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
      message.error(
        t("admin.dataViews.patchFailed", {
          reason: error instanceof Error ? error.message : String(error),
          defaultValue: "Could not save the change: {{reason}}",
        }),
      );
    },
    onSuccess: (updated) => {
      const queryKey = viewsListKey(updated.source, model.showHidden);
      queryClient.setQueryData<AdminDataViewList>(queryKey, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : current,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: DATA_VIEWS_LIST_KEY });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (vars: Extract<DataViewsEffect, { type: "ExecuteSaveView" }>) => {
      const { draft, mode, viewId } = vars.editor;
      const payload = {
        name: draft.name.trim(),
        view_type: draft.view_type,
        visibility: draft.visibility,
        filters: draftFilters(draft),
        sort_field: draft.sort_field,
        sort_dir: draft.sort_dir,
        group_field: draft.group_field,
        title_field: draft.title_field,
        page_size: draft.page_size,
        is_default: draft.is_default,
        notes: draft.notes.trim() || null,
      };
      if (mode === "edit" && viewId) {
        return updateAdminDataView(viewId, payload as AdminDataViewPatch);
      }
      const input: AdminDataViewInput = {
        ...payload,
        source: vars.source,
        visible_fields: [...(sourceInfo?.default_fields ?? [])],
        searchable_fields: [],
      };
      return createAdminDataView(input);
    },
    onSuccess: (view) => {
      message.success(t("common.success"));
      dispatchRef.current({ type: "SaveSucceeded", view });
      invalidateDataViews();
    },
    onError: (error) => {
      dispatchRef.current({
        type: "SaveFailed",
        reason: error instanceof Error ? error.message : String(error),
      });
      message.error(t("common.error"));
    },
  });

  const setDefaultMutation = useMutation({
    mutationFn: (view: DataViewRecord) => updateAdminDataView(view.id, { is_default: true }),
    onSuccess: (view) => {
      message.success(t("common.success"));
      dispatchRef.current({ type: "SetDefaultSucceeded", view });
      invalidateDataViews();
    },
    onError: (error) => message.error(error instanceof Error ? error.message : t("common.error")),
  });

  const deleteMutation = useMutation({
    mutationFn: (view: DataViewRecord) => deleteAdminDataView(view.id),
    onSuccess: () => {
      message.success(t("common.success"));
      dispatchRef.current({ type: "DeleteSucceeded" });
      invalidateDataViews();
    },
    onError: (error) => {
      dispatchRef.current({
        type: "DeleteFailed",
        reason: error instanceof Error ? error.message : String(error),
      });
      message.error(t("common.error"));
    },
  });

  handlersRef.current = (effect: DataViewsEffect) => {
    switch (effect.type) {
      case "ExecutePatchView":
        patchViewMutation.mutate({ view: effect.view, patch: effect.patch });
        break;
      case "ExecuteSaveView":
        saveMutation.mutate(effect);
        break;
      case "ExecuteSetDefault":
        setDefaultMutation.mutate(effect.view);
        break;
      case "ExecuteDeleteView":
        deleteMutation.mutate(effect.view);
        break;
    }
  };

  const viewState: DataViewsViewState = {
    views,
    viewsLoading: viewsQuery.isLoading,
    viewsError: viewsQuery.isError,
    sourceInfo,
    activeView,
    rows,
    rowsLoading:
      activeView?.source === "variants" ? cursorRowsQuery.isLoading : pagedRowsQuery.isLoading,
    rowsError:
      activeView?.source === "variants" ? cursorRowsQuery.isError : pagedRowsQuery.isError,
    hasMore:
      activeView?.source === "variants"
        ? Boolean(cursorRowsQuery.hasNextPage)
        : Boolean(pagedRowsQuery.data?.hasMore),
    hasNextCursorPage: Boolean(cursorRowsQuery.hasNextPage),
    fetchingNextCursorPage: cursorRowsQuery.isFetchingNextPage,
    knownTotal: pagedRowsQuery.data?.total ?? cursorRowsQuery.data?.pages[0]?.total ?? null,
    saving: saveMutation.isPending,
    settingDefault: setDefaultMutation.isPending,
    deleting: deleteMutation.isPending,
    onFetchNextCursorPage: () => void cursorRowsQuery.fetchNextPage(),
  };

  return React.createElement(DataViewsView, { model, dispatch, viewState });
}
