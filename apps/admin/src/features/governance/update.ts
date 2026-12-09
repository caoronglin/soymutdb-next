import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type {
  GovernanceEffect,
  GovernanceModel,
  GovernanceModuleKey,
  GovernanceMsg,
} from "./model";

export function initGovernanceModel(
  module: GovernanceModuleKey,
): UpdateResult<GovernanceModel, GovernanceEffect> {
  return [
    {
      module,
      search: "",
      opsKind: "analysis",
      pendingId: null,
      iamCreateOpen: false,
      iamEditUser: null,
      iamResetUser: null,
      tokenCreateOpen: false,
      createdToken: null,
    },
    Cmd.none(),
  ];
}

export function updateGovernanceModel(
  model: GovernanceModel,
  msg: GovernanceMsg,
): UpdateResult<GovernanceModel, GovernanceEffect> {
  switch (msg.type) {
    case "SearchChanged":
      return [{ ...model, search: msg.value }, Cmd.none()];

    case "OpsKindChanged":
      return [{ ...model, opsKind: msg.kind }, Cmd.none()];

    case "OpenIamCreate":
      return [{ ...model, iamCreateOpen: msg.open }, Cmd.none()];

    case "OpenIamEditRole":
      return [{ ...model, iamEditUser: msg.user }, Cmd.none()];

    case "OpenIamResetPassword":
      return [{ ...model, iamResetUser: msg.user }, Cmd.none()];

    case "SubmitIamCreate":
      return [
        { ...model, pendingId: "__create__" },
        Cmd.of({ type: "ExecuteIamCreate", values: msg.values }),
      ];

    case "SubmitIamUpdateRole":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({
          type: "ExecuteIamUpdate",
          id: msg.id,
          changes: { role: msg.role },
          toastKey: "admin.governance.updated",
          closeEdit: true,
        }),
      ];

    case "ToggleIamActive":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({
          type: "ExecuteIamUpdate",
          id: msg.id,
          changes: { is_active: msg.isActive },
          toastKey: "admin.governance.updated",
        }),
      ];

    case "SubmitIamResetPassword":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({ type: "ExecuteIamResetPassword", id: msg.id, password: msg.password }),
      ];

    case "SubmitSeedDecision":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({ type: "ExecuteSeedDecision", id: msg.id, decision: msg.decision }),
      ];

    case "CancelAnalysisJob":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({ type: "ExecuteCancelJob", id: msg.id }),
      ];

    case "ToggleBlastDatabase":
      return [
        { ...model, pendingId: `db:${msg.id}` },
        Cmd.of({ type: "ExecuteToggleBlastDb", id: msg.id, active: msg.active }),
      ];

    case "SetEntityVisibility":
      return [
        { ...model, pendingId: `entity:${msg.id}` },
        Cmd.of({ type: "ExecuteEntityVisibility", id: msg.id, isPublic: msg.isPublic }),
      ];

    case "OpenTokenCreate":
      return [{ ...model, tokenCreateOpen: msg.open }, Cmd.none()];

    case "SubmitTokenCreate":
      return [
        { ...model, pendingId: "__create__" },
        Cmd.of({ type: "ExecuteTokenCreate", name: msg.name, scopes: msg.scopes }),
      ];

    case "RevokeToken":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({ type: "ExecuteTokenRevoke", id: msg.id }),
      ];

    case "TokenCreated":
      return [
        { ...model, createdToken: msg.token, tokenCreateOpen: false, pendingId: null },
        Cmd.none(),
      ];

    case "CopyToken":
      return [model, Cmd.of({ type: "ExecuteCopyToken", token: msg.token })];

    case "SetStorageStatus":
      return [
        { ...model, pendingId: msg.id },
        Cmd.of({ type: "ExecuteStorageStatus", id: msg.id, status: msg.status }),
      ];

    case "ActionSettled":
      return [
        {
          ...model,
          pendingId: null,
          iamCreateOpen: msg.closeModal === "iamCreate" ? false : model.iamCreateOpen,
          iamEditUser: msg.closeModal === "iamEdit" ? null : model.iamEditUser,
          iamResetUser: msg.closeModal === "iamReset" ? null : model.iamResetUser,
          tokenCreateOpen: msg.closeModal === "tokenCreate" ? false : model.tokenCreateOpen,
        },
        Cmd.none(),
      ];

    case "RefetchModule":
      return [model, Cmd.of({ type: "ExecuteRefetch" })];
  }
}
