import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  createAdminRelease,
  listAdminReleaseDatasets,
  type AdminReleaseDataset,
} from "@soymutdb/api-client";
import { Alert, Button, Checkbox, Input, Modal, Skeleton, Space, Typography } from "@/lib/antd";

interface ReleaseCreateDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

export function ReleaseCreateDialog({ open, onClose, onCreated }: ReleaseCreateDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [version, setVersion] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [assembly, setAssembly] = React.useState("");
  const [selected, setSelected] = React.useState<number[]>([]);
  const [page, setPage] = React.useState(1);
  const [error, setError] = React.useState<string | null>(null);
  const datasets = useQuery({
    queryKey: ["admin", "release-datasets", "ready", page],
    queryFn: () => listAdminReleaseDatasets({ status: "ready", page, page_size: 50 }),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: () =>
      createAdminRelease({
        version: version.trim(),
        name: name.trim(),
        description: description.trim() || null,
        assembly: assembly.trim() || null,
        data_set_ids: selected,
      }),
    onSuccess: async () => {
      setVersion("");
      setName("");
      setDescription("");
      setAssembly("");
      setSelected([]);
      setPage(1);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "release-list"] });
      await onCreated();
      onClose();
    },
    onError: (cause) => {
      setError(cause instanceof Error ? cause.message : String(cause));
    },
  });

  function toggleDataset(id: number, checked: boolean) {
    setSelected((current) =>
      checked ? [...new Set([...current, id])] : current.filter((item) => item !== id),
    );
  }

  const canSubmit =
    version.trim().length > 0 &&
    name.trim().length > 0 &&
    selected.length > 0 &&
    !create.isPending &&
    datasets.isSuccess;

  return (
    <Modal
      open={open}
      title={t("admin.releases.createTitle", { defaultValue: "Create database release" })}
      width={720}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={create.isPending}>
          {t("common.cancel")}
        </Button>,
        <Button
          key="submit"
          type="primary"
          data-testid="release-create-submit"
          loading={create.isPending}
          disabled={!canSubmit}
          onClick={() => {
            setError(null);
            create.mutate();
          }}
        >
          {t("admin.releases.create", { defaultValue: "Create release" })}
        </Button>,
      ]}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span>{t("admin.releases.version", { defaultValue: "Version" })}</span>
            <Input
              data-testid="release-create-version"
              value={version}
              maxLength={32}
              onChange={(event) => setVersion(event.target.value)}
              placeholder="v5.1.0"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>{t("admin.releases.releaseName", { defaultValue: "Release name" })}</span>
            <Input
              data-testid="release-create-name"
              value={name}
              maxLength={256}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        </div>
        <label className="space-y-1 text-sm">
          <span>{t("admin.releases.assembly", { defaultValue: "Assembly" })}</span>
          <Input
            data-testid="release-create-assembly"
            value={assembly}
            maxLength={128}
            onChange={(event) => setAssembly(event.target.value)}
            placeholder="Wm82v5.0"
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t("admin.releases.description", { defaultValue: "Description" })}</span>
          <Input.TextArea
            data-testid="release-create-description"
            value={description}
            maxLength={2000}
            rows={3}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <section className="space-y-2" aria-labelledby="release-dataset-heading">
          <Typography.Title id="release-dataset-heading" level={5} className="!mb-0">
            {t("admin.releases.readyDatasets", { defaultValue: "Ready data sets" })}
          </Typography.Title>
          {datasets.isPending ? <Skeleton active paragraph={{ rows: 3 }} /> : null}
          {datasets.isError ? (
            <Alert
              type="error"
              showIcon
              title={t("admin.releases.datasetsFailed", { defaultValue: "Could not load ready data sets." })}
              action={<Button onClick={() => void datasets.refetch()}>{t("common.retry")}</Button>}
            />
          ) : null}
          {datasets.isSuccess && datasets.data.items.length === 0 ? (
            <Alert
              type="info"
              showIcon
              title={t("admin.releases.noReadyDatasets", { defaultValue: "No ready data sets are available. Import and validate data first." })}
            />
          ) : null}
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {t("admin.releases.datasetPage", {
                defaultValue: "Page {{page}} · {{total}} ready data sets",
                page,
                total: datasets.data?.total ?? 0,
              })}
            </span>
            <Space size={4}>
              <Button
                size="small"
                data-testid="release-datasets-previous"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t("common.previous", { defaultValue: "Previous" })}
              </Button>
              <Button
                size="small"
                data-testid="release-datasets-next"
                disabled={!datasets.data || page * datasets.data.page_size >= datasets.data.total}
                onClick={() => setPage((current) => current + 1)}
              >
                {t("common.next", { defaultValue: "Next" })}
              </Button>
            </Space>
          </div>
          <div className="max-h-64 space-y-2 overflow-auto rounded border p-3">
            {datasets.data?.items.map((dataset: AdminReleaseDataset) => (
              <label key={dataset.id} className="flex items-center gap-3 rounded border p-2 text-sm">
                <Checkbox
                  data-testid={`release-dataset-${dataset.id}`}
                  checked={selected.includes(dataset.id)}
                  disabled={dataset.release_id !== null}
                  onChange={(event) => toggleDataset(dataset.id, event.target.checked)}
                />
                <Space orientation="vertical" size={0}>
                  <span>#{dataset.id} · {dataset.type}</span>
                  {dataset.release_id !== null ? (
                    <span className="text-xs text-warning">
                      {t("admin.releases.datasetAssigned", {
                        defaultValue: "Already assigned to release #{{id}}",
                        id: dataset.release_id,
                      })}
                    </span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {t("admin.releases.sourceObjects", {
                      defaultValue: "{{count}} source objects",
                      count: dataset.source_object_count,
                    })}
                  </span>
                </Space>
              </label>
            ))}
          </div>
        </section>
        {error ? (
          <Alert type="error" showIcon data-testid="release-create-error" title={error} />
        ) : null}
      </div>
    </Modal>
  );
}
