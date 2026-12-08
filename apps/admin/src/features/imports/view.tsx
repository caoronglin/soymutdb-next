import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  DatabaseOutlined,
  LoadingOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import type { Dispatch } from "@soymutdb/shared/mvu";
import { Button, Input, PageContainer, Skeleton } from "@/lib/antd";
import { StatCard } from "../../components/stat-card";
import { DataTable, type DataTableColumn } from "../../components/data-table";
import { cn } from "../../lib/cn";
import { ImportConfirmations } from "../../routes/imports/import-confirmations";
import { ImportDraftsPanel } from "../../routes/imports/import-drafts-panel";
import { ImportTemplateDownload } from "../../routes/imports/import-template-download";
import type { ImportTask } from "../../routes/imports/types";
import type { ImportTasksModel } from "../../routes/imports/use-import-tasks";
import type { ImportsMsg, ImportsViewState } from "./model";

export function ImportsView({
  state,
  dispatch,
}: {
  state: ImportsViewState<
    ImportTask,
    ImportTasksModel,
    DataTableColumn<ImportTask>
  >;
  dispatch: Dispatch<ImportsMsg>;
}) {
  const { t } = useTranslation();

  return (
    <PageContainer
      title={t("admin.importPage.title")}
      subTitle={t("admin.importPage.subtitle")}
      extra={[
        <Button
          key="new-import"
          type="primary"
          data-testid="imports-new"
          href={state.newImportHref}
          disabled={!state.capabilitiesSuccess}
          icon={<CloudUploadOutlined aria-hidden />}
          aria-label={t("admin.importPage.newImport")}
        >
          {t("admin.importPage.newImport")}
        </Button>,
      ]}
    >
      <div className="space-y-6">
        {state.capabilitiesPending ? (
          <p
            role="status"
            className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground"
          >
            {t("admin.importPage.capabilitiesLoading", {
              defaultValue: "Loading import capabilities…",
            })}
          </p>
        ) : null}
        {state.capabilitiesError ? (
          <p
            role="alert"
            aria-label={t("admin.importPage.capabilitiesUnavailable")}
            className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {t("admin.importPage.capabilitiesError", {
              defaultValue:
                "Unable to load import capabilities. Import actions remain unavailable.",
            })}
          </p>
        ) : null}
        {state.capabilitiesSuccess && state.moduleImportDisabled ? (
          <p className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
            {t("admin.importPage.moduleImportsDisabled", {
              defaultValue: "Module imports are disabled.",
            })}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label={t("admin.importPage.filteredTotal", {
              defaultValue: "Matching tasks",
            })}
            value={state.isError || !state.hasData ? "—" : state.stats.total}
            icon={<DatabaseOutlined className="size-5" />}
          />
          <StatCard
            label={t("admin.importPage.pageRunning", {
              defaultValue: "Running / queued on this page",
            })}
            value={state.isError || !state.hasData ? "—" : state.stats.running}
            icon={
              <LoadingOutlined
                className={cn(
                  "size-5",
                  state.stats.running > 0 && "animate-spin",
                )}
              />
            }
          />
          <StatCard
            label={t("admin.importPage.pageCompleted", {
              defaultValue: "Completed on this page",
            })}
            value={
              state.isError || !state.hasData ? "—" : state.stats.completed
            }
            icon={<CheckCircleOutlined className="size-5" />}
          />
          <StatCard
            label={t("admin.importPage.pageFailed", {
              defaultValue: "Failed on this page",
            })}
            value={state.isError || !state.hasData ? "—" : state.stats.failed}
            icon={<CloseCircleOutlined className="size-5" />}
          />
        </div>

        <ImportDraftsPanel />

        <Input
          data-testid="imports-search"
          aria-label={t("admin.importPage.searchPlaceholder")}
          placeholder={t("admin.importPage.searchPlaceholder")}
          value={state.search}
          onChange={(event) =>
            dispatch({
              type: "SearchInputChanged",
              value: event.target.value,
            })
          }
          className="max-w-xs"
        />

        <div data-testid="imports-table" data-state={state.taskListState}>
          {state.isError ? (
            <div
              role="alert"
              data-testid="imports-load-error"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {t("admin.importPage.loadError", {
                defaultValue: "The import tasks could not be loaded.",
              })}
            </div>
          ) : state.isLoading ? (
            <Skeleton active />
          ) : (
            <DataTable
              columns={state.columns}
              data={state.tasks}
              rowKey={(task) => String(task.id)}
              loading={state.isLoading}
              page={state.page}
              pageSize={20}
              total={state.total}
              onPageChange={(page) => dispatch({ type: "PageChanged", page })}
              emptyTitle={
                state.search.trim()
                  ? t("admin.importPage.emptySearchTitle", {
                      defaultValue: "No matching import tasks",
                    })
                  : t("admin.importPage.emptyTitle", {
                      defaultValue: "No import tasks",
                    })
              }
              emptyDescription={
                state.search.trim()
                  ? t("admin.importPage.emptySearchDescription", {
                      defaultValue:
                        "Clear the search to see every import task.",
                    })
                  : t("admin.importPage.emptyDescription", {
                      defaultValue: "Submit a new import to get started.",
                    })
              }
            />
          )}
        </div>

        <ImportTemplateDownload model={state.taskModel} />
        <ImportConfirmations model={state.taskModel} />
      </div>
    </PageContainer>
  );
}
