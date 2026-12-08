import * as React from "react";
import { CopyOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi, type TokenRow } from "@soymutdb/api-client";
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  PageContainer,
  Popconfirm,
  Space,
  Table,
  Tag,
  type TableColumnsType,
} from "@/lib/antd";
import { Denied, LoadState, emptyLocale, useGovernanceGuard } from "./shared";

/** Token administration — create/revoke credentials, plaintext shown once. */
export function TokensPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("administrator");
  const [open, setOpen] = React.useState(false);
  const [created, setCreated] = React.useState<string | null>(null);
  const [form] = Form.useForm<{ name: string }>();
  const tokens = useQuery({
    queryKey: ["admin-governance", "tokens"],
    queryFn: () => adminGovernanceApi.tokens(),
    enabled: allowed,
  });
  const create = useMutation({
    mutationFn: (name: string) => adminGovernanceApi.createToken(name, []),
    onSuccess: async (response) => {
      setCreated(response.token);
      setOpen(false);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "tokens"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => adminGovernanceApi.revokeToken(id),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "tokens"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.tokens" />;
  const columns: TableColumnsType<TokenRow> = [
    { title: t("admin.governance.columns.name"), dataIndex: "name" },
    { title: t("admin.governance.columns.prefix"), dataIndex: "prefix" },
    { title: t("admin.governance.columns.status"), dataIndex: "is_active", render: (v) => <Tag color={v ? "green" : "red"}>{v ? t("admin.governance.active") : t("admin.governance.reject")}</Tag> },
    {
      title: t("admin.governance.columns.total"),
      key: "action",
      render: (_, row) =>
        row.is_active ? (
          <Popconfirm title={t("admin.governance.revoke")} onConfirm={() => revoke.mutate(row.id)}>
            <Button size="small" danger loading={revoke.isPending}>{t("admin.governance.revoke")}</Button>
          </Popconfirm>
        ) : (
          "—"
        ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.tokens")} subTitle={t("admin.governance.detail")}>
      {created ? (
        <Alert
          className="mb-4"
          type="success"
          showIcon
          title={t("admin.governance.createdToken")}
          description={
            <Space>
              <code>{created}</code>
              <Button
                size="small"
                icon={<CopyOutlined />}
                onClick={() => void navigator.clipboard.writeText(created).then(
                  () => message.success(t("common.copied")),
                  () => message.error(t("common.copyFailed")),
                )}
              >
                {t("admin.governance.copy")}
              </Button>
            </Space>
          }
        />
      ) : null}
      <Card title={t("admin.governance.tokens")} extra={<Button type="primary" onClick={() => setOpen(true)}>{t("admin.governance.create")}</Button>}>
        <LoadState query={tokens} />
        <Table rowKey="id" size="small" columns={columns} dataSource={tokens.data?.items ?? []} loading={tokens.isLoading} scroll={{ x: "max-content" }} pagination={false} locale={emptyLocale(t)} />
      </Card>
      <Modal
        open={open}
        title={t("admin.governance.create")}
        okText={t("admin.governance.create")}
        cancelText={t("common.cancel")}
        onCancel={() => setOpen(false)}
        onOk={() => void form.submit()}
        confirmLoading={create.isPending}
        destroyOnHidden
        afterClose={() => form.resetFields()}
      >
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v.name)}>
          <Form.Item name="name" label={t("admin.governance.columns.name")} rules={[{ required: true }]}>
            <Input autoComplete="off" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
