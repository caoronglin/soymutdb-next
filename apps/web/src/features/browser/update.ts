import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import {
  buildDemoDataset,
  formatGenomicRegion,
  parseLocusQuery,
  reanalyzeSnpIndexClient,
  type WorkbenchTrackId,
} from "@soymutdb/genome-view";
import type {
  BrowserContextParams,
  BrowserEffect,
  BrowserModel,
  BrowserMsg,
} from "./model";

function reanalyzeEffect(model: BrowserModel): BrowserEffect {
  return {
    type: "ExecuteReanalyze",
    analysisType: model.analysisType,
    windowKb: model.windowKb,
    stepKb: model.stepKb,
    minVariants: model.minVariants,
    chromosomes: model.chromosomes,
    variants: model.variants,
    genes: model.genes,
    region: model.focusRegion,
  };
}

function defaultTracksFromUrl(urlTracks?: string[]): readonly WorkbenchTrackId[] {
  if (!urlTracks || urlTracks.length === 0) return ["genes", "variants"];
  const picked: WorkbenchTrackId[] = [];
  if (urlTracks.some((id) => id.toLowerCase().includes("gene"))) picked.push("genes");
  if (urlTracks.some((id) => id.toLowerCase().includes("var"))) picked.push("variants");
  return picked.length > 0 ? picked : ["genes", "variants"];
}

export function initBrowserModel(
  flags: BrowserContextParams,
): UpdateResult<BrowserModel, BrowserEffect> {
  const demo = buildDemoDataset();
  const focusRegion = flags.locus
    ? parseLocusQuery(flags.locus, demo.chromosomes) ?? demo.default_view
    : null;
  const initialOut = reanalyzeSnpIndexClient({
    analysis_type: "mutmap",
    window_kb: 2000,
    step_kb: 500,
    min_variants: 1,
    chromosomes: demo.chromosomes,
    variants: demo.variants,
    genes: demo.genes,
    region: focusRegion ?? undefined,
  });

  const model: BrowserModel = {
    assembly: flags.assembly,
    release: flags.release,
    returnTo: flags.returnTo,
    locusInput: flags.locus || (focusRegion ? formatGenomicRegion(focusRegion) : ""),
    focusRegion,
    analysisType: "mutmap",
    windowKb: 2000,
    stepKb: 500,
    minVariants: 1,
    displayMode: "expanded",
    trackOrder: ["genes", "variants"],
    visibleTracks: defaultTracksFromUrl(flags.tracks),
    trackDrawerOpen: false,
    chromosomes: demo.chromosomes,
    variants: demo.variants,
    genes: demo.genes,
    windows: initialOut.windows,
    candidates: initialOut.candidate_regions,
    summary: initialOut.summary,
    engineSource: "client",
    loading: false,
    error: null,
    ready: Boolean(flags.assembly.trim() && (flags.release ?? "").trim()),
  };

  if (!model.ready) return [model, Cmd.none()];
  return [model, Cmd.of(reanalyzeEffect(model))];
}

