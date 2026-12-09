# SoyMutDB Native Fused Genome & SNP-index Workbench

## Overview

SoyMutDB replaces external `@jbrowse/react-linear-genome-view` and `mobx` iframe embedding with a native, dual-engine **Fused Genome & SNP-index Workbench** combining:

1. **Bulked-Segregant Quantitative Mapping (`YuSugihara/SNPindexViewer`)**:
   - $O(N + W)$ two-pointer sliding-window sweep per chromosome (`MutMap`, `MutMap+`, and `QTL-seq`).
   - Empirical `p95` and `p99` quantile cutoffs and contiguous candidate interval clustering.
   - Okabe-Ito colorblind-safe Manhattan scatter + `HIGH` (`×`) and `MODERATE` (`+`) variant impact markers.
   - Local `TSV` / `CSV` / `VCF` / `GFF3` drag-and-drop parsing and publication-grade `SVG` / `TSV` export with strict XML/XSS escaping.
2. **Adaptive Multi-Track Layout (`GMOD/jbrowse-components`)**:
   - Zoom-adaptive rendering threshold at **8 Mb**: spans wider than 8 Mb render 250 kb gene-density histograms; spans at or below 8 Mb run greedy interval lane packing with exon, CDS, UTR, and strand directional structure.
   - Track visibility toggles, track reordering, and synchronized crosshair tooltips across SNP-index, gene model, and variant lollipop canvases.
3. **Cytogenetic Ideogram & Display Density (`igvteam/igv`)**:
   - Interactive Soybean `Wm82.a4.v1` (`chr01`–`chr20`) ideogram with centromere bands and draggable viewport brushing.
   - Track display modes: `expanded`, `squished`, and `collapsed`.

## Architecture & Module Map

- **Go Gateway Engine (`apps/gateway-go/internal/genome/`)**:
  - `types.go`: Request/response schemas for `ReanalyzeRequest`, `ReanalyzeResponse`, chromosome ideograms, and zoom-adaptive gene tracks.
  - `window.go`: Two-pointer $O(N + W)$ sliding-window analyzer, `BuildGeneTrack`, `SoybeanWm82Ideogram`, `BuildDemoDataset`, and strict DoS bounds (`MaxVariants = 500_000`, `MaxGenes = 100_000`, `MaxRequestBodyBytes = 32 MiB`, `window_kb ∈ [10, 50_000]`, `step_kb ∈ [1, 10_000]`).
  - `apps/gateway-go/internal/httpapi/server.go`: Serves rate-limited endpoints `POST /api/v1/genome/snp-index/reanalyze`, `GET /api/v1/genome/ideogram`, and `GET /api/v1/genome/demo` with `http.MaxBytesReader`.
- **Shared Frontend Package (`packages/genome-view/src/workbench/`)**:
  - Zero heavy external dependencies (Canvas2D + React 19 + pure TypeScript), preserving Ant Design 6 and chart closure bundle budgets.
  - Exports `GenomeWorkbench`, `IdeogramRibbon`, `SnpCanvas`, `GeneTrackCanvas`, `reanalyzeSnpIndexClient`, `generateWorkbenchSvg`, `generateCandidateRegionsTsv`, `parseLocusQuery`, and TSV/VCF/GFF3 parsers.
- **Typed API Client (`packages/api-client/src/genome-workbench.ts`)**:
  - Exports `reanalyzeGenomeSnpIndex`, `getGenomeIdeogram`, and `getGenomeDemoDataset`.
- **Strict MVU Portal Feature (`apps/web/src/features/browser/`)**:
  - Calls the Go gateway `/api/v1/genome/snp-index/reanalyze` endpoint and falls back seamlessly to `reanalyzeSnpIndexClient` when running as a static deployment (e.g., GitHub Pages).
- **Standalone Shell (`apps/jbrowse/src/App.tsx`)**:
  - Renders `<GenomeWorkbench />` natively inside the existing Umi shell and postMessage bridge without `@jbrowse/react-linear-genome-view`, `mobx`, or `mobx-react`.

## Measured Verification & Benchmarks

Verified on `linux/amd64` (`AMD Ryzen 7 8845HS`, `GOMAXPROCS=2`):

| Workload | Engine | Measured Latency | Notes |
| --- | --- | --- | --- |
| 50,000 variants (`BenchmarkReanalyze50k`) | Go `genome.Reanalyze` | ~11.2 ms/op | Zero heap blowup, `-race` clean |
| 200,000 variants (`BenchmarkReanalyze200k`) | Go `genome.Reanalyze` | ~46.8 ms/op | Bounded inside 32 MiB body & 500k cap |
| 200,000 variants (`workbench.test.ts`) | TypeScript `reanalyzeSnpIndexClient` | < 100 ms | Client offline fallback for static Pages |
