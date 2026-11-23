/**
 * The six administration modules demanded by the remediation plan.
 *
 * These are real API-backed screens, not placeholders. Every mutating action
 * is gated by the server's role check; the `useGovernanceGuard` hook only
 * hides controls in the console so an operator is not offered a request the
 * API will reject. The API remains the authority.
 */
import * as React from "react";
import { CopyOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  adminGovernanceApi,
  type AdminJob,
  type AdminUser,
  type AdminGovernanceBlastDatabase,
  type EntityRow,
  type SeedRequest,
  type StorageObject,
  type TokenRow,
} from "@soymutdb/api-client";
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
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance, type GovernanceRole } from "../../lib/governance-rbac";

function useGovernanceGuard(required: GovernanceRole): boolean {
  const { user } = useAuth();
  return canManageGovernance(user?.effectiveRoles, required);
}

function _value(value: string | number | null | undefined): React.ReactNode {
  return value === null || value === undefined || value === "" ? "—" : value;
}

function Denied({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  return (
    <PageContainer title={t(titleKey)}>
      <Alert type="warning" showIcon message={t("admin.governance.requiredRole")} />
    </PageContainer>
  );
}

function Stats({ items }: { items: Array<{ key: string; value: number | string }> }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <Card key={item.key} size="small">
          <Statistic title={t(`admin.governance.columns.${item.key}`)} value={item.value} />
        </Card>
      ))}
    </div>
  );
}

