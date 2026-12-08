import { useTranslation } from "react-i18next";
import { fileExtensionOf } from "../../lib/import-submission";
import { Input, Select } from "@/lib/antd";
import { FileDropInput, formatBytes } from "./file-drop-input";
import { ACCEPTED_EXTENSIONS, type ImportWizardModel } from "./use-import-wizard";

export function ImportFileStep({ model }: { model: ImportWizardModel }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="import-mode">{t("admin.importPage.source")}</label>
        <Select
          id="import-mode"
          value={model.effectiveSourceMode}
          onChange={(value) => {
            model.setSourceMode(value as "local" | "s3");
            model.setError(null);
            model.invalidatePreview();
          }}
          options={[
            { value: "local", label: t("admin.importPage.localFile"), disabled: !model.localUploadEnabled },
            { value: "s3", label: t("admin.importPage.s3Uri") },
          ]}
        />
        <p className="text-xs text-muted-foreground">{t("admin.importStudio.fileHint")}</p>
      </div>

      {model.effectiveSourceMode === "local" ? (
        <div className="space-y-1.5">
          <label>{t("admin.importPage.file")}</label>
          <FileDropInput
            file={model.file}
            accept={ACCEPTED_EXTENSIONS}
            onSelect={(selected) => {
              model.setFile(selected);
              model.setFilename(selected.name);
              model.setError(null);
              model.invalidatePreview();
            }}
          />
          {model.file ? (
            <p className="text-xs text-muted-foreground">
              {model.file.name} · {formatBytes(model.file.size)} ·{" "}
              {fileExtensionOf(model.file.name).replace(".", "").toUpperCase()}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="import-filename">{t("admin.importPage.filename")}</label>
            <Input
              id="import-filename"
              placeholder="e.g. genes.tsv"
              value={model.filename}
              onChange={(event) => {
                model.setFilename(event.target.value);
                model.setError(null);
                model.invalidatePreview();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="import-filepath">{t("admin.importPage.s3FilePath")}</label>
            <Input
              id="import-filepath"
              placeholder={t("admin.importPage.s3FilePathPlaceholder")}
              value={model.filePath}
              onChange={(event) => {
                model.setFilePath(event.target.value);
                model.setError(null);
              }}
            />
            <p className="text-xs text-muted-foreground">{t("admin.importStudio.s3Hint")}</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="import-checksum">{t("admin.importPage.checksum")}</label>
            <Input
              id="import-checksum"
              placeholder={t("admin.importPage.checksumPlaceholder")}
              value={model.checksum}
              onChange={(event) => {
                model.setChecksum(event.target.value);
                model.setError(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
