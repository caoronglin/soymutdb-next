/**
 * Pure TypeScript fused genome & SNP-index computational engine.
 *
 * Combines:
 *  - YuSugihara/SNPindexViewer: O(N + W) MutMap / MutMap+ / QTL-seq sliding window sweep,
 *    p95/p99 empirical cutoffs, candidate peak merging, Okabe-Ito colorblind-safe palette,
 *    and TSV / VCF / GFF3 local file parsers.
 *  - GMOD/jbrowse-components: zoom-adaptive >8 Mb density histogram vs <=8 Mb greedy lane
 *    packing with exon / CDS / UTR sub-features.
 *  - igvteam/igv: Soybean Wm82 chromosome ideograms, locus string parser/formatter, and
 *    Expanded / Squished / Collapsed track display modes.
 */

export type AnalysisType = "mutmap" | "mutmap_plus" | "qtl_seq";
export type TrackDisplayMode = "expanded" | "squished" | "collapsed";

export interface VariantPoint {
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

export interface ExonSegment {
  start: number;
  end: number;
  kind: "exon" | "cds" | "utr" | string;
}

export interface GeneFeature {
  id: string;
  name?: string;
  chr: string;
  start: number;
  end: number;
  strand: "+" | "-" | string;
  biotype?: string;
  annotation?: string;
  parts?: ExonSegment[];
}

export interface ChromosomeIdeogram {
  name: string;
  length: number;
  cent_start: number;
  cent_end: number;
  order_index: number;
}

export interface GenomicRegion {
  chr: string;
  start: number;
  end: number;
}

export interface SlidingWindowPoint {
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

export interface CandidateRegion {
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

export interface PackedGeneItem extends GeneFeature {
  lane: number;
}

export interface DensityBin {
  start: number;
  end: number;
  count: number;
}

export interface PackedGeneTrack {
  mode: "density" | "packed";
  chr: string;
  start: number;
  end: number;
  lane_count: number;
  items?: PackedGeneItem[];
  bins?: DensityBin[];
}

export interface ReanalyzeSummary {
  analysis_type: AnalysisType;
  total_variants: number;
  window_count: number;
  candidate_count: number;
  p95_threshold: number;
  p99_threshold: number;
  high_impact_total: number;
  moderate_impact_total: number;
  elapsed_ms: number;
}

export interface ReanalyzeOutput {
  summary: ReanalyzeSummary;
  chromosomes: ChromosomeIdeogram[];
  windows: SlidingWindowPoint[];
  candidate_regions: CandidateRegion[];
  gene_track?: PackedGeneTrack;
}

export interface DemoDataset {
  assembly: string;
  release: string;
  chromosomes: ChromosomeIdeogram[];
  variants: VariantPoint[];
  genes: GeneFeature[];
  default_view: GenomicRegion;
}

export interface ReanalyzeParams {
  analysis_type: AnalysisType;
  window_kb: number;
  step_kb: number;
  min_variants: number;
  display_mode?: TrackDisplayMode;
  region?: GenomicRegion;
  chromosomes?: ChromosomeIdeogram[];
  variants: VariantPoint[];
  genes?: GeneFeature[];
}

export const MAX_CLIENT_RECORDS = 500_000;
export const DETAIL_GENE_SPAN_THRESHOLD = 8_000_000;
export const DENSITY_BIN_SIZE = 250_000;

/** Colorblind-safe Okabe-Ito palette matching scientific publication standards. */
export const OKABE_ITO_PALETTE = [
  "#0072B2",
  "#E69F00",
  "#009E73",
  "#CC79A7",
  "#56B4E9",
  "#D55E00",
] as const;

const SOYBEAN_WM82_SPECS: ReadonlyArray<readonly [string, number, number, number]> = [
  ["chr01", 56_831_624, 18_200_000, 24_800_000],
  ["chr02", 48_577_505, 19_000_000, 25_600_000],
  ["chr03", 45_779_781, 16_400_000, 22_900_000],
  ["chr04", 52_389_146, 19_800_000, 26_100_000],
  ["chr05", 42_234_498, 13_500_000, 19_700_000],
  ["chr06", 51_416_486, 20_100_000, 26_800_000],
  ["chr07", 44_630_646, 17_200_000, 23_400_000],
  ["chr08", 47_837_940, 21_400_000, 27_900_000],
  ["chr09", 50_189_764, 18_900_000, 25_100_000],
  ["chr10", 51_566_898, 17_600_000, 24_000_000],
  ["chr11", 34_766_867, 13_200_000, 18_500_000],
  ["chr12", 40_091_314, 15_400_000, 21_600_000],
  ["chr13", 45_874_162, 14_800_000, 20_900_000],
  ["chr14", 49_042_192, 18_400_000, 24_700_000],
  ["chr15", 51_756_343, 21_000_000, 27_400_000],
  ["chr16", 37_887_014, 14_100_000, 19_800_000],
  ["chr17", 41_641_366, 16_000_000, 21_900_000],
  ["chr18", 58_018_742, 22_300_000, 29_100_000],
  ["chr19", 50_746_916, 18_700_000, 24_900_000],
  ["chr20", 47_904_181, 17_800_000, 23_900_000],
];

export function soybeanWm82Ideogram(): ChromosomeIdeogram[] {
  return SOYBEAN_WM82_SPECS.map(([name, length, cent_start, cent_end], order_index) => ({
    name,
    length,
    cent_start,
    cent_end,
    order_index,
  }));
}

export function buildDemoDataset(): DemoDataset {
  const chromosomes = soybeanWm82Ideogram();
  const variants: VariantPoint[] = [];
  let varId = 1;
  for (let ci = 0; ci < chromosomes.length; ci += 1) {
    const chr = chromosomes[ci]!;
    const count = chr.name === "chr06" || chr.name === "chr10" ? 44 : 20;
    const step = Math.floor(chr.length / (count + 1));
    for (let i = 1; i <= count; i += 1) {
      const pos = i * step;
      const noise = 0.14 + (0.22 * ((varId * 37 + ci * 13) % 17)) / 17;
      let snpA = noise;
      let snpB = 0.25 + (0.14 * ((varId * 19 + ci * 7) % 11)) / 11;
      let impact = "MODIFIER";
      let gene_id: string | undefined;

      if (chr.name === "chr06" && pos >= 12_500_000 && pos <= 17_000_000) {
        const dist = Math.abs(pos - 14_800_000) / 2_300_000;
        snpA = Math.min(1, Math.max(noise, 0.98 - dist * 0.42));
        snpB = 0.18 + 0.08 * dist;
        if (Math.abs(pos - 14_800_000) < 500_000) {
          impact = "HIGH";
          gene_id = "Glyma.06G174200";
        } else if (Math.abs(pos - 14_800_000) < 1_300_000) {
          impact = "MODERATE";
          gene_id = "Glyma.06G173800";
        }
      }
      if (chr.name === "chr10" && pos >= 33_500_000 && pos <= 38_500_000) {
        const dist = Math.abs(pos - 36_000_000) / 2_500_000;
        snpA = Math.min(1, Math.max(noise, 0.9 - dist * 0.35));
        snpB = 0.22 + 0.1 * dist;
        if (Math.abs(pos - 36_000_000) < 700_000) {
          impact = "MODERATE";
          gene_id = "Glyma.10G210400";
        }
      }
      variants.push({
        id: `SMV${String(varId).padStart(5, "0")}`,
        chr: chr.name,
        pos,
        ref: "G",
        alt: "A",
        snp_index: round4(snpA),
        snp_index_b: round4(snpB),
        depth: 32 + (varId % 28),
        impact,
        ...(gene_id ? { gene_id } : {}),
      });
      varId += 1;
    }
  }

  const genes: GeneFeature[] = [
    {
      id: "Glyma.06G173800",
      name: "GmSPL6a",
      chr: "chr06",
      start: 13_620_000,
      end: 13_780_000,
      strand: "+",
      biotype: "protein_coding",
      annotation: "Squamosa promoter-binding-like protein",
      parts: [
        { start: 13_620_000, end: 13_634_000, kind: "utr" },
        { start: 13_634_000, end: 13_668_000, kind: "cds" },
        { start: 13_695_000, end: 13_735_000, kind: "cds" },
        { start: 13_752_000, end: 13_780_000, kind: "cds" },
      ],
    },
    {
      id: "Glyma.06G174200",
      name: "GmFT2a-like",
      chr: "chr06",
      start: 14_650_000,
      end: 14_920_000,
      strand: "-",
      biotype: "protein_coding",
      annotation: "PEBP family EMS causal candidate",
      parts: [
        { start: 14_650_000, end: 14_695_000, kind: "cds" },
        { start: 14_730_000, end: 14_790_000, kind: "cds" },
        { start: 14_840_000, end: 14_905_000, kind: "cds" },
        { start: 14_905_000, end: 14_920_000, kind: "utr" },
      ],
    },
    {
      id: "Glyma.06G175100",
      name: "GmWRKY41",
      chr: "chr06",
      start: 15_340_000,
      end: 15_490_000,
      strand: "+",
      biotype: "protein_coding",
      annotation: "WRKY transcription factor",
      parts: [
        { start: 15_340_000, end: 15_395_000, kind: "cds" },
        { start: 15_425_000, end: 15_490_000, kind: "cds" },
      ],
    },
    {
      id: "Glyma.10G210400",
      name: "GmCYP78A",
      chr: "chr10",
      start: 35_850_000,
      end: 36_120_000,
      strand: "+",
      biotype: "protein_coding",
      annotation: "Cytochrome P450 monooxygenase",
      parts: [
        { start: 35_850_000, end: 35_940_000, kind: "cds" },
        { start: 35_990_000, end: 36_120_000, kind: "cds" },
      ],
    },
  ];

  return {
    assembly: "Wm82.a4.v1",
    release: "v6.0",
    chromosomes,
    variants,
    genes,
    default_view: { chr: "chr06", start: 12_000_000, end: 18_000_000 },
  };
}

export function parseLocusQuery(
  raw: string,
  chromosomes: readonly ChromosomeIdeogram[],
): GenomicRegion | null {
  const cleaned = raw.trim().replaceAll(",", "");
  if (!cleaned) return null;
  const match = /^([A-Za-z0-9._-]+)(?::(\d+)(?:\s*(?:-|\.\.)\s*(\d+))?)?$/.exec(cleaned);
  if (!match) return null;
  const chrName = match[1]!;
  const chrSpec = chromosomes.find(
    (c) => c.name.toLowerCase() === chrName.toLowerCase(),
  );
  const canonicalChr = chrSpec ? chrSpec.name : chrName;
  const chrLength = chrSpec ? chrSpec.length : 55_000_000;
  if (!match[2]) {
    return { chr: canonicalChr, start: 0, end: chrLength };
  }
  const s = Math.max(0, Number.parseInt(match[2], 10));
  const e = match[3]
    ? Math.max(s + 1, Number.parseInt(match[3], 10))
    : Math.min(chrLength, s + 2_000_000);
  const clampedStart = Math.min(s, Math.max(0, chrLength - 100));
  const clampedEnd = Math.min(chrLength, Math.max(clampedStart + 100, e));
  return { chr: canonicalChr, start: clampedStart, end: clampedEnd };
}

export function formatGenomicRegion(region: GenomicRegion): string {
  return `${region.chr}:${Math.round(region.start)}-${Math.round(region.end)}`;
}

export function buildGeneTrack(
  region: GenomicRegion,
  genes: readonly GeneFeature[],
  mode: TrackDisplayMode = "expanded",
): PackedGeneTrack {
  const span = Math.max(1, region.end - region.start);
  if (span > DETAIL_GENE_SPAN_THRESHOLD) {
    const binCount = Math.max(1, Math.ceil(span / DENSITY_BIN_SIZE));
    const bins: DensityBin[] = Array.from({ length: binCount }, (_, i) => {
      const start = region.start + i * DENSITY_BIN_SIZE;
      const end = Math.min(region.end, start + DENSITY_BIN_SIZE);
      return { start, end, count: 0 };
    });
    for (const gene of genes) {
      if (gene.chr !== region.chr || gene.end < region.start || gene.start > region.end) continue;
      const mid = (gene.start + gene.end) / 2;
      const idx = Math.min(
        bins.length - 1,
        Math.max(0, Math.floor((mid - region.start) / DENSITY_BIN_SIZE)),
      );
      bins[idx]!.count += 1;
    }
    return {
      mode: "density",
      chr: region.chr,
      start: region.start,
      end: region.end,
      lane_count: 1,
      bins,
    };
  }

  const filtered = genes
    .filter((g) => g.chr === region.chr && g.end >= region.start && g.start <= region.end)
    .sort((a, b) => (a.start === b.start ? a.end - b.end : a.start - b.start));

  if (mode === "collapsed") {
    return {
      mode: "packed",
      chr: region.chr,
      start: region.start,
      end: region.end,
      lane_count: 1,
      items: filtered.map((g) => ({ ...g, lane: 0 })),
    };
  }

  const padding = Math.max(1000, span * 0.008);
  const laneEnds: number[] = [];
  const items: PackedGeneItem[] = filtered.map((g) => {
    let placed = -1;
    for (let li = 0; li < laneEnds.length; li += 1) {
      if (g.start > laneEnds[li]! + padding) {
        laneEnds[li] = g.end;
        placed = li;
        break;
      }
    }
    if (placed < 0) {
      placed = laneEnds.length;
      laneEnds.push(g.end);
    }
    return { ...g, lane: placed };
  });

  return {
    mode: "packed",
    chr: region.chr,
    start: region.start,
    end: region.end,
    lane_count: Math.max(1, laneEnds.length),
    items,
  };
}

function normalizeChromosomes(
  provided: readonly ChromosomeIdeogram[] | undefined,
  variants: readonly VariantPoint[],
): ChromosomeIdeogram[] {
  if (provided && provided.length > 0) {
    return [...provided].sort((a, b) => a.order_index - b.order_index);
  }
  const base = soybeanWm82Ideogram();
  const known = new Set(base.map((c) => c.name));
  const maxPos = new Map<string, number>();
  for (const v of variants) {
    const prev = maxPos.get(v.chr) ?? 0;
    if (v.pos > prev) maxPos.set(v.chr, v.pos);
  }
  const extras = [...maxPos.keys()].filter((chr) => !known.has(chr)).sort();
  if (extras.length === 0) return base;
  if (extras.length === maxPos.size) {
    return extras.map((name, order_index) => {
      const length = (maxPos.get(name) ?? 0) + 1_000_000;
      return {
        name,
        length,
        cent_start: Math.floor(length * 0.4),
        cent_end: Math.floor(length * 0.5),
        order_index,
      };
    });
  }
  let idx = base.length;
  for (const name of extras) {
    const length = (maxPos.get(name) ?? 0) + 1_000_000;
    base.push({
      name,
      length,
      cent_start: Math.floor(length * 0.4),
      cent_end: Math.floor(length * 0.5),
      order_index: idx,
    });
    idx += 1;
  }
  return base;
}

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

/** Execute the O(N + W) MutMap / MutMap+ / QTL-seq sliding-window analysis in JS. */
export function reanalyzeSnpIndexClient(params: ReanalyzeParams): ReanalyzeOutput {
  const t0 = globalThis.performance?.now?.() ?? Date.now();
  const winKB = Math.min(50_000, Math.max(10, Math.round(params.window_kb || 2000)));
  const stepKB = Math.min(winKB, Math.max(1, Math.round(params.step_kb || 500)));
  const minVariants = Math.min(1000, Math.max(1, Math.round(params.min_variants || 1)));
  const variants = params.variants.slice(0, MAX_CLIENT_RECORDS);
  const chromosomes = normalizeChromosomes(params.chromosomes, variants);

  const byChr = new Map<string, VariantPoint[]>();
  let highImpactTotal = 0;
  let modImpactTotal = 0;
  for (const v of variants) {
    let bucket = byChr.get(v.chr);
    if (!bucket) {
      bucket = [];
      byChr.set(v.chr, bucket);
    }
    bucket.push(v);
    const imp = (v.impact ?? "").toUpperCase();
    if (imp === "HIGH") highImpactTotal += 1;
    else if (imp === "MODERATE") modImpactTotal += 1;
  }

  const winSize = winKB * 1000;
  const stepSize = stepKB * 1000;
  const windows: SlidingWindowPoint[] = [];
  const metrics: number[] = [];

  for (const chr of chromosomes) {
    const pts = byChr.get(chr.name);
    if (!pts || pts.length === 0) continue;
    pts.sort((a, b) => a.pos - b.pos);

    let left = 0;
    let right = 0;
    let sumA = 0;
    let sumB = 0;
    let count = 0;
    let high = 0;
    let mod = 0;

    for (let start = 0; start < chr.length; start += stepSize) {
      const end = Math.min(chr.length, start + winSize);
      while (right < pts.length && pts[right]!.pos <= end) {
        const p = pts[right]!;
        sumA += p.snp_index;
        sumB += p.snp_index_b ?? 0;
        count += 1;
        const imp = (p.impact ?? "").toUpperCase();
        if (imp === "HIGH") high += 1;
        else if (imp === "MODERATE") mod += 1;
        right += 1;
      }
      while (left < right && pts[left]!.pos < start) {
        const p = pts[left]!;
        sumA -= p.snp_index;
        sumB -= p.snp_index_b ?? 0;
        count -= 1;
        const imp = (p.impact ?? "").toUpperCase();
        if (imp === "HIGH") high -= 1;
        else if (imp === "MODERATE") mod -= 1;
        left += 1;
      }
      if (count >= minVariants) {
        const meanA = sumA / count;
        const meanB = sumB / count;
        const metric =
          params.analysis_type === "mutmap_plus"
            ? Math.abs(meanA - meanB)
            : params.analysis_type === "qtl_seq"
              ? meanA - meanB
              : meanA;
        windows.push({
          chr: chr.name,
          start,
          end,
          mid: start + Math.floor((end - start) / 2),
          metric: round4(metric),
          mean_bulk_a: round4(meanA),
          mean_bulk_b: round4(meanB),
          variant_count: count,
          high_impact: high,
          moderate_impact: mod,
          above_p95: false,
          above_p99: false,
        });
        metrics.push(metric);
      }
      if (end === chr.length) break;
    }
  }

  const p95 = quantile(metrics, 0.95);
  const p99 = quantile(metrics, 0.99);
  for (const w of windows) {
    w.above_p95 = w.metric >= p95;
    w.above_p99 = w.metric >= p99;
  }

  const genes = params.genes ?? [];
  const candidate_regions: CandidateRegion[] = [];
  let active: (CandidateRegion & { _sum: number }) | null = null;
  const flush = () => {
    if (!active) return;
    const region = active;
    const topGenes = genes
      .filter((g) => g.chr === region.chr && g.end >= region.start && g.start <= region.end)
      .slice(0, 6)
      .map((g) => g.id);
    candidate_regions.push({
      chr: region.chr,
      start: region.start,
      end: region.end,
      peak_metric: region.peak_metric,
      mean_metric: round4(region._sum / region.window_count),
      window_count: region.window_count,
      high_impact: region.high_impact,
      moderate_impact: region.moderate_impact,
      ...(topGenes.length > 0 ? { top_genes: topGenes } : {}),
    });
    active = null;
  };

  for (const w of windows) {
    if (w.metric < p95 || w.metric <= 0) {
      flush();
      continue;
    }
    if (active && active.chr === w.chr && w.start <= active.end) {
      active.end = Math.max(active.end, w.end);
      active.peak_metric = Math.max(active.peak_metric, w.metric);
      active.window_count += 1;
      active.high_impact += w.high_impact;
      active.moderate_impact += w.moderate_impact;
      active._sum += w.metric;
    } else {
      flush();
      active = {
        chr: w.chr,
        start: w.start,
        end: w.end,
        peak_metric: w.metric,
        mean_metric: w.metric,
        window_count: 1,
        high_impact: w.high_impact,
        moderate_impact: w.moderate_impact,
        _sum: w.metric,
      };
    }
  }
  flush();
  candidate_regions.sort((a, b) => b.peak_metric - a.peak_metric);

  const gene_track = params.region
    ? buildGeneTrack(params.region, genes, params.display_mode ?? "expanded")
    : undefined;

  const elapsed = (globalThis.performance?.now?.() ?? Date.now()) - t0;
  return {
    summary: {
      analysis_type: params.analysis_type,
      total_variants: variants.length,
      window_count: windows.length,
      candidate_count: candidate_regions.length,
      p95_threshold: round4(p95),
      p99_threshold: round4(p99),
      high_impact_total: highImpactTotal,
      moderate_impact_total: modImpactTotal,
      elapsed_ms: round2(elapsed),
    },
    chromosomes,
    windows,
    candidate_regions,
    ...(gene_track ? { gene_track } : {}),
  };
}

/** Parse delimited TSV/CSV SNP-index files into VariantPoint[]. */
export function parseSnpIndexDelimitedText(text: string): VariantPoint[] {
  const lines = text.split(/\r?\n/);
  const variants: VariantPoint[] = [];
  let headerCols: string[] | null = null;

  for (const rawLine of lines) {
    if (variants.length >= MAX_CLIENT_RECORDS) break;
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.includes("\t") ? "\t" : ",";
    const cols = line.split(sep).map((s) => s.trim());
    if (!headerCols && /chr/i.test(cols[0] ?? "")) {
      headerCols = cols.map((c) => c.toLowerCase());
      continue;
    }
    const idxOf = (names: readonly string[], fallback: number): number => {
      if (!headerCols) return fallback;
      for (const n of names) {
        const i = headerCols.indexOf(n);
        if (i >= 0) return i;
      }
      return fallback;
    };
    const chr = cols[idxOf(["chr", "chrom", "chromosome"], 0)] ?? "";
    const pos = Number.parseInt(cols[idxOf(["pos", "position", "bp"], 1)] ?? "", 10);
    const snpA = Number.parseFloat(
      cols[idxOf(["snp_index", "snpindex", "index_a", "mutmap_index"], 2)] ?? "",
    );
    const snpB = Number.parseFloat(cols[idxOf(["snp_index_b", "index_b"], 3)] ?? "");
    const impact = cols[idxOf(["impact", "effect"], 4)];
    const gene_id = cols[idxOf(["gene_id", "gene"], 5)];
    if (!chr || !Number.isFinite(pos) || pos < 0 || !Number.isFinite(snpA) || snpA < 0 || snpA > 1) {
      continue;
    }
    variants.push({
      chr,
      pos,
      snp_index: snpA,
      ...(Number.isFinite(snpB) && snpB >= 0 && snpB <= 1 ? { snp_index_b: snpB } : {}),
      ...(impact ? { impact } : {}),
      ...(gene_id ? { gene_id } : {}),
    });
  }
  return variants;
}

/** Parse basic VCF lines (extracting INFO AF/SI/ANN or FORMAT AD) into VariantPoint[]. */
export function parseVcfText(text: string): VariantPoint[] {
  const lines = text.split(/\r?\n/);
  const variants: VariantPoint[] = [];
  for (const raw of lines) {
    if (variants.length >= MAX_CLIENT_RECORDS) break;
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const cols = line.split("\t");
    if (cols.length < 5) continue;
    const chr = cols[0]!;
    const pos = Number.parseInt(cols[1]!, 10);
    if (!chr || !Number.isFinite(pos) || pos < 0) continue;
    const info = cols[7] ?? "";
    let snpA = 0.5;
    const siMatch = /(?:^|;)(?:SI|SNP_INDEX|AF)=([0-9.]+)/i.exec(info);
    if (siMatch) {
      const parsed = Number.parseFloat(siMatch[1]!);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) snpA = parsed;
    } else if (cols.length >= 10) {
      const fmt = (cols[8] ?? "").split(":");
      const smp = (cols[9] ?? "").split(":");
      const adIdx = fmt.indexOf("AD");
      if (adIdx >= 0 && smp[adIdx]) {
        const parts = smp[adIdx]!.split(",").map((x) => Number.parseInt(x, 10));
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          const tot = parts[0]! + parts[1]!;
          if (tot > 0) snpA = parts[1]! / tot;
        }
      }
    }
    let impact: string | undefined;
    if (/\|HIGH\|/i.test(info)) impact = "HIGH";
    else if (/\|MODERATE\|/i.test(info)) impact = "MODERATE";
    variants.push({
      id: cols[2] && cols[2] !== "." ? cols[2] : undefined,
      chr,
      pos,
      ref: cols[3],
      alt: cols[4],
      snp_index: round4(snpA),
      ...(impact ? { impact } : {}),
    });
  }
  return variants;
}

/** Parse GFF3 annotations into GeneFeature[] with exon/CDS/UTR sub-parts. */
export function parseGff3Text(text: string): GeneFeature[] {
  const byId = new Map<string, GeneFeature>();
  const mrnaToGene = new Map<string, string>();
  const lines = text.split(/\r?\n/);

  for (const raw of lines) {
    if (byId.size >= 100_000) break;
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const cols = line.split("\t");
    if (cols.length < 9) continue;
    const [chr, , featureType, startRaw, endRaw, , strand, , attrRaw] = cols;
    const start = Number.parseInt(startRaw!, 10);
    const end = Number.parseInt(endRaw!, 10);
    if (!chr || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) continue;

    const attrs: Record<string, string> = {};
    for (const pair of attrRaw!.split(";")) {
      const eq = pair.indexOf("=");
      if (eq > 0) attrs[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
    const kind = featureType!.toLowerCase();
    if (kind === "gene") {
      const id = attrs["ID"] || `${chr}:${start}-${end}`;
      byId.set(id, {
        id,
        name: attrs["Name"],
        chr,
        start,
        end,
        strand: strand === "-" ? "-" : "+",
        biotype: attrs["biotype"] || "gene",
        annotation: attrs["Note"] || attrs["description"],
        parts: [],
      });
    } else if (kind === "mrna" || kind === "transcript") {
      const id = attrs["ID"];
      const parent = attrs["Parent"]?.split(",")[0];
      if (id && parent) mrnaToGene.set(id, parent);
    } else if (kind === "exon" || kind === "cds" || kind.includes("utr")) {
      const parent = attrs["Parent"]?.split(",")[0] ?? "";
      const geneId = mrnaToGene.get(parent) ?? parent;
      const target = byId.get(geneId);
      if (target) {
        target.parts ??= [];
        target.parts.push({
          start,
          end,
          kind: kind === "cds" ? "cds" : kind.includes("utr") ? "utr" : "exon",
        });
      }
    }
  }
  return [...byId.values()];
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
