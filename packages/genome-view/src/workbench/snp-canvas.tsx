import * as React from "react";
import {
  OKABE_ITO_PALETTE,
  type AnalysisType,
  type CandidateRegion,
  type ChromosomeIdeogram,
  type GenomicRegion,
  type SlidingWindowPoint,
  type VariantPoint,
} from "./snp-index";

export interface SnpCanvasProps {
  chromosomes: readonly ChromosomeIdeogram[];
  variants: readonly VariantPoint[];
  windows: readonly SlidingWindowPoint[];
  candidates: readonly CandidateRegion[];
  analysisType: AnalysisType;
  p95Threshold: number;
  p99Threshold: number;
  focusRegion: GenomicRegion | null;
  hoverRatio: number | null;
  onHoverRatioChange: (ratio: number | null) => void;
  onSelectRegion: (region: GenomicRegion) => void;
}

interface HoveredTip {
  x: number;
  y: number;
  label: string;
}

const HEIGHT = 260;
const PAD_L = 48;
const PAD_R = 16;
const PAD_T = 22;
const PAD_B = 26;

export function SnpCanvas({
  chromosomes,
  variants,
  windows,
  candidates,
  analysisType,
  p95Threshold,
  p99Threshold,
  focusRegion,
  hoverRatio,
  onHoverRatioChange,
  onSelectRegion,
}: SnpCanvasProps) {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = React.useState(880);
  const [tip, setTip] = React.useState<HoveredTip | null>(null);
  const brushRef = React.useRef<{ startX: number; currentX: number } | null>(null);
  const [brushBox, setBrushBox] = React.useState<{ left: number; width: number } | null>(null);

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

  const visibleChroms = React.useMemo(
    () => (focusRegion ? chromosomes.filter((c) => c.name === focusRegion.chr) : chromosomes),
    [chromosomes, focusRegion],
  );

  const offsets = React.useMemo(() => {
    const map = new Map<string, number>();
    let acc = 0;
    for (const c of visibleChroms) {
      map.set(c.name, acc);
      acc += c.length;
    }
    return { map, total: Math.max(1, acc) };
  }, [visibleChroms]);

  const metricForVariant = React.useCallback(
    (v: VariantPoint): number => {
      if (analysisType === "mutmap_plus") return Math.abs(v.snp_index - (v.snp_index_b ?? 0));
      if (analysisType === "qtl_seq") return v.snp_index - (v.snp_index_b ?? 0);
      return v.snp_index;
    },
    [analysisType],
  );

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = width * dpr;
    canvas.height = HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const plotW = Math.max(100, width - PAD_L - PAD_R);
    const plotH = HEIGHT - PAD_T - PAD_B;
    const isSigned = analysisType === "qtl_seq";

    const toX = (chr: string, pos: number): number | null => {
      if (focusRegion) {
        if (chr !== focusRegion.chr || pos < focusRegion.start || pos > focusRegion.end) return null;
        return PAD_L + ((pos - focusRegion.start) / Math.max(1, focusRegion.end - focusRegion.start)) * plotW;
      }
      const base = offsets.map.get(chr);
      if (base === undefined) return null;
      return PAD_L + ((base + pos) / offsets.total) * plotW;
    };

    const toY = (val: number): number => {
      const clamped = isSigned ? Math.max(-1, Math.min(1, val)) : Math.max(0, Math.min(1, val));
      const norm = isSigned ? (clamped + 1) / 2 : clamped;
      return PAD_T + plotH - norm * plotH;
    };

    // Background & grid
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, HEIGHT);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(PAD_L, PAD_T, plotW, plotH);

    // Highlight candidate regions
    ctx.fillStyle = "rgba(234, 88, 12, 0.08)";
    for (const cand of candidates) {
      const x1 = toX(cand.chr, cand.start);
      const x2 = toX(cand.chr, cand.end);
      if (x1 !== null && x2 !== null) {
        ctx.fillRect(Math.min(x1, x2), PAD_T, Math.max(2, Math.abs(x2 - x1)), plotH);
      }
    }

    // Y axis grid lines & labels
    const ticks = isSigned ? [-1, -0.5, 0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
    ctx.font = "11px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const tick of ticks) {
      const y = toY(tick);
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + plotW, y);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(tick.toFixed(isSigned ? 1 : 2), PAD_L - 6, y);
    }

    // Threshold lines (p95 / p99)
    const drawThreshold = (val: number, color: string, label: string, dash: number[]) => {
      const y = toY(val);
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(PAD_L, y);
      ctx.lineTo(PAD_L + plotW, y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.fillText(`${label} ${val.toFixed(2)}`, PAD_L + 4, Math.max(PAD_T + 8, y - 8));
      ctx.restore();
    };
    drawThreshold(p95Threshold, "#d97706", "p95", [5, 4]);
    drawThreshold(p99Threshold, "#dc2626", "p99", [2, 3]);

    // Variant scatter + HIGH (x) / MODERATE (+) markers
    const maxDraw = 40_000;
    const stride = variants.length > maxDraw ? Math.ceil(variants.length / maxDraw) : 1;
    for (let i = 0; i < variants.length; i += stride) {
      const v = variants[i]!;
      const x = toX(v.chr, v.pos);
      if (x === null) continue;
      const y = toY(metricForVariant(v));
      const chrIdx = chromosomes.findIndex((c) => c.name === v.chr);
      const color = OKABE_ITO_PALETTE[Math.max(0, chrIdx) % OKABE_ITO_PALETTE.length]!;
      const impact = (v.impact ?? "").toUpperCase();

      if (impact === "HIGH") {
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x - 3.5, y - 3.5);
        ctx.lineTo(x + 3.5, y + 3.5);
        ctx.moveTo(x + 3.5, y - 3.5);
        ctx.lineTo(x - 3.5, y + 3.5);
        ctx.stroke();
      } else if (impact === "MODERATE") {
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x + 3, y);
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x, y + 3);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // Sliding window curve per chromosome
    for (const c of visibleChroms) {
      const pts = windows.filter((w) => w.chr === c.name);
      if (pts.length < 2) continue;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      let started = false;
      for (const w of pts) {
        const x = toX(w.chr, w.mid);
        if (x === null) continue;
        const y = toY(w.metric);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      if (started) ctx.stroke();
    }

    // X-axis chromosome ticks or region ticks
    ctx.fillStyle = "#475569";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (!focusRegion) {
      for (const c of visibleChroms) {
        const base = offsets.map.get(c.name) ?? 0;
        const x = PAD_L + ((base + c.length / 2) / offsets.total) * plotW;
        ctx.fillText(c.name.replace("chr", ""), x, HEIGHT - PAD_B + 6);
        const sepX = PAD_L + (base / offsets.total) * plotW;
        if (base > 0) {
          ctx.strokeStyle = "#cbd5e1";
          ctx.beginPath();
          ctx.moveTo(sepX, PAD_T);
          ctx.lineTo(sepX, PAD_T + plotH);
          ctx.stroke();
        }
      }
    } else {
      const span = focusRegion.end - focusRegion.start;
      for (let t = 0; t <= 4; t += 1) {
        const bp = focusRegion.start + (span * t) / 4;
        const x = PAD_L + (t / 4) * plotW;
        ctx.fillText(`${(bp / 1_000_000).toFixed(2)} Mb`, x, HEIGHT - PAD_B + 6);
      }
    }

    // Synchronized crosshair
    if (hoverRatio !== null && hoverRatio >= 0 && hoverRatio <= 1) {
      const cx = PAD_L + hoverRatio * plotW;
      ctx.save();
      ctx.strokeStyle = "#0284c7";
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, PAD_T);
      ctx.lineTo(cx, PAD_T + plotH);
      ctx.stroke();
      ctx.restore();
    }

    // Frame border
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD_L, PAD_T, plotW, plotH);
  }, [
    analysisType,
    candidates,
    chromosomes,
    focusRegion,
    hoverRatio,
    metricForVariant,
    offsets,
    p95Threshold,
    p99Threshold,
    variants,
    visibleChroms,
    width,
    windows,
  ]);

  const xToCoordinates = React.useCallback(
    (localX: number): { chr: string; pos: number; ratio: number } | null => {
      const plotW = Math.max(100, width - PAD_L - PAD_R);
      const ratio = (localX - PAD_L) / plotW;
      if (ratio < 0 || ratio > 1) return null;
      if (focusRegion) {
        const pos = Math.round(focusRegion.start + ratio * (focusRegion.end - focusRegion.start));
        return { chr: focusRegion.chr, pos, ratio };
      }
      const genomeBp = ratio * offsets.total;
      for (const c of visibleChroms) {
        const base = offsets.map.get(c.name) ?? 0;
        if (genomeBp >= base && genomeBp <= base + c.length) {
          return { chr: c.name, pos: Math.round(genomeBp - base), ratio };
        }
      }
      return null;
    },
    [focusRegion, offsets, visibleChroms, width],
  );

  return (
    <div ref={wrapRef} className="relative select-none" data-testid="workbench-snp-canvas">
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: `${HEIGHT}px` }}
        className="block cursor-crosshair rounded border border-slate-200"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          if (x < PAD_L || x > width - PAD_R) return;
          brushRef.current = { startX: x, currentX: x };
          setBrushBox({ left: x, width: 1 });
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          if (brushRef.current) {
            brushRef.current.currentX = x;
            setBrushBox({
              left: Math.min(brushRef.current.startX, x),
              width: Math.abs(x - brushRef.current.startX),
            });
          }
          const coord = xToCoordinates(x);
          if (!coord) {
            onHoverRatioChange(null);
            setTip(null);
            return;
          }
          onHoverRatioChange(coord.ratio);
          const nearWindow = windows.find(
            (w) => w.chr === coord.chr && coord.pos >= w.start && coord.pos <= w.end,
          );
          setTip({
            x: Math.min(width - 190, Math.max(8, x + 10)),
            y: Math.max(8, y - 34),
            label: nearWindow
              ? `${coord.chr}:${(coord.pos / 1_000_000).toFixed(2)} Mb · idx=${nearWindow.metric.toFixed(3)} (n=${nearWindow.variant_count})`
              : `${coord.chr}:${(coord.pos / 1_000_000).toFixed(2)} Mb`,
          });
        }}
        onPointerLeave={() => {
          onHoverRatioChange(null);
          setTip(null);
        }}
        onPointerUp={() => {
          if (!brushRef.current) return;
          const a = xToCoordinates(Math.min(brushRef.current.startX, brushRef.current.currentX));
          const b = xToCoordinates(Math.max(brushRef.current.startX, brushRef.current.currentX));
          const deltaPx = Math.abs(brushRef.current.currentX - brushRef.current.startX);
          brushRef.current = null;
          setBrushBox(null);
          if (a && b && deltaPx >= 12) {
            if (focusRegion && a.chr === b.chr && b.pos - a.pos >= 10_000) {
              onSelectRegion({ chr: a.chr, start: a.pos, end: b.pos });
            } else {
              const chrObj = chromosomes.find((c) => c.name === a.chr);
              if (chrObj) {
                onSelectRegion({ chr: chrObj.name, start: 0, end: chrObj.length });
              }
            }
          }
        }}
      />
      {brushBox ? (
        <div
          style={{ left: brushBox.left, width: brushBox.width, top: PAD_T, height: HEIGHT - PAD_T - PAD_B }}
          className="pointer-events-none absolute border border-sky-600 bg-sky-500/20"
        />
      ) : null}
      {tip ? (
        <div
          style={{ left: tip.x, top: tip.y }}
          className="pointer-events-none absolute rounded bg-slate-900/90 px-2 py-1 text-[11px] font-mono text-white shadow"
        >
          {tip.label}
        </div>
      ) : null}
    </div>
  );
}
