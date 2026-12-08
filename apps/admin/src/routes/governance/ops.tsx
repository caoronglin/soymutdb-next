import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  adminGovernanceApi,
  type AdminJob,
  type AdminGovernanceBlastDatabase,
} from "@soymutdb/api-client";
import {
  App,
  Button,
  Card,
  PageContainer,
  Popconfirm,
  Select,
  Table,
  type TableColumnsType,
} from "@/lib/antd";
import { Denied, LoadState, Stats, _value, emptyLocale, useGovernanceGuard } from "./shared";

/** Queue and BLAST operations. */
export function OpsPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("administrator");
  const [kind, setKind] = React.useState<"analysis" | "blast">("analysis");
  const queue = useQuery({ queryKey: ["admin-governance", "queue"], queryFn: () => adminGovernanceApi.queue(), enabled: allowed });
  const jobs = useQuery({
    queryKey: ["admin-governance", "jobs", kind],
    queryFn: () => adminGovernanceApi.jobs(kind),
    enabled: allowed,
  });
  const databases = useQuery({
    queryKey: ["admin-governance", "blast-databases"],
    queryFn: () => adminGovernanceApi.blastDatabases(),
    enabled: allowed,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => adminGovernanceApi.cancelAnalysisJob(id),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "jobs"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  const toggle = useMutation({
    mutationFn: (args: { id: number; active: boolean }) => adminGovernanceApi.toggleBlastDatabase(args.id, args.active),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "blast-databases"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.ops" />;
  const jobColumns: TableColumnsType<AdminJob> = [
    { title: t("admin.governance.columns.name"), dataIndex: "analysis_type" },
    { title: t("admin.governance.columns.status"), dataIndex: "status" },
    {
      title: t("admin.governance.columns.total"),
      key: "action",
      render: (_, row) =>
        row.kind === "analysis" && !["succeeded", "failed", "cancelled"].includes(row.status) ? (
          <Popconfirm title={t("admin.governance.cancel")} onConfirm={() => cancel.mutate(row.id)}>
            <Button size="small" danger loading={cancel.isPending}>{t("admin.governance.cancel")}</Button>
          </Popconfirm>
        ) : (
          "—"
        ),
    },
  ];
  const dbColumns: TableColumnsType<AdminGovernanceBlastDatabase> = [
    { title: t("admin.governance.columns.name"), dataIndex: "name" },
    { title: t("admin.governance.columns.status"), dataIndex: "build_status", render: (v) => _value(v as string | null) },
    {
      title: t("admin.governance.columns.active"),
      dataIndex: "is_active",
      render: (v, row) => (
        <Button
          size="small"
          loading={toggle.isPending}
          onClick={() => toggle.mutate({ id: Number(row.id), active: !v })}
        >
          {t(v ? "admin.governance.deactivate" : "admin.governance.activate")}
        </Button>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.ops")} subTitle={t("admin.governance.detail")}>
      <Stats items={[
        { key: "queued", value: queue.data ? queue.data.analysis_queued + queue.data.blast_queued : undefined, loading: queue.isLoading },
        { key: "running", value: queue.data ? queue.data.analysis_running + queue.data.blast_running : undefined, loading: queue.isLoading },
        { key: "succeeded", value: queue.data ? queue.data.analysis_succeeded + queue.data.blast_succeeded : undefined, loading: queue.isLoading },
        { key: "failed", value: queue.data ? queue.data.analysis_failed + queue.data.blast_failed : undefined, loading: queue.isLoading },
      ]} />
      <Card title={t("admin.governance.jobs")} extra={<Select value={kind} onChange={setKind} options={[{ value: "analysis", label: t("admin.governance.analysis") }, { value: "blast", label: "BLAST" }]} />}>
        <LoadState query={jobs} />
        <Table rowKey="id" size="small" columns={jobColumns} dataSource={jobs.data?.items ?? []} loading={jobs.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
      <Card title={t("admin.governance.databases")} className="mt-4">
        <LoadState query={databases} />
        <Table rowKey="id" size="small" columns={dbColumns} dataSource={databases.data?.items ?? []} loading={databases.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
    </PageContainer>
  );
}
