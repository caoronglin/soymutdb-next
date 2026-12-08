import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { authRequestBlob, capabilitiesApi, http } from "@soymutdb/api-client";
import { App } from "@/lib/antd";
import { summarizeImportPage } from "../../lib/import-task-stats";
import { resolveFeatureState } from "../../lib/capability-state";
import type { ImportStatus, ImportTask, PaginatedResponse } from "./types";
import { isActiveImportStatus } from "./types";

export function useImportTasks() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [liveStatuses, setLiveStatuses] = useState<Map<number, ImportStatus>>(new Map());
  const [cancelTarget, setCancelTarget] = useState<{ id: number; filename: string } | null>(null);
  const [retryTarget, setRetryTarget] = useState<{ id: number; filename: string } | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);

  const { data, isLoading, isError, isFetching } = useQuery<PaginatedResponse<ImportTask>>({
    queryKey: ["admin-imports", page, search],
    queryFn: () => http.get("/admin/imports", { params: { page, page_size: 20, search } }),
  });
  const capabilitiesQuery = useQuery({
    queryKey: ["public-capabilities"],
    queryFn: capabilitiesApi.get,
    staleTime: 30_000,
  });
  const capabilitySnapshot = {
    pending: capabilitiesQuery.isPending,
    error: capabilitiesQuery.isError,
    features: capabilitiesQuery.data?.features,
  };
  const moduleImportState = resolveFeatureState(capabilitySnapshot, "imports.module_tsv");
  const xlsxImportState = resolveFeatureState(capabilitySnapshot, "imports.module_xlsx");
  const moduleImportEnabled = moduleImportState === "enabled";
  const xlsxImportEnabled = xlsxImportState === "enabled";

  const tasks = useMemo(() => data?.items ?? [], [data?.items]);
  const taskListState = isError ? "error" : isFetching ? "loading" : "ready";
  const hasRunning = tasks.some((task) => isActiveImportStatus(task.status));

  const cancelMutation = useMutation({
    mutationFn: (id: number) => http.delete(`/admin/imports/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-imports"] });
      setCancelTarget(null);
      setCancelError(null);
      message.success(t("admin.importPage.cancelSucceeded", { defaultValue: "The import task was cancelled." }));
    },
    onError: (error) => {
      setCancelError(error instanceof Error ? error.message : String(error));
      message.error(t("admin.importPage.cancelFailed", { defaultValue: "The import task could not be cancelled." }));
    },
  });
  const retryMutation = useMutation({
    mutationFn: (id: number) => http.post(`/admin/imports/${id}/retry`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-imports"] });
      setRetryTarget(null);
      setRetryError(null);
      message.success(t("admin.importPage.retrySucceeded", { defaultValue: "The import task was queued for a retry." }));
    },
    onError: (error) => {
      setRetryError(error instanceof Error ? error.message : String(error));
      message.error(t("admin.importPage.retryFailed", { defaultValue: "The import task could not be retried." }));
    },
  });

  useEffect(() => {
    if (!hasRunning) return;
    const runningIds = tasks
      .filter((task) => isActiveImportStatus(task.status))
      .map((task) => task.id);
    const poll = async () => {
      const updates: [number, ImportStatus][] = [];
      for (const id of runningIds) {
        try {
          const status = await http.get<ImportStatus>(`/admin/imports/${id}/status`, { timeoutMs: 5_000 });
          updates.push([id, status]);
        } catch {
          // A transient polling failure does not replace the last known task state.
        }
      }
      if (updates.length > 0) {
        setLiveStatuses((previous) => {
          const next = new Map(previous);
          for (const [id, status] of updates) next.set(id, status);
          return next;
        });
      }
    };
    const interval = window.setInterval(() => void poll(), 3_000);
    void poll();
    return () => window.clearInterval(interval);
  }, [hasRunning, tasks]);

  const enrichTask = useCallback((task: ImportTask): ImportTask => {
    const live = liveStatuses.get(task.id);
    if (!live) return task;
    return {
      ...task,
      status: live.status,
      progress: live.progress,
      processed_records: live.processed_records,
      total_records: live.total_records,
      error_message: live.error_message,
    };
  }, [liveStatuses]);

  function handleCancel(task: ImportTask) {
    setCancelError(null);
    setCancelTarget({ id: task.id, filename: task.filename });
  }

  function handleRetry(task: ImportTask) {
    setRetryError(null);
    setRetryTarget({ id: task.id, filename: task.filename });
  }

  async function downloadTemplate(moduleKey: string, format: string) {
    const key = moduleKey.trim();
    if (!key) throw new Error(t("admin.importPage.moduleKeyRequired", { defaultValue: "Module key is required." }));
    const path = `/admin/modules/${encodeURIComponent(key)}/template?format=${encodeURIComponent(format)}`;
    const blob = await authRequestBlob(path, {
      headers: { Accept: "application/octet-stream, application/json" },
    });
    const downloadUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = downloadUrl;
    anchor.download = `${key}.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(downloadUrl);
  }

  return {
    page,
    setPage,
    search,
    setSearch,
    data,
    isLoading,
    isError,
    isFetching,
    tasks,
    taskListState,
    stats: summarizeImportPage(tasks, data?.total ?? 0),
    capabilitiesQuery,
    moduleImportState,
    xlsxImportState,
    moduleImportEnabled,
    xlsxImportEnabled,
    cancelTarget,
    setCancelTarget,
    cancelError,
    cancelMutation,
    retryTarget,
    setRetryTarget,
    retryError,
    retryMutation,
    handleCancel,
    handleRetry,
    enrichTask,
    downloadTemplate,
  };
}

export type ImportTasksModel = ReturnType<typeof useImportTasks>;
