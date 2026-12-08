import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi, type EntityRow } from "@soymutdb/api-client";
import {
  App,
  Button,
  Card,
  PageContainer,
  Popconfirm,
  Table,
  type TableColumnsType,
} from "@/lib/antd";
import { Denied, LoadState, Stats, _value, emptyLocale, useGovernanceGuard } from "./shared";

/** Entity governance — publication state of stable public identities. */
export function EntitiesPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("data_manager");
  const entities = useQuery({
    queryKey: ["admin-governance", "entities"],
    queryFn: () => adminGovernanceApi.entities(),
    enabled: allowed,
  });
  const setVisibility = useMutation({
    mutationFn: (args: { id: number; isPublic: boolean }) => adminGovernanceApi.setEntityVisibility(args.id, args.isPublic),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "entities"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.entities" />;
  const columns: TableColumnsType<EntityRow> = [
    { title: t("admin.governance.columns.name"), dataIndex: "name" },
    { title: t("admin.governance.columns.publicId"), dataIndex: "public_id", render: (v) => _value(v as string | null) },
    {
      title: t("admin.governance.columns.status"),
      dataIndex: "is_public",
      render: (v, row) => (
        <Popconfirm title={t(v ? "admin.governance.hide" : "admin.governance.publish")} onConfirm={() => setVisibility.mutate({ id: Number(row.id), isPublic: !v })}>
          <Button size="small" loading={setVisibility.isPending}>{t(v ? "admin.governance.hide" : "admin.governance.publish")}</Button>
        </Popconfirm>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.entities")} subTitle={t("admin.governance.detail")}>
      <Stats items={[{ key: "total", value: entities.data?.total, loading: entities.isLoading }, { key: "hidden", value: entities.data?.hidden, loading: entities.isLoading }]} />
      <Card title={t("admin.governance.entities")}>
        <LoadState query={entities} />
        <Table rowKey="id" size="small" columns={columns} dataSource={entities.data?.items ?? []} loading={entities.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
    </PageContainer>
  );
}
