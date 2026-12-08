import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminImportStudioApi, type ImportDraftListItemResponse, type ImportDraftResponse } from "@soymutdb/api-client";
import { Button, Skeleton, Tag, Typography } from "@/lib/antd";
import { ImportDraftEditor } from "../../components/import-draft-editor";

export function ImportDraftsPanel() {
  const { t } = useTranslation();
  const resumeDraftId = typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get("draft");
  const draftsQuery = useQuery<ImportDraftListItemResponse[]>({
    queryKey: ["admin-import-studio-drafts"],
    queryFn: () => adminImportStudioApi.listDrafts(),
  });
  const resumeDraftQuery = useQuery<ImportDraftResponse>({
    queryKey: ["admin-import-studio-draft", resumeDraftId],
    queryFn: () => adminImportStudioApi.getDraft(resumeDraftId!),
    enabled: Boolean(resumeDraftId),
  });

  return (
    <>
      {resumeDraftId ? (
        <section aria-labelledby="resume-draft-heading" className="rounded-lg border border-primary/30 bg-primary/5 p-4">
          <Typography.Title id="resume-draft-heading" level={5} className="!mb-1">{t("admin.importPage.resumeDraft")}</Typography.Title>
          {resumeDraftQuery.isPending ? <Typography.Text type="secondary">{t("admin.importPage.loadingDraft")}</Typography.Text> : null}
          {resumeDraftQuery.isError ? <Typography.Text type="danger">{t("admin.importPage.draftUnavailable")}</Typography.Text> : null}
          {resumeDraftQuery.data ? (
            <div className="text-sm">
              <Typography.Text strong>{resumeDraftQuery.data.filename}</Typography.Text>
              <Typography.Text type="secondary" className="ml-2">
                {t(`admin.importDraft.status.${resumeDraftQuery.data.status}`, { defaultValue: resumeDraftQuery.data.status })}
                {" · "}
                {t("admin.importDraft.summary", {
                  defaultValue: "{{rows}} rows · {{columns}} columns · {{fields}} mapped fields",
                  rows: resumeDraftQuery.data.row_count,
                  columns: resumeDraftQuery.data.column_count,
                  fields: resumeDraftQuery.data.field_mapping.length,
                })}
              </Typography.Text>
              <ImportDraftEditor
                draft={resumeDraftQuery.data}
                onUpdated={() => {
                  void resumeDraftQuery.refetch();
                  void draftsQuery.refetch();
                }}
              />
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="import-drafts-heading" className="rounded-lg border p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Typography.Title id="import-drafts-heading" level={5} className="!mb-0">{t("admin.importPage.savedDrafts")}</Typography.Title>
            <Typography.Text type="secondary">{t("admin.importPage.savedDraftsHint")}</Typography.Text>
          </div>
          <Button size="small" onClick={() => draftsQuery.refetch()} loading={draftsQuery.isFetching}>{t("common.refresh", { defaultValue: "Refresh" })}</Button>
        </div>
        {draftsQuery.isPending ? <Skeleton active paragraph={{ rows: 2 }} className="mt-3" /> : null}
        {draftsQuery.isError ? <Typography.Text type="danger">{t("admin.importPage.savedDraftsUnavailable")}</Typography.Text> : null}
        {draftsQuery.data?.length ? (
          <ul className="mt-3 space-y-2" aria-label={t("admin.importPage.savedDrafts")}>
            {draftsQuery.data.map((draft) => (
              <li key={draft.id} className="flex items-center justify-between gap-3 rounded border p-2">
                <div>
                  <Typography.Text strong>{draft.filename}</Typography.Text>
                  <Tag className="ml-2">{t(`admin.importDraft.status.${draft.status}`, { defaultValue: draft.status })}</Tag>
                  <Typography.Text type="secondary" className="ml-2 text-xs">
                    {t("admin.importPage.draftCounts", {
                      defaultValue: "{{rows}} rows · {{columns}} columns",
                      rows: draft.row_count,
                      columns: draft.column_count,
                    })}
                  </Typography.Text>
                </div>
                <Button size="small" href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/imports?draft=${encodeURIComponent(draft.id)}`}>{t("admin.importPage.resume")}</Button>
              </li>
            ))}
          </ul>
        ) : draftsQuery.isSuccess ? <Typography.Text type="secondary">{t("admin.importPage.noDrafts")}</Typography.Text> : null}
      </section>
    </>
  );
}
