import * as React from "react";
import { CopyOutlined, SearchOutlined } from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import type {
  AdminGovernanceBlastDatabase,
  AdminJob,
  AdminUser,
  BackupSnapshotRow,
  EntityRow,
  GovernanceModel,
  GovernanceMsg,
  GovernanceQuerySlice,
  GovernanceViewState,
  SeedInventoryRow,
  SeedRequest,
  StorageObject,
  TokenRow,
} from "./model";
import {
  IAM_ROLE_OPTIONS,
  TOKEN_SCOPE_OPTIONS,
  filterBySearch,
} from "./model";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  PageContainer,
  Popconfirm,
  Select,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { formatFileSize } from "../../lib/format";

function _value(value: string | number | null | undefined): React.ReactNode {
  return value === null || value === undefined || value === "" ? "—" : value;
}

function emptyLocale(t: (key: string, options?: { defaultValue?: string }) => string) {
  return {
    emptyText: (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={t("admin.governance.empty", { defaultValue: "No records" })}
      />
    ),
  };
}

function Denied({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  return (
    <PageContainer title={t(titleKey)}>
      <Alert type="warning" showIcon title={t("admin.governance.requiredRole")} />
    </PageContainer>
  );
}

function Stats({ items }: { items: Array<{ key: string; value?: number | string; loading?: boolean }> }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <Card key={item.key} size="small">
          <Statistic
            title={t(`admin.governance.columns.${item.key}`)}
            value={item.value ?? "—"}
            loading={item.loading}
          />
        </Card>
      ))}
    </div>
  );
}

