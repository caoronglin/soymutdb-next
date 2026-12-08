import { useTranslation } from "react-i18next";
import { formatBytes } from "./file-drop-input";
import type { ImportWizardModel } from "./use-import-wizard";

export function ImportReviewStep({ model }: { model: ImportWizardModel }) {
  const { t } = useTranslation();
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2" data-testid="import-review">
      <div>
        <dt className="text-muted-foreground">{t("admin.importStudio.module")}</dt>
        <dd className="font-medium">{model.moduleKey.trim()}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{t("admin.importPage.datasetId")}</dt>
        <dd className="font-medium">{model.dataSetId.trim()}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{t("admin.importPage.releaseId")}</dt>
        <dd className="font-medium">{model.releaseId.trim()}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{t("admin.importPage.source")}</dt>
        <dd className="font-medium">
          {model.effectiveSourceMode === "local" ? t("admin.importPage.localFile") : t("admin.importPage.s3Uri")}
        </dd>
      </div>
      <div className="sm:col-span-2">
        <dt className="text-muted-foreground">{t("admin.importPage.file")}</dt>
        <dd className="font-medium">
          {model.effectiveSourceMode === "local"
            ? `${model.file?.name ?? ""} · ${formatBytes(model.file?.size ?? 0)}`
            : model.filename.trim()}
        </dd>
      </div>
      <div className="sm:col-span-2">
        <dt className="text-muted-foreground">{t("admin.importPage.checksum")}</dt>
        <dd className="font-mono text-xs">
          {model.effectiveSourceMode === "local"
            ? t("admin.importStudio.reviewChecksumPending")
            : model.checksum.trim()}
        </dd>
      </div>
    </dl>
  );
}
