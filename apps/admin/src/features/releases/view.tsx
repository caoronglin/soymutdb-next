import * as React from "react";
import { ReloadOutlined } from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import { formatDate, formatNumber } from "@soymutdb/shared/format";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Descriptions,
  Input,
  PageContainer,
  ProCard,
  ProTable,
  Select,
  Space,
  Tag,
  Typography,
  type ProColumns,
} from "@/lib/antd";
import { PRO_LIST_SHELL } from "../../components/pro-table-shell";
import { statusTone, type ReleaseRow } from "../../routes/releases/release-rows";
import {
  filterReleases,
  presentReleaseStatuses,
  summarizeReleases,
  type ReleasesModel,
  type ReleasesMsg,
  type ReleasesViewState,
} from "./model";

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function ReleasesView({
  model,
  dispatch,
  viewState,
  renderActions,
  createDialog,
}: {
  model: ReleasesModel;
  dispatch: Dispatch<ReleasesMsg>;
  viewState: ReleasesViewState;
  renderActions: (release: ReleaseRow, rollbackDisabled: boolean) => React.ReactNode;
  createDialog: React.ReactNode;
}) {
  const { t } = useTranslation();

  const statuses = React.useMemo(
    () => presentReleaseStatuses(viewState.releases),
    [viewState.releases],
  );
  const filtered = React.useMemo(
    () => filterReleases(viewState.releases, model.search, model.statusFilter),
    [viewState.releases, model.search, model.statusFilter],
  );
  const { activeRelease, publishedCount, draftCount } = React.useMemo(
    () => summarizeReleases(viewState.releases),
    [viewState.releases],
  );

  const columns: ProColumns<ReleaseRow>[] = [
    {
      title: t("releases.releaseName"),
      key: "release",
      editable: false,
      render: (_value, release) => (
        <Space orientation="vertical" size={2}>
          <Typography.Text code>{release.id}</Typography.Text>
          <Typography.Text code type="secondary">
            {release.version || release.id}
          </Typography.Text>
          {release.name ? <Typography.Text type="secondary">{release.name}</Typography.Text> : null}
          {release.isActive ? <Tag color="green">{t("releases.active")}</Tag> : null}
        </Space>
      ),
    },
    {
      title: t("releases.status"),
      key: "status",
      editable: false,
      render: (_value, release) => (
        <Tag color={statusTone(release.status)}>
          {t(`releaseStatus.${release.status}`, { defaultValue: release.status })}
        </Tag>
      ),
    },
    {
      title: t("releases.variantCount"),
      key: "variant_count",
      align: "right",
      editable: false,
      render: (_value, release) => formatNumber(release.variantCount),
    },
    {
      title: t("releases.releaseDate"),
      key: "published_at",
      editable: false,
      render: (_value, release) => <Typography.Text>{formatDate(release.publishedAt)}</Typography.Text>,
    },
    {
      title: t("common.actions"),
      key: "actions",
      editable: false,
      render: (_value, release) => (
        <Space size={4} wrap>
          <Button
            type="link"
            data-testid={`release-details-${release.id}`}
            onClick={() => dispatch({ type: "SelectRelease", id: release.id })}
          >
            {t("releases.viewDetails")}
          </Button>
          {renderActions(release, viewState.activeError)}
        </Space>
      ),
    },
  ];

  return (
    <PageContainer
      title={t("admin.releases.title", { defaultValue: "Releases" })}
      subTitle={t("admin.releasesHint", {
        defaultValue: "Release versions, publication status and database counts.",
      })}
      extra={
        <Space size={4}>
          {viewState.canManageReleases ? (
            <Button
              type="primary"
              data-testid="release-create-open"
              onClick={() => dispatch({ type: "OpenCreate", open: true })}
            >
              {t("admin.releases.create", { defaultValue: "Create release" })}
            </Button>
          ) : null}
          <Button
            icon={<ReloadOutlined aria-hidden />}
            loading={viewState.listFetching}
            onClick={() => dispatch({ type: "RefreshList" })}
            data-testid="releases-refresh"
          >
            {t("common.refresh", { defaultValue: "Refresh" })}
          </Button>
        </Space>
      }
    >
      {viewState.activeError ? (
        <Alert
          type="warning"
          showIcon
          data-testid="active-release-error"
          title={t("admin.releases.activeUnavailable", {
            defaultValue:
              "The active release pointer could not be read; rollback is disabled until it refreshes.",
          })}
          action={
            <Button
              size="small"
              loading={viewState.activeFetching}
              onClick={() => dispatch({ type: "RetryActive" })}
            >
              {t("common.retry")}
            </Button>
          }
        />
      ) : null}

      {viewState.listPending ? (
        <ProCard loading data-testid="releases-loading" />
      ) : viewState.listError ? (
        <Alert
          type="error"
          showIcon
          data-testid="releases-error"
          title={t("common.errorDescription")}
          action={
            <Button
              size="small"
              loading={viewState.listFetching}
              onClick={() => dispatch({ type: "RefreshList" })}
              data-testid="releases-retry"
            >
              {t("common.retry")}
            </Button>
          }
        />
      ) : viewState.releases.length === 0 ? (
        <ProCard data-testid="releases-empty">
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Typography.Title level={5} style={{ margin: 0 }}>
              {t("admin.releasesEmpty.title", { defaultValue: "No releases yet" })}
            </Typography.Title>
            <Typography.Text type="secondary" style={{ maxWidth: 520 }}>
              {t("admin.releasesEmpty.description", {
                defaultValue:
                  "A release groups the data imported for one assembly version. Create one from the import workflow, then publish it to serve it on the public site.",
              })}
            </Typography.Text>
            <Space>
              <Button type="primary" href="#/imports">
                {t("admin.releasesEmpty.openImports", { defaultValue: "Open imports" })}
              </Button>
              <Button href="#/site-control">
                {t("admin.releasesEmpty.openSiteControl", { defaultValue: "Site control" })}
              </Button>
            </Space>
          </div>
        </ProCard>
      ) : (
        <>
          <div data-testid="releases-summary" className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label={t("admin.releasesSummary.total", { defaultValue: "Total releases" })}
              value={formatNumber(viewState.releases.length)}
            />
            <SummaryCard
              label={t("admin.releasesSummary.published", { defaultValue: "Published" })}
              value={formatNumber(publishedCount)}
            />
            <SummaryCard
              label={t("admin.releasesSummary.draft", { defaultValue: "Drafts" })}
              value={formatNumber(draftCount)}
            />
            <SummaryCard
              label={t("admin.releasesSummary.active", { defaultValue: "Active release" })}
              value={activeRelease ? activeRelease.version || activeRelease.id : "—"}
              hint={
                activeRelease
                  ? t("admin.releasesSummary.activeVariants", {
                      defaultValue: "{{count}} variants in release",
                      count: formatNumber(activeRelease.variantCount),
                    })
                  : t("admin.releasesSummary.noActive", {
                      defaultValue: "No active release pointer",
                    })
              }
            />
          </div>

          <ProCard>
            <div data-testid="releases-table">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Input
                  allowClear
                  value={model.search}
                  onChange={(event) => dispatch({ type: "SearchChanged", value: event.target.value })}
                  placeholder={t("admin.releasesFilter.search", {
                    defaultValue: "Search by name, version, or ID",
                  })}
                  aria-label={t("admin.releasesFilter.search", {
                    defaultValue: "Search by name, version, or ID",
                  })}
                  style={{ maxWidth: 320 }}
                />
                <Select
                  value={model.statusFilter}
                  onChange={(status) => dispatch({ type: "StatusFilterChanged", status })}
                  aria-label={t("admin.releasesFilter.status", { defaultValue: "Filter by status" })}
                  style={{ width: 180 }}
                  options={[
                    { value: "all", label: t("common.all", { defaultValue: "All" }) },
                    ...statuses.map((status) => ({
                      value: status,
                      label: t(`releaseStatus.${status}`, { defaultValue: status }),
                    })),
                  ]}
                />
                <Typography.Text type="secondary" className="text-xs">
                  {t("admin.releasesFilter.matching", {
                    defaultValue: "{{shown}} / {{total}} matching",
                    shown: formatNumber(filtered.length),
                    total: formatNumber(viewState.releases.length),
                  })}
                </Typography.Text>
              </div>
              {filtered.length === 0 ? (
                <div className="py-10 text-center" data-testid="releases-filtered-empty">
                  <Typography.Text type="secondary">
                    {t("admin.releasesFilter.empty", {
                      defaultValue: "No releases match the current filters.",
                    })}
                  </Typography.Text>
                </div>
              ) : (
                <ProTable<ReleaseRow>
                  {...PRO_LIST_SHELL}
                  rowKey="id"
                  dataSource={filtered}
                  columns={columns}
                  pagination={{ pageSize: 10, showSizeChanger: true }}
                  scroll={{ x: 760 }}
                  onRow={() =>
                    ({ "data-testid": "release-row" }) as React.HTMLAttributes<HTMLTableRowElement>
                  }
                />
              )}
            </div>
          </ProCard>
        </>
      )}

      {model.selectedId ? (
        <ProCard
          style={{ marginTop: 16 }}
          title={
            <span data-testid="release-detail-heading">
              {t("releases.viewDetails")} · <Typography.Text code>{model.selectedId}</Typography.Text>
            </span>
          }
          extra={
            <Button
              size="small"
              data-testid="release-detail-close"
              onClick={() => dispatch({ type: "SelectRelease", id: null })}
            >
              {t("common.close")}
            </Button>
          }
        >
          {viewState.detailPending ? (
            <ProCard loading data-testid="release-detail-loading" />
          ) : viewState.detailError ? (
            <Alert
              type="error"
              showIcon
              data-testid="release-detail-error"
              title={t("common.errorDescription")}
              action={
                <Button
                  size="small"
                  loading={viewState.detailFetching}
                  onClick={() => dispatch({ type: "RetryDetail" })}
                  data-testid="release-detail-retry"
                >
                  {t("common.retry")}
                </Button>
              }
            />
          ) : viewState.detail === null ? (
            <Typography.Text type="secondary" data-testid="release-detail-empty">
              {t("common.noData")}
            </Typography.Text>
          ) : (
            <Descriptions
              size="small"
              column={2}
              data-testid="release-detail-list"
              items={[
                { key: "name", label: t("releases.releaseName"), children: viewState.detail.name || "—" },
                {
                  key: "version",
                  label: t("releases.version", { defaultValue: "Version" }),
                  children: viewState.detail.version || "—",
                },
                {
                  key: "status",
                  label: t("releases.status"),
                  children: (
                    <Tag color={statusTone(viewState.detail.status)}>
                      {t(`releaseStatus.${viewState.detail.status}`, {
                        defaultValue: viewState.detail.status,
                      })}
                    </Tag>
                  ),
                },
                {
                  key: "published",
                  label: t("releases.releaseDate"),
                  children: formatDate(viewState.detail.publishedAt),
                },
                {
                  key: "variants",
                  label: t("releases.variantCount"),
                  children: formatNumber(viewState.detail.variantCount),
                },
                {
                  key: "genes",
                  label: t("releases.geneCount"),
                  children: formatNumber(viewState.detail.geneCount),
                },
                {
                  key: "lines",
                  label: t("releases.mutantLineCount"),
                  children: formatNumber(viewState.detail.mutantLineCount),
                },
                {
                  key: "updated",
                  label: t("common.updated"),
                  children: formatDate(viewState.detail.updatedAt),
                },
                ...(viewState.detail.isActive
                  ? [
                      {
                        key: "active",
                        label: t("common.status"),
                        children: <Tag color="green">{t("releases.active")}</Tag>,
                      },
                    ]
                  : []),
                {
                  key: "description",
                  label: t("releases.description", { defaultValue: "Description" }),
                  span: 2,
                  children: viewState.detail.description || "—",
                },
                ...(viewState.adminDetail
                  ? [
                      {
                        key: "assembly",
                        label: t("admin.releases.assembly", { defaultValue: "Assembly" }),
                        span: 2,
                        children: viewState.adminDetail.assembly || "—",
                      },
                      {
                        key: "manifest",
                        label: t("admin.releases.manifest", { defaultValue: "Manifest JSON" }),
                        span: 2,
                        children: (
                          <pre className="max-w-full overflow-auto whitespace-pre-wrap text-xs">
                            {JSON.stringify(viewState.adminDetail.manifest, null, 2) || "—"}
                          </pre>
                        ),
                      },
                      {
                        key: "readiness",
                        label: t("admin.releases.readinessEvidence", { defaultValue: "Readiness" }),
                        span: 2,
                        children: (
                          <Space wrap>
                            {Object.entries(viewState.adminDetail.readiness).map(([key, value]) => (
                              <Tag key={key} color={value ? "green" : "red"}>
                                {key}:{" "}
                                {value
                                  ? t("common.yes", { defaultValue: "Yes" })
                                  : t("common.no", { defaultValue: "No" })}
                              </Tag>
                            ))}
                          </Space>
                        ),
                      },
                      {
                        key: "datasets",
                        label: t("admin.releases.datasets", { defaultValue: "Data sets" }),
                        span: 2,
                        children: viewState.adminDetail.datasets.length ? (
                          <ul className="list-disc pl-5">
                            {viewState.adminDetail.datasets.map((dataset) => (
                              <li key={dataset.id}>
                                #{dataset.id} · {dataset.type} · {dataset.status}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          "—"
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </ProCard>
      ) : null}

      {createDialog}
    </PageContainer>
  );
}
