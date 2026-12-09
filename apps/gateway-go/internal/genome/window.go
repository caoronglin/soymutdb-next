package genome

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

const (
	MaxVariants         = 500_000
	MaxGenes            = 100_000
	MaxChromosomes      = 200
	MaxRequestBodyBytes = 32 << 20 // 32 MiB

	MinWindowKB = 10
	MaxWindowKB = 50_000
	MinStepKB   = 1
	MaxStepKB   = 10_000
	MinCount    = 1
	MaxMinCount = 1000

	// Detailed gene models pack up to 8 Mb; wider views summarize gene density bins.
	DetailGeneSpanThreshold int64 = 8_000_000
	DensityBinSize          int64 = 250_000
)

// ValidationError signals invalid client input (mapped to HTTP 400).
type ValidationError struct {
	Message string
}

func (e ValidationError) Error() string { return e.Message }

// ErrValidation lets callers test validation errors via errors.As / errors.Is.
func IsValidationError(err error) bool {
	var ve ValidationError
	return errors.As(err, &ve)
}

var soybeanWm82Lengths = []struct {
	name string
	len  int64
	cs   int64
	ce   int64
}{
	{"chr01", 56_831_624, 18_200_000, 24_800_000},
	{"chr02", 48_577_505, 19_000_000, 25_600_000},
	{"chr03", 45_779_781, 16_400_000, 22_900_000},
	{"chr04", 52_389_146, 19_800_000, 26_100_000},
	{"chr05", 42_234_498, 13_500_000, 19_700_000},
	{"chr06", 51_416_486, 20_100_000, 26_800_000},
	{"chr07", 44_630_646, 17_200_000, 23_400_000},
	{"chr08", 47_837_940, 21_400_000, 27_900_000},
	{"chr09", 50_189_764, 18_900_000, 25_100_000},
	{"chr10", 51_566_898, 17_600_000, 24_000_000},
	{"chr11", 34_766_867, 13_200_000, 18_500_000},
	{"chr12", 40_091_314, 15_400_000, 21_600_000},
	{"chr13", 45_874_162, 14_800_000, 20_900_000},
	{"chr14", 49_042_192, 18_400_000, 24_700_000},
	{"chr15", 51_756_343, 21_000_000, 27_400_000},
	{"chr16", 37_887_014, 14_100_000, 19_800_000},
	{"chr17", 41_641_366, 16_000_000, 21_900_000},
	{"chr18", 58_018_742, 22_300_000, 29_100_000},
	{"chr19", 50_746_916, 18_700_000, 24_900_000},
	{"chr20", 47_904_181, 17_800_000, 23_900_000},
}

// SoybeanWm82Ideogram returns reference chromosome spans and centromere coordinates.
func SoybeanWm82Ideogram() []ChromosomeIdeogram {
	out := make([]ChromosomeIdeogram, len(soybeanWm82Lengths))
	for i, c := range soybeanWm82Lengths {
		out[i] = ChromosomeIdeogram{
			Name:       c.name,
			Length:     c.len,
			CentStart:  c.cs,
			CentEnd:    c.ce,
			OrderIndex: i,
		}
	}
	return out
}

