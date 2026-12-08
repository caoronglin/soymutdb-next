import type * as React from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  DatabaseOutlined as Database,
  DeploymentUnitOutlined as Dna,
  DownloadOutlined as Download,
  EyeOutlined as Eye,
  FileProtectOutlined as FileCheck2,
  FileTextOutlined as FileText,
  PartitionOutlined as Layers,
} from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Alert,
  Button,
  Card,
  Empty,
  Modal,
  Select,
  Skeleton,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { FadeUp, Stagger } from "../../components/route-motion";
import { ExportQueryCard } from "../../components/export-query-card";
import { SequenceFormatConverter } from "../../components/sequence-format-converter";
import { FilePreviewDialog } from "../../components/file-viewer/file-preview-dialog";
import { VariantExportControls } from "../../components/variant-export-controls";
import { REMOTE_PREVIEW_CONFIG } from "../../lib/remote-preview";
import {
  MAX_PREVIEW_SIZE,
  formatDownloadDate,
  formatFileSize,
  getFileFormat,
  isSequenceFile,
  shortChecksum,
  type DownloadFileItem,
  type DownloadsMsg,
  type DownloadsViewState,
} from "./model";

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  variants: Dna,
  genes: Layers,
  assemblies: Database,
  tracks: FileText,
};

