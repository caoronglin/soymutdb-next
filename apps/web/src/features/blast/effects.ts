import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  BLAST_PROGRAMS,
  BLAST_PROGRAM_COMPATIBILITY,
  blastDownloadLink,
  blastEngineLabel,
  compatibleBlastDatabases,
  getBlastDatabases,
  getBlastHits,
  getBlastJobs,
  hasCompatibleBlastQueryAlphabet,
  resolveBlastHitGenomeTarget,
  submitBlastJob,
  validateBlastFastaStructure,
  type BlastHit,
  type BlastJob,
  type BlastProgram,
} from "@soymutdb/api-client";
import type { EffectContext, MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { z } from "zod";
import { useSiteContent } from "../../lib/site-content-react";
import { grantsResearcher, useCurrentUser } from "../../lib/use-current-user";
import { resolveAppUrl } from "../../lib/deployment";
import { openJobEventStream } from "../../lib/job-event-stream";
import { useReleaseId } from "../../lib/release-scope";
import {
  ensurePermission,
  showNotification,
} from "../../lib/use-browser-notifications";
import {
  BLAST_ACTIVE_STATUSES,
  BLAST_POLL_INTERVAL_MS,
  contextForBlastJob,
  fastaHeaderId,
  type BlastEffect,
  type BlastFormState,
  type BlastModel,
  type BlastMsg,
  type BlastProvenanceRow,
  type BlastViewState,
} from "./model";
import { initBlastModel, updateBlastModel } from "./update";
import { BlastView } from "./view";

function makeBlastSchema(
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  return z.object({
    program: z.string().min(1, t("blast.validation.programRequired")),
    database: z.string().min(1, t("blast.validation.databaseRequired")),
    sequence: z.string().trim().min(10, t("blast.validation.sequenceTooShort")),
    e_value: z
      .number()
      .gt(0, t("blast.validation.eValueRange"))
      .max(1000, t("blast.validation.eValueRange"))
      .default(1e-5),
    max_hits: z
      .number()
      .int(t("blast.validation.maxHitsRange"))
      .min(1, t("blast.validation.maxHitsRange"))
      .max(500, t("blast.validation.maxHitsRange"))
      .default(50),
  });
}

const blastProgram: MvuProgram<undefined, BlastModel, BlastMsg, BlastEffect> = {
  init: () => initBlastModel(),
  update: updateBlastModel,
};

export function BlastPageFeature() {
  const { t } = useTranslation();
  const { get } = useSiteContent();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const currentRelease = useReleaseId();
  const { user, isLoading: currentUserLoading } = useCurrentUser();
  const isSignedIn = user != null;
  const canSubmit = user != null && grantsResearcher(user);

  const handlersRef = React.useRef<{
    validateAndSubmit: (
      form: BlastFormState,
      dispatch: (msg: BlastMsg) => void,
    ) => void;
    resolveJobById: (jobId: string) => BlastJob | undefined;
    refetchHits: () => void;
    activeJobId: string | null;
    navigate: typeof navigate;
    t: typeof t;
  }>({
    validateAndSubmit: () => undefined,
    resolveJobById: () => undefined,
    refetchHits: () => undefined,
    activeJobId: null,
    navigate,
    t,
  });

  const interpretEffect = React.useCallback(
    async (
      effect: BlastEffect,
      ctx: EffectContext<BlastMsg>,
    ): Promise<void> => {
      switch (effect.type) {
        case "EnsureNotificationPermission":
          void ensurePermission();
          break;

        case "ValidateAndSubmitBlast":
          handlersRef.current.validateAndSubmit(effect.form, ctx.dispatch);
          break;

        case "ResolveGenomeBrowserEffect": {
          const job = handlersRef.current.resolveJobById(effect.jobId);
          if (!job) {
            ctx.dispatch({ type: "ResolveGenomeBrowserFinished" });
            return;
          }
          try {
            const target = await resolveBlastHitGenomeTarget(
              job,
              effect.hitSubjectId,
            );
            if (
              ctx.signal.aborted ||
              handlersRef.current.activeJobId !== effect.jobId
            ) {
              return;
            }
            if (!target) {
              ctx.dispatch({
                type: "ResolveGenomeBrowserFailed",
                message: handlersRef.current.t("blast.jbrowse.unavailable"),
              });
              return;
            }
            await handlersRef.current.navigate({
              to: "/browser",
              search: target,
            });
            if (
              ctx.signal.aborted ||
              handlersRef.current.activeJobId !== effect.jobId
            ) {
              return;
            }
            ctx.dispatch({ type: "ResolveGenomeBrowserFinished" });
          } catch {
            if (
              ctx.signal.aborted ||
              handlersRef.current.activeJobId !== effect.jobId
            ) {
              return;
            }
            ctx.dispatch({
              type: "ResolveGenomeBrowserFailed",
              message: handlersRef.current.t("blast.jbrowse.resolveFailed"),
            });
          }
          break;
        }

        case "RefetchBlastHits":
          handlersRef.current.refetchHits();
          break;

        case "NavigateToGeneSearch":
          void handlersRef.current.navigate({
            to: "/search/genes",
            search: { q: effect.geneId, assembly: effect.assembly, run: true },
          });
          break;
      }
    },
    [],
  );

  const { model, dispatch } = useMvu(blastProgram, interpretEffect, undefined);

  const databasesQuery = useQuery({
    queryKey: ["blast-databases"],
    queryFn: getBlastDatabases,
    staleTime: 30 * 60 * 1000,
  });
  const databases = React.useMemo(
    () => databasesQuery.data ?? [],
    [databasesQuery.data],
  );
  const activeDatabases = compatibleBlastDatabases(
    databases,
    model.form.engine,
    model.form.program,
  );
  const selectedDatabase = activeDatabases.find(
    (item) => String(item.id) === model.form.database,
  );

  React.useEffect(() => {
    if (model.form.database) return;
    const active = compatibleBlastDatabases(
      databasesQuery.data ?? [],
      model.form.engine,
      model.form.program,
    );
    if (active.length === 0) return;
    const defaultDb =
      active.find((d) => d.is_default) ??
      active.find((d) => d.assembly_is_default) ??
      active[0];
    if (defaultDb) {
      dispatch({
        type: "DefaultDatabaseSelected",
        databaseId: String(defaultDb.id),
      });
    }
  }, [
    databasesQuery.data,
    dispatch,
    model.form.database,
    model.form.engine,
    model.form.program,
  ]);

  const jobsQuery = useQuery({
    queryKey: ["blast-jobs"],
    queryFn: () => getBlastJobs({ page: 1, page_size: 5 }),
    staleTime: 30_000,
    enabled: isSignedIn,
    refetchInterval: (query) => {
      if (model.sseAvailable) return false;
      const items = query.state.data?.items ?? [];
      return items.some((job) => BLAST_ACTIVE_STATUSES.has(job.status))
        ? BLAST_POLL_INTERVAL_MS
        : false;
    },
  });

  React.useEffect(() => {
    if (!isSignedIn) {
      dispatch({ type: "SseStatusChanged", available: false });
      return;
    }
    let disposed = false;
    let stream: EventSource | null = null;

    openJobEventStream()
      .then((opened) => {
        if (disposed) {
          opened.close();
          return;
        }
        stream = opened;
        stream.addEventListener("open", () =>
          dispatch({ type: "SseStatusChanged", available: true }),
        );
        stream.addEventListener("job_update", (event) => {
          try {
            const update = JSON.parse((event as MessageEvent).data) as {
              job_type?: string;
            };
            if (update.job_type === "blast") {
              void queryClient.invalidateQueries({ queryKey: ["blast-jobs"] });
            }
          } catch {
            // Malformed frame — ignore; polling fallback remains active.
          }
        });
        stream.onerror = () => {
          stream?.close();
          dispatch({ type: "SseStatusChanged", available: false });
        };
      })
      .catch(() => {
        dispatch({ type: "SseStatusChanged", available: false });
      });

    return () => {
      disposed = true;
      stream?.close();
      dispatch({ type: "SseStatusChanged", available: false });
    };
  }, [dispatch, isSignedIn, queryClient]);

  const prevJobStatus = React.useRef<Map<string, string>>(new Map());
  React.useEffect(() => {
    const items = jobsQuery.data?.items ?? [];
    for (const job of items) {
      const prev = prevJobStatus.current.get(job.id);
      prevJobStatus.current.set(job.id, job.status);
      if (prev && prev !== "completed" && job.status === "completed") {
        showNotification(
          t("notifications.blastCompleted"),
          `${job.program} · ${job.database}`,
        );
      }
    }
  }, [jobsQuery.data, t]);

  const submitMutation = useMutation({
    mutationFn: submitBlastJob,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["blast-jobs"] });
      dispatch({ type: "SubmitSucceeded" });
    },
  });

  const jobs = React.useMemo(
    () => jobsQuery.data?.items ?? [],
    [jobsQuery.data?.items],
  );
  const selectedJob = model.selectedJobId
    ? jobs.find((item) => item.id === model.selectedJobId) ?? null
    : null;
  const activeJob =
    model.selectedJobId != null
      ? selectedJob
      : jobs[0] ?? null;

  const hitsQuery = useQuery({
    queryKey: ["blast-hits", activeJob?.id],
    queryFn: async () => getBlastHits(activeJob!.id, { limit: 100, offset: 0 }),
    enabled: activeJob != null && activeJob.status === "completed",
    staleTime: 60_000,
  });

  React.useEffect(() => {
    dispatch({ type: "ResetResolutionState" });
  }, [dispatch, activeJob?.id]);

  React.useEffect(() => {
    handlersRef.current = {
      validateAndSubmit: (form, targetDispatch) => {
        if (form.engine === "diamond" && form.program !== "blastp") {
          targetDispatch({
            type: "SetFormErrors",
            errors: { program: t("blastSearch.incompatible") },
          });
          return;
        }
        const parsed = makeBlastSchema(t).safeParse({
          program: form.program,
          database: form.database,
          sequence: form.sequence,
          e_value: Number(form.e_value),
          max_hits: Number(form.max_hits),
        });
        if (!parsed.success) {
          const fieldErrors: Record<string, string> = {};
          for (const issue of parsed.error.issues) {
            fieldErrors[issue.path[0] as string] = issue.message;
          }
          const inRange =
            Number.isFinite(Number(form.e_value)) &&
            Number(form.e_value) > 0 &&
            Number(form.e_value) <= 1000 &&
            Number.isInteger(Number(form.max_hits)) &&
            Number(form.max_hits) >= 1 &&
            Number(form.max_hits) <= 500;
          if (!inRange) {
            delete fieldErrors.e_value;
            delete fieldErrors.max_hits;
            fieldErrors.parameters = t("blastSearch.invalidParameters");
          }
          targetDispatch({ type: "SetFormErrors", errors: fieldErrors });
          return;
        }
        if (!hasCompatibleBlastQueryAlphabet(parsed.data.sequence, form.program)) {
          targetDispatch({
            type: "SetFormErrors",
            errors: { sequence: t("blastSearch.invalidAlphabet") },
          });
          return;
        }
        const fastaError = validateBlastFastaStructure(parsed.data.sequence);
        if (fastaError) {
          targetDispatch({
            type: "SetFormErrors",
            errors: { sequence: t(`blastSearch.fasta.${fastaError}`) },
          });
          return;
        }
        targetDispatch({ type: "SetFormErrors", errors: {} });
        const selected = activeDatabases.find(
          (d) => String(d.id) === parsed.data.database,
        );
        if (!selected) {
          targetDispatch({
            type: "SetFormErrors",
            errors: { database: t("blast.noDatabases") },
          });
          return;
        }
        submitMutation.mutate({
          ...parsed.data,
          program: parsed.data.program as BlastProgram,
          engine: form.engine,
          database: selected.name ?? parsed.data.database,
        });
      },
      resolveJobById: (jobId) => jobs.find((item) => item.id === jobId),
      refetchHits: () => {
        void hitsQuery.refetch();
      },
      activeJobId: activeJob?.id ?? null,
      navigate,
      t,
    };
  });

  const provenanceItems: BlastProvenanceRow[] = selectedDatabase
    ? (
        [
          ["blast.assembly", selectedDatabase.assembly_name],
          [
            "search.releaseLabel",
            selectedDatabase.release_id == null
              ? null
              : String(selectedDatabase.release_id),
          ],
          ["blast.annotation", selectedDatabase.annotation_version],
          ["blast.dbType", selectedDatabase.db_type],
          ["blast.license", selectedDatabase.license],
        ] as const
      )
        .filter(([, value]) => value != null && value !== "")
        .map(([labelKey, value]) => ({
          key: labelKey,
          labelKey,
          value: String(value),
        }))
    : [];

  const activeContext = activeJob ? contextForBlastJob(activeJob) : null;
  const hitsDownload = activeJob
    ? blastDownloadLink(hitsQuery.data?.download_url, activeJob)
    : null;

  const state: BlastViewState<BlastHit> = {
    form: model.form,
    errors: model.errors,
    currentUserLoading,
    isSignedIn,
    canSubmit,
    isSubmitting: submitMutation.isPending,
    submitErrorMessage: submitMutation.isError
      ? (submitMutation.error as Error).message
      : undefined,
    loginHref: resolveAppUrl(import.meta.env.BASE_URL, "/login"),
    queryAlphabet: BLAST_PROGRAM_COMPATIBILITY[model.form.program].query,
    engineOptions: [
      { value: "ncbi_blast", label: t("blastSearch.engineNcbi") },
      {
        value: "diamond",
        label: t("blastSearch.engineDiamondBlastp"),
        disabled: model.form.program !== "blastp",
      },
    ],
    programOptions: BLAST_PROGRAMS.filter(
      (item) => model.form.engine === "ncbi_blast" || item.id === "blastp",
    ).map((item) => ({ value: item.id, label: item.label })),
    databasesLoading: databasesQuery.isLoading,
    databaseOptions: activeDatabases.map((d) => ({
      value: String(d.id),
      label: d.name,
      assemblyName: d.assembly_name,
      assemblyIsDefault: Boolean(d.assembly_is_default),
    })),
    provenanceItems,
    jobsLoading: jobsQuery.isLoading,
    jobs: jobs.map((job) => ({
      ...job,
      engineLabel: blastEngineLabel(job.engine, t("blastSearch.engineUnknown")),
      isActive: activeJob?.id === job.id,
    })),
    activeJob,
    activeContext,
    currentRelease,
    hitsDownload,
    inputSequenceId: activeJob
      ? fastaHeaderId(activeJob.query_sequence)
      : undefined,
    hitsLoading: hitsQuery.isLoading,
    hitsFetching: hitsQuery.isFetching,
    hitsIsError: hitsQuery.isError,
    hits: hitsQuery.data?.items ?? [],
    resolvingHit: model.resolvingHit,
    navigationError: model.navigationError,
    getContent: get,
  };

  return React.createElement(BlastView<BlastHit>, { state, dispatch });
}