// BuildDemoDataset generates a deterministic Soybean EMS/MutMap dataset with sharp QTL peaks.
func BuildDemoDataset() DemoDatasetResponse {
	chroms := SoybeanWm82Ideogram()
	variants := make([]VariantPoint, 0, 480)
	varID := 1
	for ci, chr := range chroms {
		count := 20
		if chr.Name == "chr06" || chr.Name == "chr10" {
			count = 44
		}
		step := chr.Length / int64(count+1)
		for i := 1; i <= count; i++ {
			pos := int64(i) * step
			// Deterministic pseudo-noise in [0.12, 0.36]
			noise := 0.14 + 0.22*math.Mod(float64(varID*37+ci*13), 17)/17.0
			snpA := noise
			snpB := 0.25 + 0.14*math.Mod(float64(varID*19+ci*7), 11)/11.0
			impact := "MODIFIER"
			geneID := ""

			// Inject sharp recessive MutMap causal peak on chr06: 13.0M - 16.5M
			if chr.Name == "chr06" && pos >= 12_500_000 && pos <= 17_000_000 {
				dist := math.Abs(float64(pos-14_800_000)) / 2_300_000.0
				snpA = math.Min(1.0, math.Max(noise, 0.98-dist*0.42))
				snpB = 0.18 + 0.08*dist
				if math.Abs(float64(pos-14_800_000)) < 500_000 {
					impact = "HIGH"
					geneID = "Glyma.06G174200"
				} else if math.Abs(float64(pos-14_800_000)) < 1_300_000 {
					impact = "MODERATE"
					geneID = "Glyma.06G173800"
				}
			}
			// Inject secondary QTL-seq locus on chr10: 34.0M - 38.0M
			if chr.Name == "chr10" && pos >= 33_500_000 && pos <= 38_500_000 {
				dist := math.Abs(float64(pos-36_000_000)) / 2_500_000.0
				snpA = math.Min(1.0, math.Max(noise, 0.90-dist*0.35))
				snpB = 0.22 + 0.10*dist
				if math.Abs(float64(pos-36_000_000)) < 700_000 {
					impact = "MODERATE"
					geneID = "Glyma.10G210400"
				}
			}
			variants = append(variants, VariantPoint{
				ID:        fmt.Sprintf("SMV%05d", varID),
				Chr:       chr.Name,
				Pos:       pos,
				Ref:       "G",
				Alt:       "A",
				SnpIndex:  round4(snpA),
				SnpIndexB: round4(snpB),
				Depth:     32 + (varID % 28),
				Impact:    impact,
				GeneID:    geneID,
			})
			varID++
		}
	}

	genes := []GeneFeature{
		{
			ID:         "Glyma.06G173800",
			Name:       "GmSPL6a",
			Chr:        "chr06",
			Start:      13_620_000,
			End:        13_780_000,
			Strand:     "+",
			Biotype:    "protein_coding",
			Annotation: "Squamosa promoter-binding-like protein",
			Parts: []ExonSegment{
				{Start: 13_620_000, End: 13_634_000, Kind: "utr"},
				{Start: 13_634_000, End: 13_668_000, Kind: "cds"},
				{Start: 13_695_000, End: 13_735_000, Kind: "cds"},
				{Start: 13_752_000, End: 13_780_000, Kind: "cds"},
			},
		},
		{
			ID:         "Glyma.06G174200",
			Name:       "GmFT2a-like",
			Chr:        "chr06",
			Start:      14_650_000,
			End:        14_920_000,
			Strand:     "-",
			Biotype:    "protein_coding",
			Annotation: "PEBP family EMS causal candidate",
			Parts: []ExonSegment{
				{Start: 14_650_000, End: 14_695_000, Kind: "cds"},
				{Start: 14_730_000, End: 14_790_000, Kind: "cds"},
				{Start: 14_840_000, End: 14_905_000, Kind: "cds"},
				{Start: 14_905_000, End: 14_920_000, Kind: "utr"},
			},
		},
		{
			ID:         "Glyma.06G175100",
			Name:       "GmWRKY41",
			Chr:        "chr06",
			Start:      15_340_000,
			End:        15_490_000,
			Strand:     "+",
			Biotype:    "protein_coding",
			Annotation: "WRKY transcription factor",
			Parts: []ExonSegment{
				{Start: 15_340_000, End: 15_395_000, Kind: "cds"},
				{Start: 15_425_000, End: 15_490_000, Kind: "cds"},
			},
		},
		{
			ID:         "Glyma.10G210400",
			Name:       "GmCYP78A",
			Chr:        "chr10",
			Start:      35_850_000,
			End:        36_120_000,
			Strand:     "+",
			Biotype:    "protein_coding",
			Annotation: "Cytochrome P450 monooxygenase",
			Parts: []ExonSegment{
				{Start: 35_850_000, End: 35_940_000, Kind: "cds"},
				{Start: 35_990_000, End: 36_120_000, Kind: "cds"},
			},
		},
	}

	return DemoDatasetResponse{
		Assembly:    "Wm82.a4.v1",
		Release:     "v6.0",
		Chromosomes: chroms,
		Variants:    variants,
		Genes:       genes,
		DefaultView: GenomicRegion{Chr: "chr06", Start: 12_000_000, End: 18_000_000},
	}
}

