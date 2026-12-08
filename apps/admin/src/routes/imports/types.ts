import type { ImportTaskStatus as ApiImportTaskStatus } from "@soymutdb/api-client";

export type ImportType =
  | "vcf"
  | "gff3"
  | "fasta"
  | "blast_db"
  | "seed_data"
  | "expression_csv"
  | "homolog_csv"
  | "module_tsv";

/**
 * The persisted import vocabulary, taken from the API client so the console
 * and the server cannot drift into two spellings of one state.
 */
export type ImportTaskStatus = ApiImportTaskStatus;

export const ACTIVE_IMPORT_STATUSES: ReadonlySet<string> = new Set<string>([
  "uploading",
  "validating",
  "ingesting",
]);

export function isActiveImportStatus(status: string): boolean {
  return ACTIVE_IMPORT_STATUSES.has(status);
}

export interface ImportTask {
  id: number;
  filename: string;
  type: ImportType;
  status: ImportTaskStatus;
  progress: number;
  total_records: number;
  processed_records: number;
  celery_task_id: string | null;
  submitted_by: string | null;
  file_path: string;
  error_message: string | null;
  submitted_at: string;
  completed_at: string | null;
}

export interface ImportStatus {
  id: number;
  status: ImportTaskStatus;
  celery_status: string;
  progress: number;
  processed_records: number;
  total_records: number;
  error_message: string | null;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export const TYPE_LABELS: Record<ImportType, string> = {
  vcf: "VCF",
  gff3: "GFF3",
  fasta: "FASTA",
  blast_db: "BLAST DB",
  seed_data: "Seed Data",
  expression_csv: "Expression CSV",
  homolog_csv: "Homolog CSV",
  module_tsv: "Module Data",
};

export const MODULE_TEMPLATE_FORMATS = [
  { value: "tsv", label: "TSV" },
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "XLSX" },
] as const;
