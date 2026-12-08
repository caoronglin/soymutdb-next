import type * as React from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  CaretRightOutlined as Play,
  DownloadOutlined,
} from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  Result,
  Row,
  Select,
  Skeleton,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { FadeUp } from "../../components/route-motion";
import {
  contextForBlastJob,
  type BlastEngineValue,
  type BlastHitRow,
  type BlastMsg,
  type BlastProgramValue,
  type BlastViewState,
} from "./model";

export function BlastView<THit extends BlastHitRow>({
  state,
  dispatch,
}: {
  state: BlastViewState<THit>;
  dispatch: Dispatch<BlastMsg>;
}) {
  const { t } = useTranslation();
  const { form, errors, activeJob, activeContext, getContent: get } = state;

  const databaseOptions: {
    value: string;
    label: React.ReactNode;
    disabled?: boolean;
  }[] = state.databasesLoading
    ? [
        {
          value: "__loading__",
          label: get("ui.loading", t("common.loading")),
          disabled: true,
        },
      ]
    : state.databaseOptions.length === 0
      ? [
          {
            value: "__empty__",
            label: get("ui.noResults", t("blast.noDatabases")),
            disabled: true,
          },
        ]
      : state.databaseOptions.map((option) => ({
          value: option.value,
          disabled: option.disabled,
          label: (
            <span className="flex items-center gap-2">
              <span>{option.label}</span>
              {option.assemblyName ? (
                <span className="text-xs text-muted-foreground">
                  · {option.assemblyName}
                </span>
              ) : null}
              {option.assemblyIsDefault ? (
                <Tag className="m-0 text-[9px] uppercase">
                  {t("blast.defaultTag")}
                </Tag>
              ) : null}
            </span>
          ),
        }));

  const provenanceItems = state.provenanceItems.map((item) => ({
    key: item.key,
    label: t(item.labelKey),
    children: item.value,
  }));

  const hitsColumns: TableColumnsType<THit> = [
    {
      title: t("search.genes.colAssembly"),
      key: "assembly",
      width: 160,
      render: () => {
        const context = activeJob ? contextForBlastJob(activeJob) : null;
        if (!context) {
          return (
            <span className="font-mono text-xs text-muted-foreground">—</span>
          );
        }
        return (
          <span className="font-mono text-xs text-muted-foreground">
            {context.assembly}
            <span className="block text-[10px]">
              {`${t("search.releaseLabel")} ${context.release}`}
            </span>
          </span>
        );
      },
    },
    {
      title: get("blast.hitSequenceId", t("blast.hitSequenceId")),
      key: "subject",
      width: 160,
      render: (_, hit) => (
        <span className="font-mono text-xs font-medium">
          {hit.query_id ?? state.inputSequenceId ?? "—"}
        </span>
      ),
    },
    {
      title: get("blast.hitCoverage", t("blast.hitCoverage")),
      dataIndex: "percent_identity",
      key: "identity",
      width: 110,
      render: (_, hit) => {
        const identity = hit.percent_identity;
        return identity != null ? (
          <span className="font-mono text-xs">{identity.toFixed(1)}%</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        );
      },
    },
    {
      title: get("blast.hitProteinCoords", t("blastSearch.subjectCoordinates")),
      key: "proteinCoords",
      width: 150,
      render: (_, hit) => (
        <span className="font-mono text-xs">
          {hit.subject_start}-{hit.subject_end}
        </span>
      ),
    },
    {
      title: get("blast.hitEValue", t("blast.hitEValue")),
      dataIndex: "evalue",
      key: "evalue",
      width: 110,
      render: (_, hit) =>
        hit.evalue != null ? (
          <span className="font-mono text-xs">{hit.evalue.toExponential(2)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      title: get("blast.hitGeneId", t("blast.hitGeneId")),
      key: "gene",
      width: 180,
      render: (_, hit) => {
        const geneId = hit.subject_id;
        const context = activeJob ? contextForBlastJob(activeJob) : null;
        const canSearch = context != null && context.release === state.currentRelease;
        return (
          <Button
            size="small"
            className="h-auto whitespace-normal break-all py-1 text-left font-mono text-xs"
            title={canSearch ? geneId : t("blast.geneSearchReleaseMismatch")}
            disabled={!geneId || !canSearch}
            onClick={() => {
              if (!geneId || !context || !canSearch) return;
              dispatch({
                type: "OpenGeneSearch",
                geneId,
                assembly: context.assembly,
              });
            }}
          >
            {geneId ?? t("blast.actions.geneSearch")}
          </Button>
        );
      },
    },
    {
      title: t("blast.actions.gbrowse"),
      key: "gbrowse",
      width: 140,
      render: (_, hit) => {
        const context = activeJob ? contextForBlastJob(activeJob) : null;
        return (
          <Button
            size="small"
            data-testid="blast-gbrowse-link"
            disabled={
              !context ||
              !hit.subject_id?.trim() ||
              state.resolvingHit != null
            }
            loading={state.resolvingHit === hit.subject_id}
            onClick={() => {
              if (activeJob) {
                dispatch({
                  type: "ResolveGenomeBrowser",
                  jobId: activeJob.id,
                  hitSubjectId: hit.subject_id,
                });
              }
            }}
            title={context ? undefined : t("browser.contextMissingDescription")}
          >
            {t(
              state.resolvingHit === hit.subject_id
                ? "blast.jbrowse.resolving"
                : "blast.actions.gbrowse",
            )}
          </Button>
        );
      },
    },
  ];

  return (
    <FadeUp>
      <div className="container-prose py-10 md:py-14">
        <p className="eyebrow">{t("blast.title")}</p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
          {t("blast.subtitle")}
        </h1>
        <div className="mt-3">
          <Link to="/search/blast">{t("blast.publicWorkflow")}</Link>
        </div>

        <Card
          className="mt-8"
          title={<span className="text-base">{t("blast.title")}</span>}
        >
          <Form
            layout="vertical"
            onFinish={() => dispatch({ type: "SubmitRequested" })}
          >
            <Row gutter={[24, 0]}>
              <Col xs={24} md={8}>
                <Form.Item
                  label={get("blast.searchType", t("blast.searchType"))}
                  help={errors.program ?? undefined}
                  validateStatus={errors.program ? "error" : undefined}
                >
                  <Flex gap={8}>
                    <Select
                      className="min-w-0 flex-1"
                      aria-label={t("blastPublic.engine")}
                      value={form.engine}
                      onChange={(value: BlastEngineValue) =>
                        dispatch({ type: "EngineChanged", engine: value })
                      }
                      options={state.engineOptions}
                    />
                    <Select
                      className="min-w-0 flex-1"
                      aria-label={t("blastPublic.program")}
                      value={form.program}
                      onChange={(value: BlastProgramValue) =>
                        dispatch({ type: "ProgramChanged", program: value })
                      }
                      options={state.programOptions}
                    />
                  </Flex>
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  label={get("blast.database", t("blast.database"))}
                  htmlFor="database"
                  help={errors.database ?? undefined}
                  validateStatus={errors.database ? "error" : undefined}
                >
                  <Select
                    id="database"
                    data-testid="blast-database"
                    value={form.database}
                    onChange={(value) =>
                      dispatch({ type: "DatabaseChanged", database: value })
                    }
                    placeholder={t("blast.referencePlaceholder")}
                    status={errors.database ? "error" : undefined}
                    options={databaseOptions}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label=" " colon={false}>
                  <Typography.Text type="secondary" className="text-xs">
                    {t("blast.parametersHint")}
                  </Typography.Text>
                </Form.Item>
              </Col>
            </Row>

            {provenanceItems.length > 0 ? (
              <Descriptions
                className="mb-6"
                size="small"
                bordered
                column={{ xs: 1, sm: 2, md: 3, lg: 5 }}
                title={
                  <span className="text-sm font-medium">
                    {t("blastSearch.provenance")}
                  </span>
                }
                items={provenanceItems}
              />
            ) : null}

            <Form.Item
              label={t(
                state.queryAlphabet === "prot"
                  ? "blastSearch.proteinInput"
                  : "blastSearch.nucleotideInput",
              )}
              htmlFor="sequence"
              help={errors.sequence ?? undefined}
              validateStatus={errors.sequence ? "error" : undefined}
            >
              <Input.TextArea
                id="sequence"
                data-testid="blast-sequence"
                value={form.sequence}
                onChange={(event) =>
                  dispatch({
                    type: "SequenceChanged",
                    sequence: event.target.value,
                  })
                }
                autoSize={{ minRows: 6, maxRows: 14 }}
                status={errors.sequence ? "error" : undefined}
                placeholder={get(
                  "blast.sequencePlaceholder",
                  t("blast.sequencePlaceholder"),
                )}
                className="font-mono text-sm"
              />
            </Form.Item>

            <Row gutter={[24, 0]}>
              <Col xs={12} md={6}>
                <Form.Item
                  label={get("blast.eValue", t("blast.eValue"))}
                  htmlFor="e_value"
                  help={errors.parameters}
                  validateStatus={errors.parameters ? "error" : undefined}
                >
                  <Input
                    id="e_value"
                    className="font-mono"
                    value={form.e_value}
                    status={errors.parameters ? "error" : undefined}
                    onChange={(event) =>
                      dispatch({
                        type: "EValueChanged",
                        value: event.target.value,
                      })
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item
                  label={get("blast.maxHits", t("blast.maxHits"))}
                  htmlFor="max_hits"
                  help={errors.parameters ? " " : undefined}
                  validateStatus={errors.parameters ? "error" : undefined}
                >
                  <Input
                    id="max_hits"
                    className="font-mono"
                    type="number"
                    min={1}
                    max={500}
                    value={form.max_hits}
                    status={errors.parameters ? "error" : undefined}
                    onChange={(event) =>
                      dispatch({
                        type: "MaxHitsChanged",
                        value: event.target.value,
                      })
                    }
                  />
                </Form.Item>
              </Col>
            </Row>

            <Flex wrap gap={12} align="center">
              <Button
                type="primary"
                htmlType="submit"
                size="large"
                data-testid="blast-submit"
                loading={state.isSubmitting}
                disabled={!state.canSubmit}
                title={
                  !state.isSignedIn
                    ? t("blast.submitRequiresLogin")
                    : !state.canSubmit
                      ? t("blast.submitRequiresResearcher")
                      : undefined
                }
                icon={<Play className="size-4" aria-hidden />}
              >
                {get("blast.submit", t("blast.submit"))}
              </Button>
              <Button size="large" onClick={() => dispatch({ type: "ClearForm" })}>
                {t("blast.clear")}
              </Button>
            </Flex>

            {!state.currentUserLoading && !state.canSubmit ? (
              <Alert
                className="mt-4"
                type="info"
                showIcon
                title={
                  state.isSignedIn
                    ? t("blast.submitRequiresResearcher")
                    : t("blast.submitRequiresLogin")
                }
              />
            ) : null}

            {state.submitErrorMessage ? (
              <Alert
                className="mt-4"
                type="error"
                showIcon
                title={get(
                  "ui.errorRetry",
                  t("blast.submitFailed", {
                    message: state.submitErrorMessage,
                  }),
                )}
              />
            ) : null}
          </Form>
        </Card>

        <Card
          className="mt-6"
          title={<span className="text-base">{t("blast.myJobs")}</span>}
          extra={
            state.isSignedIn ? (
              <Typography.Text type="secondary">
                {t("blast.jobHistory")}
              </Typography.Text>
            ) : null
          }
        >
          {state.currentUserLoading ? (
            <Skeleton active paragraph={{ rows: 2 }} title={false} />
          ) : !state.isSignedIn ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span className="text-sm text-muted-foreground">
                  {t("blast.noJobsAnonymous")}
                </span>
              }
            >
              <Button type="primary" href={state.loginHref}>
                {t("auth.login")}
              </Button>
            </Empty>
          ) : state.jobsLoading ? (
            <Skeleton active paragraph={{ rows: 3 }} title={false} />
          ) : state.jobs.length === 0 ? (
            <Empty description={get("ui.noResults", t("blast.noJobs"))} />
          ) : (
            <ul className="m-0 list-none p-0">
              {state.jobs.map((job) => (
                <li
                  key={job.id}
                  className="border-b border-border/60 py-3 last:border-b-0"
                >
                  <Flex wrap gap={12} align="center" justify="space-between">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs">
                        {job.id.slice(0, 12)}…
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {job.engineLabel} · {job.program} · {job.database}
                      </p>
                    </div>
                    <Flex gap={12} align="center" style={{ flexShrink: 0 }}>
                      <Tag
                        color={
                          job.status === "completed"
                            ? "success"
                            : job.status === "failed"
                              ? "error"
                              : "processing"
                        }
                        className="m-0 text-[10px] uppercase"
                      >
                        {job.status}
                      </Tag>
                      {job.status === "completed" ? (
                        <Button
                          size="small"
                          type={job.isActive ? "primary" : "default"}
                          onClick={() =>
                            dispatch({
                              type: "ToggleJobResults",
                              jobId: job.id,
                            })
                          }
                        >
                          {t("blast.viewResults")}
                        </Button>
                      ) : null}
                    </Flex>
                  </Flex>

                  {job.isActive && activeJob ? (
                    <div className="mt-4">
                      {!activeContext ? (
                        <Alert
                          className="mb-3"
                          type="warning"
                          showIcon
                          title={t("browser.contextMissingTitle")}
                          description={t("browser.contextMissingDescription")}
                        />
                      ) : null}
                      {state.navigationError ? (
                        <Alert
                          className="mb-3"
                          type="error"
                          showIcon
                          title={state.navigationError}
                        />
                      ) : null}
                      {state.hitsDownload ? (
                        <Flex justify="flex-end" className="mb-3">
                          <Button
                            size="small"
                            data-testid="blast-download"
                            icon={<DownloadOutlined aria-hidden />}
                            href={state.hitsDownload.href}
                            download={state.hitsDownload.filename}
                            target="_blank"
                            rel="noreferrer"
                            title={t("blastSearch.downloadFilenameHint")}
                          >
                            {t("blast.download")}
                          </Button>
                        </Flex>
                      ) : null}
                      {state.hitsLoading ? (
                        <Skeleton active paragraph={{ rows: 4 }} title={false} />
                      ) : state.hitsIsError ? (
                        <div role="alert">
                          <Result
                            status="error"
                            title={t("blast.hitsLoadError")}
                            extra={
                              <Button
                                loading={state.hitsFetching}
                                onClick={() => dispatch({ type: "RetryHits" })}
                              >
                                {t("common.retry")}
                              </Button>
                            }
                          />
                        </div>
                      ) : state.hits.length === 0 ? (
                        <Empty description={get("ui.noResults", t("blast.noHits"))} />
                      ) : (
                        <Table<THit>
                          rowKey={(hit) => String(hit.hsp_num)}
                          columns={hitsColumns}
                          dataSource={state.hits}
                          loading={state.hitsFetching}
                          size="small"
                          pagination={
                            state.hits.length > 25
                              ? { pageSize: 25, showSizeChanger: false }
                              : false
                          }
                          scroll={{ x: "max-content" }}
                        />
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </FadeUp>
  );
}
