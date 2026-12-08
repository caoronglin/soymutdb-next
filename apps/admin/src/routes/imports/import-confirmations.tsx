import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../components/confirm-dialog";
import type { ImportTasksModel } from "./use-import-tasks";

export function ImportConfirmations({ model }: { model: ImportTasksModel }) {
  const { t } = useTranslation();
  return (
    <>
      {model.cancelTarget ? (
        <ConfirmDialog
          open={Boolean(model.cancelTarget)}
          onOpenChange={(open) => {
            if (!open) {
              model.setCancelTarget(null);
            }
          }}
          title={t("admin.importPage.cancelTaskTitle", { defaultValue: "Cancel import task" })}
          description={t("admin.importPage.cancelTaskConfirm", {
            defaultValue: 'Cancel the import task "{{filename}}"? A running task is stopped and cannot be resumed.',
            filename: model.cancelTarget.filename,
          })}
          confirmLabel={t("admin.importPage.cancelTaskConfirmLabel", { defaultValue: "Cancel task" })}
          severity="destructive"
          onConfirm={() => model.cancelMutation.mutate(model.cancelTarget!.id)}
          loading={model.cancelMutation.isPending}
          error={model.cancelError ? (
            <span data-testid="imports-cancel-error">
              {t("admin.importPage.cancelFailed", { defaultValue: "The import task could not be cancelled." })}
              {" "}
              {t("common.errorReason", {
                reason: model.cancelError,
                defaultValue: "Server response: {{reason}}",
              })}
            </span>
          ) : null}
        />
      ) : null}

      {model.retryTarget ? (
        <ConfirmDialog
          open={Boolean(model.retryTarget)}
          onOpenChange={(open) => {
            if (!open) {
              model.setRetryTarget(null);
            }
          }}
          title={t("admin.importPage.retryTaskTitle", { defaultValue: "Retry import task" })}
          description={t("admin.importPage.retryTaskConfirm", {
            defaultValue: 'Retry the import task "{{filename}}"? A new task is submitted for the same file.',
            filename: model.retryTarget.filename,
          })}
          confirmLabel={t("common.retry", { defaultValue: "Retry" })}
          onConfirm={() => model.retryMutation.mutate(model.retryTarget!.id)}
          loading={model.retryMutation.isPending}
          error={model.retryError ? (
            <span data-testid="imports-retry-error">
              {t("admin.importPage.retryFailed", { defaultValue: "The import task could not be retried." })}
              {" "}
              {t("common.errorReason", {
                reason: model.retryError,
                defaultValue: "Server response: {{reason}}",
              })}
            </span>
          ) : null}
        />
      ) : null}
    </>
  );
}
