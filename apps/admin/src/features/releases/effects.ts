import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getActiveRelease,
  getAdminReleaseDetail,
  getAdminReleases,
  getRelease,
  getReleases,
  type AdminReleaseDetail,
  type ReleaseDetail,
} from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance } from "../../lib/governance-rbac";
import { ReleaseActions } from "../../routes/releases/release-actions";
import { ReleaseCreateDialog } from "../../routes/releases/release-create-dialog";
import {
  readActiveReleaseId,
  toReleaseRow,
  toReleaseRows,
  type ReleaseRow,
} from "../../routes/releases/release-rows";
import type { ReleasesEffect, ReleasesModel, ReleasesMsg, ReleasesViewState } from "./model";
import { initReleasesModel, updateReleasesModel } from "./update";
import { ReleasesView } from "./view";

const releasesProgram: MvuProgram<undefined, ReleasesModel, ReleasesMsg, ReleasesEffect> = {
  init: () => initReleasesModel(),
  update: updateReleasesModel,
};

export function ReleasesFeature() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManageReleases = canManageGovernance(user?.effectiveRoles, "administrator");

  const handlersRef = React.useRef<{
    refetchReleases: () => void;
    refetchActive: () => void;
    refetchDetail: () => void;
    invalidateList: () => void;
  }>({
    refetchReleases: () => undefined,
    refetchActive: () => undefined,
    refetchDetail: () => undefined,
    invalidateList: () => undefined,
  });

  const interpretEffect = React.useCallback((effect: ReleasesEffect) => {
    switch (effect.type) {
      case "RefetchReleases":
        handlersRef.current.refetchReleases();
        break;
      case "RefetchActiveRelease":
        handlersRef.current.refetchActive();
        break;
      case "RefetchReleaseDetail":
        handlersRef.current.refetchDetail();
        break;
      case "InvalidateReleaseList":
        handlersRef.current.invalidateList();
        break;
    }
  }, []);

  const { model, dispatch } = useMvu(releasesProgram, interpretEffect, undefined);

  const query = useQuery({
    queryKey: ["admin", "release-list", canManageReleases ? "internal" : "external"],
    queryFn: () => (canManageReleases ? getAdminReleases() : getReleases()),
  });

  const activeQuery = useQuery({
    queryKey: ["admin", "active-release"],
    queryFn: () => getActiveRelease(),
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "release-detail", model.selectedId, canManageReleases ? "internal" : "external"],
    queryFn: async (): Promise<AdminReleaseDetail | ReleaseDetail> =>
      canManageReleases
        ? getAdminReleaseDetail(model.selectedId as string)
        : getRelease(model.selectedId as string),
    enabled: Boolean(model.selectedId),
  });

  handlersRef.current = {
    refetchReleases: () => {
      void query.refetch();
    },
    refetchActive: () => {
      void activeQuery.refetch();
    },
    refetchDetail: () => {
      void detailQuery.refetch();
    },
    invalidateList: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "release-list"] });
    },
  };

  const activeReleaseId = readActiveReleaseId(activeQuery.data);
  const releases = React.useMemo(
    () => toReleaseRows(query.data, activeReleaseId),
    [query.data, activeReleaseId],
  );
  const selectedRaw = query.data?.find((release) => String(release.id) === model.selectedId);
  const detail = toReleaseRow({ ...(selectedRaw ?? {}), ...(detailQuery.data ?? {}) }, activeReleaseId);
  const adminDetail = canManageReleases
    ? (detailQuery.data as AdminReleaseDetail | undefined)
    : undefined;

  const viewState: ReleasesViewState = {
    canManageReleases,
    listPending: query.isPending,
    listFetching: query.isFetching,
    listError: query.isError,
    activeFetching: activeQuery.isFetching,
    activeError: activeQuery.isError,
    detailPending: detailQuery.isPending,
    detailFetching: detailQuery.isFetching,
    detailError: detailQuery.isError,
    releases,
    detail,
    adminDetail,
  };

  const renderActions = React.useCallback(
    (release: ReleaseRow, rollbackDisabled: boolean) =>
      React.createElement(ReleaseActions, { release, rollbackDisabled }),
    [],
  );

  const createDialog = React.createElement(ReleaseCreateDialog, {
    open: model.createOpen,
    onClose: () => dispatch({ type: "OpenCreate", open: false }),
    onCreated: () => dispatch({ type: "ReleaseCreated" }),
  });

  return React.createElement(ReleasesView, {
    model,
    dispatch,
    viewState,
    renderActions,
    createDialog,
  });
}