func ValidateRequest(req *ReanalyzeRequest) error {
	if req == nil {
		return ValidationError{Message: "request body is required"}
	}
	if req.AnalysisType == "" {
		req.AnalysisType = AnalysisMutMap
	}
	switch req.AnalysisType {
	case AnalysisMutMap, AnalysisMutMapPlus, AnalysisQTLSeq:
	default:
		return ValidationError{Message: fmt.Sprintf("unsupported analysis_type %q", req.AnalysisType)}
	}
	if req.WindowKB == 0 {
		req.WindowKB = 2000
	}
	if req.StepKB == 0 {
		req.StepKB = 500
	}
	if req.MinVariants == 0 {
		req.MinVariants = 1
	}
	if req.WindowKB < MinWindowKB || req.WindowKB > MaxWindowKB {
		return ValidationError{Message: fmt.Sprintf("window_kb must be between %d and %d", MinWindowKB, MaxWindowKB)}
	}
	if req.StepKB < MinStepKB || req.StepKB > MaxStepKB {
		return ValidationError{Message: fmt.Sprintf("step_kb must be between %d and %d", MinStepKB, MaxStepKB)}
	}
	if req.StepKB > req.WindowKB {
		return ValidationError{Message: "step_kb cannot exceed window_kb"}
	}
	if req.MinVariants < MinCount || req.MinVariants > MaxMinCount {
		return ValidationError{Message: fmt.Sprintf("min_variants must be between %d and %d", MinCount, MaxMinCount)}
	}
	if len(req.Variants) > MaxVariants {
		return ValidationError{Message: fmt.Sprintf("variant count %d exceeds limit %d", len(req.Variants), MaxVariants)}
	}
	if len(req.Genes) > MaxGenes {
		return ValidationError{Message: fmt.Sprintf("gene count %d exceeds limit %d", len(req.Genes), MaxGenes)}
	}
	if len(req.Chromosomes) > MaxChromosomes {
		return ValidationError{Message: fmt.Sprintf("chromosome count %d exceeds limit %d", len(req.Chromosomes), MaxChromosomes)}
	}
	for i, c := range req.Chromosomes {
		if strings.TrimSpace(c.Name) == "" || c.Length <= 0 {
			return ValidationError{Message: fmt.Sprintf("chromosomes[%d] must have non-empty name and positive length", i)}
		}
	}
	for i, v := range req.Variants {
		if strings.TrimSpace(v.Chr) == "" || v.Pos < 0 {
			return ValidationError{Message: fmt.Sprintf("variants[%d] must have valid chr and non-negative pos", i)}
		}
		if math.IsNaN(v.SnpIndex) || math.IsInf(v.SnpIndex, 0) || v.SnpIndex < 0 || v.SnpIndex > 1 {
			return ValidationError{Message: fmt.Sprintf("variants[%d].snp_index must be in [0, 1]", i)}
		}
		if math.IsNaN(v.SnpIndexB) || math.IsInf(v.SnpIndexB, 0) || v.SnpIndexB < 0 || v.SnpIndexB > 1 {
			return ValidationError{Message: fmt.Sprintf("variants[%d].snp_index_b must be in [0, 1]", i)}
		}
	}
	for i, g := range req.Genes {
		if strings.TrimSpace(g.Chr) == "" || g.Start < 0 || g.End < g.Start {
			return ValidationError{Message: fmt.Sprintf("genes[%d] must have valid coordinates", i)}
		}
	}
	if req.Region != nil {
		if strings.TrimSpace(req.Region.Chr) == "" || req.Region.Start < 0 || req.Region.End <= req.Region.Start {
			return ValidationError{Message: "region must have non-empty chr and start < end"}
		}
	}
	return nil
}