export function DownloadsView<TFile extends DownloadFileItem>({
  state,
  dispatch,
}: {
  state: DownloadsViewState<TFile>;
  dispatch: Dispatch<DownloadsMsg>;
}) {
  const { t } = useTranslation();
  const get = state.getContent;

  const downloadColumns: TableColumnsType<TFile> = [
    {
      title: get("downloads.fileName", t("downloads.fileName")),
      dataIndex: "name",
      key: "name",
      render: (_, file) => <span className="font-mono text-xs">{file.name}</span>,
    },
    {
      title: get("downloads.format", t("downloads.format")),
      key: "format",
      width: 110,
      render: (_, file) => (
        <Tag variant="outlined" className="font-mono text-[10px]">
          {getFileFormat(file.name)}
        </Tag>
      ),
    },
    {
      title: get("downloads.fileSize", t("downloads.fileSize")),
      key: "size",
      width: 130,
      render: (_, file) => {
        const oversize =
          file.file_size !== null && file.file_size > 1024 * 1024 * 1024;
        return (
          <span
            className={`font-mono text-xs tabular-nums ${oversize ? "text-warning-foreground" : ""}`}
          >
            {formatFileSize(file.file_size)}
          </span>
        );
      },
    },
    {
      title: get("downloads.lastUpdated", t("downloads.lastUpdated")),
      key: "created_at",
      width: 150,
      render: (_, file) => (
        <span className="font-mono text-xs">
          {formatDownloadDate(file.created_at)}
        </span>
      ),
    },
    {
      title: get("downloads.checksum", t("downloads.checksum")),
      key: "sha256",
      width: 150,
      render: (_, file) => (
        <span
          className="font-mono text-xs"
          data-testid={`download-checksum-${file.id}`}
          title={file.sha256 ?? ""}
        >
          {shortChecksum(file.sha256)}
        </span>
      ),
    },
    {
      title: get("downloads.license", t("downloads.license")),
      key: "license",
      width: 120,
      render: (_, file) => (
        <span className="text-xs" data-testid={`download-license-${file.id}`}>
          {file.license ?? "—"}
        </span>
      ),
    },
    {
      title: get("downloads.generatedAt", t("downloads.generatedAt")),
      key: "generated_at",
      width: 150,
      render: (_, file) => (
        <span className="font-mono text-xs">
          {file.generated_at ? formatDownloadDate(file.generated_at) : "—"}
        </span>
      ),
    },
    {
      title: t("common.actions"),
      key: "actions",
      align: "right",
      width: 190,
      render: (_, file) => {
        const tooLarge =
          file.file_size !== null && file.file_size > MAX_PREVIEW_SIZE;
        const ownerGroup = state.groups.find((group) =>
          group.files.some((entry) => entry.id === file.id),
        );
        return (
          <div className="flex items-center justify-end gap-1">
            {tooLarge ? (
              <Tag className="text-[10px]">
                {get("downloads.too_large", t("downloads.too_large"))}
              </Tag>
            ) : (
              <>
                {isSequenceFile(file) ? (
                  <Button
                    type="text"
                    size="small"
                    onClick={() => dispatch({ type: "RequestConvert", file })}
                    data-testid={`download-convert-${file.id}`}
                  >
                    {get("downloads.convert.action", t("downloads.convert.action"))}
                  </Button>
                ) : null}
                <Button
                  type="text"
                  size="small"
                  onClick={() =>
                    dispatch({
                      type: "RequestPreview",
                      file,
                      groupFiles: ownerGroup?.files ?? [file],
                    })
                  }
                >
                  <Eye className="size-3.5" aria-hidden />
                  <span className="hidden sm:inline">
                    {get("downloads.preview", t("downloads.preview"))}
                  </span>
                </Button>
              </>
            )}
            <Button
              type="text"
              size="small"
              aria-label={get("downloads.download", t("downloads.download"))}
              onClick={() => dispatch({ type: "RequestDownload", file })}
            >
              <Download className="size-4" aria-hidden />
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="container-prose section-rhythm">
      <FadeUp>
        <p className="eyebrow">{get("downloads.title", t("downloads.title"))}</p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
          {get("downloads.subtitle", t("downloads.subtitle"))}
        </h1>
      </FadeUp>

      {state.isLoading && (
        <div className="mt-10 space-y-4">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      )}

      {state.isError && (
        <Alert
          className="mt-10"
          data-testid="downloads-error"
          type="error"
          showIcon
          title={t("downloads.loadError")}
          action={
            <Button
              size="small"
              data-testid="downloads-retry"
              onClick={() => dispatch({ type: "RetryDownloads" })}
            >
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {!state.isLoading && !state.isError && state.groups.length === 0 && (
        <div data-testid="downloads-empty" className="mt-10">
          <Empty description={t("downloads.empty")}>
            <Link
              to="/search"
              className="inline-flex min-h-6 items-center text-sm font-medium text-primary hover:underline"
            >
              {t("home.databaseSearch")} →
            </Link>
          </Empty>
        </div>
      )}

      <Stagger className="mt-10 grid gap-4">
        {state.groups.map((group) => {
          const Icon = CATEGORY_ICONS[group.id] ?? FileText;
          return (
            <Card key={group.id}>
              <div>
                <Typography.Title className="flex items-center gap-2">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  {get(group.titleKey, t(group.titleKey))}
                </Typography.Title>
                <Typography.Text>
                  {group.files.length} {t("common.items")}
                </Typography.Text>
              </div>
              <Table<TFile>
                rowKey="id"
                size="small"
                dataSource={group.files}
                pagination={false}
                scroll={{ x: 720 }}
                onRow={(file) =>
                  ({
                    "data-testid": `download-row-${file.id}`,
                  }) as React.HTMLAttributes<HTMLElement>
                }
                columns={downloadColumns}
              />
            </Card>
          );
        })}
      </Stagger>

      <Card className="mt-6 border-dashed">
        <div className="flex flex-wrap items-center gap-4 p-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <FileCheck2 className="size-5" aria-hidden />
          </div>
          <div className="flex-1">
            <p className="font-medium">{t("downloads.customExportTitle")}</p>
            <p className="text-sm text-muted-foreground">
              {t("downloads.customExportDescription")}
            </p>
          </div>
          <div className="w-full sm:w-64">
            <label
              className="mb-1 block text-xs text-muted-foreground"
              htmlFor="download-export-assembly"
            >
              {t("variants.assembly")}
            </label>
            <Select
              id="download-export-assembly"
              data-testid="download-export-assembly"
              value={
                state.selectedAssembly
                  ? String(state.selectedAssembly.id)
                  : undefined
              }
              onChange={(value) =>
                dispatch({
                  type: "SelectExportAssembly",
                  assemblyId: String(value),
                })
              }
              loading={state.assembliesLoading}
              disabled={state.assembliesIsError || state.assemblies.length === 0}
              placeholder={t("search.genes.assemblyPlaceholder")}
              options={state.assemblies.map((assembly) => ({
                value: String(assembly.id),
                label: assembly.label,
              }))}
            />
          </div>
        </div>
        <div className="px-6 pb-6">
          <VariantExportControls
            assemblyKey={state.selectedAssembly?.name ?? ""}
            submitLabel={t("common.submit")}
          />
        </div>
      </Card>

      <ExportQueryCard
        assemblies={state.assemblies}
        defaultAssemblyId={
          state.selectedAssembly ? String(state.selectedAssembly.id) : undefined
        }
      />

      {state.convert ? (
        <Modal
          open
          title={state.convert.file.name}
          footer={null}
          width={720}
          onCancel={() => dispatch({ type: "CloseConvert" })}
          data-testid="download-convert-dialog"
        >
          <SequenceFormatConverter
            text={state.convert.text}
            sourceFormat="fasta"
            fileName={state.convert.file.name}
          />
        </Modal>
      ) : null}

      {state.preview && (
        <FilePreviewDialog
          files={state.preview.files}
          initialIndex={state.preview.index}
          open={Boolean(state.preview)}
          remotePreview={REMOTE_PREVIEW_CONFIG}
          onOpenChange={(open: boolean) => {
            if (!open) dispatch({ type: "ClosePreview" });
          }}
        />
      )}
    </div>
  );
}
