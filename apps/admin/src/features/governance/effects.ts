import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi } from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { App } from "@/lib/antd";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance, type GovernanceRole } from "../../lib/governance-rbac";
import type {
  BackupSnapshotRow,
  GovernanceEffect,
  GovernanceModel,
  GovernanceModuleKey,
  GovernanceMsg,
  GovernanceViewState,
} from "./model";
import { initGovernanceModel, updateGovernanceModel } from "./update";
import { GovernanceView } from "./view";

const MODULE_ROLE: Record<GovernanceModuleKey, GovernanceRole> = {
  iam: "administrator",
  seedApprovals: "seed_manager",
  ops: "administrator",
  entities: "data_manager",
  tokens: "administrator",
  storage: "administrator",
};

const governanceProgram: MvuProgram<
  GovernanceModuleKey,
  GovernanceModel,
  GovernanceMsg,
  GovernanceEffect
> = {
  init: initGovernanceModel,
  update: updateGovernanceModel,
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export function GovernanceFeature({ module }: { module: GovernanceModuleKey }) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const allowed = canManageGovernance(user?.effectiveRoles, MODULE_ROLE[module]);

  const dispatchRef = React.useRef<(msg: GovernanceMsg) => void>(() => undefined);
  const handlersRef = React.useRef<{
    runEffect: (effect: GovernanceEffect) => void;
    refetchAll: () => void;
  }>({
    runEffect: () => undefined,
    refetchAll: () => undefined,
  });

  const interpretEffect = React.useCallback((effect: GovernanceEffect) => {
    if (effect.type === "ExecuteRefetch") {
      handlersRef.current.refetchAll();
      return;
    }
    if (effect.type === "ExecuteCopyToken") {
      void navigator.clipboard?.writeText(effect.token).then(
        () => message.success(t("common.copied")),
        () => message.error(t("common.copyFailed")),
      );
      return;
    }
    handlersRef.current.runEffect(effect);
  }, [message, t]);

  const { model, dispatch } = useMvu(governanceProgram, interpretEffect, module);
  dispatchRef.current = dispatch;

  const iamUsers = useQuery({
    queryKey: ["admin-governance", "iam"],
    queryFn: () => adminGovernanceApi.iamUsers(),
    enabled: allowed && module === "iam",
  });
  const iamOverview = useQuery({
    queryKey: ["admin-governance", "iam-overview"],
    queryFn: () => adminGovernanceApi.iamOverview(),
    enabled: allowed && module === "iam",
  });

  const seedRequests = useQuery({
    queryKey: ["admin-governance", "seed-requests"],
    queryFn: () => adminGovernanceApi.seedRequests(),
    enabled: allowed && module === "seedApprovals",
  });
  const seedInventory = useQuery({
    queryKey: ["admin-governance", "seed-inventory"],
    queryFn: () => adminGovernanceApi.seedInventory(),
    enabled: allowed && module === "seedApprovals",
  });

  const opsQueue = useQuery({
    queryKey: ["admin-governance", "queue"],
    queryFn: () => adminGovernanceApi.queue(),
    enabled: allowed && module === "ops",
  });
  const opsJobs = useQuery({
    queryKey: ["admin-governance", "jobs", model.opsKind],
    queryFn: () => adminGovernanceApi.jobs(model.opsKind),
    enabled: allowed && module === "ops",
  });
  const opsDatabases = useQuery({
    queryKey: ["admin-governance", "blast-databases"],
    queryFn: () => adminGovernanceApi.blastDatabases(),
    enabled: allowed && module === "ops",
  });

  const entitiesQuery = useQuery({
    queryKey: ["admin-governance", "entities"],
    queryFn: () => adminGovernanceApi.entities(),
    enabled: allowed && module === "entities",
  });

  const tokensQuery = useQuery({
    queryKey: ["admin-governance", "tokens"],
    queryFn: () => adminGovernanceApi.tokens(),
    enabled: allowed && module === "tokens",
  });

  const storageOverview = useQuery({
    queryKey: ["admin-governance", "storage-overview"],
    queryFn: () => adminGovernanceApi.storageOverview(),
    enabled: allowed && module === "storage",
  });
  const storageObjects = useQuery({
    queryKey: ["admin-governance", "storage-objects"],
    queryFn: () => adminGovernanceApi.storageObjects(),
    enabled: allowed && module === "storage",
  });
  const storageBackups = useQuery({
    queryKey: ["admin-governance", "storage-backups"],
    queryFn: () => adminGovernanceApi.storageBackups(),
    enabled: allowed && module === "storage",
  });

  const onActionError = React.useCallback(
    (err: unknown) => {
      message.error(errorMessage(err, t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })));
      dispatchRef.current({ type: "ActionSettled" });
    },
    [message, t],
  );

  const iamCreateMut = useMutation({
    mutationFn: (values: { username: string; email: string; password: string; role: string }) =>
      adminGovernanceApi.iamCreateUser(values),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam-overview"] }),
      ]);
      dispatchRef.current({ type: "ActionSettled", closeModal: "iamCreate" });
    },
    onError: onActionError,
  });

  const iamUpdateMut = useMutation({
    mutationFn: (args: { id: string; changes: Record<string, unknown>; toastKey: string; closeEdit?: boolean }) =>
      adminGovernanceApi.iamUpdateUser(args.id, args.changes),
    onSuccess: async (_res, vars) => {
      message.success(t(vars.toastKey));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam-overview"] }),
      ]);
      dispatchRef.current({ type: "ActionSettled", closeModal: vars.closeEdit ? "iamEdit" : undefined });
    },
    onError: onActionError,
  });

  const iamResetMut = useMutation({
    mutationFn: (args: { id: string; password: string }) =>
      adminGovernanceApi.iamResetPassword(args.id, args.password),
    onSuccess: async () => {
      message.success(t("admin.governance.passwordReset"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam"] });
      dispatchRef.current({ type: "ActionSettled", closeModal: "iamReset" });
    },
    onError: onActionError,
  });

  const seedDecisionMut = useMutation({
    mutationFn: (args: { id: string; decision: "approve" | "reject" }) =>
      adminGovernanceApi.seedDecision(args.id, args.decision),
    onSuccess: async () => {
      message.success(t("admin.governance.decided"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "seed-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "seed-inventory"] }),
      ]);
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  const cancelJobMut = useMutation({
    mutationFn: (id: string) => adminGovernanceApi.cancelAnalysisJob(id),
    onSuccess: async () => {
      message.success(t("admin.governance.cancelled"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "jobs"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "queue"] }),
      ]);
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  const toggleBlastMut = useMutation({
    mutationFn: (args: { id: number; active: boolean }) =>
      adminGovernanceApi.toggleBlastDatabase(args.id, args.active),
    onSuccess: async () => {
      message.success(t("admin.governance.toggled"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "blast-databases"] });
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  const entityVisibilityMut = useMutation({
    mutationFn: (args: { id: number; isPublic: boolean }) =>
      adminGovernanceApi.setEntityVisibility(args.id, args.isPublic),
    onSuccess: async () => {
      message.success(t("admin.governance.updated"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "entities"] });
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  const tokenCreateMut = useMutation({
    mutationFn: (args: { name: string; scopes: string[] }) =>
      adminGovernanceApi.createToken(args.name, args.scopes),
    onSuccess: async (res) => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "tokens"] });
      dispatchRef.current({ type: "TokenCreated", token: res.token });
    },
    onError: onActionError,
  });

  const tokenRevokeMut = useMutation({
    mutationFn: (id: string) => adminGovernanceApi.revokeToken(id),
    onSuccess: async () => {
      message.success(t("admin.governance.revoked"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "tokens"] });
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  const storageStatusMut = useMutation({
    mutationFn: (args: { id: string; status: "ready" | "archived" }) =>
      adminGovernanceApi.setStorageObjectStatus(args.id, args.status),
    onSuccess: async (_res, vars) => {
      message.success(t(vars.status === "archived" ? "admin.governance.archived" : "admin.governance.restored"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "storage-objects"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-governance", "storage-overview"] }),
      ]);
      dispatchRef.current({ type: "ActionSettled" });
    },
    onError: onActionError,
  });

  handlersRef.current = {
    runEffect: (effect) => {
      switch (effect.type) {
        case "ExecuteIamCreate":
          iamCreateMut.mutate(effect.values);
          break;
        case "ExecuteIamUpdate":
          iamUpdateMut.mutate(effect);
          break;
        case "ExecuteIamResetPassword":
          iamResetMut.mutate({ id: effect.id, password: effect.password });
          break;
        case "ExecuteSeedDecision":
          seedDecisionMut.mutate({ id: effect.id, decision: effect.decision });
          break;
        case "ExecuteCancelJob":
          cancelJobMut.mutate(effect.id);
          break;
        case "ExecuteToggleBlastDb":
          toggleBlastMut.mutate({ id: effect.id, active: effect.active });
          break;
        case "ExecuteEntityVisibility":
          entityVisibilityMut.mutate({ id: effect.id, isPublic: effect.isPublic });
          break;
        case "ExecuteTokenCreate":
          tokenCreateMut.mutate({ name: effect.name, scopes: effect.scopes });
          break;
        case "ExecuteTokenRevoke":
          tokenRevokeMut.mutate(effect.id);
          break;
        case "ExecuteStorageStatus":
          storageStatusMut.mutate({ id: effect.id, status: effect.status });
          break;
        default:
          break;
      }
    },
    refetchAll: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-governance"] });
    },
  };

  const viewState: GovernanceViewState = {
    allowed,
    iam: {
      users: { data: iamUsers.data, isLoading: iamUsers.isLoading, error: iamUsers.error, refetch: iamUsers.refetch },
      overview: { data: iamOverview.data, isLoading: iamOverview.isLoading, error: iamOverview.error, refetch: iamOverview.refetch },
    },
    seedApprovals: {
      requests: { data: seedRequests.data, isLoading: seedRequests.isLoading, error: seedRequests.error, refetch: seedRequests.refetch },
      inventory: { data: seedInventory.data, isLoading: seedInventory.isLoading, error: seedInventory.error, refetch: seedInventory.refetch },
    },
    ops: {
      queue: { data: opsQueue.data, isLoading: opsQueue.isLoading, error: opsQueue.error, refetch: opsQueue.refetch },
      jobs: { data: opsJobs.data, isLoading: opsJobs.isLoading, error: opsJobs.error, refetch: opsJobs.refetch },
      databases: { data: opsDatabases.data, isLoading: opsDatabases.isLoading, error: opsDatabases.error, refetch: opsDatabases.refetch },
    },
    entities: {
      entities: { data: entitiesQuery.data, isLoading: entitiesQuery.isLoading, error: entitiesQuery.error, refetch: entitiesQuery.refetch },
    },
    tokens: {
      tokens: { data: tokensQuery.data, isLoading: tokensQuery.isLoading, error: tokensQuery.error, refetch: tokensQuery.refetch },
    },
    storage: {
      overview: { data: storageOverview.data, isLoading: storageOverview.isLoading, error: storageOverview.error, refetch: storageOverview.refetch },
      objects: { data: storageObjects.data, isLoading: storageObjects.isLoading, error: storageObjects.error, refetch: storageObjects.refetch },
      backups: {
        data: storageBackups.data
          ? {
              configured: storageBackups.data.configured,
              items: storageBackups.data.items as BackupSnapshotRow[],
              detail: storageBackups.data.detail,
            }
          : undefined,
        isLoading: storageBackups.isLoading,
        error: storageBackups.error,
        refetch: storageBackups.refetch,
      },
    },
  };

  return React.createElement(GovernanceView, { model, dispatch, viewState });
}