// Reanalyze runs O(N + W) per-chromosome sliding-window analysis, quantile peak calling,
// candidate region clustering, and zoom-adaptive gene track packing.
func Reanalyze(req ReanalyzeRequest) (ReanalyzeResponse, error) {
	started := time.Now()
	if err := ValidateRequest(&req); err != nil {
		return ReanalyzeResponse{}, err
	}

	chroms := normalizeChromosomes(req.Chromosomes, req.Variants)
	byChr := make(map[string][]VariantPoint, len(chroms))
	highTotal := 0
	modTotal := 0
	for _, v := range req.Variants {
		byChr[v.Chr] = append(byChr[v.Chr], v)
		switch strings.ToUpper(v.Impact) {
		case "HIGH":
			highTotal++
		case "MODERATE":
			modTotal++
		}
	}

	winSize := int64(req.WindowKB) * 1000
	stepSize := int64(req.StepKB) * 1000

	windows := make([]SlidingWindowPoint, 0, 1024)
	allMetrics := make([]float64, 0, 1024)

	for _, chr := range chroms {
		pts := byChr[chr.Name]
		if len(pts) == 0 {
			continue
		}
		sort.Slice(pts, func(i, j int) bool { return pts[i].Pos < pts[j].Pos })

		left := 0
		right := 0
		var sumA, sumB float64
		var count, highCount, modCount int

		for start := int64(0); start < chr.Length; start += stepSize {
			end := start + winSize
			if end > chr.Length {
				end = chr.Length
			}
			for right < len(pts) && pts[right].Pos <= end {
				p := pts[right]
				sumA += p.SnpIndex
				sumB += p.SnpIndexB
				count++
				switch strings.ToUpper(p.Impact) {
				case "HIGH":
					highCount++
				case "MODERATE":
					modCount++
				}
				right++
			}
			for left < right && pts[left].Pos < start {
				p := pts[left]
				sumA -= p.SnpIndex
				sumB -= p.SnpIndexB
				count--
				switch strings.ToUpper(p.Impact) {
				case "HIGH":
					highCount--
				case "MODERATE":
					modCount--
				}
				left++
			}
			if count >= req.MinVariants {
				meanA := sumA / float64(count)
				meanB := sumB / float64(count)
				metric := computeMetric(req.AnalysisType, meanA, meanB)
				windows = append(windows, SlidingWindowPoint{
					Chr:          chr.Name,
					Start:        start,
					End:          end,
					Mid:          start + (end-start)/2,
					Metric:       round4(metric),
					MeanBulkA:    round4(meanA),
					MeanBulkB:    round4(meanB),
					VariantCount: count,
					HighImpact:   highCount,
					ModImpact:    modCount,
				})
				allMetrics = append(allMetrics, metric)
			}
			if end == chr.Length {
				break
			}
		}
	}

	p95 := quantile(allMetrics, 0.95)
	p99 := quantile(allMetrics, 0.99)
	for i := range windows {
		windows[i].AboveP95 = windows[i].Metric >= p95
		windows[i].AboveP99 = windows[i].Metric >= p99
	}

	candidates := clusterCandidates(windows, req.Genes, p95)
	var geneTrack *PackedGeneTrack
	if req.Region != nil {
		gt := BuildGeneTrack(*req.Region, req.Genes, req.DisplayMode)
		geneTrack = &gt
	}

	elapsedMs := float64(time.Since(started).Microseconds()) / 1000.0
	return ReanalyzeResponse{
		Summary: ReanalyzeSummary{
			AnalysisType:    req.AnalysisType,
			TotalVariants:   len(req.Variants),
			WindowCount:     len(windows),
			CandidateCount:  len(candidates),
			P95Threshold:    round4(p95),
			P99Threshold:    round4(p99),
			HighImpactTotal: highTotal,
			ModImpactTotal:  modTotal,
			ElapsedMs:       round2(elapsedMs),
		},
		Chromosomes:      chroms,
		Windows:          windows,
		CandidateRegions: candidates,
		GeneTrack:        geneTrack,
	}, nil
}

