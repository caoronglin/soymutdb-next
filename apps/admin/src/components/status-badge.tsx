import { DashOutlined, DownloadOutlined, SafetyCertificateOutlined, CheckCircleOutlined, InboxOutlined, ClockCircleOutlined, LoadingOutlined, CloseCircleOutlined, ExclamationCircleOutlined, CloudUploadOutlined } from "@ant-design/icons";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn";
import { Badge } from "@/lib/antd";
/** Badge variant names supported by the design system. */
type BadgeVariant = "default" | "processing" | "success" | "warning" | "error";

/** Release lifecycle states (state machine). */
export type ReleaseStatus =
  | "draft"
  | "importing"
  | "validating"
  | "active"
  | "archived";

/** Generic task/job status. */
export type TaskStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * Import task statuses, as persisted in ``import_status_enum``.
 *
 * The import lifecycle is a different vocabulary from the generic job
 * vocabulary above: an import is uploaded, validated, ingested and then ready,
 * and it is never "cancelled" (a cancelled import is recorded as failed).
 */
export type ImportTaskStatus =
  | "uploading"
  | "validating"
  | "ingesting"
  | "ready"
  | "published"
  | "failed"
  | "rolled_back";

interface StatusConfig {
  /** i18n key for the human-readable label. */
  labelKey: string;
  /** English fallback so no raw/missing key renders when the locale lacks it. */
  defaultLabel: string;
  variant: BadgeVariant;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  className?: string;
}

const RELEASE_STATUS_CONFIG: Record<ReleaseStatus, StatusConfig> = {
  draft: {
    labelKey: "admin.status.releaseDraft",
    defaultLabel: "Draft",
    variant: "default",
    icon: DashOutlined,
  },
  importing: {
    labelKey: "admin.status.releaseImporting",
    defaultLabel: "Importing",
    variant: "warning",
    icon: DownloadOutlined,
  },
  validating: {
    labelKey: "admin.status.releaseValidating",
    defaultLabel: "Validating",
    variant: "warning",
    icon: SafetyCertificateOutlined,
  },
  active: {
    labelKey: "admin.status.releaseActive",
    defaultLabel: "Active",
    variant: "success",
    icon: CheckCircleOutlined,
  },
  archived: {
    labelKey: "admin.status.releaseArchived",
    defaultLabel: "Archived",
    variant: "default",
    icon: InboxOutlined,
  },
};

const TASK_STATUS_CONFIG: Record<TaskStatus, StatusConfig> = {
  pending: {
    labelKey: "admin.status.taskPending",
    defaultLabel: "Pending",
    variant: "default",
    icon: ClockCircleOutlined,
  },
  running: {
    labelKey: "admin.status.taskRunning",
    defaultLabel: "Running",
    variant: "warning",
    icon: LoadingOutlined,
    className: "animate-spin",
  },
  completed: {
    labelKey: "admin.status.taskCompleted",
    defaultLabel: "Completed",
    variant: "success",
    icon: CheckCircleOutlined,
  },
  failed: {
    labelKey: "admin.status.taskFailed",
    defaultLabel: "Failed",
    variant: "error",
    icon: CloseCircleOutlined,
  },
  cancelled: {
    labelKey: "admin.status.taskCancelled",
    defaultLabel: "Cancelled",
    variant: "default",
    icon: ExclamationCircleOutlined,
  },
};

const IMPORT_STATUS_CONFIG: Record<ImportTaskStatus, StatusConfig> = {
  uploading: {
    labelKey: "admin.status.importUploading",
    defaultLabel: "Uploading",
    variant: "default",
    icon: CloudUploadOutlined,
  },
  validating: {
    labelKey: "admin.status.importValidating",
    defaultLabel: "Validating",
    variant: "warning",
    icon: SafetyCertificateOutlined,
  },
  ingesting: {
    labelKey: "admin.status.importIngesting",
    defaultLabel: "Ingesting",
    variant: "warning",
    icon: LoadingOutlined,
    className: "animate-spin",
  },
  ready: {
    labelKey: "admin.status.importReady",
    defaultLabel: "Ready",
    variant: "success",
    icon: CheckCircleOutlined,
  },
  published: {
    labelKey: "admin.status.importPublished",
    defaultLabel: "Published",
    variant: "success",
    icon: CheckCircleOutlined,
  },
  failed: {
    labelKey: "admin.status.importFailed",
    defaultLabel: "Failed",
    variant: "error",
    icon: CloseCircleOutlined,
  },
  rolled_back: {
    labelKey: "admin.status.importRolledBack",
    defaultLabel: "Rolled back",
    variant: "default",
    icon: ExclamationCircleOutlined,
  },
};

interface StatusBadgeProps {
  status: ReleaseStatus | TaskStatus | ImportTaskStatus | string;
  type?: "release" | "task" | "import";
  className?: string;
}

/**
 * Status badge with state-machine-aware colours.
 * Release states: draft → importing → validating → active → archived.
 * Task states: pending → running → completed/failed/cancelled.
 * Import states: uploading → validating → ingesting → ready → published, with
 * failed/rolled_back as the terminal outcomes.
 */
export function StatusBadge({ status, type = "task", className }: StatusBadgeProps) {
  const { t } = useTranslation();
  const config =
    type === "release"
      ? RELEASE_STATUS_CONFIG[status as ReleaseStatus]
      : type === "import"
        ? IMPORT_STATUS_CONFIG[status as ImportTaskStatus]
        : TASK_STATUS_CONFIG[status as TaskStatus];

  if (!config) {
    return (
      <Badge color="default" className={className}>
        {status}
      </Badge>
    );
  }

  const Icon = config.icon;
  return (
    <Badge color={config.variant} className={cn("gap-1", className)}>
      <Icon className={cn("size-3", config.className)} aria-hidden />
      {t(config.labelKey, { defaultValue: config.defaultLabel })}
    </Badge>
  );
}

/** Allowed state transitions for the release state machine. */
