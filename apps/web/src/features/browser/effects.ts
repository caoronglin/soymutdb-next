import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { listAssemblies, reanalyzeGenomeSnpIndex } from "@soymutdb/api-client";
import {
  generateCandidateRegionsTsv,
  generateWorkbenchSvg,
  parseGff3Text,
  parseSnpIndexDelimitedText,
  parseVcfText,
  reanalyzeSnpIndexClient,
} from "@soymutdb/genome-view";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import type {
  BrowserAssemblyOption,
  BrowserContextParams,
  BrowserEffect,
  BrowserModel,
  BrowserMsg,
  BrowserViewState,
} from "./model";
import { initBrowserModel, updateBrowserModel } from "./update";
import { BrowserView } from "./view";

const browserProgram: MvuProgram<
  BrowserContextParams,
  BrowserModel,
  BrowserMsg,
  BrowserEffect
> = {
  init: initBrowserModel,
  update: updateBrowserModel,
};

function downloadBlob(content: string, filename: string, mimeType: string) {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function BrowserFeature({
  search,
  contextMissing,
  safeReturnTo,
  newTabHref,
  onSyncUrl,
  onPickAssembly,
}: {
  search: BrowserContextParams;
  contextMissing: boolean;
  safeReturnTo: string | undefined;
  newTabHref: string;
  onSyncUrl: (locus: string, tracks?: string[]) => void;
  onPickAssembly: (assembly: BrowserAssemblyOption) => void;
}) {
  const modelRef = React.useRef<BrowserModel | null>(null);
  const dispatchRef = React.useRef<(msg: BrowserMsg) => void>(() => undefined);
  const onSyncRef = React.useRef(onSyncUrl);
  onSyncRef.current = onSyncUrl;

  const interpretEffect = React.useCallback((effect: BrowserEffect) => {
    switch (effect.type) {
      case "ExecuteReanalyze": {
        void reanalyzeGenomeSnpIndex({
          analysis_type: effect.analysisType,
          window_kb: effect.windowKb,
          step_kb: effect.stepKb,
          min_variants: effect.minVariants,
          chromosomes: [...effect.chromosomes],
          variants: [...effect.variants],
          genes: [...effect.genes],
          region: effect.region ?? undefined,
        })
          .then((resp) => {
            dispatchRef.current({
              type: "AnalysisSettled",
              chromosomes: resp.chromosomes,
              windows: resp.windows,
              candidates: resp.candidate_regions,
              summary: resp.summary,
              engineSource: "go",
            });
          })
          .catch(() => {
            const clientOut = reanalyzeSnpIndexClient({
              analysis_type: effect.analysisType,
              window_kb: effect.windowKb,
              step_kb: effect.stepKb,
              min_variants: effect.minVariants,
              chromosomes: [...effect.chromosomes],
              variants: [...effect.variants],
              genes: [...effect.genes],
              region: effect.region ?? undefined,
            });
            dispatchRef.current({
              type: "AnalysisSettled",
              chromosomes: clientOut.chromosomes,
              windows: clientOut.windows,
              candidates: clientOut.candidate_regions,
              summary: clientOut.summary,
              engineSource: "client",
            });
          });
        break;
      }

      case "ExecuteParseFile": {
        const current = modelRef.current;
        if (!current) break;
        const lower = effect.filename.toLowerCase();
        if (lower.endsWith(".gff") || lower.endsWith(".gff3")) {
          const genes = parseGff3Text(effect.content);
          if (genes.length === 0) {
            dispatchRef.current({ type: "UploadFailed", reason: "browser.loadErrorDetail" });
            break;
          }
          dispatchRef.current({
            type: "DatasetLoaded",
            chromosomes: current.chromosomes,
            variants: current.variants,
            genes,
            region: current.focusRegion,
          });
          break;
        }
        const variants = lower.endsWith(".vcf")
          ? parseVcfText(effect.content)
          : parseSnpIndexDelimitedText(effect.content);
        if (variants.length === 0) {
          dispatchRef.current({ type: "UploadFailed", reason: "browser.loadErrorDetail" });
          break;
        }
        dispatchRef.current({
          type: "DatasetLoaded",
          chromosomes: [],
          variants,
          genes: current.genes,
          region: null,
        });
        break;
      }

      case "ExecuteSyncUrl":
        onSyncRef.current(effect.locus, effect.tracks);
        break;

      case "ExecuteExportSvg": {
        const current = modelRef.current;
        if (!current) break;
        const label =
          current.analysisType === "qtl_seq"
            ? "QTL-seq Δ(SNP-index)"
            : current.analysisType === "mutmap_plus"
              ? "MutMap+"
              : "MutMap SNP-index";
        const svg = generateWorkbenchSvg({
          title: `SoyMutDB ${current.assembly || "Wm82"} (${current.locusInput || "genome"})`,
          analysisLabel: label,
          p95Threshold: current.summary.p95_threshold,
          p99Threshold: current.summary.p99_threshold,
          chromosomes: current.chromosomes,
          variants: current.variants,
          windows: current.windows,
          genes: current.genes,
          focusRegion: current.focusRegion,
        });
        downloadBlob(svg, `soymutdb-workbench-${current.assembly || "genome"}.svg`, "image/svg+xml");
        break;
      }

      case "ExecuteExportTsv": {
        const current = modelRef.current;
        if (!current) break;
        const tsv = generateCandidateRegionsTsv(current.candidates);
        downloadBlob(
          tsv,
          `soymutdb-candidates-${current.assembly || "genome"}.tsv`,
          "text/tab-separated-values",
        );
        break;
      }
    }
  }, []);

  const { model, dispatch } = useMvu(browserProgram, interpretEffect, search);
  modelRef.current = model;
  dispatchRef.current = dispatch;

  React.useEffect(() => {
    dispatch({ type: "UrlSynced", params: search });
  }, [search, dispatch]);

  const assembliesQuery = useQuery({
    queryKey: ["browser-assemblies"],
    queryFn: () => listAssemblies(),
    enabled: contextMissing,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const viewState: BrowserViewState = {
    contextMissing,
    safeReturnTo,
    newTabHref,
    assembliesLoading: assembliesQuery.isPending,
    assembliesError: assembliesQuery.isError,
    assemblies: (assembliesQuery.data ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      species: item.species,
      release_id: item.release_id,
    })),
    onPickAssembly,
  };

  return React.createElement(BrowserView, { model, dispatch, viewState });
}
