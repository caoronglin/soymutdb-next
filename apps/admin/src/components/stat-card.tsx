import type { ReactNode } from "react";
import { ProCard, Statistic, Typography } from "@/lib/antd";

export interface StatCardProps {
  label: string;
  value: string | number;
  icon?: ReactNode;
  trend?: { value: string; positive?: boolean };
  loading?: boolean;
  className?: string;
}

/** Small dashboard metric card implemented directly with Ant Design primitives. */
export function StatCard({ label, value, icon, trend, loading = false, className }: StatCardProps) {
  return (
    <ProCard className={className} size="small" aria-busy={loading}>
      <div className="flex items-start justify-between gap-3">
        <Statistic
          title={label}
          value={value}
          loading={loading}
          style={{ fontVariantNumeric: "tabular-nums" }}
        />
        {icon ? <span className="text-primary" aria-hidden>{icon}</span> : null}
      </div>
      {trend ? (
        <Typography.Text
          type={trend.positive === undefined ? "secondary" : trend.positive ? "success" : "danger"}
          className="text-xs"
        >
          {trend.value}
        </Typography.Text>
      ) : null}
    </ProCard>
  );
}
