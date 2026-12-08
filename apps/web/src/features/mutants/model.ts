export const MUTANTS_PAGE_SIZE = 50;
export const MUTANT_SEARCH_MAX_LENGTH = 200;

export interface MutantsSearchParams {
  q?: string;
  mutagen: string;
  page?: number;
}

export interface MutantLineRow {
  public_id: string;
  name: string;
  cultivar?: string | null;
  mutagen?: string | null;
  variant_count?: number;
}

export interface MutantsModel {
  queryDraft: string;
  mutagenDraft: string;
  trackedReleaseId: string | null;
}

export interface MutantsFlags {
  initialQuery: string;
  initialMutagen: string;
  initialReleaseId: string | null;
}

export type MutantsMsg =
  | { type: "QueryDraftChanged"; value: string }
  | { type: "MutagenDraftChanged"; value: string }
  | { type: "SyncUrlDrafts"; query: string; mutagen: string }
  | { type: "ApplyFilters" }
  | { type: "ClearFilters" }
  | { type: "ChangePage"; page: number; current: MutantsSearchParams }
  | {
      type: "SyncRelease";
      releaseId: string | null;
      targetPage: number;
      current: MutantsSearchParams;
    }
  | { type: "RetryMutants" };

export type MutantsEffect =
  | { type: "NavigateMutants"; search: MutantsSearchParams }
  | { type: "RefetchMutants" };

export interface MutantsViewState<TRow extends MutantLineRow = MutantLineRow> {
  queryDraft: string;
  mutagenDraft: string;
  hasFilters: boolean;
  targetPage: number;
  offset: number;
  rows: TRow[];
  hasNextPage: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  hasData: boolean;
}
