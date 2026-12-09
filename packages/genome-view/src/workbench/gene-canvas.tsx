import * as React from "react";
import {
  buildGeneTrack,
  type GeneFeature,
  type GenomicRegion,
  type TrackDisplayMode,
  type VariantPoint,
} from "./snp-index";

export type WorkbenchTrackId = "genes" | "variants";

export interface GeneTrackCanvasProps {
  region: GenomicRegion;
  genes: readonly GeneFeature[];
  variants: readonly VariantPoint[];
  displayMode: TrackDisplayMode;
  trackOrder: readonly WorkbenchTrackId[];
  visibleTracks: ReadonlySet<WorkbenchTrackId>;
  hoverRatio: number | null;
  onHoverRatioChange: (ratio: number | null) => void;
  onSelectGene?: (gene: GeneFeature) => void;
}

const PAD_L = 48;
const PAD_R = 16;

export function GeneTrackCanvas({
  region,
  genes,
  variants,
  displayMode,
  trackOrder,
  visibleTracks,
  hoverRatio,
  onHoverRatioChange,
}: GeneTrackCanvasProps) {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = React.useState(880);

  React.useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 880);
      if (next > 240) setWidth(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const packed = React.useMemo(
    () => buildGeneTrack(region, genes, displayMode),
    [region, genes, displayMode],
  );

  const laneHeight = displayMode === "expanded" ? 28 : displayMode === "squished" ? 16 : 22;
  const geneTrackHeight =
    packed.mode === "density" ? 72 : Math.max(58, 28 + packed.lane_count * laneHeight);
  const variantTrackHeight = 64;

  const activeTracks = trackOrder.filter((id) => visibleTracks.has(id));
  const totalHeight = Math.max(
    44,
    activeTracks.reduce(
      (sum, id) => sum + (id === "genes" ? geneTrackHeight : variantTrackHeight),
      0,
    ),
  );

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = width * dpr;
    canvas.height = totalHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const plotW = Math.max(100, width - PAD_L - PAD_R);
    const span = Math.max(1, region.end - region.start);
    const toX = (pos: number): number => PAD_L + ((pos - region.start) / span) * plotW;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, totalHeight);

    let yOffset = 0;
    for (const trackId of activeTracks) {
      const trackH = trackId === "genes" ? geneTrackHeight : variantTrackHeight;
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(PAD_L, yOffset + 18, plotW, trackH - 22);
      ctx.fillStyle = "#0f172a";
      ctx.font = "600 11px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";

      if (trackId === "genes") {
        const modeNote =
          packed.mode === "density"
            ? "Gene density (250 kb bins · zoom <= 8 Mb for exons/CDS)"
            : `Gene models (${packed.items?.length ?? 0} in view · ${displayMode})`;
        ctx.fillText(modeNote, PAD_L, yOffset + 3);

        if (packed.mode === "density" && packed.bins) {
          const maxBin = Math.max(1, ...packed.bins.map((b) => b.count));
          for (const b of packed.bins) {
            if (b.count === 0) continue;
            const bx1 = Math.max(PAD_L, toX(b.start));
            const bx2 = Math.min(PAD_L + plotW, toX(b.end));
            const barH = Math.max(4, (b.count / maxBin) * (trackH - 28));
            ctx.fillStyle = "#0284c7";
            ctx.fillRect(bx1, yOffset + trackH - 6 - barH, Math.max(2, bx2 - bx1 - 1), barH);
          }
        } else if (packed.items) {
          for (const g of packed.items) {
            const gx1 = Math.max(PAD_L, toX(Math.max(region.start, g.start)));
            const gx2 = Math.min(PAD_L + plotW, toX(Math.min(region.end, g.end)));
            const rowY = yOffset + 28 + g.lane * laneHeight;
            const strokeColor = g.strand === "-" ? "#b45309" : "#0369a1";

            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(gx1, rowY);
            ctx.lineTo(Math.max(gx1 + 2, gx2), rowY);
            ctx.stroke();

            const parts = g.parts && g.parts.length > 0 ? g.parts : [{ start: g.start, end: g.end, kind: "exon" }];
            for (const part of parts) {
              if (part.end < region.start || part.start > region.end) continue;
              const px1 = Math.max(PAD_L, toX(Math.max(region.start, part.start)));
              const px2 = Math.min(PAD_L + plotW, toX(Math.min(region.end, part.end)));
              const bh = part.kind === "utr" ? 5 : displayMode === "squished" ? 7 : 10;
              ctx.fillStyle = part.kind === "utr" ? "#94a3b8" : strokeColor;
              ctx.fillRect(px1, rowY - bh / 2, Math.max(2, px2 - px1), bh);
            }
            if (displayMode === "expanded") {
              ctx.fillStyle = "#334155";
              ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
              ctx.fillText(g.name || g.id, gx1, rowY - 14);
            }
          }
        }
      } else {
        const chrVariants = variants.filter(
          (v) => v.chr === region.chr && v.pos >= region.start && v.pos <= region.end,
        );
        ctx.fillText(`Variant lollipops (${chrVariants.length} in view)`, PAD_L, yOffset + 3);
        const baselineY = yOffset + trackH - 10;
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD_L, baselineY);
        ctx.lineTo(PAD_L + plotW, baselineY);
        ctx.stroke();

        const cap = chrVariants.length > 8000 ? Math.ceil(chrVariants.length / 8000) : 1;
        for (let i = 0; i < chrVariants.length; i += cap) {
          const v = chrVariants[i]!;
          const vx = toX(v.pos);
          const stemH = Math.max(6, v.snp_index * (trackH - 34));
          const imp = (v.impact ?? "").toUpperCase();
          const color = imp === "HIGH" ? "#dc2626" : imp === "MODERATE" ? "#d97706" : "#0072B2";
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(vx, baselineY);
          ctx.lineTo(vx, baselineY - stemH);
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(vx, baselineY - stemH, imp === "HIGH" ? 3 : 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      yOffset += trackH;
    }

    if (hoverRatio !== null && hoverRatio >= 0 && hoverRatio <= 1) {
      const cx = PAD_L + hoverRatio * plotW;
      ctx.save();
      ctx.strokeStyle = "#0284c7";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, totalHeight);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    activeTracks,
    displayMode,
    geneTrackHeight,
    hoverRatio,
    laneHeight,
    packed,
    region,
    totalHeight,
    variantTrackHeight,
    variants,
    width,
  ]);

  if (activeTracks.length === 0) return null;

  return (
    <div ref={wrapRef} className="relative" data-testid="workbench-gene-tracks">
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: `${totalHeight}px` }}
        className="block rounded border border-slate-200"
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const plotW = Math.max(100, width - PAD_L - PAD_R);
          const ratio = (x - PAD_L) / plotW;
          onHoverRatioChange(ratio >= 0 && ratio <= 1 ? ratio : null);
        }}
        onPointerLeave={() => onHoverRatioChange(null)}
      />
    </div>
  );
}
