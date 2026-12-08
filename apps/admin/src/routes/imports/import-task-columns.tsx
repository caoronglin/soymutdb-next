import { Link } from "@tanstack/react-router";
import { CloseCircleOutlined, FileExcelOutlined, RedoOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { formatDate } from "@soymutdb/shared/format";
import { Badge, Button } from "@/lib/antd";
import { cn } from "../../lib/cn";
import type { DataTableColumn } from "../../components/data-table";
import { StatusBadge } from "../../components/status-badge";
import { TYPE_LABELS, isActiveImportStatus, type ImportTask } from "./types";
import type { ImportTasksModel } from "./use-import-tasks";

export function useImportTaskColumns({ model }: { model: ImportTasksModel }) {
  const { t } = useTranslation();
  const columns: DataTableColumn<ImportTask>[] = [
    {
      key: "filename",
      header: t("admin.importPage.columns.file", { defaultValue: "File" }),
      sortable: true,
      sortAccessor: (task) => task.filename,
      cell: (task) => {
        const row = model.enrichTask(task);
        return (
          <div className="flex items-center gap-2">
            <FileExcelOutlined className="size-4 text-muted-foreground" />
            <div>
              <p className="font-medium">{row.filename}</p>
              <p className="text-xs text-muted-foreground">{TYPE_LABELS[row.type]}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      header: t("admin.importPage.columns.status", { defaultValue: "Status" }),
      sortable: true,
      sortAccessor: (task) => task.status,
      cell: (task) => <StatusBadge status={model.enrichTask(task).status} type="import" />,
    },
    {
      key: "progress",
      header: t("admin.importPage.columns.progress", { defaultValue: "Progress" }),
      cell: (task) => {
        const row = model.enrichTask(task);
        const running = isActiveImportStatus(row.status);
        return (
          <div className="w-40">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono tabular-nums">
                {row.processed_records.toLocaleString()} / {row.total_records.toLocaleString()}
              </span>
              <span className="font-mono tabular-nums text-muted-foreground">{row.progress}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full bg-primary transition-all",
                  running && "progress-running",
                  row.status === "failed" && "bg-destructive",
                )}
                style={{ width: `${row.progress}%` }}
                role="progressbar"
                aria-valuenow={row.progress}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: "submitted_by",
      header: t("admin.importPage.columns.submittedBy", { defaultValue: "Submitted by" }),
      cell: (task) => <span className="text-sm">{task.submitted_by}</span>,
    },
    {
      key: "submitted_at",
      header: t("admin.importPage.columns.submitted", { defaultValue: "Submitted" }),
      sortable: true,
      sortAccessor: (task) => task.submitted_at,
      cell: (task) => <span className="text-sm text-muted-foreground">{formatDate(task.submitted_at)}</span>,
    },
    {
      key: "actions",
      header: t("admin.importPage.columns.actions", { defaultValue: "Actions" }),
      align: "right",
      cell: (task) => {
        const row = model.enrichTask(task);
        if (row.status === "failed") {
          return (
            <div className="flex items-center gap-1">
              {row.error_message ? (
                <Badge color="red" title={row.error_message} className="cursor-help">
                  {t("admin.importPage.viewError", { defaultValue: "View error" })}
                </Badge>
              ) : null}
              <Button
                type="text"
                size="small"
                data-testid="imports-retry-task"
                onClick={() => model.handleRetry(row)}
                disabled={model.retryMutation.isPending}
              >
                <RedoOutlined className="size-3.5" />
                {t("common.retry", { defaultValue: "Retry" })}
              </Button>
            </div>
          );
        }
        if (isActiveImportStatus(row.status)) {
          return (
            <Button
              type="text"
              size="small"
              data-testid="imports-cancel-task"
              onClick={() => model.handleCancel(row)}
              disabled={model.cancelMutation.isPending}
              className="text-destructive hover:text-destructive"
            >
              <CloseCircleOutlined className="size-3.5" />
              {t("common.cancel", { defaultValue: "Cancel" })}
            </Button>
          );
        }
        return (
          <Button type="text" size="small">
            <Link to="/imports/$taskId" params={{ taskId: String(row.id) }}>
              {t("admin.importPage.details", { defaultValue: "Details" })}
            </Link>
          </Button>
        );
      },
    },
  ];
  return columns;
}
