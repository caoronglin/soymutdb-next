import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { capabilitiesApi, http } from "@soymutdb/api-client";
import { resolveFeatureState } from "../../lib/capability-state";
import {
  buildImportSubmission,
  createImportIdempotencyKey,
  describeImportIntent,
  parseDataSetId,
  parseModuleReleaseId,
  resolveIdempotencyKey,
  validateModuleImport,
  type ImportSubmission,
} from "../../lib/import-submission";
import {
  describeUploadSource,
  fetchModulePreview,
  uploadModuleFile,
  type ModulePreviewResult,
  type UploadedObject,
} from "../../lib/module-import-upload";

export const IMPORT_TYPE = "module_tsv" as const;
export const ACCEPTED_EXTENSIONS = ".tsv,.txt,.csv,.xlsx";
export const STEP_IDS = ["source", "file", "inspect", "review"] as const;
export type SourceMode = "local" | "s3";

export function useImportWizard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [moduleKey, setModuleKey] = useState("genes");
  const [dataSetId, setDataSetId] = useState("1");
  const [releaseId, setReleaseId] = useState("");
  const [sourceMode, setSourceMode] = useState<SourceMode>("local");
  const [file, setFile] = useState<File | null>(null);
  const [filename, setFilename] = useState("");
  const [filePath, setFilePath] = useState("");
  const [checksum, setChecksum] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<ModulePreviewResult | { status: "checking" } | null>(null);
  const previewRequestToken = useRef(0);
  const [idempotencyKey, setIdempotencyKey] = useState(createImportIdempotencyKey);
  const idempotencyIntentRef = useRef<string | null>(null);
  const uploadedSourceRef = useRef<{ identity: string; uploaded: UploadedObject } | null>(null);
  const submittingRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submittedTaskId, setSubmittedTaskId] = useState<number | null>(null);

  const capabilitiesQuery = useQuery({
    queryKey: ["public-capabilities"],
    queryFn: capabilitiesApi.get,
    staleTime: 30_000,
  });
  const capabilitySnapshot = {
    pending: capabilitiesQuery.isPending,
    error: capabilitiesQuery.isError,
    features: capabilitiesQuery.data?.features,
  };
  const moduleImportState = resolveFeatureState(capabilitySnapshot, "imports.module_tsv");
  const localUploadState = resolveFeatureState(capabilitySnapshot, "imports.local_upload");
  const moduleImportEnabled = moduleImportState === "enabled";
  const localUploadEnabled = localUploadState === "enabled";
  const effectiveSourceMode: SourceMode = localUploadEnabled ? sourceMode : "s3";

  const submitMutation = useMutation({
    mutationFn: (body: ImportSubmission) =>
      http.post<{ id: number }>("/admin/imports", { json: body, timeoutMs: 30_000 }),
    onSuccess: (task) => {
      setSubmittedTaskId(task.id);
      queryClient.invalidateQueries({ queryKey: ["admin-imports"] });
    },
    onSettled: () => {
      submittingRef.current = false;
    },
  });
  const busy = submitMutation.isPending || uploading;

  function invalidatePreview() {
    previewRequestToken.current += 1;
    setPreviewState(null);
  }

  function resetDraft() {
    previewRequestToken.current += 1;
    setStep(0);
    setModuleKey("genes");
    setDataSetId("1");
    setReleaseId("");
    setSourceMode("local");
    setFile(null);
    setFilename("");
    setFilePath("");
    setChecksum("");
    setError(null);
    setPreviewState(null);
    setUploading(false);
    setUploadProgress(0);
    setSubmittedTaskId(null);
    setIdempotencyKey(createImportIdempotencyKey());
    idempotencyIntentRef.current = null;
    uploadedSourceRef.current = null;
    submittingRef.current = false;
    submitMutation.reset();
  }

  function validateSourceStep(): string | null {
    try {
      parseModuleReleaseId(releaseId);
      parseDataSetId(dataSetId);
    } catch (parseError) {
      return parseError instanceof Error ? parseError.message : String(parseError);
    }
    return null;
  }

  function validateFileStep(): string | null {
    const name = effectiveSourceMode === "local" ? (file?.name ?? "") : filename.trim();
    if (effectiveSourceMode === "local" && !file) return t("admin.importStudio.fileRequired");
    if (effectiveSourceMode === "s3" && (!name || !filePath.trim())) return t("admin.importStudio.s3Required");
    return validateModuleImport({ filename: name, moduleKey, sourceMode: effectiveSourceMode, checksum });
  }

  function goNext() {
    const problem = step === 0 ? validateSourceStep() : step === 1 ? validateFileStep() : null;
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setStep((current) => Math.min(STEP_IDS.length - 1, current + 1));
  }

  function goBack() {
    if (busy) return;
    setError(null);
    setStep((current) => Math.max(0, current - 1));
  }

  function runPreview() {
    if (!file) return;
    const requestToken = ++previewRequestToken.current;
    setPreviewState({ status: "checking" });
    void fetchModulePreview({ filename: file.name, moduleKey: moduleKey.trim() || "genes", file })
      .then((result) => {
        if (previewRequestToken.current === requestToken) setPreviewState(result);
      })
      .catch((previewError: unknown) => {
        if (previewRequestToken.current === requestToken) {
          setPreviewState({
            status: "unavailable",
            reason: previewError instanceof Error ? previewError.message : t("admin.importStudio.previewUnavailable"),
          });
        }
      });
  }

  function submitImport(
    input: Omit<ImportSubmission, "data_set_id" | "idempotency_key" | "release_id">,
    dataSet: number,
  ): boolean {
    const intent = describeImportIntent({
      filename: input.filename,
      type: input.type,
      dataSetId: dataSet,
      releaseId,
      objectKey: input.object_key,
      filePath: input.file_path,
      moduleKey: input.module_key,
      checksum: input.checksum,
    });
    const key = resolveIdempotencyKey({
      currentKey: idempotencyKey,
      currentIntent: idempotencyIntentRef.current,
      nextIntent: intent,
      createKey: createImportIdempotencyKey,
    });
    idempotencyIntentRef.current = intent;
    if (key !== idempotencyKey) setIdempotencyKey(key);
    try {
      submitMutation.mutate(buildImportSubmission({
        filename: input.filename,
        type: input.type,
        filePath: input.file_path,
        objectKey: input.object_key,
        moduleKey: input.module_key,
        checksum: input.checksum,
        dataSetIdInput: String(dataSet),
        releaseIdInput: releaseId,
        idempotencyKey: key,
      }));
      return true;
    } catch (buildError) {
      setError(buildError instanceof Error ? buildError.message : String(buildError));
      return false;
    }
  }

  async function runImportSubmission(): Promise<boolean> {
    setError(null);
    if (!capabilitiesQuery.isSuccess) {
      setError(t("admin.importPage.capabilitiesUnavailable"));
      return false;
    }
    if (!moduleImportEnabled) {
      setError(t("admin.importStudio.capabilityUnavailable"));
      return false;
    }
    let dataSet: number;
    try {
      parseModuleReleaseId(releaseId);
      dataSet = parseDataSetId(dataSetId);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : String(parseError));
      return false;
    }

    if (effectiveSourceMode === "local") {
      if (!file) {
        setError(t("admin.importStudio.fileRequired"));
        return false;
      }
      const name = file.name;
      const key = moduleKey.trim();
      const invalid = validateModuleImport({ filename: name, moduleKey: key, sourceMode: "local" });
      if (invalid) {
        setError(invalid);
        return false;
      }
      const identity = describeUploadSource({
        filename: name,
        size: file.size,
        lastModified: file.lastModified,
        type: IMPORT_TYPE,
        moduleKey: key,
        dataSetId: dataSet,
      });
      const alreadyUploaded = uploadedSourceRef.current;
      let uploaded: UploadedObject;
      if (alreadyUploaded && alreadyUploaded.identity === identity) {
        uploaded = alreadyUploaded.uploaded;
      } else {
        setUploading(true);
        setUploadProgress(0);
        try {
          uploaded = await uploadModuleFile({
            filename: name,
            type: IMPORT_TYPE,
            file,
            dataSetId: dataSet,
            onProgress: (progress) => setUploadProgress(progress.percent),
          });
        } catch (uploadError) {
          setError(uploadError instanceof Error ? uploadError.message : String(uploadError));
          return false;
        } finally {
          setUploading(false);
        }
        uploadedSourceRef.current = { identity, uploaded };
      }
      return submitImport({
        filename: name,
        type: IMPORT_TYPE,
        object_key: uploaded.object_key,
        module_key: key,
        checksum: uploaded.sha256,
      }, dataSet);
    }

    const name = filename.trim();
    if (!name || !filePath.trim()) {
      setError(t("admin.importStudio.s3Required"));
      return false;
    }
    const key = moduleKey.trim();
    const invalid = validateModuleImport({ filename: name, moduleKey: key, sourceMode: "s3", checksum });
    if (invalid) {
      setError(invalid);
      return false;
    }
    return submitImport({
      filename: name,
      type: IMPORT_TYPE,
      file_path: filePath.trim(),
      module_key: key,
      checksum: checksum.trim(),
    }, dataSet);
  }

  async function handleSubmit() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      if (!(await runImportSubmission())) submittingRef.current = false;
    } catch (submitError) {
      submittingRef.current = false;
      setError(submitError instanceof Error ? submitError.message : String(submitError));
    }
  }

  return {
    step, setStep,
    moduleKey, setModuleKey,
    dataSetId, setDataSetId,
    releaseId, setReleaseId,
    sourceMode, setSourceMode,
    file, setFile,
    filename, setFilename,
    filePath, setFilePath,
    checksum, setChecksum,
    error, setError,
    previewState,
    uploading, uploadProgress,
    submittedTaskId,
    capabilitiesQuery,
    moduleImportEnabled,
    localUploadEnabled,
    effectiveSourceMode,
    submitMutation,
    busy,
    resetDraft,
    invalidatePreview,
    goNext,
    goBack,
    runPreview,
    handleSubmit,
  };
}

export type ImportWizardModel = ReturnType<typeof useImportWizard>;
