import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  getAdminReleases,
  getStaticPublication,
  listStaticPublicationTargets,
  listStaticPublications,
  requestStaticPublication,
  rollbackStaticPublication,
  type StaticPublication,
  type StaticPublicationTarget,
} from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { App } from "@/lib/antd";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance } from "../../lib/governance-rbac";
import {
  ACTIVE_PUBLICATION_STATUSES,
  canRollbackTarget,
  isPositiveIntegerText,
  isRollbackPending,
  type StaticPublicationRow,
  type StaticPublicationsEffect,
  type StaticPublicationsModel,
  type StaticPublicationsMsg,
  type StaticPublicationsViewState,
} from "./model";
import {
  initStaticPublicationsModel,
  updateStaticPublicationsModel,
} from "./update";
import { StaticPublicationsView } from "./view";

const staticPublicationsProgram: MvuProgram<
  undefined,
  StaticPublicationsModel,
  StaticPublicationsMsg,
  StaticPublicationsEffect
> = {
  init: () => initStaticPublicationsModel(),
  update: updateStaticPublicationsModel,
};

export function StaticPublicationsFeature() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const allowed = canManageGovernance(user?.effectiveRoles, "administrator");

  const invalidate = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "static-publications"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "static-publication-detail"] }),
    ]);
  }, [queryClient]);

  const handlersRef = React.useRef<{
    runRequest: (effect: {
      target: StaticPublicationTarget;
      release_id: number;
      page_definition_version: number | null;
      build_artifact_url: string;
    }) => void;
    runRollback: (effect: { id: number; reason: string }) => void;
    refetchPublications: () => void;
    refetchTargets: () => void;
    refetchDetail: () => void;
  }>({
    runRequest: () => undefined,
    runRollback: () => undefined,
    refetchPublications: () => undefined,
    refetchTargets: () => undefined,
    refetchDetail: () => undefined,
  });

  const interpretEffect = React.useCallback(
    (effect: StaticPublicationsEffect) => {
      switch (effect.type) {
        case "ExecutePublicationRequest":
          handlersRef.current.runRequest({
            target: effect.target as StaticPublicationTarget,
            release_id: effect.releaseId,
            page_definition_version: effect.pageDefinitionVersion,
            build_artifact_url: effect.buildArtifactUrl,
          });
          break;
        case "ExecutePublicationRollback":
          handlersRef.current.runRollback({
            id: effect.publicationId,
            reason: effect.reason,
          });
          break;
        case "RefetchPublications":
          handlersRef.current.refetchPublications();
          break;
        case "RefetchTargets":
          handlersRef.current.refetchTargets();
          break;
        case "RefetchDetail":
          handlersRef.current.refetchDetail();
          break;
      }
    },
    [],
  );

  const { model, dispatch } = useMvu(
    staticPublicationsProgram,
    interpretEffect,
    undefined,
  );

  const detailQuery = useQuery({
    queryKey: ["admin", "static-publication-detail", model.selectedId],
    queryFn: () => {
      if (model.selectedId === null) throw new Error("missing publication");
      return getStaticPublication(model.selectedId);
    },
    enabled: model.selectedId !== null,
    refetchInterval: (query) =>
      query.state.data && isRollbackPending(query.state.data) ? 5_000 : false,
  });

  const targetsQuery = useQuery({
    queryKey: ["admin", "static-publication-targets"],
    queryFn: listStaticPublicationTargets,
    enabled: allowed,
  });

  const releasesQuery = useQuery({
    queryKey: ["admin", "static-publication-releases"],
    queryFn: () => getAdminReleases({ status: "published" }),
    enabled: allowed,
  });

  const publicationsQuery = useQuery({
    queryKey: ["admin", "static-publications"],
    queryFn: () => listStaticPublications({ page: 1, page_size: 100 }),
    enabled: allowed,
    refetchInterval: (query) => {
      const rows = query.state.data?.items ?? [];
      return rows.some(
        (row) =>
          ACTIVE_PUBLICATION_STATUSES.has(row.status) || isRollbackPending(row),
      )
        ? 5_000
        : false;
    },
  });

  const requestMutation = useMutation({
    mutationFn: (body: {
      target: StaticPublicationTarget;
      release_id: number;
      page_definition_version: number | null;
      build_artifact_url: string;
    }) => requestStaticPublication(body),
    onSuccess: async (publication) => {
      dispatch({ type: "RequestSucceeded", publication });
      await invalidate();
      message.success(
        t("admin.staticPublication.requested", {
          defaultValue: "Publication requested.",
        }),
      );
    },
    onError: (cause) => {
      dispatch({
        type: "RequestFailed",
        message: cause instanceof Error ? cause.message : String(cause),
      });
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      rollbackStaticPublication(id, reason),
    onSuccess: async (publication) => {
      dispatch({ type: "RollbackSucceeded", publication });
      await invalidate();
      message.success(
        t("admin.staticPublication.rollbackRequested", {
          defaultValue:
            "Rollback requested. The current deployment remains live until the worker confirms restoration.",
        }),
      );
    },
    onError: (cause) => {
      dispatch({
        type: "RollbackFailed",
        message: cause instanceof Error ? cause.message : String(cause),
      });
    },
  });

  React.useEffect(() => {
    handlersRef.current = {
      runRequest: (body) => requestMutation.mutate(body),
      runRollback: (body) => rollbackMutation.mutate(body),
      refetchPublications: () => {
        void publicationsQuery.refetch();
      },
      refetchTargets: () => {
        void targetsQuery.refetch();
      },
      refetchDetail: () => {
        void detailQuery.refetch();
      },
    };
  });

  const configuredTargets = (targetsQuery.data?.items ?? []).filter(
    (row) => row.is_configured,
  );
  const publications = publicationsQuery.data?.items ?? [];
  const publishedCount = publications.filter(
    (row) => row.status === "published",
  ).length;
  const activeCount = publications.filter((row) =>
    ACTIVE_PUBLICATION_STATUSES.has(row.status),
  ).length;
  const failedCount = publications.filter(
    (row) => row.status === "failed",
  ).length;
  const pageVersionValid =
    model.pageVersion.trim() === "" ||
    isPositiveIntegerText(model.pageVersion.trim());
  const artifactUrlValid = /^(?:https?|file):\/\/\S+$/i.test(
    model.artifactUrl.trim(),
  );
  const canRequest =
    configuredTargets.some((row) => row.target === model.target) &&
    releasesQuery.isSuccess &&
    (releasesQuery.data?.length ?? 0) > 0 &&
    isPositiveIntegerText(model.releaseId) &&
    pageVersionValid &&
    artifactUrlValid &&
    !requestMutation.isPending;

  const targetCatalog = targetsQuery.data?.items ?? [];

  const state: StaticPublicationsViewState<
    StaticPublicationRow & StaticPublication
  > = {
    allowed,
    requestOpen: model.requestOpen,
    target: model.target,
    releaseId: model.releaseId,
    pageVersion: model.pageVersion,
    artifactUrl: model.artifactUrl,
    requestError: model.requestError,
    requestPending: requestMutation.isPending,
    canRequest,
    configuredTargets,
    targetsPending: targetsQuery.isPending,
    targetsError: targetsQuery.isError,
    targetsSuccess: targetsQuery.isSuccess,
    releases: releasesQuery.data ?? [],
    publications,
    publicationsPending: publicationsQuery.isPending,
    publicationsFetching: publicationsQuery.isFetching,
    publicationsError: publicationsQuery.isError,
    publicationsSuccess: publicationsQuery.isSuccess,
    activeCount,
    publishedCount,
    failedCount,
    selected: model.selectedSnapshot as
      | (StaticPublicationRow & StaticPublication)
      | null,
    detail: detailQuery.data,
    detailPending: detailQuery.isPending,
    detailError: detailQuery.isError,
    rollbackTarget: model.rollbackTarget as
      | (StaticPublicationRow & StaticPublication)
      | null,
    rollbackReason: model.rollbackReason,
    rollbackError: model.rollbackError,
    rollbackPendingState: rollbackMutation.isPending,
    canRollbackRow: (row) => canRollbackTarget(row.target, targetCatalog),
  };

  return React.createElement(
    StaticPublicationsView<StaticPublicationRow & StaticPublication>,
    {
      state,
      dispatch,
    },
  );
}
