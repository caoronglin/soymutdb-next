import { useState } from "react";
import { DatabaseOutlined, DownloadOutlined, LoadingOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Button, Input, Select } from "@/lib/antd";
import { MODULE_TEMPLATE_FORMATS } from "./types";
import type { ImportTasksModel } from "./use-import-tasks";

export function ImportTemplateDownload({ model }: { model: ImportTasksModel }) {
  const { t } = useTranslation();
  const [moduleKey, setModuleKey] = useState("genes");
  const [format, setFormat] = useState("tsv");
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      await model.downloadTemplate(moduleKey, format);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("admin.importPage.templateDownloadFailed", { defaultValue: "Template download failed." }));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <DatabaseOutlined className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">{t("admin.importPage.templateDownload")}</span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="template-module-key">{t("admin.importPage.moduleKey")}</label>
          <Input id="template-module-key" value={moduleKey} onChange={(event) => setModuleKey(event.target.value)} className="w-40" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="template-format">{t("admin.importPage.format")}</label>
          <Select
            id="template-format"
            value={format}
            onChange={setFormat}
            options={MODULE_TEMPLATE_FORMATS.map((item) => ({
              value: item.value,
              label: item.label,
              disabled: item.value === "xlsx" && !model.xlsxImportEnabled,
            }))}
          />
        </div>
        <Button type="default" size="small" onClick={() => void download()} disabled={downloading || !moduleKey.trim() || !model.moduleImportEnabled}>
          {downloading ? <LoadingOutlined className="size-4 animate-spin" /> : <DownloadOutlined className="size-4" />}
          {t("admin.importPage.downloadTemplate", { defaultValue: "Download template" })}
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
      <p className="mt-2 text-xs text-muted-foreground">
        {t("admin.importPage.templateHint", { defaultValue: "Starter template for a module schema (genes). Formats: TSV / CSV / XLSX." })}
        {" "}
        {model.xlsxImportState === "disabled" ? t("admin.importPage.xlsxDisabled", { defaultValue: "XLSX is currently disabled by an administrator." }) : ""}
      </p>
    </div>
  );
}