// BuildGeneTrack produces 250kb density bins for >8 Mb spans or packed exon/CDS lanes for <=8 Mb.
func BuildGeneTrack(region GenomicRegion, genes []GeneFeature, mode TrackDisplayMode) PackedGeneTrack {
	span := region.End - region.Start
	if span > DetailGeneSpanThreshold {
		binCount := int((span + DensityBinSize - 1) / DensityBinSize)
		if binCount < 1 {
			binCount = 1
		}
		bins := make([]DensityBin, binCount)
		for i := 0; i < binCount; i++ {
			bStart := region.Start + int64(i)*DensityBinSize
			bEnd := bStart + DensityBinSize
			if bEnd > region.End {
				bEnd = region.End
			}
			bins[i] = DensityBin{Start: bStart, End: bEnd}
		}
		for _, g := range genes {
			if g.Chr != region.Chr || g.End < region.Start || g.Start > region.End {
				continue
			}
			mid := (g.Start + g.End) / 2
			idx := int((mid - region.Start) / DensityBinSize)
			if idx < 0 {
				idx = 0
			}
			if idx >= len(bins) {
				idx = len(bins) - 1
			}
			bins[idx].Count++
		}
		return PackedGeneTrack{
			Mode:      "density",
			Chr:       region.Chr,
			Start:     region.Start,
			End:       region.End,
			LaneCount: 1,
			Bins:      bins,
		}
	}

	filtered := make([]GeneFeature, 0, len(genes))
	for _, g := range genes {
		if g.Chr == region.Chr && g.End >= region.Start && g.Start <= region.End {
			filtered = append(filtered, g)
		}
	}
	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Start == filtered[j].Start {
			return filtered[i].End < filtered[j].End
		}
		return filtered[i].Start < filtered[j].Start
	})

	if mode == DisplayCollapsed {
		items := make([]PackedGeneItem, len(filtered))
		for i, g := range filtered {
			items[i] = PackedGeneItem{GeneFeature: g, Lane: 0}
		}
		return PackedGeneTrack{
			Mode:      "packed",
			Chr:       region.Chr,
			Start:     region.Start,
			End:       region.End,
			LaneCount: 1,
			Items:     items,
		}
	}

	padding := int64(math.Max(1000, float64(span)*0.008))
	laneEnds := make([]int64, 0, 8)
	items := make([]PackedGeneItem, len(filtered))
	for i, g := range filtered {
		placedLane := -1
		for laneIdx, laneEnd := range laneEnds {
			if g.Start > laneEnd+padding {
				laneEnds[laneIdx] = g.End
				placedLane = laneIdx
				break
			}
		}
		if placedLane < 0 {
			placedLane = len(laneEnds)
			laneEnds = append(laneEnds, g.End)
		}
		items[i] = PackedGeneItem{GeneFeature: g, Lane: placedLane}
	}
	laneCount := len(laneEnds)
	if laneCount < 1 {
		laneCount = 1
	}
	return PackedGeneTrack{
		Mode:      "packed",
		Chr:       region.Chr,
		Start:     region.Start,
		End:       region.End,
		LaneCount: laneCount,
		Items:     items,
	}
}

func computeMetric(kind AnalysisType, meanA, meanB float64) float64 {
	switch kind {
	case AnalysisMutMapPlus:
		return math.Abs(meanA - meanB)
	case AnalysisQTLSeq:
		return meanA - meanB
	default:
		return meanA
	}
}