function LoadState({ query }: { query: { isLoading: boolean; error: unknown } }) {
  const { t } = useTranslation();
  if (query.isLoading) return <Alert type="info" showIcon message={t("common.loading")} />;
  if (query.error) {
    return (
      <Alert
        type="error"
        showIcon
        message={t("admin.governance.loadFailed")}
        description={String(query.error)}
      />
    );
  }
  return null;
}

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
          { key: "users", value: overview.data?.users_total ?? 0 },
          { key: "active", value: overview.data?.users_active ?? 0 },
          { key: "roles", value: overview.data?.roles.length ?? 0 },
          { key: "total", value: users.data?.total ?? 0 },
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
          pagination={false}
          locale={{ emptyText: t("admin.governance.empty") }}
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
      >
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
          <Form.Item name="username" label={t("admin.governance.columns.username")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="email" label={t("admin.governance.columns.email")} rules={[{ required: true, type: "email" }]}>
            <Input />
          </Form.Item>
          <Form.Item name="password" label={t("auth.password")} rules={[{ required: true, min: 12 }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="role" label={t("admin.governance.columns.role")} initialValue="viewer">
            <Select
              options={(overview.data?.roles ?? []).map((role) => ({ value: role.name, label: role.name }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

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
  });
  if (!allowed) return <Denied titleKey="admin.governance.seedApprovals" />;
  const columns: TableColumnsType<SeedRequest> = [
    { title: t("admin.governance.columns.requester"), dataIndex: "requester_name" },
    { title: t("admin.governance.columns.line"), dataIndex: "mutant_line", render: (v) => _value(v as string | null) },
    { title: t("admin.governance.columns.status"), dataIndex: "status" },
    {
      title: t("admin.governance.columns.total"),
      key: "actions",
      render: (_, row) => (
        <Space>
          <Popconfirm
            title={t("admin.governance.approve")}
            onConfirm={() => decide.mutate({ id: row.id, decision: "approve" })}
          >
            <Button size="small">{t("admin.governance.approve")}</Button>
          </Popconfirm>
          <Popconfirm
            title={t("admin.governance.reject")}
            onConfirm={() => decide.mutate({ id: row.id, decision: "reject" })}
          >
            <Button size="small" danger>{t("admin.governance.reject")}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.seedApprovals")} subTitle={t("admin.governance.detail")}>
      <Stats items={[{ key: "requests", value: requests.data?.total ?? 0 }, { key: "pending", value: requests.data?.pending ?? 0 }, { key: "total", value: inventory.data?.total ?? 0 }]} />
      <Card title={t("admin.governance.requests")}>
        <LoadState query={requests} />
        <Table rowKey="id" size="small" columns={columns} dataSource={requests.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
    </PageContainer>
  );
}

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
  });
  const toggle = useMutation({
    mutationFn: (args: { id: number; active: boolean }) => adminGovernanceApi.toggleBlastDatabase(args.id, args.active),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "blast-databases"] });
    },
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
            <Button size="small" danger>{t("admin.governance.cancel")}</Button>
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
        { key: "queued", value: (queue.data?.analysis_queued ?? 0) + (queue.data?.blast_queued ?? 0) },
        { key: "running", value: (queue.data?.analysis_running ?? 0) + (queue.data?.blast_running ?? 0) },
        { key: "succeeded", value: (queue.data?.analysis_succeeded ?? 0) + (queue.data?.blast_succeeded ?? 0) },
        { key: "failed", value: (queue.data?.analysis_failed ?? 0) + (queue.data?.blast_failed ?? 0) },
      ]} />
      <Card title={t("admin.governance.jobs")} extra={<Select value={kind} onChange={setKind} options={[{ value: "analysis", label: t("admin.governance.analysis") }, { value: "blast", label: "BLAST" }]} />}>
        <LoadState query={jobs} />
        <Table rowKey="id" size="small" columns={jobColumns} dataSource={jobs.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
      <Card title={t("admin.governance.databases")} className="mt-4">
        <LoadState query={databases} />
        <Table rowKey="id" size="small" columns={dbColumns} dataSource={databases.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
    </PageContainer>
  );
}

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
  });
  if (!allowed) return <Denied titleKey="admin.governance.entities" />;
  const columns: TableColumnsType<EntityRow> = [
    { title: t("admin.governance.columns.name"), dataIndex: "name" },
    { title: t("admin.governance.columns.publicId"), dataIndex: "public_id", render: (v) => _value(v as string | null) },
    {
      title: t("admin.governance.columns.status"),
      dataIndex: "is_public",
      render: (v, row) => (
        <Button size="small" onClick={() => setVisibility.mutate({ id: Number(row.id), isPublic: !v })}>
          {t(v ? "admin.governance.hide" : "admin.governance.publish")}
        </Button>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.entities")} subTitle={t("admin.governance.detail")}>
      <Stats items={[{ key: "total", value: entities.data?.total ?? 0 }, { key: "hidden", value: entities.data?.hidden ?? 0 }]} />
      <Card title={t("admin.governance.entities")}>
        <LoadState query={entities} />
        <Table rowKey="id" size="small" columns={columns} dataSource={entities.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
    </PageContainer>
  );
}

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
  });
  const revoke = useMutation({
    mutationFn: (id: string) => adminGovernanceApi.revokeToken(id),
    onSuccess: async () => {
      message.success(t("admin.governance.created"));
      await queryClient.invalidateQueries({ queryKey: ["admin-governance", "tokens"] });
    },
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
            <Button size="small" danger>{t("admin.governance.revoke")}</Button>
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
          message={t("admin.governance.createdToken")}
          description={
            <Space>
              <code>{created}</code>
              <Button size="small" icon={<CopyOutlined />} onClick={() => void navigator.clipboard.writeText(created)}>
                {t("admin.governance.copy")}
              </Button>
            </Space>
          }
        />
      ) : null}
      <Card title={t("admin.governance.tokens")} extra={<Button type="primary" onClick={() => setOpen(true)}>{t("admin.governance.create")}</Button>}>
        <LoadState query={tokens} />
        <Table rowKey="id" size="small" columns={columns} dataSource={tokens.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
      <Modal
        open={open}
        title={t("admin.governance.create")}
        okText={t("admin.governance.create")}
        cancelText={t("common.cancel")}
        onCancel={() => setOpen(false)}
        onOk={() => void form.submit()}
        confirmLoading={create.isPending}
      >
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v.name)}>
          <Form.Item name="name" label={t("admin.governance.columns.name")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}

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
  });
  if (!allowed) return <Denied titleKey="admin.governance.storage" />;
  const columns: TableColumnsType<StorageObject> = [
    { title: t("admin.governance.columns.name"), dataIndex: "original_filename" },
    { title: t("admin.governance.columns.objectKey"), dataIndex: "object_key" },
    { title: t("admin.governance.columns.status"), dataIndex: "status" },
    {
      title: t("admin.governance.columns.total"),
      key: "action",
      render: (_, row) => (
        <Button size="small" onClick={() => setStatus.mutate({ id: row.id, status: row.status === "archived" ? "ready" : "archived" })}>
          {t(row.status === "archived" ? "admin.governance.restore" : "admin.governance.archive")}
        </Button>
      ),
    },
  ];
  return (
    <PageContainer title={t("admin.governance.storage")} subTitle={t("admin.governance.detail")}>
      <Stats items={[
        { key: "assets", value: overview.data?.assets_total ?? 0 },
        { key: "datasets", value: overview.data?.datasets_total ?? 0 },
        { key: "provenance", value: overview.data?.provenance_rows ?? 0 },
        { key: "total", value: objects.data?.total_bytes ?? 0 },
      ]} />
      {overview.data?.object_store_reachable === null ? (
        <Alert className="mb-4" type="info" showIcon message={t("admin.governance.notConfigured")} description={overview.data.object_store_detail} />
      ) : null}
      <Card title={t("admin.governance.objects")}>
        <LoadState query={objects} />
        <Table rowKey="id" size="small" columns={columns} dataSource={objects.data?.items ?? []} pagination={false} locale={{ emptyText: t("admin.governance.empty") }} />
      </Card>
      <Card title={t("admin.governance.backups")} className="mt-4">
        <Typography.Text type="secondary">{backups.data?.detail ?? t("admin.governance.notConfigured")}</Typography.Text>
      </Card>
    </PageContainer>
  );
}
