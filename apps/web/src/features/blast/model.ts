export type BlastProgramValue =
  | "blastn"
  | "blastp"
  | "blastx"
  | "tblastn"
  | "tblastx";

export type BlastEngineValue = "ncbi_blast" | "diamond";

export interface BlastFormState {
  program: BlastProgramValue;
  engine: BlastEngineValue;
  database: string;
  sequence: string;
  e_value: string;
  max_hits: string;
}

export const INITIAL_BLAST_FORM: BlastFormState = {
  program: "blastp",
  engine: "ncbi_blast",
  database: "",
  sequence: "",
  e_value: "1e-5",
  max_hits: "50",
};

export const BLAST_POLL_INTERVAL_MS = 5_000;
export const BLAST_ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "running",
]);

export interface BlastJobContext {
  release: string;
  assembly: string;
}

export interface BlastHitRow {
  hsp_num?: number | null;
  query_id?: string | null;
  subject_id: string;
  percent_identity?: number | null;
  subject_start: number;
  subject_end: number;
  evalue?: number | null;
}

export interface BlastJobItem {
  id: string;
  status: string;
  program: string;
  engine?: string | null;
  database: string;
  query_sequence?: string | null;
  release_id?: number | null;
  assembly_name?: string | null;
}

export interface BlastModel {
  form: BlastFormState;
  errors: Record<string, string>;
  sseAvailable: boolean;
  selectedJobId: string | null;
  resolvingHit: string | null;
  navigationError: string | null;
}

export type BlastMsg =
  | { type: "EngineChanged"; engine: BlastEngineValue }
  | { type: "ProgramChanged"; program: BlastProgramValue }
  | { type: "DatabaseChanged"; database: string }
  | { type: "SequenceChanged"; sequence: string }
  | { type: "EValueChanged"; value: string }
  | { type: "MaxHitsChanged"; value: string }
  | { type: "DefaultDatabaseSelected"; databaseId: string }
  | { type: "ClearForm" }
  | { type: "SubmitRequested" }
  | { type: "SetFormErrors"; errors: Record<string, string> }
  | { type: "SubmitSucceeded" }
  | { type: "SseStatusChanged"; available: boolean }
  | { type: "ToggleJobResults"; jobId: string }
  | { type: "ResetResolutionState" }
  | {
      type: "ResolveGenomeBrowser";
      jobId: string;
      hitSubjectId: string;
    }
  | { type: "ResolveGenomeBrowserFinished" }
  | { type: "ResolveGenomeBrowserFailed"; message: string }
  | { type: "RetryHits" }
  | { type: "OpenGeneSearch"; geneId: string; assembly: string };

export type BlastEffect =
  | { type: "EnsureNotificationPermission" }
  | { type: "ValidateAndSubmitBlast"; form: BlastFormState }
  | {
      type: "ResolveGenomeBrowserEffect";
      cancelKey: string;
      jobId: string;
      hitSubjectId: string;
    }
  | { type: "RefetchBlastHits" }
  | { type: "NavigateToGeneSearch"; geneId: string; assembly: string };

export interface BlastDatabaseOption {
  value: string;
  label: string;
  assemblyName?: string | null;
  assemblyIsDefault?: boolean;
  disabled?: boolean;
}

export interface BlastProvenanceRow {
  key: string;
  labelKey: string;
  value: string;
}

export interface BlastViewState<THit extends BlastHitRow = BlastHitRow> {
  form: BlastFormState;
  errors: Record<string, string>;
  currentUserLoading: boolean;
  isSignedIn: boolean;
  canSubmit: boolean;
  isSubmitting: boolean;
  submitErrorMessage?: string;
  loginHref: string;
  queryAlphabet: "prot" | "nucl";
  engineOptions: Array<{
    value: BlastEngineValue;
    label: string;
    disabled?: boolean;
  }>;
  programOptions: Array<{ value: BlastProgramValue; label: string }>;
  databasesLoading: boolean;
  databaseOptions: BlastDatabaseOption[];
  provenanceItems: BlastProvenanceRow[];
  jobsLoading: boolean;
  jobs: Array<
    BlastJobItem & {
      engineLabel: string;
      isActive: boolean;
    }
  >;
  activeJob: BlastJobItem | null;
  activeContext: BlastJobContext | null;
  currentRelease: string | null;
  hitsDownload: { href: string; filename: string } | null;
  inputSequenceId?: string;
  hitsLoading: boolean;
  hitsFetching: boolean;
  hitsIsError: boolean;
  hits: THit[];
  resolvingHit: string | null;
  navigationError: string | null;
  getContent: (key: string, fallback: string) => string;
}

export function fastaHeaderId(
  sequence: string | null | undefined,
): string | undefined {
  const seq = sequence?.trim();
  if (!seq) return undefined;
  const header = seq
    .split(/\r?\n/)
    .find((line) => line.trimStart().startsWith(">"));
  return header ? header.slice(1).trim().split(/\s+/)[0] : undefined;
}

export function contextForBlastJob(
  job: Pick<BlastJobItem, "release_id" | "assembly_name">,
): BlastJobContext | null {
  const releaseId = job.release_id;
  const assembly = job.assembly_name?.trim();
  if (releaseId == null || !Number.isInteger(releaseId) || releaseId < 1) {
    return null;
  }
  if (!assembly) return null;
  return { release: String(releaseId), assembly };
}
