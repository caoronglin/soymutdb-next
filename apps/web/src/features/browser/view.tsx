import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  AimOutlined,
  ArrowLeftOutlined,
  DownloadOutlined,
  ExportOutlined,
  ReloadOutlined,
  SearchOutlined,
  SlidersOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  GenomeWorkbench,
  type AnalysisType,
  type CandidateRegion,
  type TrackDisplayMode,
  type VariantPoint,
  type WorkbenchTrackId,
} from "@soymutdb/genome-view";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Input,
  InputNumber,
  ProCard,
  Segmented,
  Skeleton,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
  Upload,
  type TableColumnsType,
} from "@/lib/antd";
import { FadeUp } from "../../components/route-motion";
import { SOYBEAN_CHROMOSOMES } from "../../lib/format";
import type { BrowserModel, BrowserMsg, BrowserViewState } from "./model";

export function BrowserView({
  model,
  dispatch,
  viewState,
}: {
  model: BrowserModel;
  dispatch: Dispatch<BrowserMsg>;
  viewState: BrowserViewState;
}) {
  const { t } = useTranslation();

  if (viewState.contextMissing) {
    return (
      <section className="container-prose section-rhythm" data-testid="browser-missing-context">
        <Card>
          <Typography.Title level={1}>{t("browser.contextMissingTitle")}</Typography.Title>
          <Typography.Paragraph type="secondary">
            {t("browser.contextMissingDescription")}
          </Typography.Paragraph>
          {viewState.assembliesLoading ? (
            <div data-testid="browser-assembly-picker-loading" className="mt-4">
              <Skeleton active paragraph={{ rows: 2 }} title={false} />
            </div>
          ) : viewState.assembliesError || viewState.assemblies.length === 0 ? (
            <Typography.Paragraph
              type="secondary"
              className="mt-4 mb-0"
              data-testid="browser-assembly-picker-empty"
            >
              {t("browser.noAssemblies")}
            </Typography.Paragraph>
          ) : (
            <div data-testid="browser-assembly-picker" className="mt-4">
              <Typography.Text strong>{t("browser.pickAssembly")}</Typography.Text>
              <ul className="mt-2 space-y-2">
                {viewState.assemblies.map((assembly) => (
                  <li key={String(assembly.id)}>
                    <Button block onClick={() => viewState.onPickAssembly(assembly)}>
                      {assembly.name} · {assembly.species}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </section>
    );
  }

  const highModVariants = model.variants.filter((v) => {
    const imp = (v.impact ?? "").toUpperCase();
    return imp === "HIGH" || imp === "MODERATE";
  });

  const candidateCols: TableColumnsType<CandidateRegion> = [
    {
      title: t("browser.chromosome"),
      dataIndex: "chr",
      key: "chr",
      render: (val: string) => <span className="font-mono text-xs">{val}</span>,
    },
    {
      title: t("browser.locus"),
      key: "interval",
      render: (_, r) => (
        <span className="font-mono text-xs">
          {r.start.toLocaleString()}–{r.end.toLocaleString()}
        </span>
      ),
    },
    {
      title: t("browser.peakMetric"),
      dataIndex: "peak_metric",
      key: "peak_metric",
      render: (val: number) => <Tag color="volcano">{val.toFixed(3)}</Tag>,
    },
    {
      title: t("browser.meanMetric"),
      dataIndex: "mean_metric",
      key: "mean_metric",
      render: (val: number) => <span className="font-mono text-xs">{val.toFixed(3)}</span>,
    },
    {
      title: t("browser.windowCount"),
      dataIndex: "window_count",
      key: "window_count",
    },
    {
      title: t("browser.topGenes"),
      dataIndex: "top_genes",
      key: "top_genes",
      render: (genes?: string[]) =>
        genes && genes.length > 0 ? (
          <Space size={4} wrap>
            {genes.map((g) => (
              <Tag key={g} className="font-mono text-[11px]">
                {g}
              </Tag>
            ))}
          </Space>
        ) : (
          <span>—</span>
        ),
    },
    {
      title: t("browser.actions"),
      key: "actions",
      render: (_, r) => (
        <Button
          size="small"
          onClick={() =>
            dispatch({
              type: "SelectRegion",
              region: { chr: r.chr, start: r.start, end: r.end },
            })
          }
        >
          {t("browser.zoomRegion")}
        </Button>
      ),
    },
  ];

  const variantCols: TableColumnsType<VariantPoint> = [
    {
      title: t("browser.chromosome"),
      dataIndex: "chr",
      key: "chr",
      render: (v: string) => <span className="font-mono text-xs">{v}</span>,
    },
    {
      title: t("browser.position"),
      dataIndex: "pos",
      key: "pos",
      render: (v: number) => <span className="font-mono text-xs">{v.toLocaleString()}</span>,
    },
    {
      title: t("browser.impact"),
      dataIndex: "impact",
      key: "impact",
      render: (imp?: string) => (
        <Tag color={imp === "HIGH" ? "red" : "orange"}>{imp ?? "MODERATE"}</Tag>
      ),
    },
    {
      title: t("browser.snpIndex"),
      dataIndex: "snp_index",
      key: "snp_index",
      render: (v: number) => <span className="font-mono text-xs">{v.toFixed(3)}</span>,
    },
    {
      title: t("browser.geneId"),
      dataIndex: "gene_id",
      key: "gene_id",
      render: (v?: string) => <span className="font-mono text-xs">{v ?? "—"}</span>,
    },
    {
      title: t("browser.actions"),
      key: "actions",
      render: (_, r) => (
        <Button
          size="small"
          onClick={() =>
            dispatch({
              type: "SelectRegion",
              region: {
                chr: r.chr,
                start: Math.max(0, r.pos - 1_500_000),
                end: r.pos + 1_500_000,
              },
            })
          }
        >
          {t("browser.go")}
        </Button>
      ),
    },
  ];

  return (
    <div className="container-prose section-rhythm">
      <FadeUp>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="eyebrow">{t("browser.title")}</h1>
            <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight">
              {t("browser.subtitle")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tag color={model.engineSource === "go" ? "blue" : "default"}>
              {t(model.engineSource === "go" ? "browser.engineGo" : "browser.engineClient")}
            </Tag>
            <Tag className="font-mono">{model.assembly}</Tag>
            {model.release ? <Tag className="font-mono">{model.release}</Tag> : null}
            {viewState.safeReturnTo ? (
              <Button
                type="text"
                size="small"
                href={viewState.safeReturnTo}
                rel="noopener noreferrer"
                icon={<ArrowLeftOutlined />}
              >
                {t("browser.back")}
              </Button>
            ) : null}
            <Button
              type="default"
              size="small"
              data-testid="browser-open-new-tab"
              href={viewState.newTabHref}
              target="_blank"
              rel="noopener noreferrer"
              icon={<ExportOutlined />}
            >
              {t("browser.openInNewTab")}
            </Button>
          </div>
        </div>
      </FadeUp>

      <ProCard
        className="mt-8"
        title={
          <div className="flex items-center gap-2">
            <AimOutlined />
            <span>{t("browser.title")}</span>
            {model.ready ? (
              <span data-testid="browser-ready" className="sr-only">
                {t("browser.ready")}
              </span>
            ) : null}
          </div>
        }
        extra={
          <Space wrap size="small">
            <Upload
              showUploadList={false}
              accept=".tsv,.csv,.txt,.vcf,.gff,.gff3"
              beforeUpload={(file) => {
                void file.text().then((content) =>
                  dispatch({ type: "UploadTextFile", filename: file.name, content }),
                );
                return false;
              }}
            >
              <Button size="small" icon={<UploadOutlined />}>
                {t("browser.uploadTitle")}
              </Button>
            </Upload>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => dispatch({ type: "LoadDemoDataset" })}
            >
              {t("browser.loadDemo")}
            </Button>
            <Button
              size="small"
              icon={<SlidersOutlined />}
              onClick={() => dispatch({ type: "SetTrackDrawerOpen", open: true })}
            >
              {t("browser.tracks")}
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={() => dispatch({ type: "ExportSvg" })}
            >
              {t("browser.exportSvg")}
            </Button>
            <Button size="small" onClick={() => dispatch({ type: "ExportTsv" })}>
              {t("browser.exportTsv")}
            </Button>
          </Space>
        }
      >
        <div
          className="space-y-4"
          data-testid="genome-workbench"
          data-assembly={model.assembly}
          data-locus={model.locusInput}
          data-release={model.release ?? ""}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              dispatch({ type: "SubmitLocus" });
            }}
            className="flex flex-wrap items-center gap-2"
            role="search"
          >
            <Input
              value={model.locusInput}
              onChange={(e) => dispatch({ type: "LocusInputChanged", value: e.target.value })}
              placeholder={t("browser.searchPlaceholder")}
              aria-label={t("browser.location")}
              data-testid="browser-locus-input"
              prefix={<SearchOutlined />}
              className="min-w-[260px] flex-1 font-mono"
            />
            <Button type="primary" htmlType="submit" loading={model.loading}>
              {t("browser.go")}
            </Button>
            <Button onClick={() => dispatch({ type: "SelectRegion", region: null })}>
              {t("browser.wholeGenome")}
            </Button>
          </form>

          {model.error ? (
            <Alert
              type="warning"
              showIcon
              closable
              onClose={() => dispatch({ type: "ClearError" })}
              title={t(model.error)}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
            <Space wrap>
              <span className="text-xs font-medium text-muted-foreground">
                {t("browser.analysisMode")}
              </span>
              <Segmented
                value={model.analysisType}
                options={[
                  { value: "mutmap", label: t("browser.mutmap") },
                  { value: "mutmap_plus", label: t("browser.mutmapPlus") },
                  { value: "qtl_seq", label: t("browser.qtlSeq") },
                ]}
                onChange={(val) =>
                  dispatch({ type: "SetAnalysisType", analysisType: val as AnalysisType })
                }
              />
            </Space>
            <Space wrap>
              <span className="text-xs text-muted-foreground">{t("browser.windowKb")}</span>
              <InputNumber
                size="small"
                min={10}
                max={50_000}
                step={250}
                value={model.windowKb}
                onChange={(val) => {
                  if (typeof val === "number") {
                    dispatch({ type: "SetWindowParams", windowKb: val, stepKb: model.stepKb });
                  }
                }}
              />
              <span className="text-xs text-muted-foreground">{t("browser.stepKb")}</span>
              <InputNumber
                size="small"
                min={1}
                max={model.windowKb}
                step={50}
                value={model.stepKb}
                onChange={(val) => {
                  if (typeof val === "number") {
                    dispatch({ type: "SetWindowParams", windowKb: model.windowKb, stepKb: val });
                  }
                }}
              />
              <span className="text-xs text-muted-foreground">{t("browser.displayMode")}</span>
              <Segmented
                size="small"
                value={model.displayMode}
                options={[
                  { value: "expanded", label: t("browser.expanded") },
                  { value: "squished", label: t("browser.squished") },
                  { value: "collapsed", label: t("browser.collapsed") },
                ]}
                onChange={(val) => dispatch({ type: "SetDisplayMode", mode: val as TrackDisplayMode })}
              />
            </Space>
          </div>

          <div className="flex flex-wrap gap-1">
            {SOYBEAN_CHROMOSOMES.slice(0, 10).map((c) => {
              const chrObj = model.chromosomes.find((item) => item.name === c);
              return (
                <Button
                  key={c}
                  type={model.focusRegion?.chr === c ? "primary" : "default"}
                  size="small"
                  className="px-2.5 font-mono text-xs"
                  onClick={() =>
                    dispatch({
                      type: "SelectRegion",
                      region: { chr: c, start: 0, end: chrObj?.length ?? 50_000_000 },
                    })
                  }
                >
                  {c.replace("chr", "")}
                </Button>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Statistic title={t("browser.summaryVariants")} value={model.summary.total_variants} />
            <Statistic title={t("browser.summaryWindows")} value={model.summary.window_count} />
            <Statistic title={t("browser.summaryCandidates")} value={model.summary.candidate_count} />
            <Statistic title={t("browser.summaryHighImpact")} value={model.summary.high_impact_total} />
          </div>

          <GenomeWorkbench
            chromosomes={model.chromosomes}
            variants={model.variants}
            windows={model.windows}
            candidates={model.candidates}
            genes={model.genes}
            analysisType={model.analysisType}
            p95Threshold={model.summary.p95_threshold}
            p99Threshold={model.summary.p99_threshold}
            focusRegion={model.focusRegion}
            displayMode={model.displayMode}
            trackOrder={model.trackOrder}
            visibleTracks={model.visibleTracks}
            onSelectRegion={(region) => dispatch({ type: "SelectRegion", region })}
          />
        </div>
      </ProCard>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ProCard title={t("browser.candidateRegions")}>
          <Table
            rowKey={(r) => `${r.chr}-${r.start}-${r.end}`}
            size="small"
            pagination={{ pageSize: 5, hideOnSinglePage: true }}
            columns={candidateCols}
            dataSource={[...model.candidates]}
            scroll={{ x: "max-content" }}
          />
        </ProCard>
        <ProCard title={t("browser.variantsTable")}>
          <Table
            rowKey={(r) => r.id ?? `${r.chr}-${r.pos}`}
            size="small"
            pagination={{ pageSize: 5, hideOnSinglePage: true }}
            columns={variantCols}
            dataSource={highModVariants}
            scroll={{ x: "max-content" }}
          />
        </ProCard>
      </div>

      <Drawer
        open={model.trackDrawerOpen}
        title={t("browser.tracks")}
        onClose={() => dispatch({ type: "SetTrackDrawerOpen", open: false })}
      >
        <div className="space-y-3">
          {model.trackOrder.map((trackId: WorkbenchTrackId, index: number) => (
            <div
              key={trackId}
              className="flex items-center justify-between rounded border border-border p-3"
            >
              <span className="font-medium">
                {t(trackId === "genes" ? "browser.trackGenes" : "browser.trackVariants")}
              </span>
              <Space>
                <Button
                  size="small"
                  disabled={index === 0}
                  onClick={() => dispatch({ type: "MoveTrack", trackId, delta: -1 })}
                >
                  {t("browser.moveUp")}
                </Button>
                <Button
                  size="small"
                  disabled={index === model.trackOrder.length - 1}
                  onClick={() => dispatch({ type: "MoveTrack", trackId, delta: 1 })}
                >
                  {t("browser.moveDown")}
                </Button>
                <Switch
                  checked={model.visibleTracks.includes(trackId)}
                  onChange={() => dispatch({ type: "ToggleTrack", trackId })}
                />
              </Space>
            </div>
          ))}
        </div>
      </Drawer>
    </div>
  );
}
