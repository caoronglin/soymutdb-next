import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { http, reanalyzeGenomeSnpIndex, type AssemblyInfo } from "@soymutdb/api-client";
import {
  buildDemoDataset,
  formatGenomicRegion,
  GenomeWorkbench,
  parseLocusQuery,
  reanalyzeSnpIndexClient,
  type AnalysisType,
  type GenomicRegion,
  type TrackDisplayMode,
  type WorkbenchTrackId,
} from "@soymutdb/genome-view";
import { Button, Input, Select, Skeleton } from "@soymutdb/ui-react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  Share2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { parsePortalMessage, postToParent, type InitPayload } from "./bridge";
import { planPortalInit } from "./bridge-init";
import { buildDeepLink, parseDeepLink, type DeepLinkParams } from "./deep-link";
import {
  assembliesRequestParams,
  resolveContextStatus,
  resolveReleaseScope,
} from "./release-context";

function useTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof document === "undefined") return "light";
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  });

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(
        document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
      );
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return theme;
}

const DEFAULT_TRACKS: readonly WorkbenchTrackId[] = ["genes", "variants"];

export function GenomeShellApp() {
  const { t } = useTranslation();
  const theme = useTheme();

  const initialParams = useMemo<DeepLinkParams>(() => {
    if (typeof window === "undefined") return {};
    return parseDeepLink(window.location.search);
  }, []);

  const embedded = useMemo(() => {
    if (initialParams.portalOrigin) {
      try {
        window.sessionStorage.setItem("soymutdb.portalOrigin", initialParams.portalOrigin);
      } catch {
        // Ignore storage failure cleanly.
      }
      return initialParams.portalOrigin;
    }
    try {
      return window.sessionStorage.getItem("soymutdb.portalOrigin") ?? undefined;
    } catch {
      return undefined;
    }
  }, [initialParams.portalOrigin]);

  const isEmbedded = Boolean(embedded);
  const parentOrigin =
    embedded ?? (typeof window !== "undefined" ? window.location.origin : "*");

  const demo = useMemo(() => buildDemoDataset(), []);
  const [currentLocus, setCurrentLocus] = useState<string | undefined>(
    initialParams.locus ?? formatGenomicRegion(demo.default_view),
  );
  const [activeTracks, setActiveTracks] = useState<string[] | undefined>(initialParams.tracks);
  const [assemblyName, setAssemblyName] = useState<string>(initialParams.assembly ?? "");
  const [release, setRelease] = useState<string | undefined>(initialParams.release);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [locusInput, setLocusInput] = useState(
    initialParams.locus ?? formatGenomicRegion(demo.default_view),
  );
  const [navigationError, setNavigationError] = useState(false);
  const [analysisType, setAnalysisType] = useState<AnalysisType>("mutmap");
  const [displayMode, setDisplayMode] = useState<TrackDisplayMode>("expanded");

  const containerRef = useRef<HTMLDivElement>(null);
  const scopeEpochRef = useRef<number | undefined>(undefined);
  const readySentRef = useRef(false);

  const releaseScope = useMemo(() => resolveReleaseScope(release), [release]);
  const releaseCacheKey = releaseScope.invalid
    ? "invalid-release"
    : (releaseScope.releaseId ?? "active");

  const {
    data: assemblies,
    isLoading: assembliesLoading,
    isError: assembliesIsError,
  } = useQuery<AssemblyInfo[]>({
    queryKey: ["jbrowse-assemblies", releaseCacheKey],
    queryFn: () =>
      http.get<AssemblyInfo[]>("/genes/assemblies", {
        params: assembliesRequestParams(releaseScope),
      }),
    enabled: !releaseScope.invalid,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (assemblyName || !assemblies || assemblies.length === 0) return;
    const preferred = assemblies.find((item) => item.is_default) ?? assemblies[0];
    if (preferred?.name) setAssemblyName(preferred.name);
  }, [assemblies, assemblyName]);

  const assemblyFound = Boolean(
    !assemblyName ||
      assemblies?.some(
        (item) => item.name === assemblyName || (item.id != null && String(item.id) === assemblyName),
      ),
  );

  const contextStatus = useMemo(() => {
    return resolveContextStatus({
      releaseInvalid: releaseScope.invalid,
      assembly: assemblyName,
      assembliesError: assembliesIsError,
      assemblyFound,
      configComplete: demo.chromosomes.length > 0,
    });
  }, [releaseScope.invalid, assemblyName, assembliesIsError, assemblyFound, demo.chromosomes.length]);

  const contextError =
    contextStatus.status !== "ok" && !demo.chromosomes.length ? contextStatus.message : null;

  const focusRegion: GenomicRegion | null = useMemo(() => {
    if (!currentLocus) return null;
    return parseLocusQuery(currentLocus, demo.chromosomes);
  }, [currentLocus, demo.chromosomes]);

  const visibleTracks = useMemo<readonly WorkbenchTrackId[]>(() => {
    if (!activeTracks || activeTracks.length === 0) return DEFAULT_TRACKS;
    const picked: WorkbenchTrackId[] = [];
    if (activeTracks.some((id) => id.toLowerCase().includes("gene"))) picked.push("genes");
    if (activeTracks.some((id) => id.toLowerCase().includes("var"))) picked.push("variants");
    return picked.length > 0 ? picked : DEFAULT_TRACKS;
  }, [activeTracks]);

  const analysisQuery = useQuery({
    queryKey: ["shell-workbench", analysisType, assemblyName, focusRegion?.chr ?? "all"],
    queryFn: async () => {
      try {
        return await reanalyzeGenomeSnpIndex({
          analysis_type: analysisType,
          window_kb: 2000,
          step_kb: 500,
          min_variants: 1,
          chromosomes: demo.chromosomes,
          variants: demo.variants,
          genes: demo.genes,
          region: focusRegion ?? undefined,
        });
      } catch {
        return reanalyzeSnpIndexClient({
          analysis_type: analysisType,
          window_kb: 2000,
          step_kb: 500,
          min_variants: 1,
          chromosomes: demo.chromosomes,
          variants: demo.variants,
          genes: demo.genes,
          region: focusRegion ?? undefined,
        });
      }
    },
    staleTime: 60_000,
  });

  const computed = useMemo(
    () =>
      analysisQuery.data ??
      reanalyzeSnpIndexClient({
        analysis_type: analysisType,
        window_kb: 2000,
        step_kb: 500,
        min_variants: 1,
        chromosomes: demo.chromosomes,
        variants: demo.variants,
        genes: demo.genes,
        region: focusRegion ?? undefined,
      }),
    [analysisQuery.data, analysisType, demo, focusRegion],
  );

  const applyInit = useCallback(
    (payload: InitPayload) => {
      if (payload.scopeEpoch != null) scopeEpochRef.current = payload.scopeEpoch;
      const plan = planPortalInit(
        { release, assembly: assemblyName, tracks: activeTracks, locus: currentLocus },
        payload,
        true,
      );
      setRelease(plan.release);
      if (plan.assembly) setAssemblyName(plan.assembly);
      setActiveTracks(plan.tracks);
      if (plan.locus !== undefined) {
        setCurrentLocus(plan.locus);
        setLocusInput(plan.locus);
      }
    },
    [release, assemblyName, activeTracks, currentLocus],
  );

  useEffect(() => {
    if (!isEmbedded || typeof window === "undefined") return;
    if (!readySentRef.current) {
      readySentRef.current = true;
      postToParent(
        {
          type: "ready",
          payload: { scopeEpoch: scopeEpochRef.current },
        },
        parentOrigin,
      );
    }
    const handleMessage = (event: MessageEvent) => {
      const msg = parsePortalMessage(event, parentOrigin);
      if (!msg) return;
      if (msg.type === "init" && msg.payload) {
        applyInit(msg.payload as InitPayload);
      } else if (msg.type === "navigate") {
        const locus = (msg.payload as { locus?: string } | undefined)?.locus;
        if (typeof locus === "string" && locus.trim()) {
          setCurrentLocus(locus.trim());
          setLocusInput(locus.trim());
        }
      } else if (msg.type === "set-tracks") {
        const tracks = (msg.payload as { tracks?: string[] } | undefined)?.tracks;
        if (Array.isArray(tracks)) setActiveTracks(tracks);
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [isEmbedded, parentOrigin, applyInit]);

  useEffect(() => {
    if (!isEmbedded || !currentLocus) return;
    postToParent(
      {
        type: "locus-change",
        payload: {
          locus: currentLocus,
          assembly: assemblyName,
          tracks: activeTracks,
          release,
          scopeEpoch: scopeEpochRef.current,
        },
      },
      parentOrigin,
    );
  }, [isEmbedded, parentOrigin, currentLocus, assemblyName, activeTracks, release]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = buildDeepLink({
      locus: currentLocus,
      tracks: activeTracks,
      assembly: assemblyName,
      release,
    });
    window.history.replaceState(null, "", url);
  }, [currentLocus, activeTracks, assemblyName, release]);

  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore fullscreen denial cleanly.
    }
  }, []);

  const handleShare = useCallback(async () => {
    const url = buildDeepLink({
      locus: currentLocus,
      tracks: activeTracks,
      assembly: assemblyName,
      release,
    });
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      window.prompt("Copy this link to share:", url);
    }
  }, [currentLocus, activeTracks, assemblyName, release]);

  const handleNavigate = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = locusInput.trim();
      if (!trimmed) return;
      const parsed = parseLocusQuery(trimmed, demo.chromosomes);
      if (!parsed) {
        setNavigationError(true);
        return;
      }
      setNavigationError(false);
      const formatted = formatGenomicRegion(parsed);
      setCurrentLocus(formatted);
      setLocusInput(formatted);
    },
    [locusInput, demo.chromosomes],
  );

  return (
    <div
      ref={containerRef}
      data-theme={theme}
      className="flex min-h-screen flex-col bg-background text-foreground"
    >
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
          {isEmbedded ? (
            <Button
              type="text"
              size="small"
              href={parentOrigin}
              target="_top"
              rel="noopener noreferrer"
              icon={<ArrowLeft className="size-4" aria-hidden />}
              className="-ml-2 shrink-0"
              aria-label={t("browser.backToPortal")}
            >
              <span className="hidden md:inline">{t("browser.backToPortal")}</span>
            </Button>
          ) : null}

          <div className="flex items-center gap-2">
            <span className="font-serif text-lg font-semibold text-primary">SoyMutDB</span>
            <span className="hidden text-sm text-muted-foreground sm:inline">Genome Browser</span>
            {currentLocus ? (
              <span className="hidden font-mono text-xs text-muted-foreground lg:inline">
                {currentLocus}
              </span>
            ) : null}
            {assemblyName ? (
              <span className="hidden font-mono text-xs text-muted-foreground lg:inline">
                Assembly: {assemblyName}
              </span>
            ) : null}
          </div>

          <Select
            value={assemblyName || undefined}
            onChange={(assembly: string) => applyInit({ assembly })}
            className="w-44 shrink-0 font-mono"
            aria-label="Select reference assembly"
            loading={assembliesLoading}
            disabled={assembliesIsError || (assemblies?.length ?? 0) === 0}
            placeholder={assembliesLoading ? "Loading…" : "Select assembly"}
            options={(assemblies ?? []).map((item) => ({
              value: item.name,
              label: item.version ? `${item.name} (${item.version})` : item.name,
            }))}
          />

          <form
            onSubmit={handleNavigate}
            className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:ml-auto sm:basis-auto"
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={locusInput}
                onChange={(e) => setLocusInput(e.target.value)}
                placeholder="chr06:12000000-18000000"
                className="h-9 w-full min-w-0 pl-8 font-mono text-sm"
                aria-label="Genomic location or gene search"
              />
            </div>
            <Button htmlType="submit" type="primary" size="small" className="shrink-0">
              Go
            </Button>
          </form>

          {navigationError ? (
            <p role="alert" className="basis-full text-sm text-destructive">
              {t("browser.navigationError")}
            </p>
          ) : null}

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
            <Select
              size="small"
              value={analysisType}
              onChange={(v: string) => setAnalysisType(v as AnalysisType)}
              options={[
                { value: "mutmap", label: "MutMap" },
                { value: "mutmap_plus", label: "MutMap+" },
                { value: "qtl_seq", label: "QTL-seq" },
              ]}
            />
            <Select
              size="small"
              value={displayMode}
              onChange={(v: string) => setDisplayMode(v as TrackDisplayMode)}
              options={[
                { value: "expanded", label: "Expanded" },
                { value: "squished", label: "Squished" },
                { value: "collapsed", label: "Collapsed" },
              ]}
            />
            <Button
              type="text"
              onClick={handleShare}
              aria-label="Share current view"
              icon={shareCopied ? <Check className="size-4 text-primary" /> : <Share2 className="size-4" />}
            />
            <Button
              type="text"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              icon={isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            />
          </div>
        </div>
      </header>

      <main className="jbrowse-container flex-1 p-4">
        {contextError ? (
          <div
            data-testid="jbrowse-unavailable"
            className="flex h-full w-full flex-col items-center justify-center gap-4 bg-muted/20 p-8 text-center"
            role="alert"
          >
            <AlertTriangle className="size-6 text-destructive" aria-hidden />
            <p className="text-sm text-muted-foreground">{contextError}</p>
          </div>
        ) : analysisQuery.isPending && !analysisQuery.data ? (
          <div className="flex flex-col items-center justify-center gap-4 py-12" role="status">
            <Loader2 className="size-8 animate-spin text-primary" aria-hidden />
            <Skeleton.Node active className="h-64! w-full! max-w-3xl! rounded-lg!" />
          </div>
        ) : (
          <GenomeWorkbench
            chromosomes={computed.chromosomes}
            variants={demo.variants}
            windows={computed.windows}
            candidates={computed.candidate_regions}
            genes={demo.genes}
            analysisType={analysisType}
            p95Threshold={computed.summary.p95_threshold}
            p99Threshold={computed.summary.p99_threshold}
            focusRegion={focusRegion}
            displayMode={displayMode}
            visibleTracks={visibleTracks}
            onSelectRegion={(next) => {
              if (!next) {
                setCurrentLocus(undefined);
                setLocusInput("");
              } else {
                const formatted = formatGenomicRegion(next);
                setCurrentLocus(formatted);
                setLocusInput(formatted);
              }
            }}
          />
        )}
      </main>
    </div>
  );
}

export default GenomeShellApp;
