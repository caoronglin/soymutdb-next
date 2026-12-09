package genome

import (
	"fmt"
	"testing"
)

func syntheticRequest(n int) ReanalyzeRequest {
	chroms := SoybeanWm82Ideogram()
	variants := make([]VariantPoint, n)
	for i := 0; i < n; i++ {
		chr := chroms[i%len(chroms)]
		pos := int64((i*7919)%(int(chr.Length)-1000)) + 500
		variants[i] = VariantPoint{
			Chr:       chr.Name,
			Pos:       pos,
			SnpIndex:  float64(i%100) / 100.0,
			SnpIndexB: 0.25,
			Impact:    "MODERATE",
		}
	}
	return ReanalyzeRequest{
		AnalysisType: AnalysisMutMap,
		WindowKB:     2000,
		StepKB:       500,
		MinVariants:  2,
		Chromosomes:  chroms,
		Variants:     variants,
		Genes:        BuildDemoDataset().Genes,
		Region:       &GenomicRegion{Chr: "chr06", Start: 12_000_000, End: 18_000_000},
	}
}

func BenchmarkReanalyze50k(b *testing.B) {
	req := syntheticRequest(50_000)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		resp, err := Reanalyze(req)
		if err != nil {
			b.Fatal(err)
		}
		if resp.Summary.TotalVariants != 50_000 {
			b.Fatal(fmt.Sprintf("unexpected variant count %d", resp.Summary.TotalVariants))
		}
	}
}

func BenchmarkReanalyze200k(b *testing.B) {
	req := syntheticRequest(200_000)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		resp, err := Reanalyze(req)
		if err != nil {
			b.Fatal(err)
		}
		if resp.Summary.TotalVariants != 200_000 {
			b.Fatal(fmt.Sprintf("unexpected variant count %d", resp.Summary.TotalVariants))
		}
	}
}
