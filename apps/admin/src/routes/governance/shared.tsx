import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, Empty, PageContainer, Skeleton, Statistic } from "@/lib/antd";
import { useAuth } from "../../lib/auth-context";
import { canManageGovernance, type GovernanceRole } from "../../lib/governance-rbac";

export function useGovernanceGuard(required: GovernanceRole): boolean {
  const { user } = useAuth();
  return canManageGovernance(user?.effectiveRoles, required);
}

export function _value(value: string | number | null | undefined): React.ReactNode {
  return value === null || value === undefined || value === "" ? "—" : value;
}

export function Denied({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  return (
    <PageContainer title={t(titleKey)}>
      <Alert type="warning" showIcon title={t("admin.governance.requiredRole")} />
    </PageContainer>
  );
}

interface StatsItem {
  key: string;
  value?: number | string;
  loading?: boolean;
}

export function Stats({ items }: { items: StatsItem[] }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <Card key={item.key} size="small">
          <Statistic
            title={t(`admin.governance.columns.${item.key}`)}
            value={item.value ?? "—"}
            loading={item.loading}
          />
        </Card>
      ))}
    </div>
  );
}

export function LoadState({ query }: { query: { isLoading: boolean; error: unknown; refetch: () => unknown } }) {
  const { t } = useTranslation();
  if (query.isLoading) {
    return (
      <div role="status" aria-label={t("common.loading")} className="py-4">
        <Skeleton active title={false} paragraph={{ rows: 3 }} />
      </div>
    );
  }
  if (query.error) {
    return (
      <Alert
        type="error"
        showIcon
        title={t("admin.governance.loadFailed")}
        description={t("common.errorDescription")}
        action={
          <Button type="link" size="small" onClick={() => void query.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }
  return null;
}

export function emptyLocale(t: (key: string, options?: { defaultValue?: string }) => string) {
  return {
    emptyText: (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={t("admin.governance.empty", { defaultValue: "No records" })}
      />
    ),
  };
}
