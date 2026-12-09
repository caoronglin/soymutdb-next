package genome

import (
	"math"
	"testing"
)

func TestBuildDemoDatasetAndReanalyze(t *testing.T) {
	demo := BuildDemoDataset()
	if len(demo.Chromosomes) != 20 {
		t.Fatalf("expected 20 Wm82 chromosomes, got %d", len(demo.Chromosomes))
	}
	if len(demo.Variants) < 400 {
		t.Fatalf("expected >=400 demo variants, got %d", len(demo.Variants))
	}

	resp, err := Reanalyze(ReanalyzeRequest{
		AnalysisType: AnalysisMutMap,
		WindowKB:     2000,
		StepKB:       500,
		MinVariants:  1,
		Chromosomes:  demo.Chromosomes,
		Variants:     demo.Variants,
		Genes:        demo.Genes,
		Region:       &demo.DefaultView,
	})
	if err != nil {
		t.Fatalf("Reanalyze failed: %v", err)
	}
	if resp.Summary.TotalVariants != len(demo.Variants) {
		t.Fatalf("total variants mismatch: %d", resp.Summary.TotalVariants)
	}
	if len(resp.CandidateRegions) == 0 {
		t.Fatalf("expected non-empty candidate regions")
	}
	if resp.CandidateRegions[0].Chr != "chr06" {
		t.Fatalf("expected top peak on chr06, got %s", resp.CandidateRegions[0].Chr)
	}
	if resp.GeneTrack == nil || resp.GeneTrack.Mode != "packed" || len(resp.GeneTrack.Items) < 2 {
		t.Fatalf("expected packed gene track for 6 Mb chr06 region, got %+v", resp.GeneTrack)
	}
}

func TestZoomAdaptiveGeneTrackModes(t *testing.T) {
	genes := []GeneFeature{
		{ID: "G1", Chr: "chr01", Start: 100_000, End: 250_000, Strand: "+"},
		{ID: "G2", Chr: "chr01", Start: 150_000, End: 300_000, Strand: "-"},
		{ID: "G3", Chr: "chr01", Start: 400_000, End: 500_000, Strand: "+"},
	}

	// Wide span (>8 Mb) switches to density histogram bins.
	wide := BuildGeneTrack(GenomicRegion{Chr: "chr01", Start: 0, End: 20_000_000}, genes, DisplayExpanded)
	if wide.Mode != "density" || len(wide.Bins) == 0 {
		t.Fatalf("expected density mode for 20 Mb span, got %+v", wide)
	}

	// Detailed span (<=8 Mb) packs overlapping genes into distinct lanes.
	detail := BuildGeneTrack(GenomicRegion{Chr: "chr01", Start: 0, End: 2_000_000}, genes, DisplayExpanded)
	if detail.Mode != "packed" || detail.LaneCount < 2 || len(detail.Items) != 3 {
		t.Fatalf("expected >=2 lanes for overlapping genes, got %+v", detail)
	}

	// Collapsed mode flattens all features to lane 0.
	collapsed := BuildGeneTrack(GenomicRegion{Chr: "chr01", Start: 0, End: 2_000_000}, genes, DisplayCollapsed)
	if collapsed.LaneCount != 1 {
		t.Fatalf("expected 1 lane in collapsed mode, got %d", collapsed.LaneCount)
	}
}

func TestAnalysisModesAndValidationBounds(t *testing.T) {
	req := ReanalyzeRequest{
		AnalysisType: AnalysisQTLSeq,
		WindowKB:     1000,
		StepKB:       500,
		MinVariants:  1,
		Chromosomes:  []ChromosomeIdeogram{{Name: "chr01", Length: 2_000_000}},
		Variants: []VariantPoint{
			{Chr: "chr01", Pos: 250_000, SnpIndex: 0.9, SnpIndexB: 0.2, Impact: "HIGH"},
			{Chr: "chr01", Pos: 500_000, SnpIndex: 0.8, SnpIndexB: 0.3, Impact: "MODERATE"},
		},
	}
	resp, err := Reanalyze(req)
	if err != nil {
		t.Fatalf("QTL-seq failed: %v", err)
	}
	if resp.Summary.HighImpactTotal != 1 || resp.Summary.ModImpactTotal != 1 {
		t.Fatalf("unexpected impact totals: %+v", resp.Summary)
	}
	if resp.Windows[0].Metric <= 0 {
		t.Fatalf("expected positive delta SNP-index, got %v", resp.Windows[0].Metric)
	}

	// Empty variant list must still succeed cleanly.
	emptyResp, err := Reanalyze(ReanalyzeRequest{WindowKB: 500, StepKB: 100})
	if err != nil || len(emptyResp.Windows) != 0 {
		t.Fatalf("expected empty success, got err=%v", err)
	}

	// DoS / validation guards.
	badCases := []ReanalyzeRequest{
		{WindowKB: 5, StepKB: 1},
		{WindowKB: 1000, StepKB: 2000},
		{AnalysisType: "invalid"},
		{WindowKB: 1000, StepKB: 500, Variants: []VariantPoint{{Chr: "chr01", Pos: -1, SnpIndex: 0.5}}},
		{WindowKB: 1000, StepKB: 500, Variants: []VariantPoint{{Chr: "chr01", Pos: 10, SnpIndex: math.NaN()}}},
		{WindowKB: 1000, StepKB: 500, Variants: make([]VariantPoint, MaxVariants+1)},
	}
	for i, bad := range badCases {
		if _, err := Reanalyze(bad); !IsValidationError(err) {
			t.Fatalf("case %d: expected ValidationError, got %v", i, err)
		}
	}
}
