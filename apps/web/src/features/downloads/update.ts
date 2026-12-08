import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import {
  MAX_PREVIEW_SIZE,
  isSequenceFile,
  type DownloadsEffect,
  type DownloadsModel,
  type DownloadsMsg,
} from "./model";

export function initDownloadsModel(): UpdateResult<DownloadsModel, DownloadsEffect> {
  return [
    {
      preview: null,
      convert: null,
      exportAssemblyId: undefined,
    },
    Cmd.none(),
  ];
}

export function updateDownloadsModel(
  model: DownloadsModel,
  msg: DownloadsMsg,
): UpdateResult<DownloadsModel, DownloadsEffect> {
  switch (msg.type) {
    case "RequestDownload":
      return [model, Cmd.of({ type: "DownloadArtifact", file: msg.file })];

    case "RequestPreview":
      return [
        model,
        Cmd.of({
          type: "PreparePreview",
          file: msg.file,
          groupFiles: msg.groupFiles,
        }),
      ];

    case "PreviewPrepared":
      return [
        {
          ...model,
          preview: { files: msg.files, index: msg.index },
        },
        Cmd.none(),
      ];

    case "ClosePreview":
      return [{ ...model, preview: null }, Cmd.none()];

    case "RequestConvert":
      if (
        !isSequenceFile(msg.file) ||
        (msg.file.file_size !== null && msg.file.file_size > MAX_PREVIEW_SIZE)
      ) {
        return [model, Cmd.none()];
      }
      return [model, Cmd.of({ type: "FetchSequenceText", file: msg.file })];

    case "ConvertLoaded":
      return [
        {
          ...model,
          convert: { file: msg.file, text: msg.text },
        },
        Cmd.none(),
      ];

    case "CloseConvert":
      return [{ ...model, convert: null }, Cmd.none()];

    case "SelectExportAssembly":
      return [
        { ...model, exportAssemblyId: msg.assemblyId },
        Cmd.none(),
      ];

    case "RetryDownloads":
      return [model, Cmd.of({ type: "RefetchDownloads" })];
  }
}