func quantile(values []float64, q float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sorted := make([]float64, len(values))
	copy(sorted, values)
	sort.Float64s(sorted)
	pos := q * float64(len(sorted)-1)
	lo := int(math.Floor(pos))
	hi := int(math.Ceil(pos))
	if lo == hi {
		return sorted[lo]
	}
	frac := pos - float64(lo)
	return sorted[lo] + frac*(sorted[hi]-sorted[lo])
}

func clusterCandidates(windows []SlidingWindowPoint, genes []GeneFeature, p95 float64) []CandidateRegion {
	var out []CandidateRegion
	var active *CandidateRegion
	var sumMetric float64

	flush := func() {
		if active == nil {
			return
		}
		active.MeanMetric = round4(sumMetric / float64(active.WindowCount))
		active.TopGenes = findGenesInRegion(active.Chr, active.Start, active.End, genes, 6)
		out = append(out, *active)
		active = nil
		sumMetric = 0
	}

	for _, w := range windows {
		if w.Metric < p95 || w.Metric <= 0 {
			flush()
			continue
		}
		if active != nil && active.Chr == w.Chr && w.Start <= active.End {
			if w.End > active.End {
				active.End = w.End
			}
			if w.Metric > active.PeakMetric {
				active.PeakMetric = w.Metric
			}
			active.WindowCount++
			active.HighImpact += w.HighImpact
			active.ModImpact += w.ModImpact
			sumMetric += w.Metric
			continue
		}
		flush()
		active = &CandidateRegion{
			Chr:         w.Chr,
			Start:       w.Start,
			End:         w.End,
			PeakMetric:  w.Metric,
			WindowCount: 1,
			HighImpact:  w.HighImpact,
			ModImpact:   w.ModImpact,
		}
		sumMetric = w.Metric
	}
	flush()

	sort.Slice(out, func(i, j int) bool { return out[i].PeakMetric > out[j].PeakMetric })
	return out
}

func findGenesInRegion(chr string, start, end int64, genes []GeneFeature, limit int) []string {
	var hits []string
	for _, g := range genes {
		if g.Chr == chr && g.End >= start && g.Start <= end {
			hits = append(hits, g.ID)
			if len(hits) >= limit {
				break
			}
		}
	}
	return hits
}

func normalizeChromosomes(provided []ChromosomeIdeogram, variants []VariantPoint) []ChromosomeIdeogram {
	if len(provided) > 0 {
		out := make([]ChromosomeIdeogram, len(provided))
		copy(out, provided)
		sort.Slice(out, func(i, j int) bool { return out[i].OrderIndex < out[j].OrderIndex })
		return out
	}
	base := SoybeanWm82Ideogram()
	known := make(map[string]int, len(base))
	for i, c := range base {
		known[c.Name] = i
	}
	maxPos := make(map[string]int64)
	for _, v := range variants {
		if v.Pos > maxPos[v.Chr] {
			maxPos[v.Chr] = v.Pos
		}
	}
	// If variants only name standard chr01-chr20 (or none), return canonical Wm82 list.
	extras := make([]string, 0)
	for chr := range maxPos {
		if _, ok := known[chr]; !ok {
			extras = append(extras, chr)
		}
	}
	if len(extras) == 0 {
		return base
	}
	sort.Strings(extras)
	if len(maxPos) == len(extras) {
		out := make([]ChromosomeIdeogram, 0, len(extras))
		for i, chr := range extras {
			l := maxPos[chr] + 1_000_000
			out = append(out, ChromosomeIdeogram{
				Name:       chr,
				Length:     l,
				CentStart:  l * 4 / 10,
				CentEnd:    l * 5 / 10,
				OrderIndex: i,
			})
		}
		return out
	}
	for _, chr := range extras {
		l := maxPos[chr] + 1_000_000
		base = append(base, ChromosomeIdeogram{
			Name:       chr,
			Length:     l,
			CentStart:  l * 4 / 10,
			CentEnd:    l * 5 / 10,
			OrderIndex: len(base),
		})
	}
	return base
}

func round4(v float64) float64 { return math.Round(v*10000) / 10000 }
func round2(v float64) float64 { return math.Round(v*100) / 100 }
