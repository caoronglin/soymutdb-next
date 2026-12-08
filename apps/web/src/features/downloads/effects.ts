import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getDownloadFiles,
  getDownloadUrl,
  type DownloadFile,
} from "@soymutdb/api-client";
import type { EffectContext, MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { useSiteContent } from "../../lib/site-content-react";
import { safeExternalUrl } from "../../lib/url-safety";
import { assembliesQueryOptions } from "../../lib/query-options";
import { assemblyOptionLabel } from "../../lib/assembly-selection";
import { SITE_VARIANT } from "../../lib/site-variant";
import { useReleaseId } from "../../lib/release-scope";
import {
  getFileFormat,
  groupDownloadsByCategory,
  type DownloadFileItem,
  type DownloadsEffect,
  type DownloadsModel,
  type DownloadsMsg,
  type DownloadsViewState,
} from "./model";
import { initDownloadsModel, updateDownloadsModel } from "./update";
import { DownloadsView } from "./view";

const downloadsProgram: MvuProgram<
  undefined,
  DownloadsModel,
  DownloadsMsg,
  DownloadsEffect
> = {
  init: () => initDownloadsModel(),
  update: updateDownloadsModel,
};

export function DownloadsPageFeature() {
  const { get } = useSiteContent();
  const releaseId = useReleaseId();

  const { data: files, isLoading, error, refetch } = useQuery({
    queryKey: ["downloads"],
    queryFn: () => getDownloadFiles(),
    staleTime: 60_000,
  });

  const assembliesQuery = useQuery(
    assembliesQueryOptions({ releaseId, siteVariant: SITE_VARIANT }),
  );
  const rawAssemblies = assembliesQuery.data ?? [];

  const refetchRef = React.useRef<() => void>(() => undefined);

  const interpretEffect = React.useCallback(
    async (
      effect: DownloadsEffect,
      ctx: EffectContext<DownloadsMsg>,
    ): Promise<void> => {
      switch (effect.type) {
        case "DownloadArtifact": {
          const openSafe = (candidate: string | undefined) => {
            const url = safeExternalUrl(candidate);
            if (url) window.open(url, "_blank", "noopener,noreferrer");
          };
          try {
            const { url } = await getDownloadUrl(effect.file.id);
            openSafe(url);
          } catch {
            openSafe(effect.file.file_url);
          }
          break;
        }

        case "PreparePreview": {
          const entries = await Promise.all(
            effect.groupFiles.map(async (entry) => {
              let url = safeExternalUrl(entry.file_url) ?? "";
              try {
                const signed = await getDownloadUrl(entry.id);
                url = safeExternalUrl(signed.url) ?? url;
              } catch {
                // Keep catalogue location fallback.
              }
              return {
                name: entry.name,
                url,
                size: entry.file_size ?? 0,
                format: getFileFormat(entry.name),
                visibility: "public" as const,
              };
            }),
          );
          if (ctx.signal.aborted) return;
          ctx.dispatch({
            type: "PreviewPrepared",
            files: entries,
            index: effect.groupFiles.findIndex(
              (entry) => entry.id === effect.file.id,
            ),
          });
          break;
        }

        case "FetchSequenceText": {
          const target = safeExternalUrl(effect.file.file_url);
          if (!target) {
            ctx.dispatch({
              type: "ConvertLoaded",
              file: effect.file,
              text: "",
            });
            return;
          }
          try {
            const response = await fetch(target, { signal: ctx.signal });
            if (!response.ok) throw new Error(String(response.status));
            const text = await response.text();
            if (ctx.signal.aborted) return;
            ctx.dispatch({
              type: "ConvertLoaded",
              file: effect.file,
              text,
            });
          } catch {
            if (ctx.signal.aborted) return;
            ctx.dispatch({
              type: "ConvertLoaded",
              file: effect.file,
              text: "",
            });
          }
          break;
        }

        case "RefetchDownloads":
          refetchRef.current();
          break;
      }
    },
    [],
  );

  const { model, dispatch } = useMvu(
    downloadsProgram,
    interpretEffect,
    undefined,
  );

  React.useEffect(() => {
    refetchRef.current = () => {
      void refetch();
    };
  });

  const exportAssembly = model.exportAssemblyId
    ? rawAssemblies.find(
        (assembly) => String(assembly.id) === model.exportAssemblyId,
      )
    : rawAssemblies.find((assembly) => assembly.is_default);

  const state: DownloadsViewState<DownloadFileItem & DownloadFile> = {
    isLoading,
    isError: Boolean(error),
    groups: groupDownloadsByCategory(files ?? []),
    assemblies: rawAssemblies.map((assembly) => ({
      id: assembly.id,
      name: assembly.name,
      label: assemblyOptionLabel(assembly),
      is_default: assembly.is_default,
    })),
    assembliesLoading: assembliesQuery.isLoading,
    assembliesIsError: assembliesQuery.isError,
    selectedAssembly: exportAssembly
      ? {
          id: exportAssembly.id,
          name: exportAssembly.name,
          is_default: exportAssembly.is_default,
        }
      : undefined,
    preview: model.preview,
    convert: model.convert,
    getContent: get,
  };

  return React.createElement(
    DownloadsView<DownloadFileItem & DownloadFile>,
    {
      state,
      dispatch,
    },
  );
}
