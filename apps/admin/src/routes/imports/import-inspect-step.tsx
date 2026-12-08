import { LoadingOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Button, Typography } from "@/lib/antd";
import { ImportPreviewTable } from "../../components/import-preview-table";
import type { ImportWizardModel } from "./use-import-wizard";

export function ImportInspectStep({ model }: { model: ImportWizardModel }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <Typography.Text type="secondary">{t("admin.importStudio.inspectHint")}</Typography.Text>
      {model.effectiveSourceMode === "local" && model.file ? (
        <div>
          <Button
            htmlType="button"
            data-testid="import-preview-run"
            onClick={model.runPreview}
            disabled={model.previewState?.status === "checking"}
          >
            {model.previewState?.status === "checking" ? <LoadingOutlined className="size-3.5 animate-spin" /> : null}
            {t("admin.importStudio.inspect")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("admin.importStudio.inspectLocalOnly")}</p>
      )}

      {model.previewState?.status === "unavailable" ? (
        <p data-testid="import-preview-unavailable" className="text-sm text-muted-foreground">
          {model.previewState.reason}
        </p>
      ) : null}

      {model.previewState?.status === "available" ? (
        <div data-testid="import-preview-result" className="space-y-2 rounded-md border border-border p-3">
          <p className="text-xs text-muted-foreground">
            {t("admin.importStudio.previewRows", { rows: String(model.previewState.rowCount) })}
            {model.previewState.truncated ? ` ${t("admin.importStudio.previewTruncated")}` : ""}
            {" "}
            {t("admin.importStudio.previewReadOnly")}
          </p>
          {!model.previewState.validation.ok ? (
            <p className="text-xs text-destructive">
              {t("admin.importStudio.previewErrors")}: {model.previewState.validation.errorCount}
              {model.previewState.validation.errors[0]
                ? ` — ${model.previewState.validation.errors[0].message}`
                : ""}
            </p>
          ) : null}
          {model.previewState.rows.length > 0 && model.previewState.headers.length > 0 ? (
            <ImportPreviewTable
              ariaLabel={t("admin.importStudio.previewReadOnly")}
              columns={model.previewState.headers}
              rows={model.previewState.rows}
              rowKey={(row, index) => `${index}:${String(row.gene_id ?? row.id ?? "row")}`}
              editable={false}
              height={240}
            />
          ) : (
            <p className="text-xs text-muted-foreground">{t("admin.importStudio.previewNoRows")}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