export function updateBrowserModel(
  model: BrowserModel,
  msg: BrowserMsg,
): UpdateResult<BrowserModel, BrowserEffect> {
  switch (msg.type) {
    case "UrlSynced": {
      const scopeChanged =
        msg.params.assembly !== model.assembly || msg.params.release !== model.release;
      const nextRegion = msg.params.locus
        ? parseLocusQuery(msg.params.locus, model.chromosomes)
        : null;
      const nextReady = Boolean(msg.params.assembly.trim() && (msg.params.release ?? "").trim());
      if (
        !scopeChanged &&
        msg.params.locus === model.locusInput &&
        msg.params.returnTo === model.returnTo
      ) {
        return [model, Cmd.none()];
      }
      const next: BrowserModel = {
        ...model,
        assembly: msg.params.assembly,
        release: msg.params.release,
        returnTo: msg.params.returnTo,
        locusInput: msg.params.locus,
        focusRegion: nextRegion,
        ready: nextReady,
      };
      if (scopeChanged && nextReady) {
        return [next, Cmd.of(reanalyzeEffect(next))];
      }
      return [next, Cmd.none()];
    }

    case "LocusInputChanged":
      return [{ ...model, locusInput: msg.value }, Cmd.none()];

    case "SubmitLocus": {
      const trimmed = model.locusInput.trim();
      if (!trimmed) return [model, Cmd.none()];
      const parsed = parseLocusQuery(trimmed, model.chromosomes);
      if (!parsed) {
        return [{ ...model, error: "browser.navigationError" }, Cmd.none()];
      }
      const formatted = formatGenomicRegion(parsed);
      const next: BrowserModel = {
        ...model,
        error: null,
        locusInput: formatted,
        focusRegion: parsed,
      };
      return [
        next,
        Cmd.batch<BrowserEffect>(
          Cmd.of({ type: "ExecuteSyncUrl", locus: formatted }),
          Cmd.of(reanalyzeEffect(next)),
        ),
      ];
    }

    case "SelectRegion": {
      const formatted = msg.region ? formatGenomicRegion(msg.region) : "";
      const next: BrowserModel = {
        ...model,
        error: null,
        focusRegion: msg.region,
        locusInput: formatted,
      };
      return [
        next,
        Cmd.batch<BrowserEffect>(
          Cmd.of({ type: "ExecuteSyncUrl", locus: formatted }),
          Cmd.of(reanalyzeEffect(next)),
        ),
      ];
    }

    case "SetAnalysisType": {
      const next: BrowserModel = { ...model, analysisType: msg.analysisType, loading: true };
      return [next, Cmd.of(reanalyzeEffect(next))];
    }

    case "SetWindowParams": {
      const win = Math.min(50_000, Math.max(10, msg.windowKb));
      const step = Math.min(win, Math.max(1, msg.stepKb));
      const next: BrowserModel = { ...model, windowKb: win, stepKb: step, loading: true };
      return [next, Cmd.of(reanalyzeEffect(next))];
    }

    case "SetDisplayMode":
      return [{ ...model, displayMode: msg.mode }, Cmd.none()];

    case "SetTrackDrawerOpen":
      return [{ ...model, trackDrawerOpen: msg.open }, Cmd.none()];

    case "ToggleTrack": {
      const has = model.visibleTracks.includes(msg.trackId);
      const nextTracks = has
        ? model.visibleTracks.filter((id) => id !== msg.trackId)
        : [...model.visibleTracks, msg.trackId];
      return [
        { ...model, visibleTracks: nextTracks },
        Cmd.of({
          type: "ExecuteSyncUrl",
          locus: model.locusInput,
          tracks: [...nextTracks],
        }),
      ];
    }

    case "MoveTrack": {
      const idx = model.trackOrder.indexOf(msg.trackId);
      const nextIdx = idx + msg.delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= model.trackOrder.length) {
        return [model, Cmd.none()];
      }
      const nextOrder = [...model.trackOrder];
      const [moved] = nextOrder.splice(idx, 1);
      if (moved) nextOrder.splice(nextIdx, 0, moved);
      return [{ ...model, trackOrder: nextOrder }, Cmd.none()];
    }

    case "LoadDemoDataset": {
      const demo = buildDemoDataset();
      const formatted = formatGenomicRegion(demo.default_view);
      const next: BrowserModel = {
        ...model,
        chromosomes: demo.chromosomes,
        variants: demo.variants,
        genes: demo.genes,
        focusRegion: demo.default_view,
        locusInput: formatted,
        error: null,
        loading: true,
      };
      return [
        next,
        Cmd.batch<BrowserEffect>(
          Cmd.of({ type: "ExecuteSyncUrl", locus: formatted }),
          Cmd.of(reanalyzeEffect(next)),
        ),
      ];
    }

    case "UploadTextFile":
      return [
        { ...model, loading: true, error: null },
        Cmd.of({ type: "ExecuteParseFile", filename: msg.filename, content: msg.content }),
      ];

    case "DatasetLoaded": {
      const formatted = msg.region ? formatGenomicRegion(msg.region) : "";
      const next: BrowserModel = {
        ...model,
        chromosomes: msg.chromosomes,
        variants: msg.variants,
        genes: msg.genes,
        focusRegion: msg.region,
        locusInput: formatted,
        loading: true,
      };
      return [
        next,
        Cmd.batch<BrowserEffect>(
          Cmd.of({ type: "ExecuteSyncUrl", locus: formatted }),
          Cmd.of(reanalyzeEffect(next)),
        ),
      ];
    }

    case "AnalysisSettled":
      return [
        {
          ...model,
          chromosomes: msg.chromosomes,
          windows: msg.windows,
          candidates: msg.candidates,
          summary: msg.summary,
          engineSource: msg.engineSource,
          loading: false,
          ready: true,
        },
        Cmd.none(),
      ];

    case "ExportSvg":
      return [model, Cmd.of({ type: "ExecuteExportSvg" })];

    case "ExportTsv":
      return [model, Cmd.of({ type: "ExecuteExportTsv" })];

    case "ClearError":
      return [{ ...model, error: null }, Cmd.none()];

    case "UploadFailed":
      return [{ ...model, loading: false, error: msg.reason }, Cmd.none()];
  }
}
