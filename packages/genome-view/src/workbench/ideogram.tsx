import * as React from "react";
import { OKABE_ITO_PALETTE, type ChromosomeIdeogram, type GenomicRegion } from "./snp-index";

export interface IdeogramRibbonProps {
  chromosomes: readonly ChromosomeIdeogram[];
  focusRegion: GenomicRegion | null;
  onSelectRegion: (region: GenomicRegion | null) => void;
}

/**
 * IGV-style interactive chromosome ideogram ribbon.
 * - Genome-wide mode renders proportional chromosome karyotype bars with centromere pinch bands.
 * - Single-chromosome mode renders cytoband overview + draggable viewport window brush.
 */
export function IdeogramRibbon({
  chromosomes,
  focusRegion,
  onSelectRegion,
}: IdeogramRibbonProps) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const dragRef = React.useRef<{ startClientX: number; anchorBp: number } | null>(null);
  const [dragRange, setDragRange] = React.useState<{ a: number; b: number } | null>(null);

  const focusedChr = React.useMemo(
    () => (focusRegion ? chromosomes.find((c) => c.name === focusRegion.chr) ?? null : null),
    [chromosomes, focusRegion],
  );

  const clientXToBp = React.useCallback(
    (clientX: number, chrLength: number): number => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(ratio * chrLength);
    },
    [],
  );

  if (!focusRegion || !focusedChr) {
    const totalLen = Math.max(
      1,
      chromosomes.reduce((acc, c) => acc + c.length, 0),
    );
    return (
      <div
        className="rounded-md border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-900/60"
        data-testid="workbench-ideogram-genome"
      >
        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
          <span>Ideogram ({chromosomes.length} chromosomes)</span>
          <span>Click any chromosome to zoom in</span>
        </div>
        <div className="flex h-6 w-full items-center gap-0.5 overflow-hidden">
          {chromosomes.map((chr, idx) => {
            const pct = Math.max(2, (chr.length / totalLen) * 100);
            const color = OKABE_ITO_PALETTE[idx % OKABE_ITO_PALETTE.length]!;
            const centLeft = (chr.cent_start / chr.length) * 100;
            const centWidth = Math.max(4, ((chr.cent_end - chr.cent_start) / chr.length) * 100);
            return (
              <button
                key={chr.name}
                type="button"
                title={`${chr.name} (${(chr.length / 1_000_000).toFixed(1)} Mb)`}
                onClick={() => onSelectRegion({ chr: chr.name, start: 0, end: chr.length })}
                style={{ width: `${pct}%` }}
                className="group relative flex h-5 items-center justify-center rounded-sm border border-slate-300 bg-white text-[10px] font-mono text-slate-700 transition hover:border-slate-500 hover:shadow-xs dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                <span
                  aria-hidden
                  style={{
                    left: `${centLeft}%`,
                    width: `${centWidth}%`,
                    backgroundColor: color,
                  }}
                  className="pointer-events-none absolute inset-y-0 opacity-25"
                />
                <span className="relative z-10 truncate px-0.5">{chr.name.replace("chr", "")}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const chrLen = Math.max(1, focusedChr.length);
  const viewLeftPct = (focusRegion.start / chrLen) * 100;
  const viewWidthPct = Math.max(1.2, ((focusRegion.end - focusRegion.start) / chrLen) * 100);
  const centLeftPct = (focusedChr.cent_start / chrLen) * 100;
  const centWidthPct = Math.max(2, ((focusedChr.cent_end - focusedChr.cent_start) / chrLen) * 100);

  return (
    <div
      className="rounded-md border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-700 dark:bg-slate-900/60"
      data-testid="workbench-ideogram-chr"
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
        <span className="font-mono font-medium">
          {focusedChr.name} · {(chrLen / 1_000_000).toFixed(2)} Mb · View{" "}
          {(focusRegion.start / 1_000_000).toFixed(2)}–{(focusRegion.end / 1_000_000).toFixed(2)} Mb
        </span>
        <button
          type="button"
          onClick={() => onSelectRegion(null)}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700"
        >
          Whole Genome
        </button>
      </div>
      <div
        ref={trackRef}
        role="slider"
        aria-label={`${focusedChr.name} ideogram`}
        aria-valuemin={0}
        aria-valuemax={chrLen}
        aria-valuenow={focusRegion.start}
        tabIndex={0}
        onPointerDown={(e) => {
          const bp = clientXToBp(e.clientX, chrLen);
          dragRef.current = { startClientX: e.clientX, anchorBp: bp };
          setDragRange({ a: bp, b: bp });
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const bp = clientXToBp(e.clientX, chrLen);
          setDragRange({ a: dragRef.current.anchorBp, b: bp });
        }}
        onPointerUp={(e) => {
          if (!dragRef.current) return;
          const endBp = clientXToBp(e.clientX, chrLen);
          const a = Math.min(dragRef.current.anchorBp, endBp);
          const b = Math.max(dragRef.current.anchorBp, endBp);
          dragRef.current = null;
          setDragRange(null);
          if (b - a >= 50_000) {
            onSelectRegion({ chr: focusedChr.name, start: a, end: b });
          } else {
            const halfSpan = Math.max(250_000, Math.floor((focusRegion.end - focusRegion.start) / 2));
            const nextStart = Math.max(0, Math.min(chrLen - halfSpan * 2, endBp - halfSpan));
            const nextEnd = Math.min(chrLen, nextStart + halfSpan * 2);
            onSelectRegion({ chr: focusedChr.name, start: nextStart, end: nextEnd });
          }
        }}
        className="relative h-6 w-full cursor-crosshair select-none overflow-hidden rounded-full border border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800"
      >
        <div
          style={{ left: `${centLeftPct}%`, width: `${centWidthPct}%` }}
          className="pointer-events-none absolute inset-y-0 bg-amber-500/25"
        />
        <div
          style={{ left: `${viewLeftPct}%`, width: `${viewWidthPct}%` }}
          className="pointer-events-none absolute inset-y-0 rounded border-2 border-sky-600 bg-sky-500/15"
        />
        {dragRange ? (
          <div
            style={{
              left: `${(Math.min(dragRange.a, dragRange.b) / chrLen) * 100}%`,
              width: `${Math.max(1, (Math.abs(dragRange.b - dragRange.a) / chrLen) * 100)}%`,
            }}
            className="pointer-events-none absolute inset-y-0 bg-orange-500/30"
          />
        ) : null}
      </div>
    </div>
  );
}
