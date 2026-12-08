import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi, type StorageObject } from "@soymutdb/api-client";
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  PageContainer,
  Popconfirm,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { formatFileSize } from "../../lib/format";
import { Denied, LoadState, Stats, _value, emptyLocale, useGovernanceGuard } from "./shared";

/** System storage — measured object facts and lifecycle actions. */
export function StoragePage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("administrator");
  const overview = useQuery({ queryKey: ["admin-governance", "storage-overview"], queryFn: () => adminGovernanceApi.storageOverview(), enabled: allowed });
  const objects = useQuery({ queryKey: ["admin-governance", "storage-objects"], queryFn: () => adminGovernanceApi.storageObjects(), enabled: allowed });
  const backups = useQuery({ queryKey: ["admin-governance", "storage-backups"], queryFn: () => adminGovernanceApi.storageBackups(), enabled: allowed });
  const setStatus = useMutation({
    mutationFn: (args: { id: string; status: "ready" | "archived" }) => adminGovernanceApi.setStorageObjectStatus(args.id, args.status),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "storage-objects"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.storage" />;
  const columns: TableColumnsType<StorageObject> = [
    { title: t("admin.governance.columns.name"), dataIndex: "original_filename" },
    { title: t("admin.governance.columns.objectKey"), dataIndex: "object_key", render: (v) => <Typography.Text className="break-all" type="secondary">{_value(v as string | null)}</Typography.Text> },
    { title: t("admin.governance.columns.size"), dataIndex: "size_bytes", render: (v) => formatFileSize(Number(v)) },
    { title: t("admin.governance.columns.status"), dataIndex: "status", render: (v) => <Tag>{_value(v as string | null)}</Tag> },
    {
      title: t("admin.governance.columns.total"),
      key: "action",
      render: (_, row) => (
        <Popconfirm title={t(row.status === "archived" ? "admin.governance.restore" : "admin.governance.archive")} onConfirm={() => setStatus.mutate({ id: row.id, status: row.status === "archived" ? "ready" : "archived" })}>
          <Button size="small" loading={setStatus.isPending}>{t(row.status === "archived" ? "admin.governance.restore" : "admin.governance.archive")}</Button>
        </Popconfirm>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.storage")} subTitle={t("admin.governance.detail")}>
      <Stats items={[
        { key: "assets", value: overview.data?.assets_total, loading: overview.isLoading },
        { key: "datasets", value: overview.data?.datasets_total, loading: overview.isLoading },
        { key: "provenance", value: overview.data?.provenance_rows, loading: overview.isLoading },
        { key: "total", value: objects.data ? formatFileSize(objects.data.total_bytes) : undefined, loading: objects.isLoading },
      ]} />
      {overview.data?.object_store_reachable === null ? (
        <Alert className="mb-4" type="info" showIcon title={t("admin.governance.notConfigured")} description={overview.data.object_store_detail} />
      ) : null}
      <Card title={t("admin.governance.objects")}>
        <LoadState query={objects} />
        <Table rowKey="id" size="small" columns={columns} dataSource={objects.data?.items ?? []} loading={objects.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
      <Card title={t("admin.governance.backups")} className="mt-4">
        <LoadState query={backups} />
        {backups.data ? (
          backups.data.items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={backups.data.detail || t("admin.governance.notConfigured")} />
          ) : (
            <Typography.Text type="secondary">{backups.data.detail}</Typography.Text>
          )
        ) : null}
      </Card>
    </PageContainer>
  );
}
