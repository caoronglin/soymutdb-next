import {
  AppstoreOutlined,
  BarChartOutlined,
  CheckOutlined,
  CloudServerOutlined,
  ControlOutlined,
  DatabaseOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
  DashboardOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  ExperimentOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FundOutlined,
  HomeOutlined,
  LayoutOutlined,
  MonitorOutlined,
  PictureOutlined,
  ReadOutlined,
  RiseOutlined,
  SettingOutlined,
  SnippetsOutlined,
} from "@ant-design/icons";
import type { ComponentType } from "react";
import type { GovernanceRole } from "../lib/governance-rbac";

/**
 * The console's navigation data, and nothing else.
 *
 * `AdminShell` renders it with ProLayout, and the reachability and render
 * regression tests read the same list. An entry without a `path` is a submenu
 * whose destinations are its children, so a top-level label never has to point
 * at a placeholder page just to stay clickable.
 */
export interface NavItem {
  path?: string;
  label: string;
  labelKey: string;
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Optional badge count. */
  badge?: number;
  /** Optional minimum governance role required to display this item. */
  requiredRole?: GovernanceRole;
  children?: NavItem[];
}

export interface NavSection {
  label: string;
  labelKey: string;
  items: NavItem[];
}

/**
 * The one navigation source of truth for the console.
 *
 * Every entry must land on a page that does something. The routes that resolve
 * to `LegacyUnavailablePage` — the ADR-0009 retirements and `/resource-catalog`,
 * which has no backing API — are deliberately absent: a menu entry that opens
 * "this page is unavailable" is a dead end an operator cannot act on. They stay
 * in the router so an old deep link still explains itself, and
 * `regression/nav-reachability.test.ts` fails if one of them reappears here.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    labelKey: "admin.shell.overview",
    items: [
      {
        label: "Dashboards",
        labelKey: "admin.shell.dashboards",
        icon: DashboardOutlined,
        children: [
          { path: "/", label: "Welcome", labelKey: "admin.dashboard.welcome", icon: HomeOutlined },
          { path: "/dashboard/analysis", label: "Analysis", labelKey: "admin.dashboard.analysis", icon: FundOutlined },
          { path: "/dashboard/monitor", label: "Monitor", labelKey: "admin.dashboard.monitor", icon: MonitorOutlined },
        ],
      },
      { path: "/guide", label: "Usage guide", labelKey: "admin.usage.title", icon: ReadOutlined },
    ],
  },
  {
    label: "Data Management",
    labelKey: "admin.shell.dataManagement",
    items: [
      { path: "/data-views", label: "Data views", labelKey: "admin.shell.dataViews", icon: LayoutOutlined },
      { path: "/releases", label: "Releases", labelKey: "admin.releases.title", icon: RiseOutlined },
      { path: "/publication", label: "Site Publication", labelKey: "admin.staticPublication.title", icon: CloudServerOutlined },
      { path: "/imports", label: "Imports", labelKey: "admin.shell.imports", icon: FileAddOutlined },
      { path: "/instances", label: "Instances", labelKey: "admin.instances.title", icon: EnvironmentOutlined },
      { path: "/preview-test-data", label: "Test Data Preview", labelKey: "admin.shell.previewTestData", icon: ExperimentOutlined },
    ],
  },
  {
    label: "Content",
    labelKey: "admin.shell.content",
    items: [
      { path: "/content", label: "Pages", labelKey: "admin.shell.pages", icon: FileTextOutlined },
      {
        label: "News",
        labelKey: "admin.shell.newsGroup",
        icon: ReadOutlined,
        children: [
          { path: "/news", label: "All news", labelKey: "admin.shell.news", icon: ReadOutlined },
          { path: "/news/new", label: "New article", labelKey: "admin.shell.newArticle", icon: FileAddOutlined },
          { path: "/news/trash", label: "Trash", labelKey: "admin.shell.newsTrash", icon: DeleteOutlined },
        ],
      },
      { path: "/publications", label: "Publications", labelKey: "admin.shell.publications", icon: SnippetsOutlined },
      { path: "/media", label: "Media Library", labelKey: "admin.shell.media", icon: PictureOutlined },
    ],
  },
  {
    label: "Governance",
    labelKey: "admin.governance.section",
    items: [
      { path: "/iam", label: "IAM", labelKey: "admin.governance.iam", icon: SafetyCertificateOutlined, requiredRole: "administrator" },
      { path: "/seed-approvals", label: "Seed approvals", labelKey: "admin.governance.seedApprovals", icon: ExperimentOutlined, requiredRole: "seed_manager" },
      { path: "/ops", label: "Operations", labelKey: "admin.governance.ops", icon: DashboardOutlined, requiredRole: "administrator" },
      { path: "/entities", label: "Entity governance", labelKey: "admin.governance.entities", icon: DatabaseOutlined, requiredRole: "data_manager" },
      { path: "/tokens", label: "API tokens", labelKey: "admin.governance.tokens", icon: KeyOutlined, requiredRole: "administrator" },
      { path: "/storage", label: "System storage", labelKey: "admin.governance.storage", icon: CloudServerOutlined, requiredRole: "administrator" },
    ],
  },
  {
    label: "Administration",
    labelKey: "admin.shell.administration",
    items: [
      { path: "/audit", label: "Audit Logs", labelKey: "admin.auditLogs", icon: SnippetsOutlined },
      {
        label: "Settings",
        labelKey: "admin.shell.settings",
        icon: SettingOutlined,
        children: [
          { path: "/settings", label: "Overview", labelKey: "admin.shell.settingsOverview", icon: SettingOutlined },
          { path: "/settings/appearance", label: "Site appearance", labelKey: "admin.siteAppearance.title", icon: AppstoreOutlined },
          { path: "/settings/integrations", label: "Integrations", labelKey: "admin.settings.integrations", icon: SnippetsOutlined },
          { path: "/settings/security", label: "Security", labelKey: "admin.settings.security", icon: CheckOutlined },
          { path: "/settings/localization", label: "Localization", labelKey: "admin.settings.localization", icon: ReadOutlined },
          { path: "/settings/advanced", label: "Advanced", labelKey: "admin.settings.advanced", icon: ExperimentOutlined },
        ],
      },
      { path: "/site-control", label: "Site control", labelKey: "admin.siteControl.title", icon: ControlOutlined },
      { path: "/table-templates", label: "Table templates", labelKey: "admin.tableViews.title", icon: FileTextOutlined },
      { path: "/features", label: "Feature Flags", labelKey: "admin.shell.featureFlags", icon: CheckOutlined },
      { path: "/analytics-settings", label: "Analytics", labelKey: "admin.shell.analytics", icon: BarChartOutlined },
    ],
  },
];