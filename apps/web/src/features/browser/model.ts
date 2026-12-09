import type {
  AnalysisType,
  CandidateRegion,
  ChromosomeIdeogram,
  GeneFeature,
  GenomicRegion,
  SlidingWindowPoint,
  TrackDisplayMode,
  VariantPoint,
  WorkbenchTrackId,
} from "@soymutdb/genome-view";

export interface BrowserContextParams {
  assembly: string;
  locus: string;
  tracks?: string[];
  release?: string;
  returnTo?: string;
}

export interface BrowserSummary {
  total_variants: number;
  window_count: number;
  candidate_count: number;
  p95_threshold: number;
  p99_threshold: number;
  high_impact_total: number;
  moderate_impact_total: number;
  elapsed_ms: number;
}

export interface BrowserModel {
  readonly assembly: string;
  readonly release: string | undefined;
  readonly returnTo: string | undefined;
  readonly locusInput: string;
  readonly focusRegion: GenomicRegion | null;
  readonly analysisType: AnalysisType;
  readonly windowKb: number;
  readonly stepKb: number;
  readonly minVariants: number;
  readonly displayMode: TrackDisplayMode;
  readonly trackOrder: readonly WorkbenchTrackId[];
  readonly visibleTracks: readonly WorkbenchTrackId[];
  readonly trackDrawerOpen: boolean;
  readonly chromosomes: readonly ChromosomeIdeogram[];
  readonly variants: readonly VariantPoint[];
  readonly genes: readonly GeneFeature[];
  readonly windows: readonly SlidingWindowPoint[];
  readonly candidates: readonly CandidateRegion[];
  readonly summary: BrowserSummary;
  readonly engineSource: "go" | "client";
  readonly loading: boolean;
  readonly error: string | null;
  readonly ready: boolean;
}

export type BrowserMsg =
  | { type: "UrlSynced"; params: BrowserContextParams }
  | { type: "LocusInputChanged"; value: string }
  | { type: "SubmitLocus" }
  | { type: "SelectRegion"; region: GenomicRegion | null }
  | { type: "SetAnalysisType"; analysisType: AnalysisType }
  | { type: "SetWindowParams"; windowKb: number; stepKb: number }
  | { type: "SetDisplayMode"; mode: TrackDisplayMode }
  | { type: "SetTrackDrawerOpen"; open: boolean }
  | { type: "ToggleTrack"; trackId: WorkbenchTrackId }
  | { type: "MoveTrack"; trackId: WorkbenchTrackId; delta: -1 | 1 }
  | { type: "LoadDemoDataset" }
  | { type: "UploadTextFile"; filename: string; content: string }
  | {
      type: "AnalysisSettled";
      chromosomes: readonly ChromosomeIdeogram[];
      windows: readonly SlidingWindowPoint[];
      candidates: readonly CandidateRegion[];
      summary: BrowserSummary;
      engineSource: "go" | "client";
    }
  | { type: "DatasetLoaded"; chromosomes: readonly ChromosomeIdeogram[]; variants: readonly VariantPoint[]; genes: readonly GeneFeature[]; region: GenomicRegion | null }
  | { type: "ExportSvg" }
  | { type: "ExportTsv" }
  | { type: "ClearError" }
  | { type: "UploadFailed"; reason: string };

export type BrowserEffect =
  | {
      type: "ExecuteReanalyze";
      analysisType: AnalysisType;
      windowKb: number;
      stepKb: number;
      minVariants: number;
      chromosomes: readonly ChromosomeIdeogram[];
      variants: readonly VariantPoint[];
      genes: readonly GeneFeature[];
      region: GenomicRegion | null;
    }
  | { type: "ExecuteParseFile"; filename: string; content: string }
  | { type: "ExecuteSyncUrl"; locus: string; tracks?: string[] }
  | { type: "ExecuteExportSvg" }
  | { type: "ExecuteExportTsv" };

export interface BrowserAssemblyOption {
  id: number | string;
  name: string;
  species: string;
  release_id?: number | string | null;
}

export interface BrowserViewState {
  contextMissing: boolean;
  safeReturnTo: string | undefined;
  newTabHref: string;
  assembliesLoading: boolean;
  assembliesError: boolean;
  assemblies: readonly BrowserAssemblyOption[];
  onPickAssembly: (assembly: BrowserAssemblyOption) => void;
}