function LoadState<T>({ query }: { query: GovernanceQuerySlice<T> | undefined }) {
  const { t } = useTranslation();
  if (!query) return null;
  if (query.isLoading) {
    return (
      <div role="status" aria-label={t("common.loading")} className="py-4">
        <Skeleton active title={false} paragraph={{ rows: 3 }} />
      </div>
    );
  }
  if (query.error) {
    return (
      <Alert
        type="error"
        showIcon
        title={t("admin.governance.loadFailed")}
        description={t("common.errorDescription")}
        action={
          <Button type="link" size="small" onClick={() => void query.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }
  return null;
}

function SearchToolbar({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  return (
    <Input
      allowClear
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      prefix={<SearchOutlined aria-hidden />}
      style={{ maxWidth: 280 }}
    />
  );
}

const TABLE_PAGINATION = { pageSize: 20, showSizeChanger: true, hideOnSinglePage: true } as const;

export function GovernanceView({
  model,
  dispatch,
  viewState,
}: {
  model: GovernanceModel;
  dispatch: Dispatch<GovernanceMsg>;
  viewState: GovernanceViewState;
}) {
  const { t } = useTranslation();
  const [createUserForm] = Form.useForm<{
    username: string;
    email: string;
    password: string;
    role: string;
  }>();
  const [editRoleForm] = Form.useForm<{ role: string }>();
  const [resetPasswordForm] = Form.useForm<{ password: string }>();
  const [createTokenForm] = Form.useForm<{ name: string; scopes: string[] }>();

  React.useEffect(() => {
    if (model.iamEditUser) {
      editRoleForm.setFieldsValue({ role: model.iamEditUser.role ?? "viewer" });
    }
  }, [model.iamEditUser, editRoleForm]);

  const titleKeyMap = {
    iam: "admin.governance.iam",
    seedApprovals: "admin.governance.seedApprovals",
    ops: "admin.governance.ops",
    entities: "admin.governance.entities",
    tokens: "admin.governance.tokens",
    storage: "admin.governance.storage",
  } as const;

  if (!viewState.allowed) {
    return <Denied titleKey={titleKeyMap[model.module]} />;
  }

  const searchPlaceholder = t("admin.governance.searchPlaceholder", { defaultValue: "Filter records…" });

  if (model.module === "iam") {
    const users = viewState.iam?.users;
    const overview = viewState.iam?.overview;
    const filteredUsers = filterBySearch(users?.data?.items ?? [], model.search, (u) => [
      u.username,
      u.email,
      u.role,
    ]);
    const columns: TableColumnsType<AdminUser> = [
      { title: t("admin.governance.columns.username"), dataIndex: "username", key: "username" },
      { title: t("admin.governance.columns.email"), dataIndex: "email", key: "email" },
      { title: t("admin.governance.columns.role"), dataIndex: "role", render: (v) => _value(v as string | null) },
      {
        title: t("admin.governance.columns.status"),
        dataIndex: "is_active",
        render: (v) => (
          <Tag color={v ? "green" : "default"}>
            {t(v ? "admin.governance.active" : "admin.governance.inactive")}
          </Tag>
        ),
      },
      {
        title: t("admin.governance.columns.actions"),
        key: "actions",
        render: (_, row) => {
          const busy = model.pendingId === row.id;
          return (
            <Space size={4} wrap>
              <Button
                size="small"
                disabled={busy}
                onClick={() => dispatch({ type: "OpenIamEditRole", user: row })}
              >
                {t("admin.governance.editRole")}
              </Button>
              <Popconfirm
                title={t(row.is_active ? "admin.governance.confirmDeactivate" : "admin.governance.confirmActivate")}
                onConfirm={() => dispatch({ type: "ToggleIamActive", id: row.id, isActive: !row.is_active })}
              >
                <Button size="small" danger={row.is_active} loading={busy}>
                  {t(row.is_active ? "admin.governance.deactivateUser" : "admin.governance.activateUser")}
                </Button>
              </Popconfirm>
              <Button
                size="small"
                disabled={busy}
                onClick={() => dispatch({ type: "OpenIamResetPassword", user: row })}
              >
                {t("admin.governance.resetPassword")}
              </Button>
            </Space>
          );
        },
      },
    ];
    return (
      <PageContainer title={t("admin.governance.iam")} subTitle={t("admin.governance.detail")}>
        <Stats
          items={[
            { key: "users", value: overview?.data?.users_total, loading: overview?.isLoading },
            { key: "active", value: overview?.data?.users_active, loading: overview?.isLoading },
            { key: "roles", value: overview?.data?.roles.length, loading: overview?.isLoading },
            { key: "total", value: users?.data?.total, loading: users?.isLoading },
          ]}
        />
        <Card
          title={t("admin.governance.users")}
          extra={
            <Space wrap>
              <SearchToolbar
                value={model.search}
                onChange={(value) => dispatch({ type: "SearchChanged", value })}
                placeholder={searchPlaceholder}
              />
              <Button type="primary" onClick={() => dispatch({ type: "OpenIamCreate", open: true })}>
                {t("admin.governance.create")}
              </Button>
            </Space>
          }
        >
          <LoadState query={users} />
          <Table
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={filteredUsers}
            loading={Boolean(users?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>

        <Modal
          open={model.iamCreateOpen}
          title={t("admin.governance.create")}
          okText={t("admin.governance.create")}
          cancelText={t("common.cancel")}
          onCancel={() => dispatch({ type: "OpenIamCreate", open: false })}
          onOk={() => void createUserForm.submit()}
          confirmLoading={model.pendingId === "__create__"}
          destroyOnHidden
          afterClose={() => createUserForm.resetFields()}
        >
          <Form
            form={createUserForm}
            layout="vertical"
            onFinish={(values) => dispatch({ type: "SubmitIamCreate", values })}
          >
            <Form.Item name="username" label={t("admin.governance.columns.username")} rules={[{ required: true, message: t("admin.governance.usernameRequired") }]}>
              <Input autoComplete="off" />
            </Form.Item>
            <Form.Item name="email" label={t("admin.governance.columns.email")} rules={[{ required: true, type: "email", message: t("admin.governance.emailRequired") }]}>
              <Input autoComplete="off" />
            </Form.Item>
            <Form.Item name="password" label={t("auth.password")} rules={[{ required: true, min: 8, message: t("admin.governance.passwordMinHint") }]}>
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Form.Item name="role" label={t("admin.governance.columns.role")} initialValue="viewer" rules={[{ required: true, message: t("admin.governance.roleRequired") }]}>
              <Select options={IAM_ROLE_OPTIONS.map((role) => ({ value: role, label: role }))} />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          open={Boolean(model.iamEditUser)}
          title={t("admin.governance.editRole")}
          okText={t("common.save")}
          cancelText={t("common.cancel")}
          onCancel={() => dispatch({ type: "OpenIamEditRole", user: null })}
          onOk={() => void editRoleForm.submit()}
          confirmLoading={Boolean(model.iamEditUser && model.pendingId === model.iamEditUser.id)}
          destroyOnHidden
          afterClose={() => editRoleForm.resetFields()}
        >
          <Form
            form={editRoleForm}
            layout="vertical"
            onFinish={(values) => {
              if (model.iamEditUser) {
                dispatch({ type: "SubmitIamUpdateRole", id: model.iamEditUser.id, role: values.role });
              }
            }}
          >
            <Form.Item name="role" label={t("admin.governance.columns.role")} rules={[{ required: true }]}>
              <Select options={IAM_ROLE_OPTIONS.map((role) => ({ value: role, label: role }))} />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          open={Boolean(model.iamResetUser)}
          title={t("admin.governance.resetPassword")}
          okText={t("common.save")}
          cancelText={t("common.cancel")}
          onCancel={() => dispatch({ type: "OpenIamResetPassword", user: null })}
          onOk={() => void resetPasswordForm.submit()}
          confirmLoading={Boolean(model.iamResetUser && model.pendingId === model.iamResetUser.id)}
          destroyOnHidden
          afterClose={() => resetPasswordForm.resetFields()}
        >
          <Form
            form={resetPasswordForm}
            layout="vertical"
            onFinish={(values) => {
              if (model.iamResetUser) {
                dispatch({ type: "SubmitIamResetPassword", id: model.iamResetUser.id, password: values.password });
              }
            }}
          >
            <Form.Item name="password" label={t("admin.governance.newPassword")} rules={[{ required: true, min: 8, message: t("admin.governance.passwordMinHint") }]}>
              <Input.Password autoComplete="new-password" />
            </Form.Item>
          </Form>
        </Modal>
      </PageContainer>
    );
  }

  if (model.module === "seedApprovals") {
    const requests = viewState.seedApprovals?.requests;
    const inventory = viewState.seedApprovals?.inventory;
    const filteredRequests = filterBySearch(requests?.data?.items ?? [], model.search, (r) => [
      r.requester_name,
      r.requester_institution,
      r.mutant_line,
      r.status,
    ]);
    const filteredInventory = filterBySearch(inventory?.data?.items ?? [], model.search, (i) => [
      i.mutant_line,
      i.seed_lot,
      i.location,
    ]);
    const reqColumns: TableColumnsType<SeedRequest> = [
      { title: t("admin.governance.columns.requester"), dataIndex: "requester_name" },
      { title: t("admin.governance.columns.line"), dataIndex: "mutant_line", render: (v) => _value(v as string | null) },
      { title: t("admin.governance.columns.status"), dataIndex: "status", render: (v) => <Tag>{_value(v as string | null)}</Tag> },
      {
        title: t("admin.governance.columns.actions"),
        key: "actions",
        render: (_, row) => {
          const busy = model.pendingId === row.id;
          return (
            <Space>
              <Popconfirm
                title={t("admin.governance.approve")}
                onConfirm={() => dispatch({ type: "SubmitSeedDecision", id: row.id, decision: "approve" })}
              >
                <Button size="small" loading={busy} disabled={row.status !== "pending"}>
                  {t("admin.governance.approve")}
                </Button>
              </Popconfirm>
              <Popconfirm
                title={t("admin.governance.reject")}
                onConfirm={() => dispatch({ type: "SubmitSeedDecision", id: row.id, decision: "reject" })}
              >
                <Button size="small" danger loading={busy} disabled={row.status !== "pending"}>
                  {t("admin.governance.reject")}
                </Button>
              </Popconfirm>
            </Space>
          );
        },
      },
    ];
    const invColumns: TableColumnsType<SeedInventoryRow> = [
      { title: t("admin.governance.columns.line"), dataIndex: "mutant_line", render: (v) => _value(v as string | null) },
      { title: t("admin.governance.seedLot"), dataIndex: "seed_lot" },
      { title: t("admin.governance.quantityGrams"), dataIndex: "quantity_grams" },
      { title: t("admin.governance.location"), dataIndex: "location", render: (v) => _value(v as string | null) },
      { title: t("admin.governance.viability"), dataIndex: "viability_pct", render: (v) => _value(v as number | null) },
    ];
    return (
      <PageContainer title={t("admin.governance.seedApprovals")} subTitle={t("admin.governance.detail")}>
        <Stats
          items={[
            { key: "requests", value: requests?.data?.total, loading: requests?.isLoading },
            { key: "pending", value: requests?.data?.pending, loading: requests?.isLoading },
            { key: "total", value: inventory?.data?.total, loading: inventory?.isLoading },
          ]}
        />
        <Card
          title={t("admin.governance.requests")}
          extra={
            <SearchToolbar
              value={model.search}
              onChange={(value) => dispatch({ type: "SearchChanged", value })}
              placeholder={searchPlaceholder}
            />
          }
        >
          <LoadState query={requests} />
          <Table
            rowKey="id"
            size="small"
            columns={reqColumns}
            dataSource={filteredRequests}
            loading={Boolean(requests?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
        <Card title={t("admin.governance.inventory")} className="mt-4">
          <LoadState query={inventory} />
          <Table
            rowKey="id"
            size="small"
            columns={invColumns}
            dataSource={filteredInventory}
            loading={Boolean(inventory?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
      </PageContainer>
    );
  }

  if (model.module === "ops") {
    const queue = viewState.ops?.queue;
    const jobs = viewState.ops?.jobs;
    const databases = viewState.ops?.databases;
    const filteredJobs = filterBySearch(jobs?.data?.items ?? [], model.search, (j) => [
      j.id,
      j.analysis_type,
      j.status,
      j.user,
    ]);
    const jobColumns: TableColumnsType<AdminJob> = [
      { title: t("admin.governance.columns.name"), dataIndex: "analysis_type" },
      { title: t("admin.governance.columns.status"), dataIndex: "status" },
      {
        title: t("admin.governance.columns.actions"),
        key: "action",
        render: (_, row) =>
          row.kind === "analysis" && !["succeeded", "failed", "cancelled"].includes(row.status) ? (
            <Popconfirm title={t("admin.governance.cancel")} onConfirm={() => dispatch({ type: "CancelAnalysisJob", id: row.id })}>
              <Button size="small" danger loading={model.pendingId === row.id}>
                {t("admin.governance.cancel")}
              </Button>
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
            loading={model.pendingId === `db:${row.id}`}
            onClick={() => dispatch({ type: "ToggleBlastDatabase", id: Number(row.id), active: !v })}
          >
            {t(v ? "admin.governance.deactivate" : "admin.governance.activate")}
          </Button>
        ),
      },
    ];
    return (
      <PageContainer title={t("admin.governance.ops")} subTitle={t("admin.governance.detail")}>
        <Stats
          items={[
            { key: "queued", value: queue?.data ? queue.data.analysis_queued + queue.data.blast_queued : undefined, loading: queue?.isLoading },
            { key: "running", value: queue?.data ? queue.data.analysis_running + queue.data.blast_running : undefined, loading: queue?.isLoading },
            { key: "succeeded", value: queue?.data ? queue.data.analysis_succeeded + queue.data.blast_succeeded : undefined, loading: queue?.isLoading },
            { key: "failed", value: queue?.data ? queue.data.analysis_failed + queue.data.blast_failed : undefined, loading: queue?.isLoading },
          ]}
        />
        <Card
          title={t("admin.governance.jobs")}
          extra={
            <Space wrap>
              <SearchToolbar
                value={model.search}
                onChange={(value) => dispatch({ type: "SearchChanged", value })}
                placeholder={searchPlaceholder}
              />
              <Select
                value={model.opsKind}
                onChange={(kind) => dispatch({ type: "OpsKindChanged", kind })}
                options={[{ value: "analysis", label: t("admin.governance.analysis") }, { value: "blast", label: "BLAST" }]}
              />
            </Space>
          }
        >
          <LoadState query={jobs} />
          <Table
            rowKey="id"
            size="small"
            columns={jobColumns}
            dataSource={filteredJobs}
            loading={Boolean(jobs?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
        <Card title={t("admin.governance.databases")} className="mt-4">
          <LoadState query={databases} />
          <Table
            rowKey="id"
            size="small"
            columns={dbColumns}
            dataSource={databases?.data?.items ?? []}
            loading={Boolean(databases?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
      </PageContainer>
    );
  }

  if (model.module === "entities") {
    const entities = viewState.entities?.entities;
    const filteredEntities = filterBySearch(entities?.data?.items ?? [], model.search, (row) => [
      row.name,
      row.public_id,
      row.assembly,
    ]);
    const columns: TableColumnsType<EntityRow> = [
      { title: t("admin.governance.columns.name"), dataIndex: "name" },
      { title: t("admin.governance.columns.publicId"), dataIndex: "public_id", render: (v) => _value(v as string | null) },
      {
        title: t("admin.governance.columns.status"),
        dataIndex: "is_public",
        render: (v, row) => (
          <Popconfirm
            title={t(v ? "admin.governance.hide" : "admin.governance.publish")}
            onConfirm={() => dispatch({ type: "SetEntityVisibility", id: Number(row.id), isPublic: !v })}
          >
            <Button size="small" loading={model.pendingId === `entity:${row.id}`}>
              {t(v ? "admin.governance.hide" : "admin.governance.publish")}
            </Button>
          </Popconfirm>
        ),
      },
    ];
    return (
      <PageContainer title={t("admin.governance.entities")} subTitle={t("admin.governance.detail")}>
        <Stats
          items={[
            { key: "total", value: entities?.data?.total, loading: entities?.isLoading },
            { key: "hidden", value: entities?.data?.hidden, loading: entities?.isLoading },
          ]}
        />
        <Card
          title={t("admin.governance.entities")}
          extra={
            <SearchToolbar
              value={model.search}
              onChange={(value) => dispatch({ type: "SearchChanged", value })}
              placeholder={searchPlaceholder}
            />
          }
        >
          <LoadState query={entities} />
          <Table
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={filteredEntities}
            loading={Boolean(entities?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
      </PageContainer>
    );
  }

  if (model.module === "tokens") {
    const tokens = viewState.tokens?.tokens;
    const filteredTokens = filterBySearch(tokens?.data?.items ?? [], model.search, (row) => [
      row.name,
      row.prefix,
      ...(row.scopes ?? []),
    ]);
    const columns: TableColumnsType<TokenRow> = [
      { title: t("admin.governance.columns.name"), dataIndex: "name" },
      { title: t("admin.governance.columns.prefix"), dataIndex: "prefix" },
      {
        title: t("admin.governance.scopes"),
        dataIndex: "scopes",
        render: (scopes: string[]) =>
          Array.isArray(scopes) && scopes.length > 0 ? (
            <Space size={4} wrap>
              {scopes.map((scope) => (
                <Tag key={scope}>{scope}</Tag>
              ))}
            </Space>
          ) : (
            "—"
          ),
      },
      {
        title: t("admin.governance.columns.status"),
        dataIndex: "is_active",
        render: (v) => (
          <Tag color={v ? "green" : "default"}>
            {t(v ? "admin.governance.active" : "admin.governance.revoked")}
          </Tag>
        ),
      },
      {
        title: t("admin.governance.columns.actions"),
        key: "action",
        render: (_, row) =>
          row.is_active ? (
            <Popconfirm title={t("admin.governance.revoke")} onConfirm={() => dispatch({ type: "RevokeToken", id: row.id })}>
              <Button size="small" danger loading={model.pendingId === row.id}>
                {t("admin.governance.revoke")}
              </Button>
            </Popconfirm>
          ) : (
            "—"
          ),
      },
    ];
    return (
      <PageContainer title={t("admin.governance.tokens")} subTitle={t("admin.governance.detail")}>
        {model.createdToken ? (
          <Alert
            className="mb-4"
            type="success"
            showIcon
            title={t("admin.governance.createdToken")}
            description={
              <Space>
                <code>{model.createdToken}</code>
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => dispatch({ type: "CopyToken", token: model.createdToken! })}
                >
                  {t("admin.governance.copy")}
                </Button>
              </Space>
            }
          />
        ) : null}
        <Card
          title={t("admin.governance.tokens")}
          extra={
            <Space wrap>
              <SearchToolbar
                value={model.search}
                onChange={(value) => dispatch({ type: "SearchChanged", value })}
                placeholder={searchPlaceholder}
              />
              <Button type="primary" onClick={() => dispatch({ type: "OpenTokenCreate", open: true })}>
                {t("admin.governance.create")}
              </Button>
            </Space>
          }
        >
          <LoadState query={tokens} />
          <Table
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={filteredTokens}
            loading={Boolean(tokens?.isLoading)}
            scroll={{ x: "max-content" }}
            pagination={TABLE_PAGINATION}
            locale={emptyLocale(t)}
          />
        </Card>
        <Modal
          open={model.tokenCreateOpen}
          title={t("admin.governance.create")}
          okText={t("admin.governance.create")}
          cancelText={t("common.cancel")}
          onCancel={() => dispatch({ type: "OpenTokenCreate", open: false })}
          onOk={() => void createTokenForm.submit()}
          confirmLoading={model.pendingId === "__create__"}
          destroyOnHidden
          afterClose={() => createTokenForm.resetFields()}
        >
          <Form
            form={createTokenForm}
            layout="vertical"
            initialValues={{ scopes: ["reads:public"] }}
            onFinish={(v) => dispatch({ type: "SubmitTokenCreate", name: v.name, scopes: v.scopes ?? [] })}
          >
            <Form.Item name="name" label={t("admin.governance.columns.name")} rules={[{ required: true }]}>
              <Input autoComplete="off" />
            </Form.Item>
            <Form.Item name="scopes" label={t("admin.governance.scopes")}>
              <Select
                mode="multiple"
                options={TOKEN_SCOPE_OPTIONS.map((scope) => ({ value: scope, label: scope }))}
              />
            </Form.Item>
          </Form>
        </Modal>
      </PageContainer>
    );
  }

  // Storage
  const overview = viewState.storage?.overview;
  const objects = viewState.storage?.objects;
  const backups = viewState.storage?.backups;
  const filteredObjects = filterBySearch(objects?.data?.items ?? [], model.search, (row) => [
    row.original_filename,
    row.object_key,
    row.purpose,
    row.status,
  ]);
  const storageColumns: TableColumnsType<StorageObject> = [
    { title: t("admin.governance.columns.name"), dataIndex: "original_filename" },
    {
      title: t("admin.governance.columns.objectKey"),
      dataIndex: "object_key",
      render: (v) => (
        <Typography.Text className="break-all" type="secondary">
          {_value(v as string | null)}
        </Typography.Text>
      ),
    },
    { title: t("admin.governance.columns.size"), dataIndex: "size_bytes", render: (v) => formatFileSize(Number(v)) },
    { title: t("admin.governance.columns.status"), dataIndex: "status", render: (v) => <Tag>{_value(v as string | null)}</Tag> },
    {
      title: t("admin.governance.columns.actions"),
      key: "action",
      render: (_, row) => (
        <Popconfirm
          title={t(row.status === "archived" ? "admin.governance.restore" : "admin.governance.archive")}
          onConfirm={() =>
            dispatch({ type: "SetStorageStatus", id: row.id, status: row.status === "archived" ? "ready" : "archived" })
          }
        >
          <Button size="small" loading={model.pendingId === row.id}>
            {t(row.status === "archived" ? "admin.governance.restore" : "admin.governance.archive")}
          </Button>
        </Popconfirm>
      ),
    },
  ];
  const backupColumns: TableColumnsType<BackupSnapshotRow> = [
    { title: t("admin.governance.backupId"), key: "id", render: (_, row) => _value(row.id ?? row.backup_id) },
    { title: t("admin.governance.backupCreatedAt"), dataIndex: "created_at", render: (v) => _value(v as string | null) },
    { title: t("admin.governance.backupSize"), dataIndex: "size_bytes", render: (v) => (typeof v === "number" ? formatFileSize(v) : "—") },
    { title: t("admin.governance.backupStatus"), dataIndex: "status", render: (v) => <Tag>{_value(v as string | null)}</Tag> },
  ];
  return (
    <PageContainer title={t("admin.governance.storage")} subTitle={t("admin.governance.detail")}>
      <Stats
        items={[
          { key: "assets", value: overview?.data?.assets_total, loading: overview?.isLoading },
          { key: "datasets", value: overview?.data?.datasets_total, loading: overview?.isLoading },
          { key: "provenance", value: overview?.data?.provenance_rows, loading: overview?.isLoading },
          { key: "total", value: objects?.data ? formatFileSize(objects.data.total_bytes) : undefined, loading: objects?.isLoading },
        ]}
      />
      {overview?.data?.object_store_reachable === null ? (
        <Alert className="mb-4" type="info" showIcon title={t("admin.governance.notConfigured")} description={overview.data.object_store_detail} />
      ) : null}
      <Card
        title={t("admin.governance.objects")}
        extra={
          <SearchToolbar
            value={model.search}
            onChange={(value) => dispatch({ type: "SearchChanged", value })}
            placeholder={searchPlaceholder}
          />
        }
      >
        <LoadState query={objects} />
        <Table
          rowKey="id"
          size="small"
          columns={storageColumns}
          dataSource={filteredObjects}
          loading={Boolean(objects?.isLoading)}
          scroll={{ x: "max-content" }}
          pagination={TABLE_PAGINATION}
          locale={emptyLocale(t)}
        />
      </Card>
      <Card title={t("admin.governance.backups")} className="mt-4">
        <LoadState query={backups} />
        {backups?.data ? (
          backups.data.items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={backups.data.detail || t("admin.governance.notConfigured")} />
          ) : (
            <Table
              rowKey={(row, idx) => String(row.id ?? row.backup_id ?? idx)}
              size="small"
              columns={backupColumns}
              dataSource={backups.data.items}
              scroll={{ x: "max-content" }}
              pagination={TABLE_PAGINATION}
              locale={emptyLocale(t)}
            />
          )
        ) : null}
      </Card>
    </PageContainer>
  );
}
