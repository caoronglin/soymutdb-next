import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { adminGovernanceApi, type AdminUser } from "@soymutdb/api-client";
import {
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  PageContainer,
  Select,
  Table,
  Tag,
  type TableColumnsType,
} from "@/lib/antd";
import { Denied, LoadState, Stats, _value, emptyLocale, useGovernanceGuard } from "./shared";

/** IAM — users, roles and organizations. */
export function IamPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const allowed = useGovernanceGuard("administrator");
  const [open, setOpen] = React.useState(false);
  const [form] = Form.useForm<{
    username: string;
    email: string;
    password: string;
    role: string;
  }>();
  const users = useQuery({
    queryKey: ["admin-governance", "iam"],
    queryFn: () => adminGovernanceApi.iamUsers(),
    enabled: allowed,
  });
  const overview = useQuery({
    queryKey: ["admin-governance", "iam-overview"],
    queryFn: () => adminGovernanceApi.iamOverview(),
    enabled: allowed,
  });
  const create = useMutation({
    mutationFn: (values: { username: string; email: string; password: string; role: string }) =>
      adminGovernanceApi.iamCreateUser(values),
    onSuccess: async () => {
      setOpen(false);
      form.resetFields();
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "iam-overview"] });
    },
    onError: () => message.error(t("admin.governance.actionFailed", { defaultValue: "Action failed. Please retry." })),
  });
  if (!allowed) return <Denied titleKey="admin.governance.iam" />;
  const columns: TableColumnsType<AdminUser> = [
    { title: t("admin.governance.columns.username"), dataIndex: "username", key: "username" },
    { title: t("admin.governance.columns.email"), dataIndex: "email", key: "email" },
    { title: t("admin.governance.columns.role"), dataIndex: "role", render: (v) => _value(v as string | null) },
    {
      title: t("admin.governance.columns.status"),
      dataIndex: "is_active",
      render: (v) => (
        <Tag color={v ? "green" : "red"}>
          {t(v ? "admin.governance.active" : "admin.governance.reject")}
        </Tag>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.iam")} subTitle={t("admin.governance.detail")}>
      <Stats
        items={[
          { key: "users", value: overview.data?.users_total, loading: overview.isLoading },
          { key: "active", value: overview.data?.users_active, loading: overview.isLoading },
          { key: "roles", value: overview.data?.roles.length, loading: overview.isLoading },
          { key: "total", value: users.data?.total, loading: users.isLoading },
        ]}
      />
      <Card
        title={t("admin.governance.users")}
        extra={
          <Button type="primary" onClick={() => setOpen(true)}>
            {t("admin.governance.create")}
          </Button>
        }
      >
        <LoadState query={users} />
        <Table
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={users.data?.items ?? []}
          loading={users.isLoading}
          scroll={{ x: "max-content" }}
          pagination={false}
          locale={emptyLocale(t)}
        />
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
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
          <Form.Item name="username" label={t("admin.governance.columns.username")} rules={[{ required: true }]}>
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item name="email" label={t("admin.governance.columns.email")} rules={[{ required: true, type: "email" }]}>
            <Input type="email" autoComplete="email" />
          </Form.Item>
          <Form.Item name="password" label={t("auth.password")} rules={[{ required: true, min: 12 }]}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item name="role" label={t("admin.governance.columns.role")} initialValue="viewer">
            <Select
              loading={overview.isLoading}
              options={(overview.data?.roles ?? []).map((role) => ({ value: role.name, label: role.name }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
