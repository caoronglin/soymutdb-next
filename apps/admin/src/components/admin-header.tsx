import { BellOutlined, MenuOutlined, SearchOutlined, SunOutlined, MoonOutlined, UserOutlined, LogoutOutlined, DownOutlined } from "@ant-design/icons";
import { AdminCommandPalette, type AdminCommandDestination } from "./admin-command-palette";
import type * as React from "react";
// Ant Design icon component type is declared locally for the header.
type IconComponent = React.ComponentType<{
  className?: string;
  style?: React.CSSProperties;
  "aria-hidden"?: boolean | "true" | "false";
}>;
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAdminShellShortcuts } from "./use-admin-shell-shortcuts";
import { useTranslation } from "react-i18next";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { http, markNotificationsRead } from "@soymutdb/api-client";
import { requireDeploymentOrigin } from "@soymutdb/shared/deployment";
import { cn } from "../lib/cn";

function resolvePortalGeneUrl(geneId: string): string {
  const path = `/genes/${encodeURIComponent(geneId)}`;
  try {
    const configured = import.meta.env.VITE_PUBLIC_URL;
    const origin = requireDeploymentOrigin(configured, "Public site");
    if (/^https?:\/\//.test(origin)) {
      const basePath = new URL(configured!).pathname.replace(/\/+$/, "");
      return `${origin}${basePath}${path}`;
    }
  } catch {
    // Same-origin fallback when standalone VITE_PUBLIC_URL is not configured.
  }
  return path;
}
import { Alert, Badge, Button, Empty, Grid, Skeleton } from "@/lib/antd";
import { useAuth } from "../lib/auth-context";
import { InstanceContextBadge } from "./instance-context-badge";
interface AdminHeaderProps {
  /** Mobile sidebar toggle. */
  onToggleSidebar?: () => void;
}

/**
 * Admin top bar with mobile sidebar toggle, theme/language
 * switches, notification dropdown, and user menu.
 *
 * It deliberately has no `title` prop. The shell used to resolve a page name
 * from a path-keyed map and render it here, which put a second `<h1>` above the
 * `PageContainer` header every migrated page already renders. The page name now
 * belongs to the page; this bar carries only the global controls that are
 * genuinely shell-level (2026-10-01 admin Pro migration §3.1).
 */
export function AdminHeader({ onToggleSidebar }: AdminHeaderProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const screens = Grid.useBreakpoint();
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof document === "undefined") return "light";
    return document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";
  });

  const toggleTheme = useCallback(() => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  }, [theme]);

  useAdminShellShortcuts({
    onOpenCommandPalette: () => setCommandPaletteOpen((open) => !open),
    onToggleSidebar,
  });

  const navigateFromCommandPalette = (destination: AdminCommandDestination) => {
    void navigate({ to: destination });
  };

  return (
    // `shell-header` is the console chrome contract for browser gates: it is the
    // one element every authed route renders, and it is absent on /login because
    // the auth guard renders the login surface without the AdminShell.
    <header
      data-testid="shell-header"
      className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80"
    >
      {onToggleSidebar && !(screens.lg ?? true) ? (
        <Button
          type="text"
          shape="circle"
          style={{ minWidth: 44, minHeight: 44 }}
          onClick={onToggleSidebar}
          aria-label={t("admin.shell.toggleSidebarAria", { defaultValue: "Toggle sidebar" })}
        >
          <MenuOutlined className="size-5" />
        </Button>
      ) : null}

      <InstanceContextBadge />

      <div className="ml-auto flex items-center gap-1">
        <Button
          aria-label={t("admin.shell.openCommandPalette", { defaultValue: "Open command palette" })}
          icon={<SearchOutlined className="size-4" />}
          onClick={() => setCommandPaletteOpen(true)}
          type="text"
          style={{ minWidth: 44, minHeight: 44 }}
        >
          <span className="hidden text-xs text-muted-foreground sm:inline">{t("admin.shell.commandPalette", { defaultValue: "Commands" })}</span>
          <kbd className="ml-1 hidden rounded border border-border px-1 text-[10px] text-muted-foreground md:inline">Ctrl K</kbd>
        </Button>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
        <NotificationBell />
        <UserMenu />
      </div>
      <AdminCommandPalette
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={navigateFromCommandPalette}
        onOpenGene={(geneId) => window.location.assign(resolvePortalGeneUrl(geneId))}
        open={commandPaletteOpen}
      />
    </header>
  );
}

