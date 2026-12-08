import { FileExcelOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

interface FileDropInputProps {
  file: File | null;
  accept: string;
  onSelect: (file: File) => void;
}

export function FileDropInput({ file, accept, onSelect }: FileDropInputProps) {
  const { t } = useTranslation();
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-border p-4 text-sm hover:border-primary">
      <FileExcelOutlined className="size-5 text-primary" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {file?.name ?? t("admin.importStudio.chooseFile")}
      </span>
      <input
        type="file"
        className="sr-only"
        accept={accept}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected) onSelect(selected);
          event.currentTarget.value = "";
        }}
      />
      <span className="text-xs font-medium text-primary">{t("admin.importStudio.browse")}</span>
    </label>
  );
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
