export const MAX_PREVIEW_SIZE = 10 * 1024 * 1024; // 10 MB

export const CATEGORY_LABEL_KEYS: Record<string, string> = {
  variants: "downloads.variants",
  genes: "downloads.genes",
  assemblies: "downloads.assemblies",
  tracks: "downloads.tracks",
};

const SEQUENCE_EXTENSIONS = [".fa", ".fasta", ".fna", ".fas"];

export interface DownloadFileItem {
  id: string;
  name: string;
  description?: string | null;
  file_url: string;
  file_size: number | null;
  category?: string | null;
  download_count?: number;
  created_at: string;
  sha256: string | null;
  license: string | null;
  generated_at: string | null;
  source_ref?: string | null;
}

export interface PreviewFileEntry {
  name: string;
  url: string;
  size: number;
  format: string;
  visibility: "public";
}

export interface DownloadAssemblyEntry {
  id: string | number;
  name: string;
  species?: string | null;
  version?: string | null;
  is_default?: boolean;
}

export interface DownloadGroup<TFile extends DownloadFileItem = DownloadFileItem> {
  id: string;
  titleKey: string;
  files: TFile[];
}

export interface DownloadsModel {
  preview: { files: PreviewFileEntry[]; index: number } | null;
  convert: { file: DownloadFileItem; text: string } | null;
  exportAssemblyId?: string;
}

export type DownloadsMsg =
  | { type: "RequestDownload"; file: DownloadFileItem }
  | {
      type: "RequestPreview";
      file: DownloadFileItem;
      groupFiles: DownloadFileItem[];
    }
  | { type: "PreviewPrepared"; files: PreviewFileEntry[]; index: number }
  | { type: "ClosePreview" }
  | { type: "RequestConvert"; file: DownloadFileItem }
  | { type: "ConvertLoaded"; file: DownloadFileItem; text: string }
  | { type: "CloseConvert" }
  | { type: "SelectExportAssembly"; assemblyId: string }
  | { type: "RetryDownloads" };

export type DownloadsEffect =
  | { type: "DownloadArtifact"; file: DownloadFileItem }
  | {
      type: "PreparePreview";
      file: DownloadFileItem;
      groupFiles: DownloadFileItem[];
    }
  | { type: "FetchSequenceText"; file: DownloadFileItem }
  | { type: "RefetchDownloads" };

export interface DownloadsViewState<
  TFile extends DownloadFileItem = DownloadFileItem,
> {
  isLoading: boolean;
  isError: boolean;
  groups: DownloadGroup<TFile>[];
  assemblies: Array<{ id: string | number; name: string; label: string; is_default?: boolean }>;
  assembliesLoading: boolean;
  assembliesIsError: boolean;
  selectedAssembly?: { id: string | number; name: string; is_default?: boolean };
  preview: { files: PreviewFileEntry[]; index: number } | null;
  convert: { file: DownloadFileItem; text: string } | null;
  getContent: (key: string, fallback: string) => string;
}

export function formatFileSize(bytes: number | null): string {
  if (bytes === null || bytes === 0) return "N/A";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const size = bytes / Math.pow(1024, i);
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDownloadDate(dateStr: string): string {
  try {
    return new Date(dateStr).toISOString().slice(0, 10);
  } catch {
    return dateStr;
  }
}

export function shortChecksum(sha256: string | null): string {
  return sha256 ? sha256.slice(0, 12) : "—";
}

export function isSequenceFile(file: Pick<DownloadFileItem, "name">): boolean {
  const lowered = file.name.toLowerCase();
  return SEQUENCE_EXTENSIONS.some((extension) => lowered.endsWith(extension));
}

export function getFileFormat(name: string): string {
  const parts = name.toLowerCase().split(".");
  if (parts.length < 2) return "Unknown";
  const last = parts[parts.length - 1]!;
  if (last === "gz" || last === "bz2" || last === "zip") {
    return parts.length > 2
      ? parts[parts.length - 2]!.toUpperCase()
      : last.toUpperCase();
  }
  return last.toUpperCase();
}

export function groupDownloadsByCategory<TFile extends DownloadFileItem>(
  files: readonly TFile[],
): DownloadGroup<TFile>[] {
  const grouped = new Map<string, TFile[]>();

  for (const file of files) {
    const cat = file.category ?? "other";
    const bucket = grouped.get(cat);
    if (bucket) {
      bucket.push(file);
    } else {
      grouped.set(cat, [file]);
    }
  }

  const order = ["variants", "genes", "assemblies", "tracks"];
  const ordered: DownloadGroup<TFile>[] = [];

  for (const cat of order) {
    const catFiles = grouped.get(cat);
    if (catFiles) {
      ordered.push({
        id: cat,
        titleKey: CATEGORY_LABEL_KEYS[cat] ?? `downloads.${cat}`,
        files: catFiles,
      });
      grouped.delete(cat);
    }
  }

  for (const [cat, catFiles] of grouped) {
    ordered.push({
      id: cat,
      titleKey: `downloads.${cat}`,
      files: catFiles,
    });
  }

  return ordered;
}
