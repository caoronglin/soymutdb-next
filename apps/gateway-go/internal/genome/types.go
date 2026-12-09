package genome

// AnalysisType selects the bulked-segregant statistic computed in sliding windows.
type AnalysisType string

const (
	AnalysisMutMap     AnalysisType = "mutmap"
	AnalysisMutMapPlus AnalysisType = "mutmap_plus"
	AnalysisQTLSeq     AnalysisType = "qtl_seq"
)

// TrackDisplayMode mirrors IGV track layout density modes.
type TrackDisplayMode string

const (
	DisplayExpanded  TrackDisplayMode = "expanded"
	DisplaySquished  TrackDisplayMode = "squished"
	DisplayCollapsed TrackDisplayMode = "collapsed"
)

// VariantPoint is one bi-allelic variant with bulked allele-frequency indices.
type VariantPoint struct {
	ID        string  `json:"id,omitempty"`
	Chr       string  `json:"chr"`
	Pos       int64   `json:"pos"`
	Ref       string  `json:"ref,omitempty"`
	Alt       string  `json:"alt,omitempty"`
	SnpIndex  float64 `json:"snp_index"`
	SnpIndexB float64 `json:"snp_index_b,omitempty"`
	Depth     int     `json:"depth,omitempty"`
	Impact    string  `json:"impact,omitempty"` // HIGH, MODERATE, LOW, MODIFIER
	GeneID    string  `json:"gene_id,omitempty"`
}

// ExonSegment represents a sub-feature interval (exon, CDS, UTR) inside a gene model.
type ExonSegment struct {
	Start int64  `json:"start"`
	End   int64  `json:"end"`
	Kind  string `json:"kind"` // exon, cds, utr
}

// GeneFeature describes an annotated gene model for the fused gene track.
type GeneFeature struct {
	ID         string        `json:"id"`
	Name       string        `json:"name,omitempty"`
	Chr        string        `json:"chr"`
	Start      int64         `json:"start"`
	End        int64         `json:"end"`
	Strand     string        `json:"strand"` // +, -
	Biotype    string        `json:"biotype,omitempty"`
	Annotation string        `json:"annotation,omitempty"`
	Parts      []ExonSegment `json:"parts,omitempty"`
}

// ChromosomeIdeogram describes a reference chromosome's span and centromere band.
type ChromosomeIdeogram struct {
	Name       string `json:"name"`
	Length     int64  `json:"length"`
	CentStart  int64  `json:"cent_start"`
	CentEnd    int64  `json:"cent_end"`
	OrderIndex int    `json:"order_index"`
}

// GenomicRegion specifies a viewing or zoom slice on a single chromosome.
type GenomicRegion struct {
	Chr   string `json:"chr"`
	Start int64  `json:"start"`
	End   int64  `json:"end"`
}

// ReanalyzeRequest configures the Go O(N+W) sliding-window & track engine.
type ReanalyzeRequest struct {
	AnalysisType AnalysisType         `json:"analysis_type"`
	WindowKB     int                  `json:"window_kb"`
	StepKB       int                  `json:"step_kb"`
	MinVariants  int                  `json:"min_variants"`
	DisplayMode  TrackDisplayMode     `json:"display_mode,omitempty"`
	Region       *GenomicRegion       `json:"region,omitempty"`
	Chromosomes  []ChromosomeIdeogram `json:"chromosomes,omitempty"`
	Variants     []VariantPoint       `json:"variants"`
	Genes        []GeneFeature        `json:"genes,omitempty"`
}

// SlidingWindowPoint is one window estimate emitted by the O(N+W) sweep.
type SlidingWindowPoint struct {
	Chr           string  `json:"chr"`
	Start         int64   `json:"start"`
	End           int64   `json:"end"`
	Mid           int64   `json:"mid"`
	Metric        float64 `json:"metric"`
	MeanBulkA     float64 `json:"mean_bulk_a"`
	MeanBulkB     float64 `json:"mean_bulk_b"`
	VariantCount  int     `json:"variant_count"`
	HighImpact    int     `json:"high_impact"`
	ModImpact     int     `json:"moderate_impact"`
	AboveP95      bool    `json:"above_p95"`
	AboveP99      bool    `json:"above_p99"`
}

// CandidateRegion is a merged peak interval where windows exceed the p95 cutoff.
type CandidateRegion struct {
	Chr         string   `json:"chr"`
	Start       int64    `json:"start"`
	End         int64    `json:"end"`
	PeakMetric  float64  `json:"peak_metric"`
	MeanMetric  float64  `json:"mean_metric"`
	WindowCount int      `json:"window_count"`
	HighImpact  int      `json:"high_impact"`
	ModImpact   int      `json:"moderate_impact"`
	TopGenes    []string `json:"top_genes,omitempty"`
}

// PackedGeneItem adds horizontal lane placement for JBrowse/IGV gene tracks.
type PackedGeneItem struct {
	GeneFeature
	Lane int `json:"lane"`
}

// DensityBin summarises gene density per interval when region span exceeds 8 Mb.
type DensityBin struct {
	Start int64 `json:"start"`
	End   int64 `json:"end"`
	Count int   `json:"count"`
}

// PackedGeneTrack holds zoom-adaptive gene rendering payloads.
type PackedGeneTrack struct {
	Mode      string           `json:"mode"` // "density" (>8 Mb) or "packed" (<=8 Mb)
	Chr       string           `json:"chr"`
	Start     int64            `json:"start"`
	End       int64            `json:"end"`
	LaneCount int              `json:"lane_count"`
	Items     []PackedGeneItem `json:"items,omitempty"`
	Bins      []DensityBin     `json:"bins,omitempty"`
}

// ReanalyzeSummary holds statistical thresholds and run telemetry.
type ReanalyzeSummary struct {
	AnalysisType    AnalysisType `json:"analysis_type"`
	TotalVariants   int          `json:"total_variants"`
	WindowCount     int          `json:"window_count"`
	CandidateCount  int          `json:"candidate_count"`
	P95Threshold    float64      `json:"p95_threshold"`
	P99Threshold    float64      `json:"p99_threshold"`
	HighImpactTotal int          `json:"high_impact_total"`
	ModImpactTotal  int          `json:"moderate_impact_total"`
	ElapsedMs       float64      `json:"elapsed_ms"`
}

// ReanalyzeResponse returns sliding windows, candidate peaks, and zoom-adaptive gene track.
type ReanalyzeResponse struct {
	Summary          ReanalyzeSummary     `json:"summary"`
	Chromosomes      []ChromosomeIdeogram `json:"chromosomes"`
	Windows          []SlidingWindowPoint `json:"windows"`
	CandidateRegions []CandidateRegion    `json:"candidate_regions"`
	GeneTrack        *PackedGeneTrack     `json:"gene_track,omitempty"`
}

// DemoDatasetResponse serves a realistic Soybean Wm82 MutMap benchmark dataset.
type DemoDatasetResponse struct {
	Assembly    string               `json:"assembly"`
	Release     string               `json:"release"`
	Chromosomes []ChromosomeIdeogram `json:"chromosomes"`
	Variants    []VariantPoint       `json:"variants"`
	Genes       []GeneFeature        `json:"genes"`
	DefaultView GenomicRegion        `json:"default_view"`
}
