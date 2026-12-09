import { describe, expect, it } from "vitest";
import {
  buildDemoDataset,
  buildGeneTrack,
  escapeXml,
  formatGenomicRegion,
  generateCandidateRegionsTsv,
  generateWorkbenchSvg,
  parseGff3Text,
  parseLocusQuery,
  parseSnpIndexDelimitedText,
  parseVcfText,
  reanalyzeSnpIndexClient,
  soybeanWm82Ideogram,
  type VariantPoint,
} from "./index";

describe("fused genome workbench engine", () => {
  it("runs MutMap, MutMap+, and QTL-seq accurately on demo dataset", () => {
    const demo = buildDemoDataset();
    expect(demo.chromosomes).toHaveLength(20);
    expect(demo.variants.length).toBeGreaterThanOrEqual(400);

    const mutmap = reanalyzeSnpIndexClient({
      analysis_type: "mutmap",
      window_kb: 2000,
      step_kb: 500,
      min_variants: 1,
      chromosomes: demo.chromosomes,
      variants: demo.variants,
      genes: demo.genes,
      region: demo.default_view,
    });
    expect(mutmap.candidate_regions.length).toBeGreaterThan(0);
    expect(mutmap.candidate_regions[0]!.chr).toBe("chr06");
    expect(mutmap.gene_track?.mode).toBe("packed");

    const qtl = reanalyzeSnpIndexClient({
      analysis_type: "qtl_seq",
      window_kb: 2000,
      step_kb: 500,
      min_variants: 1,
      chromosomes: demo.chromosomes,
      variants: demo.variants,
      genes: demo.genes,
    });
    expect(qtl.summary.analysis_type).toBe("qtl_seq");
    expect(qtl.candidate_regions[0]!.peak_metric).toBeGreaterThan(0.3);
  });

  it("handles 200,000 variants well within interactive latency bounds", () => {
    const chroms = soybeanWm82Ideogram();
    const variants: VariantPoint[] = new Array(200_000);
    for (let i = 0; i < 200_000; i += 1) {
      const c = chroms[i % chroms.length]!;
      variants[i] = {
        chr: c.name,
        pos: ((i * 7919) % (c.length - 1000)) + 500,
        snp_index: (i % 100) / 100,
        snp_index_b: 0.25,
        impact: i % 1000 === 0 ? "HIGH" : "MODIFIER",
      };
    }

    const t0 = Date.now();
    const out = reanalyzeSnpIndexClient({
      analysis_type: "mutmap_plus",
      window_kb: 2000,
      step_kb: 500,
      min_variants: 5,
      chromosomes: chroms,
      variants,
    });
    const elapsed = Date.now() - t0;

    expect(out.summary.total_variants).toBe(200_000);
    expect(out.windows.length).toBeGreaterThan(100);
    expect(elapsed).toBeLessThan(1200);
  });

  it("switches zoom-adaptive gene tracks between >8 Mb density bins and <=8 Mb packed lanes", () => {
    const genes = [
      { id: "G1", chr: "chr01", start: 100_000, end: 250_000, strand: "+" },
      { id: "G2", chr: "chr01", start: 150_000, end: 300_000, strand: "-" },
      { id: "G3", chr: "chr01", start: 400_000, end: 520_000, strand: "+" },
    ];
    const wide = buildGeneTrack({ chr: "chr01", start: 0, end: 15_000_000 }, genes, "expanded");
    expect(wide.mode).toBe("density");
    expect(wide.bins?.length).toBeGreaterThan(10);

    const packed = buildGeneTrack({ chr: "chr01", start: 0, end: 2_000_000 }, genes, "expanded");
    expect(packed.mode).toBe("packed");
    expect(packed.lane_count).toBeGreaterThanOrEqual(2);

    const collapsed = buildGeneTrack({ chr: "chr01", start: 0, end: 2_000_000 }, genes, "collapsed");
    expect(collapsed.lane_count).toBe(1);
  });

  it("parses TSV, VCF, GFF3, and locus strings cleanly", () => {
    const tsv = parseSnpIndexDelimitedText(
      "chr\tpos\tsnp_index\tsnp_index_b\timpact\tgene_id\nchr06\t14800000\t0.96\t0.18\tHIGH\tGlyma.06G174200\n",
    );
    expect(tsv).toHaveLength(1);
    expect(tsv[0]!.impact).toBe("HIGH");

    const vcf = parseVcfText(
      "##fileformat=VCFv4.2\nchr06\t14800100\trs1\tG\tA\t99\tPASS\tAF=0.92;ANN=A|HIGH|stop_gained\tGT:AD\t1/1:1,24\n",
    );
    expect(vcf).toHaveLength(1);
    expect(vcf[0]!.snp_index).toBe(0.92);
    expect(vcf[0]!.impact).toBe("HIGH");

    const gff = parseGff3Text(
      "##gff-version 3\nchr06\tSoy\tgene\t1000\t5000\t.\t+\t.\tID=G1;Name=FT2a\nchr06\tSoy\tmRNA\t1000\t5000\t.\t+\t.\tID=T1;Parent=G1\nchr06\tSoy\tCDS\t1200\t1800\t.\t+\t0\tParent=T1\n",
    );
    expect(gff).toHaveLength(1);
    expect(gff[0]!.parts).toHaveLength(1);

    const region = parseLocusQuery("chr06:12,000,000-18,000,000", soybeanWm82Ideogram());
    expect(region).toEqual({ chr: "chr06", start: 12_000_000, end: 18_000_000 });
    expect(formatGenomicRegion(region!)).toBe("chr06:12000000-18000000");
  });

  it("escapes untrusted annotations in exported SVG to prevent XSS", () => {
    const demo = buildDemoDataset();
    const out = reanalyzeSnpIndexClient({
      analysis_type: "mutmap",
      window_kb: 2000,
      step_kb: 500,
      min_variants: 1,
      chromosomes: demo.chromosomes,
      variants: demo.variants,
    });
    const svg = generateWorkbenchSvg({
      title: '<script>alert("xss")</script>',
      analysisLabel: "MutMap",
      p95Threshold: out.summary.p95_threshold,
      p99Threshold: out.summary.p99_threshold,
      chromosomes: demo.chromosomes,
      variants: demo.variants,
      windows: out.windows,
      genes: [
        {
          id: "G_BAD",
          name: '<img src=x onerror="alert(1)">',
          chr: "chr06",
          start: 14_000_000,
          end: 14_200_000,
          strand: "+",
        },
      ],
      focusRegion: { chr: "chr06", start: 12_000_000, end: 18_000_000 },
    });

    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain('<img src=x');
    expect(svg).toContain(escapeXml('<script>alert("xss")</script>'));

    const tsv = generateCandidateRegionsTsv(out.candidate_regions);
    expect(tsv).toContain("peak_metric");
  });
});
