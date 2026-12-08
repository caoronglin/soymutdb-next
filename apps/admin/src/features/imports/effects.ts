import * as React from "react";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import type { DataTableColumn } from "../../components/data-table";
import { useImportTaskColumns } from "../../routes/imports/import-task-columns";
import type { ImportTask } from "../../routes/imports/types";
import {
  useImportTasks,
  type ImportTasksModel,
} from "../../routes/imports/use-import-tasks";
import type {
  ImportsEffect,
  ImportsFlags,
  ImportsModel,
  ImportsMsg,
  ImportsViewState,
} from "./model";
import { initImportsModel, updateImportsModel } from "./update";
import { ImportsView } from "./view";

const importsProgram: MvuProgram<
  ImportsFlags,
  ImportsModel,
  ImportsMsg,
  ImportsEffect
> = {
  init: initImportsModel,
  update: updateImportsModel,
};

export function ImportsFeature() {
  const taskModel = useImportTasks();
  const columns = useImportTaskColumns({ model: taskModel });

  const handlersRef = React.useRef<{
    applySearch: (search: string, page: number) => void;
    setPage: (page: number) => void;
  }>({
    applySearch: (search, page) => {
      taskModel.setSearch(search);
      taskModel.setPage(page);
    },
    setPage: (page) => {
      taskModel.setPage(page);
    },
  });

  const interpretEffect = React.useCallback((effect: ImportsEffect) => {
    switch (effect.type) {
      case "ApplyImportSearch":
        handlersRef.current.applySearch(effect.search, effect.page);
        break;
      case "SetImportPage":
        handlersRef.current.setPage(effect.page);
        break;
    }
  }, []);

  const initialFlags = React.useMemo<ImportsFlags>(
    () => ({ initialSearch: taskModel.search }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const { model, dispatch } = useMvu(
    importsProgram,
    interpretEffect,
    initialFlags,
  );

  React.useEffect(() => {
    handlersRef.current = {
      applySearch: (search, page) => {
        taskModel.setSearch(search);
        taskModel.setPage(page);
      },
      setPage: (page) => {
        taskModel.setPage(page);
      },
    };
  });

  React.useEffect(() => {
    dispatch({ type: "SyncSearchFromStore", value: taskModel.search });
  }, [dispatch, taskModel.search]);

  const state: ImportsViewState<
    ImportTask,
    ImportTasksModel,
    DataTableColumn<ImportTask>
  > = {
    newImportHref: `${import.meta.env.BASE_URL.replace(/\/$/, "")}/imports/new`,
    capabilitiesPending: taskModel.capabilitiesQuery.isPending,
    capabilitiesError: taskModel.capabilitiesQuery.isError,
    capabilitiesSuccess: taskModel.capabilitiesQuery.isSuccess,
    moduleImportDisabled: taskModel.moduleImportState === "disabled",
    isError: taskModel.isError,
    isLoading: taskModel.isLoading,
    hasData: Boolean(taskModel.data),
    stats: taskModel.stats,
    search: model.searchDraft,
    taskListState: taskModel.taskListState,
    tasks: taskModel.tasks,
    page: taskModel.page,
    total: taskModel.data?.total ?? 0,
    columns,
    taskModel,
  };

  return React.createElement(ImportsView, { state, dispatch });
}
