/**
 * Publication-grade vector SVG and TSV exporters for the Fused Genome Workbench.
 *
 * Security: every external/data-derived label, chromosome name, gene ID, and
 * title is escaped via `escapeXml` so untrusted GFF3/VCF/TSV annotations can
 * never inject scripts or event-handler attributes into exported SVGs.
 */

import {
  OKABE_ITO_PALETTE,
  type CandidateRegion,
  type ChromosomeIdeogram,
  type GeneFeature,
  type GenomicRegion,
  type SlidingWindowPoint,
  type VariantPoint,
} from "./snp-index";

export function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface ExportSvgOptions {
  title: string;
  analysisLabel: string;
  p95Threshold: number;
  p99Threshold: number;
  chromosomes: readonly ChromosomeIdeogram[];
  variants: readonly VariantPoint[];
  windows: readonly SlidingWindowPoint[];
  genes: readonly GeneFeature[];
  focusRegion?: GenomicRegion | null;
  width?: number;
}

export function generateWorkbenchSvg(opts: ExportSvgOptions): string {
  const width = Math.max(640, opts.width ?? 1080);
  const marginL = 58;
  const marginR = 24;
  const plotW = width - marginL - marginR;
  const snpY = 54;
  const snpH = 220;
  const geneY = snpY + snpH + 44;
  const geneH = opts.focusRegion ? 110 : 0;
  const height = geneY + geneH + 34;

  const isSingleChr = Boolean(opts.focusRegion);
  const focus = opts.focusRegion ?? null;

  const visibleChroms = focus
    ? opts.chromosomes.filter((c) => c.name === focus.chr)
    : opts.chromosomes;

  const totalSpan = focus
    ? Math.max(1, focus.end - focus.start)
    : Math.max(
        1,
        visibleChroms.reduce((sum, c) => sum + c.length, 0),
      );

  const offsets = new Map<string, number>();
  let acc = 0;
  for (const c of visibleChroms) {
    offsets.set(c.name, acc);
    acc += c.length;
  }

  const toX = (chr: string, pos: number): number | null => {
    if (focus) {
      if (chr !== focus.chr || pos < focus.start || pos > focus.end) return null;
      return marginL + ((pos - focus.start) / totalSpan) * plotW;
    }
    const base = offsets.get(chr);
    if (base === undefined) return null;
    return marginL + ((base + pos) / totalSpan) * plotW;
  };

  const toY = (val: number): number => {
    const clamped = Math.max(-1, Math.min(1, val));
    const norm = opts.analysisLabel === "QTL-seq Δ(SNP-index)" ? (clamped + 1) / 2 : Math.max(0, clamped);
    return snpY + snpH - norm * snpH;
  };

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif,system-ui,sans-serif">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<text x="${marginL}" y="28" font-size="15" font-weight="600" fill="#0f172a">${escapeXml(opts.title)}</text>`,
    `<text x="${width - marginR}" y="28" text-anchor="end" font-size="11" fill="#475569">${escapeXml(opts.analysisLabel)} · p95=${opts.p95Threshold.toFixed(3)} · p99=${opts.p99Threshold.toFixed(3)}</text>`,
    `<rect x="${marginL}" y="${snpY}" width="${plotW}" height="${snpH}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>`,
  ];

  // Threshold lines
  const p95Y = toY(opts.p95Threshold);
  const p99Y = toY(opts.p99Threshold);
  parts.push(
    `<line x1="${marginL}" y1="${p95Y.toFixed(1)}" x2="${marginL + plotW}" y2="${p95Y.toFixed(1)}" stroke="#d97706" stroke-dasharray="4 3" stroke-width="1.2"/>`,
    `<line x1="${marginL}" y1="${p99Y.toFixed(1)}" x2="${marginL + plotW}" y2="${p99Y.toFixed(1)}" stroke="#dc2626" stroke-dasharray="2 2" stroke-width="1.2"/>`,
  );

  // Sample up to 3500 points into SVG so export remains compact and fast
  const step = Math.max(1, Math.ceil(opts.variants.length / 3500));
  for (let i = 0; i < opts.variants.length; i += step) {
    const v = opts.variants[i]!;
    const x = toX(v.chr, v.pos);
    if (x === null) continue;
    const chrIdx = opts.chromosomes.findIndex((c) => c.name === v.chr);
    const color = OKABE_ITO_PALETTE[Math.max(0, chrIdx) % OKABE_ITO_PALETTE.length]!;
    const val = opts.analysisLabel === "QTL-seq Δ(SNP-index)" ? v.snp_index - (v.snp_index_b ?? 0) : v.snp_index;
    const y = toY(val);
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" fill="${color}" fill-opacity="0.7"/>`);
  }

  // Sliding window polyline per chromosome
  for (const c of visibleChroms) {
    const pts = opts.windows
      .filter((w) => w.chr === c.name)
      .map((w) => {
        const x = toX(w.chr, w.mid);
        return x === null ? null : `${x.toFixed(1)},${toY(w.metric).toFixed(1)}`;
      })
      .filter((p): p is string => p !== null);
    if (pts.length > 1) {
      parts.push(`<polyline fill="none" stroke="#0f172a" stroke-width="1.6" points="${pts.join(" ")}"/>`);
    }
  }

  // Single-chromosome gene models
  if (isSingleChr && focus) {
    parts.push(
      `<rect x="${marginL}" y="${geneY}" width="${plotW}" height="${geneH}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>`,
      `<text x="${marginL}" y="${geneY - 8}" font-size="11" fill="#334155">${escapeXml(focus.chr)}:${focus.start.toLocaleString("en-US")}-${focus.end.toLocaleString("en-US")}</text>`,
    );
    const inView = opts.genes
      .filter((g) => g.chr === focus.chr && g.end >= focus.start && g.start <= focus.end)
      .slice(0, 40);
    inView.forEach((g, idx) => {
      const gx1 = Math.max(marginL, toX(g.chr, Math.max(focus.start, g.start)) ?? marginL);
      const gx2 = Math.min(marginL + plotW, toX(g.chr, Math.min(focus.end, g.end)) ?? marginL + plotW);
      const rowY = geneY + 18 + (idx % 4) * 22;
      const color = g.strand === "-" ? "#b45309" : "#0369a1";
      parts.push(
        `<line x1="${gx1.toFixed(1)}" y1="${rowY}" x2="${gx2.toFixed(1)}" y2="${rowY}" stroke="${color}" stroke-width="1.5"/>`,
        `<rect x="${gx1.toFixed(1)}" y="${rowY - 5}" width="${Math.max(3, gx2 - gx1).toFixed(1)}" height="10" rx="2" fill="${color}" fill-opacity="0.8"/>`,
        `<text x="${gx1.toFixed(1)}" y="${rowY - 8}" font-size="9" fill="#0f172a">${escapeXml(g.name || g.id)}</text>`,
      );
    });
  }

  parts.push(`</svg>`);
  return parts.join("\n");
}

export function generateCandidateRegionsTsv(regions: readonly CandidateRegion[]): string {
  const header = [
    "chr",
    "start",
    "end",
    "peak_metric",
    "mean_metric",
    "window_count",
    "high_impact",
    "moderate_impact",
    "top_genes",
  ].join("\t");
  const rows = regions.map((r) =>
    [
      r.chr,
      String(r.start),
      String(r.end),
      r.peak_metric.toFixed(4),
      r.mean_metric.toFixed(4),
      String(r.window_count),
      String(r.high_impact),
      String(r.moderate_impact),
      (r.top_genes ?? []).join(";"),
    ].join("\t"),
  );
  return [header, ...rows].join("\n");
}
