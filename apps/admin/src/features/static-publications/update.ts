import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type {
  StaticPublicationsEffect,
  StaticPublicationsModel,
  StaticPublicationsMsg,
} from "./model";

export function initStaticPublicationsModel(): UpdateResult<
  StaticPublicationsModel,
  StaticPublicationsEffect
> {
  return [
    {
      requestOpen: false,
      target: "local",
      releaseId: "",
      pageVersion: "",
      artifactUrl: "",
      requestError: null,
      selectedId: null,
      selectedSnapshot: null,
      rollbackTarget: null,
      rollbackReason: "",
      rollbackError: null,
    },
    Cmd.none(),
  ];
}

export function updateStaticPublicationsModel(
  model: StaticPublicationsModel,
  msg: StaticPublicationsMsg,
): UpdateResult<StaticPublicationsModel, StaticPublicationsEffect> {
  switch (msg.type) {
    case "OpenRequestModal":
      return [{ ...model, requestOpen: true }, Cmd.none()];

    case "CloseRequestModal":
      return [{ ...model, requestOpen: false }, Cmd.none()];

    case "SetTarget":
      return [{ ...model, target: msg.target }, Cmd.none()];

    case "SetReleaseId":
      return [{ ...model, releaseId: msg.releaseId }, Cmd.none()];

    case "SetPageVersion":
      return [{ ...model, pageVersion: msg.pageVersion }, Cmd.none()];

    case "SetArtifactUrl":
      return [{ ...model, artifactUrl: msg.artifactUrl }, Cmd.none()];

    case "SubmitRequest":
      return [
        { ...model, requestError: null },
        Cmd.of({
          type: "ExecutePublicationRequest",
          target: model.target,
          releaseId: Number(model.releaseId),
          pageDefinitionVersion: model.pageVersion.trim()
            ? Number(model.pageVersion)
            : null,
          buildArtifactUrl: model.artifactUrl.trim(),
        }),
      ];

    case "RequestSucceeded":
      return [
        {
          ...model,
          requestOpen: false,
          requestError: null,
          selectedId: msg.publication.id,
          selectedSnapshot: msg.publication,
        },
        Cmd.none(),
      ];

    case "RequestFailed":
      return [{ ...model, requestError: msg.message }, Cmd.none()];

    case "SelectPublication":
      return [
        {
          ...model,
          selectedId: msg.publication.id,
          selectedSnapshot: msg.publication,
        },
        Cmd.none(),
      ];

    case "CloseDetail":
      return [
        { ...model, selectedId: null, selectedSnapshot: null },
        Cmd.none(),
      ];

    case "OpenRollbackModal":
      if (!msg.rollbackSupported) {
        return [model, Cmd.none()];
      }
      return [
        {
          ...model,
          rollbackTarget: msg.publication,
          rollbackReason: "",
          rollbackError: null,
        },
        Cmd.none(),
      ];

    case "CloseRollbackModal":
      return [{ ...model, rollbackTarget: null }, Cmd.none()];

    case "SetRollbackReason":
      return [{ ...model, rollbackReason: msg.reason }, Cmd.none()];

    case "SubmitRollback":
      if (
        !msg.rollbackSupported ||
        model.rollbackTarget === null ||
        model.rollbackReason.trim().length === 0
      ) {
        return [model, Cmd.none()];
      }
      return [
        { ...model, rollbackError: null },
        Cmd.of({
          type: "ExecutePublicationRollback",
          publicationId: model.rollbackTarget.id,
          reason: model.rollbackReason.trim(),
        }),
      ];

    case "RollbackSucceeded":
      return [
        {
          ...model,
          rollbackTarget: null,
          rollbackReason: "",
          rollbackError: null,
          selectedId: msg.publication.id,
          selectedSnapshot: msg.publication,
        },
        Cmd.none(),
      ];

    case "RollbackFailed":
      return [{ ...model, rollbackError: msg.message }, Cmd.none()];

    case "RefreshPublications":
      return [model, Cmd.of({ type: "RefetchPublications" })];

    case "RetryTargets":
      return [model, Cmd.of({ type: "RefetchTargets" })];

    case "RetryDetail":
      return [model, Cmd.of({ type: "RefetchDetail" })];
  }
}
