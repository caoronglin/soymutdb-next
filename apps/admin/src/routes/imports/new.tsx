import { LoadingOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Button, PageContainer, Result, Steps } from "@/lib/antd";
import { ImportFileStep } from "./import-file-step";
import { ImportInspectStep } from "./import-inspect-step";
import { ImportReviewStep } from "./import-review-step";
import { ImportSourceStep } from "./import-source-step";
import { STEP_IDS, useImportWizard } from "./use-import-wizard";

const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function NewImportPage() {
  const { t } = useTranslation();
  const model = useImportWizard();
  const stepItems = [
    { title: t("admin.importStudio.stepSource") },
    { title: t("admin.importStudio.stepFile") },
    { title: t("admin.importStudio.stepInspect") },
    { title: t("admin.importStudio.stepReview") },
  ];

  if (model.submittedTaskId !== null) {
    return (
      <PageContainer title={t("admin.importStudio.newImport")} subTitle={t("admin.importStudio.subtitle")}>
        <Result
          data-testid="import-submitted"
          status="success"
          title={t("admin.importStudio.submitted")}
          subTitle={t("admin.importStudio.submittedHint", {
            id: String(model.submittedTaskId),
            defaultValue: "Import task {{id}} has been queued.",
          })}
          extra={[
            <Button key="open" type="primary" href={`${BASE_PATH}/imports/${model.submittedTaskId}`} data-testid="import-open-task">
              {t("admin.importStudio.openTask")}
            </Button>,
            <Button key="list" href={`${BASE_PATH}/imports`} data-testid="import-back-to-list">
              {t("admin.importStudio.backToList")}
            </Button>,
            <Button key="over" onClick={model.resetDraft} data-testid="import-start-over">
              {t("admin.importStudio.startOver")}
            </Button>,
          ]}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer title={t("admin.importStudio.newImport")} subTitle={t("admin.importStudio.subtitle")}>
      <div className="space-y-6" data-testid="import-wizard">
        {model.capabilitiesQuery.isPending ? (
          <p role="status" data-testid="import-capabilities-loading" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
            {t("admin.importStudio.loadingCapabilities")}
          </p>
        ) : null}
        {model.capabilitiesQuery.isError ? (
          <p role="alert" data-testid="import-capabilities-error" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {t("admin.importPage.capabilitiesUnavailable")}
          </p>
        ) : null}
        {model.capabilitiesQuery.isSuccess && !model.moduleImportEnabled ? (
          <p role="alert" data-testid="import-module-disabled" className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
            {t("admin.importStudio.capabilityUnavailable")}
          </p>
        ) : null}

        <Steps current={model.step} items={stepItems} data-testid="import-steps" />

        <section data-testid={`import-wizard-step-${STEP_IDS[model.step]}`} className="rounded-lg border bg-card p-4">
          {model.step === 0 ? <ImportSourceStep model={model} /> : null}
          {model.step === 1 ? <ImportFileStep model={model} /> : null}
          {model.step === 2 ? <ImportInspectStep model={model} /> : null}
          {model.step === 3 ? <ImportReviewStep model={model} /> : null}
        </section>

        {model.error ? (
          <p role="alert" data-testid="import-wizard-error" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {model.error}
          </p>
        ) : null}

        {model.submitMutation.isError && !model.error ? (
          <p role="alert" data-testid="import-submit-error" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {t("admin.importStudio.submitError")}
            {": "}
            {model.submitMutation.error instanceof Error ? model.submitMutation.error.message : String(model.submitMutation.error)}
          </p>
        ) : null}

        {model.uploading ? (
          <div
            role="progressbar"
            aria-valuenow={model.uploadProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            data-testid="import-upload-progress"
            className="space-y-1"
          >
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${model.uploadProgress}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{t("admin.importStudio.uploadProgress")} {model.uploadProgress}%</p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button data-testid="import-wizard-start-over" onClick={model.resetDraft} disabled={model.busy}>
            {t("admin.importStudio.startOver")}
          </Button>
          {model.step > 0 ? (
            <Button data-testid="import-wizard-back" onClick={model.goBack} disabled={model.busy}>
              {t("admin.importStudio.back")}
            </Button>
          ) : null}
          {model.step < STEP_IDS.length - 1 ? (
            <Button
              type="primary"
              data-testid="import-wizard-next"
              onClick={model.goNext}
              disabled={model.busy || !model.capabilitiesQuery.isSuccess || !model.moduleImportEnabled}
            >
              {t("admin.importStudio.continue")}
            </Button>
          ) : (
            <Button
              type="primary"
              data-testid="import-wizard-submit"
              onClick={model.handleSubmit}
              disabled={model.busy || !model.capabilitiesQuery.isSuccess || !model.moduleImportEnabled}
            >
              {model.busy ? (
                <><LoadingOutlined className="size-4 animate-spin" />{t("admin.importStudio.submitting")}</>
              ) : t("admin.importStudio.submit")}
            </Button>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
