import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  publishAdminRelease,
  readyAdminRelease,
  rollbackAdminRelease,
  validateAdminRelease,
} from "@soymutdb/api-client";
import { Alert, Button, Checkbox, Input, Modal, Space, Typography } from "@/lib/antd";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance } from "../../lib/governance-rbac";
import type { ReleaseRow } from "./release-rows";

const READINESS_KEYS = ["jbrowse", "blast", "downloads", "api"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ReasonAction = "publish" | "rollback";

interface ReleaseActionsProps {
  release: ReleaseRow;
  rollbackDisabled?: boolean;
}

export function ReleaseActions({ release, rollbackDisabled = false }: ReleaseActionsProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const allowed = canManageGovernance(user?.effectiveRoles, "administrator");
  const [readyOpen, setReadyOpen] = React.useState(false);
  const [reasonAction, setReasonAction] = React.useState<ReasonAction | null>(null);
  const [reason, setReason] = React.useState("");
  const [manifestText, setManifestText] = React.useState("");
  const [readiness, setReadiness] = React.useState<Record<string, boolean>>({
    jbrowse: false,
    blast: false,
    downloads: false,
    api: false,
  });
  const [error, setError] = React.useState<string | null>(null);

  const invalidate = React.useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "release-list"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "active-release"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "release-detail"] }),
    ]);
  }, [queryClient]);

  const validate = useMutation({
    mutationFn: () => validateAdminRelease(release.id),
    onSuccess: invalidate,
    onError: (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
  });
  const markReady = useMutation({
    mutationFn: () => {
      let manifest: unknown;
      try {
        manifest = JSON.parse(manifestText);
      } catch (cause) {
        throw new Error(
          t("admin.releases.manifestInvalid", { defaultValue: "Manifest must be valid JSON." }),
          { cause },
        );
      }
      if (!isRecord(manifest)) {
        throw new Error(
          t("admin.releases.manifestObjectRequired", { defaultValue: "Manifest must be a JSON object." }),
        );
      }
      if (
        typeof manifest.version !== "string" ||
        manifest.version.trim() === "" ||
        !isRecord(manifest.provenance) ||
        Object.keys(manifest.provenance).length === 0
      ) {
        throw new Error(
          t("admin.releases.manifestIncomplete", { defaultValue: "Manifest requires a version and non-empty provenance object." }),
        );
      }
      return readyAdminRelease(release.id, { manifest, readiness });
    },
    onSuccess: async () => {
      setReadyOpen(false);
      setError(null);
      await invalidate();
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
  });
  const reasonMutation = useMutation({
    mutationFn: () => {
      if (reasonAction === null) throw new Error("missing release action");
      return reasonAction === "publish"
        ? publishAdminRelease(release.id, reason.trim())
        : rollbackAdminRelease(release.id, reason.trim());
    },
    onSuccess: async () => {
      setReasonAction(null);
      setReason("");
      setError(null);
      await invalidate();
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
  });

  if (!allowed) return <span>—</span>;

  const allReady = READINESS_KEYS.every((key) => readiness[key] === true);
  const reasonTitle =
    reasonAction === "publish"
      ? t("admin.releases.publishTitle", { defaultValue: "Publish database release" })
      : t("admin.releases.rollbackTitle", { defaultValue: "Roll back database release" });

  return (
    <Space size={4} wrap>
      {release.status === "draft" ? (
        <Button
          size="small"
          data-testid={`release-validate-${release.id}`}
          loading={validate.isPending}
          onClick={() => {
            setError(null);
            validate.mutate();
          }}
        >
          {t("admin.releases.validate", { defaultValue: "Validate" })}
        </Button>
      ) : null}
      {release.status === "validated" ? (
        <Button
          size="small"
          data-testid={`release-ready-${release.id}`}
          onClick={() => {
            setError(null);
            setManifestText(
                JSON.stringify(
                  { version: release.version, provenance: {} },
                  null,
                  2,
                ),
            );
            setReadiness({ jbrowse: false, blast: false, downloads: false, api: false });
            setReadyOpen(true);
          }}
        >
          {t("admin.releases.markReady", { defaultValue: "Mark ready" })}
        </Button>
      ) : null}
      {release.status === "ready" ? (
        <Button
          size="small"
          type="primary"
          data-testid={`release-publish-${release.id}`}
          onClick={() => {
            setError(null);
            setReason("");
            setReasonAction("publish");
          }}
        >
          {t("admin.releases.publish", { defaultValue: "Publish" })}
        </Button>
      ) : null}
      {release.status === "published" && release.isActive ? (
        <Button
          size="small"
          danger
          data-testid={`release-rollback-${release.id}`}
          disabled={rollbackDisabled}
          onClick={() => {
            setError(null);
            setReason("");
            setReasonAction("rollback");
          }}
        >
          {t("admin.releases.rollback", { defaultValue: "Roll back" })}
        </Button>
      ) : null}
      {error && !readyOpen && reasonAction === null ? (
        <Alert type="error" showIcon data-testid="release-action-error" title={error} />
      ) : null}

      <Modal
        open={readyOpen}
        title={t("admin.releases.readyTitle", { defaultValue: "Record release readiness" })}
        width={680}
        onCancel={() => setReadyOpen(false)}
        footer={[
          <Button key="cancel" onClick={() => setReadyOpen(false)} disabled={markReady.isPending}>
            {t("common.cancel")}
          </Button>,
          <Button
            key="submit"
            type="primary"
            data-testid="release-ready-submit"
            loading={markReady.isPending}
            disabled={!allReady}
            onClick={() => {
              setError(null);
              markReady.mutate();
            }}
          >
            {t("admin.releases.markReady", { defaultValue: "Mark ready" })}
          </Button>,
        ]}
      >
        <div className="space-y-4">
          <label className="space-y-1 text-sm">
            <span>{t("admin.releases.manifest", { defaultValue: "Manifest JSON" })}</span>
            <Input.TextArea
              data-testid="release-ready-manifest"
              value={manifestText}
              onChange={(event) => setManifestText(event.target.value)}
              rows={10}
              className="font-mono text-xs"
            />
            <Typography.Text type="secondary">
              {t("admin.releases.provenanceHint", {
                defaultValue:
                  "Replace the empty provenance object with real operator or CI evidence before submitting.",
              })}
            </Typography.Text>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {READINESS_KEYS.map((key) => (
              <label key={key} className="flex items-center gap-2 rounded border p-2 text-sm">
                <Checkbox
                  data-testid={`release-readiness-${key}`}
                  checked={readiness[key] === true}
                  onChange={(event) =>
                    setReadiness((current) => ({ ...current, [key]: event.target.checked }))
                  }
                />
                {t(`admin.releases.readiness.${key}`, { defaultValue: key })}
              </label>
            ))}
          </div>
          {error ? <Alert type="error" showIcon title={error} /> : null}
        </div>
      </Modal>

      <Modal
        open={reasonAction !== null}
        title={reasonTitle}
        onCancel={() => setReasonAction(null)}
        footer={[
          <Button key="cancel" onClick={() => setReasonAction(null)} disabled={reasonMutation.isPending}>
            {t("common.cancel")}
          </Button>,
          <Button
            key="submit"
            type="primary"
            danger={reasonAction === "rollback"}
            data-testid="release-reason-submit"
            loading={reasonMutation.isPending}
            disabled={reason.trim().length === 0}
            onClick={() => {
              setError(null);
              reasonMutation.mutate();
            }}
          >
            {reasonAction === "publish"
              ? t("admin.releases.publish", { defaultValue: "Publish" })
              : t("admin.releases.rollback", { defaultValue: "Roll back" })}
          </Button>,
        ]}
      >
        <div className="space-y-3">
          <Alert
            type={reasonAction === "rollback" ? "warning" : "info"}
            showIcon
            title={
              reasonAction === "rollback"
                ? t("admin.releases.rollbackWarning", { defaultValue: "The active release pointer will return to the previous published release." })
                : t("admin.releases.publishWarning", { defaultValue: "This release becomes the active database release for public reads." })
            }
          />
          <label className="space-y-1 text-sm">
            <span>{t("admin.releases.reason", { defaultValue: "Reason" })}</span>
            <Input.TextArea
              data-testid="release-reason"
              value={reason}
              maxLength={2000}
              rows={4}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {error ? <Alert type="error" showIcon title={error} /> : null}
        </div>
      </Modal>
    </Space>
  );
}
