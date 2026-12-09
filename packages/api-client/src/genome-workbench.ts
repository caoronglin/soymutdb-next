/** Typed client for the Go Fused Genome & SNP-index Workbench endpoints. */

import { http } from "./auth";

export type GenomeAnalysisType = "mutmap" | "mutmap_plus" | "qtl_seq";
export type GenomeTrackDisplayMode = "expanded" | "squished" | "collapsed";

export interface GenomeVariantPoint {
  id?: string;
  chr: string;
  pos: number;
  ref?: string;
  alt?: string;
  snp_index: number;
  snp_index_b?: number;
  depth?: number;
  impact?: string;
  gene_id?: string;
}

export interface GenomeExonSegment {
  start: number;
  end: number;
  kind: "exon" | "cds" | "utr" | string;
}

export interface GenomeGeneFeature {
  id: string;
  name?: string;
  chr: string;
  start: number;
  end: number;
  strand: "+" | "-" | string;
  biotype?: string;
  annotation?: string;
  parts?: GenomeExonSegment[];
}

export interface GenomeChromosomeIdeogram {
  name: string;
  length: number;
  cent_start: number;
  cent_end: number;
  order_index: number;
}

export interface GenomeRegionSlice {
  chr: string;
  start: number;
  end: number;
}

export interface GenomeReanalyzeRequest {
  analysis_type: GenomeAnalysisType;
  window_kb: number;
  step_kb: number;
  min_variants: number;
  display_mode?: GenomeTrackDisplayMode;
  region?: GenomeRegionSlice;
  chromosomes?: GenomeChromosomeIdeogram[];
  variants: GenomeVariantPoint[];
  genes?: GenomeGeneFeature[];
}

export interface GenomeSlidingWindowPoint {
  chr: string;
  start: number;
  end: number;
  mid: number;
  metric: number;
  mean_bulk_a: number;
  mean_bulk_b: number;
  variant_count: number;
  high_impact: number;
  moderate_impact: number;
  above_p95: boolean;
  above_p99: boolean;
}

export interface GenomeCandidateRegion {
  chr: string;
  start: number;
  end: number;
  peak_metric: number;
  mean_metric: number;
  window_count: number;
  high_impact: number;
  moderate_impact: number;
  top_genes?: string[];
}

export interface GenomePackedGeneItem extends GenomeGeneFeature {
  lane: number;
}

export interface GenomeDensityBin {
  start: number;
  end: number;
  count: number;
}

export interface GenomePackedGeneTrack {
  mode: "density" | "packed";
  chr: string;
  start: number;
  end: number;
  lane_count: number;
  items?: GenomePackedGeneItem[];
  bins?: GenomeDensityBin[];
}

export interface GenomeReanalyzeResponse {
  summary: {
    analysis_type: GenomeAnalysisType;
    total_variants: number;
    window_count: number;
    candidate_count: number;
    p95_threshold: number;
    p99_threshold: number;
    high_impact_total: number;
    moderate_impact_total: number;
    elapsed_ms: number;
  };
  chromosomes: GenomeChromosomeIdeogram[];
  windows: GenomeSlidingWindowPoint[];
  candidate_regions: GenomeCandidateRegion[];
  gene_track?: GenomePackedGeneTrack;
}

export interface GenomeIdeogramResponse {
  assembly: string;
  chromosomes: GenomeChromosomeIdeogram[];
}

export interface GenomeDemoDatasetResponse {
  assembly: string;
  release: string;
  chromosomes: GenomeChromosomeIdeogram[];
  variants: GenomeVariantPoint[];
  genes: GenomeGeneFeature[];
  default_view: GenomeRegionSlice;
}

export function reanalyzeGenomeSnpIndex(
  payload: GenomeReanalyzeRequest,
): Promise<GenomeReanalyzeResponse> {
  return http.post<GenomeReanalyzeResponse>("/genome/snp-index/reanalyze", { json: payload });
}

export function getGenomeIdeogram(): Promise<GenomeIdeogramResponse> {
  return http.get<GenomeIdeogramResponse>("/genome/ideogram");
}

export function getGenomeDemoDataset(): Promise<GenomeDemoDatasetResponse> {
  return http.get<GenomeDemoDatasetResponse>("/genome/demo");
}
