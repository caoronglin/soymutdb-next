import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  LeftOutlined,
  ReloadOutlined,
  RightOutlined,
} from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Button,
  Empty,
  Form,
  Result,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { CopyValue } from "../../components/copy-value";
import { FadeUp } from "../../components/route-motion";
import { VariantExportControls } from "../../components/variant-export-controls";
import { SOYBEAN_CHROMOSOMES, formatPosition } from "../../lib/format";
import {
  IMPACTS,
  VARIANT_TYPES,
  type VariantImpactValue,
  type VariantRowItem,
  type VariantTypeValue,
  type VariantsMsg,
  type VariantsViewState,
} from "./model";

export function VariantsView<TRow extends VariantRowItem>({
  state,
  dispatch,
}: {
  state: VariantsViewState<TRow>;
  dispatch: Dispatch<VariantsMsg>;
}) {
  const { t } = useTranslation();
  const { search, getContent: get } = state;

  const columns: TableColumnsType<TRow> = [
    {
      title: get("variants.variantId", t("variants.variantId")),
      dataIndex: "variant_id",
      key: "variant_id",
      render: (_, row) => (
        <span className="inline-flex items-start gap-1">
          <span
            className="font-mono text-xs break-all"
            data-testid="variant-id"
          >
            {row.variant_id}
          </span>
          <CopyValue value={row.variant_id} />
        </span>
      ),
    },
    {
      title: get("variants.assembly", t("variants.assembly")),
      dataIndex: "assembly",
      key: "assembly",
      render: (_, row) =>
        row.assembly ? (
          <span
            className="font-mono text-xs break-all"
            data-testid="variant-assembly"
          >
            {row.assembly}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      title: get("variants.chromosomeLabel", t("variants.chromosomeLabel")),
      dataIndex: "chromosome",
      key: "chromosome",
      render: (_, row) => (
        <span className="font-mono text-xs">{row.chromosome}</span>
      ),
    },
    {
      title: get("variants.positionLabel", t("variants.positionLabel")),
      dataIndex: "position",
      key: "position",
      align: "right",
      render: (_, row) => (
        <span className="font-mono text-xs">
          {formatPosition(row.position)}
        </span>
      ),
    },
    {
      title: "Ref→Alt",
      dataIndex: "ref_allele",
      key: "ref_alt",
      render: (_, row) => (
        <span className="font-mono text-xs">
          {row.ref_allele}→{row.alt_allele}
        </span>
      ),
    },
    {
      title: get("variants.variantTypeLabel", t("variants.variantTypeLabel")),
      dataIndex: "variant_type",
      key: "variant_type",
      render: (_, row) => (
        <Tag className="font-mono text-[10px]">{row.variant_type}</Tag>
      ),
    },
    {
      title: get("variants.impactLabel", t("variants.impactLabel")),
      dataIndex: "impact",
      key: "impact",
      render: (_, row) =>
        row.impact ? (
          <ImpactBadge impact={row.impact} />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      title: get("variants.geneSymbol", t("variants.geneSymbol")),
      dataIndex: "gene_symbol",
      key: "gene_symbol",
      render: (_, row) =>
        row.gene_symbol ? (
          <span className="font-mono text-xs">{row.gene_symbol}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <FadeUp>
      <div className="container-prose py-10 md:py-14">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{get("variants.title", t("variants.title"))}</p>
            <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
              {get("variants.subtitle", t("variants.subtitle"))}
            </h1>
          </div>
          <VariantExportControls
            assemblyKey={state.assemblyName}
            filters={{
              chromosome: search.chromosome || undefined,
              impact: search.impact || undefined,
              variant_type: search.variant_type || undefined,
              mutant_line_public_id: search.mutant_line_public_id || undefined,
            }}
            submitLabel={get("variants.export", t("variants.export"))}
          />
        </div>

        <Form
          layout="inline"
          className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-4"
        >
          <Form.Item
            label={get("variants.assembly", t("search.genes.assembly"))}
            htmlFor="variant-assembly"
            className="mb-0"
          >
            <Select
              id="variant-assembly"
              value={state.selectedAssemblyId}
              onChange={(value) =>
                dispatch({
                  type: "SetAssembly",
                  value: typeof value === "string" ? value : undefined,
                  current: search,
                })
              }
              loading={state.assembliesLoading}
              disabled={state.assembliesIsError}
              placeholder={t("search.genes.assemblyPlaceholder")}
              style={{ width: 190 }}
              options={state.assemblyOptions}
            />
          </Form.Item>

          <Form.Item
            label={get("variants.chromosome", t("variants.chromosome"))}
            htmlFor="variant-chromosome"
            className="mb-0"
          >
            <Select
              id="variant-chromosome"
              value={search.chromosome || "all"}
              onChange={(value) =>
                dispatch({
                  type: "SetChromosome",
                  value,
                  current: search,
                })
              }
              style={{ width: 170 }}
              options={[
                {
                  value: "all",
                  label: get(
                    "variants.allChromosomes",
                    t("variants.allChromosomes"),
                  ),
                },
                ...SOYBEAN_CHROMOSOMES.map((chromosome) => ({
                  value: chromosome,
                  label: chromosome,
                })),
              ]}
            />
          </Form.Item>

          <Form.Item
            label={get("variants.variantType", t("variants.variantType"))}
            htmlFor="variant-type"
            className="mb-0"
          >
            <Select<"all" | VariantTypeValue>
              id="variant-type"
              value={search.variant_type || "all"}
              onChange={(value) =>
                dispatch({
                  type: "SetVariantType",
                  value: value === "all" ? "" : (value as VariantTypeValue),
                  current: search,
                })
              }
              style={{ width: 170 }}
              options={[
                {
                  value: "all",
                  label: get("variants.allTypes", t("variants.allTypes")),
                },
                ...VARIANT_TYPES.map((variantType) => ({
                  value: variantType,
                  label: variantType,
                })),
              ]}
            />
          </Form.Item>

          <Form.Item
            label={get("variants.impact", t("variants.impact"))}
            htmlFor="variant-impact"
            className="mb-0"
          >
            <Select<"all" | VariantImpactValue>
              id="variant-impact"
              value={search.impact || "all"}
              onChange={(value) =>
                dispatch({
                  type: "SetImpact",
                  value: value === "all" ? "" : (value as VariantImpactValue),
                  current: search,
                })
              }
              style={{ width: 170 }}
              options={[
                {
                  value: "all",
                  label: get("variants.allImpacts", t("variants.allImpacts")),
                },
                ...IMPACTS.map((impact) => ({ value: impact, label: impact })),
              ]}
            />
          </Form.Item>

          {search.mutant_line_public_id ? (
            <Form.Item className="mb-0">
              <Tag
                closable
                onClose={() =>
                  dispatch({ type: "ClearMutantFilter", current: search })
                }
              >
                {t("mutants.detail.variantFilter", {
                  id: search.mutant_line_public_id,
                })}
              </Tag>
            </Form.Item>
          ) : null}

          <Form.Item className="mb-0">
            <Button
              icon={<ReloadOutlined />}
              onClick={() =>
                dispatch({
                  type: "ResetFilters",
                  assembly: search.assembly,
                })
              }
              disabled={state.activeFilters === 0}
            >
              {t("common.clear")}
            </Button>
          </Form.Item>
        </Form>

        {state.assemblyStatus === "unknown" ||
        state.assemblyStatus === "ambiguous" ? (
          <Empty
            className="mt-6"
            data-testid="variants-unknown-assembly"
            description={
              state.assemblyStatus === "ambiguous"
                ? t("search.ambiguousAssembly", {
                    matches: state.ambiguousMatchesText,
                  })
                : t("search.assemblyUnavailable")
            }
          />
        ) : null}

        <div
          className="mt-4"
          role="region"
          aria-label={t("variants.resultsAria")}
        >
          {state.isError ? (
            <div role="alert">
              <Result
                status="error"
                title={t("variants.loadError")}
                extra={
                  <Button
                    loading={state.isFetching}
                    onClick={() => dispatch({ type: "RetryVariants" })}
                  >
                    {t("common.retry")}
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              {state.releaseId ? (
                <Typography.Text
                  type="secondary"
                  className="mb-2 block text-xs"
                  data-testid="variant-release-scope"
                >
                  {`${t("search.releaseLabel")}: ${state.releaseId}`}
                </Typography.Text>
              ) : null}

              <Table<TRow>
                rowKey={state.rowKey}
                onRow={() =>
                  ({
                    "data-testid": "variant-row",
                  }) as React.HTMLAttributes<HTMLElement>
                }
                columns={columns}
                dataSource={state.rows}
                loading={state.isLoading}
                pagination={false}
                scroll={{ x: "max-content" }}
                locale={{
                  emptyText: (
                    <Empty
                      description={
                        <Typography.Text type="secondary">
                          {get("variants.noResults", t("variants.noResults"))}
                          <br />
                          <span className="text-xs">{t("common.noResults")}</span>
                        </Typography.Text>
                      }
                    />
                  ),
                }}
              />

              <nav aria-label={t("common.pagination")}>
                <Space className="mt-3" size="small">
                  <Button
                    size="small"
                    icon={<LeftOutlined />}
                    disabled={state.atFirstPage}
                    onClick={() =>
                      dispatch({
                        type: "PreviousPage",
                        prevCursor: state.prevCursor,
                        current: search,
                      })
                    }
                  >
                    {t("common.previous")}
                  </Button>
                  <Button
                    size="small"
                    icon={<RightOutlined />}
                    iconPlacement="end"
                    disabled={!state.hasMore || !state.nextCursor}
                    onClick={() => {
                      if (!state.nextCursor) return;
                      dispatch({
                        type: "NextPage",
                        nextCursor: state.nextCursor,
                        current: search,
                      });
                    }}
                  >
                    {t("common.next")}
                  </Button>
                  {state.totalCount != null ? (
                    <Typography.Text type="secondary" className="text-xs">
                      {t("variants.totalCount", { count: state.totalCount })}
                    </Typography.Text>
                  ) : null}
                </Space>
              </nav>
            </>
          )}
        </div>
      </div>
    </FadeUp>
  );
}

function ImpactBadge({ impact }: { impact: string }) {
  const tone =
    impact === "HIGH"
      ? "high"
      : impact === "MODERATE"
        ? "moderate"
        : impact === "LOW"
          ? "low"
          : "modifier";
  const color = `var(--impact-${tone})`;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span
        className="size-2 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      <span className="font-mono">{impact}</span>
    </span>
  );
}
