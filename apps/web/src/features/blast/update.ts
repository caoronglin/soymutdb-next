import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import {
  INITIAL_BLAST_FORM,
  type BlastEffect,
  type BlastModel,
  type BlastMsg,
} from "./model";

export function initBlastModel(): UpdateResult<BlastModel, BlastEffect> {
  return [
    {
      form: INITIAL_BLAST_FORM,
      errors: {},
      sseAvailable: false,
      selectedJobId: null,
      resolvingHit: null,
      navigationError: null,
    },
    Cmd.none(),
  ];
}

export function updateBlastModel(
  model: BlastModel,
  msg: BlastMsg,
): UpdateResult<BlastModel, BlastEffect> {
  switch (msg.type) {
    case "EngineChanged":
      return [
        {
          ...model,
          form: { ...model.form, engine: msg.engine, database: "" },
        },
        Cmd.none(),
      ];

    case "ProgramChanged":
      return [
        {
          ...model,
          form: { ...model.form, program: msg.program, database: "" },
        },
        Cmd.none(),
      ];

    case "DatabaseChanged":
      return [
        { ...model, form: { ...model.form, database: msg.database } },
        Cmd.none(),
      ];

    case "SequenceChanged":
      return [
        { ...model, form: { ...model.form, sequence: msg.sequence } },
        Cmd.none(),
      ];

    case "EValueChanged":
      return [
        { ...model, form: { ...model.form, e_value: msg.value } },
        Cmd.none(),
      ];

    case "MaxHitsChanged":
      return [
        { ...model, form: { ...model.form, max_hits: msg.value } },
        Cmd.none(),
      ];

    case "DefaultDatabaseSelected":
      if (model.form.database || !msg.databaseId) {
        return [model, Cmd.none()];
      }
      return [
        { ...model, form: { ...model.form, database: msg.databaseId } },
        Cmd.none(),
      ];

    case "ClearForm":
      return [
        { ...model, form: INITIAL_BLAST_FORM, errors: {} },
        Cmd.none(),
      ];

    case "SubmitRequested":
      return [
        model,
        Cmd.batch<BlastEffect>(
          Cmd.of({ type: "EnsureNotificationPermission" }),
          Cmd.of({ type: "ValidateAndSubmitBlast", form: model.form }),
        ),
      ];

    case "SetFormErrors":
      return [{ ...model, errors: msg.errors }, Cmd.none()];

    case "SubmitSucceeded":
      return [
        {
          ...model,
          errors: {},
          form: { ...model.form, sequence: "" },
        },
        Cmd.none(),
      ];

    case "SseStatusChanged":
      return model.sseAvailable === msg.available
        ? [model, Cmd.none()]
        : [{ ...model, sseAvailable: msg.available }, Cmd.none()];

    case "ToggleJobResults":
      return [
        {
          ...model,
          selectedJobId:
            model.selectedJobId === msg.jobId ? null : msg.jobId,
        },
        Cmd.none(),
      ];

    case "ResetResolutionState":
      if (model.resolvingHit === null && model.navigationError === null) {
        return [model, Cmd.none()];
      }
      return [
        { ...model, resolvingHit: null, navigationError: null },
        Cmd.none(),
      ];

    case "ResolveGenomeBrowser":
      if (model.resolvingHit != null) {
        return [model, Cmd.none()];
      }
      return [
        {
          ...model,
          resolvingHit: msg.hitSubjectId,
          navigationError: null,
        },
        Cmd.of({
          type: "ResolveGenomeBrowserEffect",
          cancelKey: "blast-jbrowse-resolve",
          jobId: msg.jobId,
          hitSubjectId: msg.hitSubjectId,
        }),
      ];

    case "ResolveGenomeBrowserFinished":
      return [
        model.resolvingHit === null
          ? model
          : { ...model, resolvingHit: null },
        Cmd.none(),
      ];

    case "ResolveGenomeBrowserFailed":
      return [
        {
          ...model,
          resolvingHit: null,
          navigationError: msg.message,
        },
        Cmd.none(),
      ];

    case "RetryHits":
      return [model, Cmd.of({ type: "RefetchBlastHits" })];

    case "OpenGeneSearch":
      return [
        model,
        Cmd.of({
          type: "NavigateToGeneSearch",
          geneId: msg.geneId,
          assembly: msg.assembly,
        }),
      ];
  }
}
