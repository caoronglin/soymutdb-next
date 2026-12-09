import * as React from "react";
import { IdeogramRibbon } from "./ideogram";
import { SnpCanvas } from "./snp-canvas";
import { GeneTrackCanvas, type WorkbenchTrackId } from "./gene-canvas";
import type {
  AnalysisType,
  CandidateRegion,
  ChromosomeIdeogram,
  GeneFeature,
  GenomicRegion,
  SlidingWindowPoint,
  TrackDisplayMode,
  VariantPoint,
} from "./snp-index";

export interface GenomeWorkbenchProps {
  chromosomes: readonly ChromosomeIdeogram[];
  variants: readonly VariantPoint[];
  windows: readonly SlidingWindowPoint[];
  candidates: readonly CandidateRegion[];
  genes: readonly GeneFeature[];
  analysisType: AnalysisType;
  p95Threshold: number;
  p99Threshold: number;
  focusRegion: GenomicRegion | null;
  displayMode?: TrackDisplayMode;
  trackOrder?: readonly WorkbenchTrackId[];
  visibleTracks?: readonly WorkbenchTrackId[];
  onSelectRegion: (region: GenomicRegion | null) => void;
}

const DEFAULT_ORDER: readonly WorkbenchTrackId[] = ["genes", "variants"];

/**
 * Self-contained fused Genome Workbench combining:
 *  - IGV interactive ideogram & Expanded/Squished/Collapsed tracks
 *  - SNPindexViewer O(N+W) Manhattan & single-chromosome peak plot
 *  - JBrowse zoom-adaptive multi-track gene & variant canvas with synced crosshair
 */
export function GenomeWorkbench({
  chromosomes,
  variants,
  windows,
  candidates,
  genes,
  analysisType,
  p95Threshold,
  p99Threshold,
  focusRegion,
  displayMode = "expanded",
  trackOrder = DEFAULT_ORDER,
  visibleTracks = DEFAULT_ORDER,
  onSelectRegion,
}: GenomeWorkbenchProps) {
  const [hoverRatio, setHoverRatio] = React.useState<number | null>(null);
  const visibleSet = React.useMemo(() => new Set<WorkbenchTrackId>(visibleTracks), [visibleTracks]);

  const effectiveGeneRegion: GenomicRegion | null = React.useMemo(() => {
    if (focusRegion) return focusRegion;
    const first = chromosomes[0];
    return first ? { chr: first.name, start: 0, end: first.length } : null;
  }, [chromosomes, focusRegion]);

  return (
    <div className="space-y-2.5" data-testid="genome-workbench-inner">
      <IdeogramRibbon
        chromosomes={chromosomes}
        focusRegion={focusRegion}
        onSelectRegion={onSelectRegion}
      />
      <SnpCanvas
        chromosomes={chromosomes}
        variants={variants}
        windows={windows}
        candidates={candidates}
        analysisType={analysisType}
        p95Threshold={p95Threshold}
        p99Threshold={p99Threshold}
        focusRegion={focusRegion}
        hoverRatio={hoverRatio}
        onHoverRatioChange={setHoverRatio}
        onSelectRegion={(r) => onSelectRegion(r)}
      />
      {focusRegion && effectiveGeneRegion ? (
        <GeneTrackCanvas
          region={effectiveGeneRegion}
          genes={genes}
          variants={variants}
          displayMode={displayMode}
          trackOrder={trackOrder}
          visibleTracks={visibleSet}
          hoverRatio={hoverRatio}
          onHoverRatioChange={setHoverRatio}
        />
      ) : null}
    </div>
  );
}
