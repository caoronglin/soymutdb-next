import { ReloadOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { formatDate } from "@soymutdb/shared/format";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Alert,
  Button,
  Descriptions,
  Empty,
  Input,
  Modal,
  PageContainer,
  ProCard,
  ProTable,
  Select,
  Skeleton,
  Space,
  Tag,
  Typography,
  type ProColumns,
} from "@/lib/antd";
import { PRO_LIST_SHELL } from "../../components/pro-table-shell";
import {
  isRollbackPending,
  publicationStatusTone,
  type StaticPublicationRow,
  type StaticPublicationTargetName,
  type StaticPublicationsMsg,
  type StaticPublicationsViewState,
} from "./model";

export function StaticPublicationsView<TRow extends StaticPublicationRow>({
  state,
  dispatch,
}: {
  state: StaticPublicationsViewState<TRow>;
  dispatch: Dispatch<StaticPublicationsMsg>;
}) {
  const { t } = useTranslation();

  if (!state.allowed) {
    return (
      <PageContainer
        title={t("admin.staticPublication.title", {
          defaultValue: "Site Publication",
        })}
      >
        <Alert
          type="warning"
          showIcon
          title={t("admin.governance.requiredRole", {
            defaultValue: "Administrator role required.",
          })}
        />
      </PageContainer>
    );
  }

  const columns: ProColumns<TRow>[] = [
    {
      title: t("admin.staticPublication.id", { defaultValue: "Publication" }),
      key: "publication_id",
      render: (_value, row) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text code>#{row.publication_id}</Typography.Text>
          <Typography.Text type="secondary">{row.target}</Typography.Text>
        </Space>
      ),
    },
    {
      title: t("admin.staticPublication.release", { defaultValue: "Release" }),
      dataIndex: "release_id",
    },
    {
      title: t("admin.staticPublication.status", { defaultValue: "Status" }),
      dataIndex: "status",
      render: (_value, row) => (
        <Tag color={publicationStatusTone(row.status)}>{row.status}</Tag>
      ),
    },
    {
      title: t("admin.staticPublication.created", { defaultValue: "Requested" }),
      dataIndex: "created_at",
      render: (value) => formatDate(value as string),
    },
    {
      title: t("common.actions"),
      key: "actions",
      render: (_value, row) => {
        const rollbackSupported = state.canRollbackRow(row);
        const showRollback =
          row.status === "published" && row.is_live && !isRollbackPending(row);
        return (
          <Space size={4} wrap>
            <Button
              type="link"
              size="small"
              data-testid={`publication-detail-${row.id}`}
              onClick={() =>
                dispatch({ type: "SelectPublication", publication: row })
              }
            >
              {t("admin.staticPublication.details", { defaultValue: "Details" })}
            </Button>
            {showRollback ? (
              <Button
                danger
                size="small"
                data-testid={`publication-rollback-${row.id}`}
                disabled={!rollbackSupported}
                title={
                  rollbackSupported
                    ? undefined
                    : t("admin.staticPublication.rollbackUnsupported", {
                        defaultValue:
                          "Remote static publication targets do not support rollback.",
                      })
                }
                onClick={() =>
                  dispatch({
                    type: "OpenRollbackModal",
                    publication: row,
                    rollbackSupported,
                  })
                }
              >
                {t("admin.staticPublication.rollback", {
                  defaultValue: "Roll back",
                })}
              </Button>
            ) : null}
          </Space>
        );
      },
    },
  ];

  const selectedDetail = state.detail ?? state.selected;
  const rollbackTargetSupported = state.rollbackTarget
    ? state.canRollbackRow(state.rollbackTarget)
    : false;

  return (
    <PageContainer
      title={t("admin.staticPublication.title", {
        defaultValue: "Site Publication",
      })}
      subTitle={t("admin.staticPublication.subtitle", {
        defaultValue:
          "Publish immutable static artifacts and roll back to the previous deployment.",
      })}
      extra={
        <Space size={4}>
          <Button
            type="primary"
            data-testid="publication-request-open"
            onClick={() => dispatch({ type: "OpenRequestModal" })}
          >
            {t("admin.staticPublication.request", {
              defaultValue: "Request publication",
            })}
          </Button>
          <Button
            icon={<ReloadOutlined aria-hidden />}
            loading={state.publicationsFetching}
            onClick={() => dispatch({ type: "RefreshPublications" })}
          >
            {t("common.refresh", { defaultValue: "Refresh" })}
          </Button>
        </Space>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ProCard
            title={t("admin.staticPublication.configuredTargets", {
              defaultValue: "Configured targets",
            })}
          >
            <Typography.Text>
              {state.targetsPending ? "—" : state.configuredTargets.length}
            </Typography.Text>
            {state.configuredTargets.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {state.configuredTargets.map((row) => (
                  <li key={row.target}>{row.description}</li>
                ))}
              </ul>
            ) : null}
          </ProCard>
          <ProCard
            title={t("admin.staticPublication.active", {
              defaultValue: "In progress",
            })}
          >
            <Typography.Text>
              {state.publicationsPending ? "—" : state.activeCount}
            </Typography.Text>
          </ProCard>
          <ProCard
            title={t("admin.staticPublication.published", {
              defaultValue: "Published",
            })}
          >
            <Typography.Text>
              {state.publicationsPending ? "—" : state.publishedCount}
            </Typography.Text>
          </ProCard>
          <ProCard
            title={t("admin.staticPublication.failed", {
              defaultValue: "Failed",
            })}
          >
            <Typography.Text>
              {state.publicationsPending ? "—" : state.failedCount}
            </Typography.Text>
          </ProCard>
        </div>

        {state.targetsError ? (
          <Alert
            type="error"
            showIcon
            title={t("admin.staticPublication.targetsFailed", {
              defaultValue: "Could not load publication targets.",
            })}
            action={
              <Button onClick={() => dispatch({ type: "RetryTargets" })}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : null}
        {state.targetsSuccess && state.configuredTargets.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            title={t("admin.staticPublication.noTargets", {
              defaultValue: "No publication target is configured.",
            })}
            description={t("admin.staticPublication.noTargetsHint", {
              defaultValue:
                "Configure local, GitHub Pages, or Cloudflare Pages delivery before requesting a publication.",
            })}
          />
        ) : null}

        <ProCard
          title={t("admin.staticPublication.history", {
            defaultValue: "Publication history",
          })}
        >
          {state.publicationsError ? (
            <Alert
              type="error"
              showIcon
              data-testid="publication-list-error"
              title={t("admin.staticPublication.listFailed", {
                defaultValue: "Could not load publication history.",
              })}
              action={
                <Button onClick={() => dispatch({ type: "RefreshPublications" })}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : state.publications.length === 0 && state.publicationsSuccess ? (
            <Empty
              description={t("admin.staticPublication.empty", {
                defaultValue: "No publication requests yet.",
              })}
            />
          ) : (
            <ProTable<TRow>
              {...PRO_LIST_SHELL}
              rowKey="id"
              dataSource={state.publications}
              columns={columns}
              loading={state.publicationsPending}
              pagination={{ pageSize: 20, showSizeChanger: true }}
              scroll={{ x: 760 }}
            />
          )}
        </ProCard>
      </div>

      <Modal
        open={state.requestOpen}
        title={t("admin.staticPublication.requestTitle", {
          defaultValue: "Request static publication",
        })}
        width={680}
        onCancel={() => dispatch({ type: "CloseRequestModal" })}
        footer={[
          <Button
            key="cancel"
            onClick={() => dispatch({ type: "CloseRequestModal" })}
            disabled={state.requestPending}
          >
            {t("common.cancel")}
          </Button>,
          <Button
            key="submit"
            type="primary"
            data-testid="publication-request-submit"
            loading={state.requestPending}
            disabled={!state.canRequest}
            onClick={() => dispatch({ type: "SubmitRequest" })}
          >
            {t("admin.staticPublication.request", {
              defaultValue: "Request publication",
            })}
          </Button>,
        ]}
      >
        <div className="space-y-4">
          <Alert
            type="info"
            showIcon
            title={t("admin.staticPublication.artifactRequired", {
              defaultValue: "A real immutable build artifact is required.",
            })}
            description={t("admin.staticPublication.artifactHint", {
              defaultValue:
                "Use an http(s) URL, or file:// for a co-located local target. The worker verifies the artifact before deployment.",
            })}
          />
          <label className="space-y-1 text-sm">
            <span>
              {t("admin.staticPublication.target", { defaultValue: "Target" })}
            </span>
            <Select
              data-testid="publication-request-target"
              value={state.target}
              onChange={(value) =>
                dispatch({
                  type: "SetTarget",
                  target: value as StaticPublicationTargetName,
                })
              }
              options={state.configuredTargets.map((row) => ({
                value: row.target,
                label: row.description,
              }))}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>
              {t("admin.staticPublication.release", {
                defaultValue: "Published release",
              })}
            </span>
            <Select
              data-testid="publication-request-release"
              value={state.releaseId}
              onChange={(value) =>
                dispatch({ type: "SetReleaseId", releaseId: String(value) })
              }
              options={state.releases.map((release) => ({
                value: release.id,
                label: `${release.version} · ${release.name}`,
              }))}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>
              {t("admin.staticPublication.pageVersion", {
                defaultValue: "Page definition version (optional)",
              })}
            </span>
            <Input
              data-testid="publication-request-page-version"
              type="number"
              min="1"
              value={state.pageVersion}
              onChange={(event) =>
                dispatch({
                  type: "SetPageVersion",
                  pageVersion: event.target.value,
                })
              }
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>
              {t("admin.staticPublication.artifactUrl", {
                defaultValue: "Build artifact URL",
              })}
            </span>
            <Input
              data-testid="publication-request-artifact"
              value={state.artifactUrl}
              maxLength={2048}
              onChange={(event) =>
                dispatch({
                  type: "SetArtifactUrl",
                  artifactUrl: event.target.value,
                })
              }
              placeholder="https://objects.example/releases/5/digest.tar.gz"
            />
          </label>
          {state.requestError ? (
            <Alert type="error" showIcon title={state.requestError} />
          ) : null}
        </div>
      </Modal>

      <Modal
        open={state.selected !== null}
        title={t("admin.staticPublication.detailTitle", {
          defaultValue: "Publication evidence",
        })}
        width={720}
        onCancel={() => dispatch({ type: "CloseDetail" })}
        footer={
          <Button onClick={() => dispatch({ type: "CloseDetail" })}>
            {t("common.close")}
          </Button>
        }
      >
        {state.selected ? (
          state.detailPending ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : state.detailError ? (
            <Alert
              type="error"
              showIcon
              title={t("admin.staticPublication.detailFailed", {
                defaultValue: "Could not load publication evidence.",
              })}
              action={
                <Button onClick={() => dispatch({ type: "RetryDetail" })}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : (
            <Descriptions
              size="small"
              column={2}
              items={[
                {
                  key: "id",
                  label: t("admin.staticPublication.rowId", {
                    defaultValue: "Row ID",
                  }),
                  children: state.selected.id,
                },
                {
                  key: "publication",
                  label: t("admin.staticPublication.id", {
                    defaultValue: "Publication",
                  }),
                  children: selectedDetail?.publication_id,
                },
                {
                  key: "target",
                  label: t("admin.staticPublication.target", {
                    defaultValue: "Target",
                  }),
                  children: selectedDetail?.target,
                },
                {
                  key: "release",
                  label: t("admin.staticPublication.release", {
                    defaultValue: "Release",
                  }),
                  children: selectedDetail?.release_id,
                },
                {
                  key: "status",
                  label: t("admin.staticPublication.status", {
                    defaultValue: "Status",
                  }),
                  children: (
                    <Tag
                      color={publicationStatusTone(
                        selectedDetail?.status ?? state.selected.status,
                      )}
                    >
                      {selectedDetail?.status ?? state.selected.status}
                    </Tag>
                  ),
                },
                {
                  key: "live",
                  label: t("admin.staticPublication.live", {
                    defaultValue: "Live deployment",
                  }),
                  children: selectedDetail?.is_live
                    ? t("common.yes", { defaultValue: "Yes" })
                    : t("common.no", { defaultValue: "No" }),
                },
                {
                  key: "rollback",
                  label: t("admin.staticPublication.rollbackStatus", {
                    defaultValue: "Rollback status",
                  }),
                  children: selectedDetail?.rollback_status ?? "—",
                },
                {
                  key: "created",
                  label: t("admin.staticPublication.created", {
                    defaultValue: "Requested",
                  }),
                  children: formatDate(
                    selectedDetail?.created_at ?? state.selected.created_at,
                  ),
                },
                {
                  key: "digest",
                  label: t("admin.staticPublication.digest", {
                    defaultValue: "Manifest digest",
                  }),
                  children: selectedDetail?.manifest_digest ?? "—",
                  span: 2,
                },
                {
                  key: "artifact",
                  label: t("admin.staticPublication.artifactUrl", {
                    defaultValue: "Build artifact URL",
                  }),
                  children: selectedDetail?.build_artifact_url ?? "—",
                  span: 2,
                },
                {
                  key: "output",
                  label: t("admin.staticPublication.output", {
                    defaultValue: "Published artifact",
                  }),
                  children: selectedDetail?.artifact_url ?? "—",
                  span: 2,
                },
                {
                  key: "remote",
                  label: t("admin.staticPublication.remote", {
                    defaultValue: "Remote deployment",
                  }),
                  children: selectedDetail?.remote_id ?? "—",
                  span: 2,
                },
                {
                  key: "error",
                  label: t("admin.staticPublication.error", {
                    defaultValue: "Error",
                  }),
                  children: selectedDetail?.error_message ?? "—",
                  span: 2,
                },
              ]}
            />
          )
        ) : null}
      </Modal>

      <Modal
        open={state.rollbackTarget !== null}
        title={t("admin.staticPublication.rollbackTitle", {
          defaultValue: "Roll back static publication",
        })}
        onCancel={() => dispatch({ type: "CloseRollbackModal" })}
        footer={[
          <Button
            key="cancel"
            onClick={() => dispatch({ type: "CloseRollbackModal" })}
            disabled={state.rollbackPendingState}
          >
            {t("common.cancel")}
          </Button>,
          <Button
            key="submit"
            danger
            type="primary"
            data-testid="publication-rollback-submit"
            loading={state.rollbackPendingState}
            disabled={
              state.rollbackReason.trim().length === 0 ||
              !rollbackTargetSupported
            }
            onClick={() =>
              dispatch({
                type: "SubmitRollback",
                rollbackSupported: rollbackTargetSupported,
              })
            }
          >
            {t("admin.staticPublication.rollback", {
              defaultValue: "Roll back",
            })}
          </Button>,
        ]}
      >
        <div className="space-y-3">
          <Alert
            type="warning"
            showIcon
            title={t("admin.staticPublication.rollbackRequestWarning", {
              defaultValue:
                "This queues a verified restore. The current publication stays live and marked published until the worker confirms the previous deployment is serving.",
            })}
          />
          <label className="space-y-1 text-sm">
            <span>
              {t("admin.releases.reason", { defaultValue: "Reason" })}
            </span>
            <Input.TextArea
              data-testid="publication-rollback-reason"
              value={state.rollbackReason}
              maxLength={2000}
              rows={4}
              onChange={(event) =>
                dispatch({
                  type: "SetRollbackReason",
                  reason: event.target.value,
                })
              }
            />
          </label>
          {state.rollbackError ? (
            <Alert type="error" showIcon title={state.rollbackError} />
          ) : null}
        </div>
      </Modal>
    </PageContainer>
  );
}
