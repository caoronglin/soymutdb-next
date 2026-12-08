import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi, type SeedRequest } from "@soymutdb/api-client";
import {
  App,
  Button,
  Card,
  PageContainer,
  Popconfirm,
  Space,
  Table,
  Tag,
  type TableColumnsType,
} from "@/lib/antd";
import { Denied, LoadState, Stats, _value, emptyLocale, useGovernanceGuard } from "./shared";

/** Seed approvals — request review and inventory. */
export function SeedApprovalsPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("seed_manager");
  const requests = useQuery({
    queryKey: ["admin-governance", "seed-requests"],
    queryFn: () => adminGovernanceApi.seedRequests(),
    enabled: allowed,
  });
  const inventory = useQuery({
    queryKey: ["admin-governance", "seed-inventory"],
    queryFn: () => adminGovernanceApi.seedInventory(),
    enabled: allowed,
  });
  const decide = useMutation({
    mutationFn: (args: { id: string; decision: "approve" | "reject" }) =>
      adminGovernanceApi.seedDecision(args.id, args.decision),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "seed-requests"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.seedApprovals" />;
  const columns: TableColumnsType<SeedRequest> = [
    { title: t("admin.governance.columns.requester"), dataIndex: "requester_name" },
    { title: t("admin.governance.columns.line"), dataIndex: "mutant_line", render: (v) => _value(v as string | null) },
    { title: t("admin.governance.columns.status"), dataIndex: "status", render: (v) => <Tag>{_value(v as string | null)}</Tag> },
    {
      title: t("admin.governance.columns.total"),
      key: "actions",
      render: (_, row) => (
        <Space>
          <Popconfirm
            title={t("admin.governance.approve")}
            onConfirm={() => decide.mutate({ id: row.id, decision: "approve" })}
          >
            <Button size="small" loading={decide.isPending} disabled={row.status !== "pending"}>{t("admin.governance.approve")}</Button>
          </Popconfirm>
          <Popconfirm
            title={t("admin.governance.reject")}
            onConfirm={() => decide.mutate({ id: row.id, decision: "reject" })}
          >
            <Button size="small" danger loading={decide.isPending} disabled={row.status !== "pending"}>{t("admin.governance.reject")}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.seedApprovals")} subTitle={t("admin.governance.detail")}>
      <Stats items={[
        { key: "requests", value: requests.data?.total, loading: requests.isLoading },
        { key: "pending", value: requests.data?.pending, loading: requests.isLoading },
        { key: "total", value: inventory.data?.total, loading: inventory.isLoading },
      ]} />
      <Card title={t("admin.governance.requests")}>
        <LoadState query={requests} />
        <Table rowKey="id" size="small" columns={columns} dataSource={requests.data?.items ?? []} loading={requests.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
    </PageContainer>
  );
}