// ---------------------------------------------------------------------------
// Theme toggle
// ---------------------------------------------------------------------------

function ThemeToggle({
  theme,
  onToggle,
}: {
  theme: "light" | "dark";
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Button
      type="text"
      shape="circle"
      style={{ minWidth: 44, minHeight: 44 }}
      onClick={onToggle}
      aria-label={theme === "light" ? t("admin.shell.toggleThemeToDark", { defaultValue: "Switch to dark theme" }) : t("admin.shell.toggleThemeToLight", { defaultValue: "Switch to light theme" })}
      title={t("admin.shell.toggleTheme", { defaultValue: "Toggle theme" })}
    >
      {theme === "light" ? (
        <MoonOutlined className="size-4" />
      ) : (
        <SunOutlined className="size-4" />
      )}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Notification bell — backed by GET /api/v1/notifications (auth required)
// ---------------------------------------------------------------------------

interface AdminNotification {
  id: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

interface AdminNotificationCount {
  unread_count: number;
}

interface AdminNotificationList {
  items: AdminNotification[];
  total: number;
  unread_count: number;
}

export function NotificationBell() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const panelId = useId();
  const bellId = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const unreadQuery = useQuery({
    queryKey: ["admin-notifications-unread"],
    queryFn: () => http.get<AdminNotificationCount>("/notifications/unread-count"),
    refetchInterval: 30_000,
    staleTime: 10_000,
  });

  const listQuery = useQuery({
    queryKey: ["admin-notifications-list"],
    queryFn: () => http.get<AdminNotificationList>("/notifications?limit=20"),
    enabled: open,
    staleTime: 10_000,
  });

  const invalidateNotifications = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-notifications-unread"] });
    queryClient.invalidateQueries({ queryKey: ["admin-notifications-list"] });
  };

  const markAllMutation = useMutation({
    mutationFn: () =>
      http.post<{ marked: number }>("/notifications/read", { json: { all: true } }),
    onSuccess: invalidateNotifications,
  });

  const markOneMutation = useMutation({
    mutationFn: (notificationId: string) => markNotificationsRead({ ids: [notificationId] }),
    onSuccess: invalidateNotifications,
  });

  const unreadCount = unreadQuery.data?.unread_count;
  const items = listQuery.data?.items ?? [];

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // The panel is a labelled dialog, not an ARIA menu: its rows are status
  // updates and buttons, not a list of commands. Escape closes it and returns
  // focus to the bell; focus moves into the panel when it opens so keyboard
  // users are not left behind on the trigger.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        document.getElementById(bellId)?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, bellId]);

  return (
    <div ref={ref} className="relative">
      <Button
        id={bellId}
        type="text"
        shape="circle"
        style={{ minWidth: 44, minHeight: 44 }}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadQuery.isError
            ? t("admin.shell.notificationsUnavailable", { defaultValue: "Notifications unavailable" })
            : t("admin.shell.notificationsAria", {
                defaultValue: "Notifications ({{count}} unread)",
                count: unreadCount ?? 0,
              })
        }
        aria-controls={panelId}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Badge count={unreadQuery.isError ? undefined : (unreadCount ?? 0)} overflowCount={99} size="small">
          <BellOutlined className="size-4" />
        </Badge>
      </Button>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          tabIndex={-1}
          aria-label={t("admin.shell.notifications", { defaultValue: "Notifications" })}
          aria-modal="false"
          className="absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-border bg-popover shadow-lg focus-visible:outline-none"
          role="dialog"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="text-sm font-semibold">{t("admin.shell.notifications", { defaultValue: "Notifications" })}</p>
            <Button
              type="link"
              size="small"
              className="px-0 text-xs"
              disabled={!unreadCount || unreadCount === 0 || markAllMutation.isPending}
              loading={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              {t("admin.shell.markAllRead", { defaultValue: "Mark all as read" })}
            </Button>
          </div>
          {listQuery.isPending ? (
            <div className="p-4" role="status" aria-label={t("common.loading")}>
              <Skeleton active title={false} paragraph={{ rows: 4 }} />
            </div>
          ) : listQuery.isError ? (
            <div className="p-4">
              <Alert
                type="error"
                showIcon
                title={t("admin.shell.notificationsUnavailable", { defaultValue: "Notifications unavailable" })}
                action={
                  <Button type="link" size="small" onClick={() => void listQuery.refetch()}>
                    {t("common.retry")}
                  </Button>
                }
              />
            </div>
          ) : (
          <ul className="max-h-[min(20rem,calc(100vh-6rem))] overflow-y-auto overscroll-contain">
            {items.length === 0 ? (
              <li className="px-4 py-6">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t("admin.shell.notificationsEmpty", { defaultValue: "No notifications" })}
                />
              </li>
            ) : null}
            {items.map((n) => (
              <li
                key={n.id}
                className={cn(
                  "flex items-start gap-3 border-b border-border/50 px-4 py-3 last:border-0",
                  !n.read_at && "bg-primary/5",
                )}
              >
                <div
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    n.read_at ? "bg-transparent" : "bg-primary",
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{n.title}</p>
                  {n.body ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground/80">{n.body}</p>
                  ) : null}
                  <p className="mt-0.5 text-[11px] text-muted-foreground/60">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>
                {!n.read_at ? (
                  <Button
                    type="link"
                    size="small"
                    className="shrink-0 px-0 text-[11px]"
                    aria-label={t("admin.shell.markReadAria", { defaultValue: "Mark as read: {{title}}", title: n.title })}
                    disabled={markOneMutation.isPending}
                    loading={markOneMutation.isPending}
                    onClick={() => markOneMutation.mutate(n.id)}
                  >
                    {t("admin.shell.markRead", { defaultValue: "Mark read" })}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// UserOutlined menu
// ---------------------------------------------------------------------------

function UserMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const closeMenu = () => setOpen(false);
  const displayName = user?.fullName?.trim() || user?.username || t("admin.shell.adminUserLabel", { defaultValue: "Admin User" });
  const initials = displayName.slice(0, 2).toUpperCase();

  const menuItems: Array<{ key: string; label: string; icon: IconComponent; danger?: boolean; onClick: () => void }> = [
    {
      key: "profile",
      label: t("admin.shell.profile", { defaultValue: "Profile" }),
      icon: UserOutlined,
      onClick: () => {
        closeMenu();
        navigate({ to: "/settings" });
      },
    },
    {
      key: "signOut",
      label: t("admin.shell.signOut", { defaultValue: "Sign out" }),
      icon: LogoutOutlined,
      danger: true,
      onClick: () => {
        closeMenu();
        logout();
      },
    },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-h-11 items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t("admin.shell.userMenuAria", { defaultValue: "User menu" })}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <div className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials}
        </div>
        <span className="hidden text-sm font-medium sm:inline">{displayName}</span>
        <DownOutlined className="size-3.5 text-muted-foreground" />
      </button>

      {open ? (
        <div
          className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-lg border border-border bg-popover shadow-lg"
          role="menu"
        >
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">{displayName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user ? user.username : t("admin.shell.notSignedIn", { defaultValue: "Not signed in" })}
            </p>
          </div>
          <ul className="py-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={item.onClick}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-4 py-2 text-sm transition-colors hover:bg-accent",
                      item.danger
                        ? "text-destructive hover:bg-destructive/10"
                        : "text-foreground",
                    )}
                    role="menuitem"
                  >
                    <Icon className="size-4" aria-hidden />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
