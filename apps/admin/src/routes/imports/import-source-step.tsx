import { useTranslation } from "react-i18next";
import { Input } from "@/lib/antd";
import type { ImportWizardModel } from "./use-import-wizard";

export function ImportSourceStep({ model }: { model: ImportWizardModel }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="import-type">{t("admin.importPage.importType")}</label>
        <p id="import-type" className="text-sm font-medium">{t("admin.importStudio.moduleData")}</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="import-module-key">{t("admin.importPage.moduleKey")}</label>
        <Input
          id="import-module-key"
          placeholder={t("admin.importPage.moduleKeyPlaceholder")}
          value={model.moduleKey}
          onChange={(event) => {
            model.setModuleKey(event.target.value);
            model.setError(null);
            model.invalidatePreview();
          }}
        />
        <p className="text-xs text-muted-foreground">{t("admin.importStudio.moduleHint")}</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="import-data-set-id">{t("admin.importPage.datasetId")}</label>
        <Input
          id="import-data-set-id"
          type="number"
          min="1"
          inputMode="numeric"
          placeholder={t("admin.importPage.datasetIdPlaceholder")}
          value={model.dataSetId}
          onChange={(event) => {
            model.setDataSetId(event.target.value);
            model.setError(null);
          }}
        />
        <p className="text-xs text-muted-foreground">{t("admin.importStudio.datasetHint")}</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="import-release-id">{t("admin.importPage.releaseId")}</label>
        <Input
          id="import-release-id"
          type="number"
          min="1"
          inputMode="numeric"
          placeholder={t("admin.importPage.releaseIdPlaceholder")}
          value={model.releaseId}
          onChange={(event) => {
            model.setReleaseId(event.target.value);
            model.setError(null);
          }}
        />
        <p className="text-xs text-muted-foreground">{t("admin.importStudio.releaseHint")}</p>
      </div>
    </div>
  );
}
