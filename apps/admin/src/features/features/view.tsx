import {
  CheckOutlined,
  CloseOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import type { Dispatch } from "@soymutdb/shared/mvu";
import { Button, PageContainer, ProCard, Tag, Typography } from "@/lib/antd";
import type { FeaturesMsg, FeaturesViewState } from "./model";

export function FeaturesView({
  state,
  dispatch,
}: {
  state: FeaturesViewState;
  dispatch: Dispatch<FeaturesMsg>;
}) {
  const { t } = useTranslation();

  return (
    <PageContainer
      title={t("admin.ops.featureFlagsTitle", { defaultValue: "Feature Flags" })}
      subTitle={t("admin.ops.featureFlagsSubtitle", {
        defaultValue:
          "Enable or disable registered capabilities atomically. Disabling rejects new requests and does not kill running jobs.",
      })}
    >
      <div className="space-y-6">
        {state.featuresError ? (
          <ProCard>
            <div
              role="alert"
              className="flex items-center gap-2 p-4 text-sm text-destructive"
            >
              <WarningOutlined className="size-4" />{" "}
              {t("admin.ops.loadFeatureFlagsFailed", {
                defaultValue: "Failed to load feature flags.",
              })}
            </div>
          </ProCard>
        ) : null}

        {state.toggleFailure ? (
          <div
            role="alert"
            data-testid="feature-toggle-error"
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <WarningOutlined className="mt-0.5 size-4 shrink-0" />
            <div>
              <p>
                {t("admin.ops.toggleFeatureFailed", {
                  key: state.toggleFailure.key,
                  defaultValue:
                    "The {{key}} feature flag could not be updated.",
                })}
              </p>
              {state.toggleFailure.reason ? (
                <p className="mt-1 text-xs">
                  {t("common.errorReason", {
                    reason: state.toggleFailure.reason,
                    defaultValue: "Server response: {{reason}}",
                  })}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <ProCard>
          <Typography.Title level={5}>
            {t("admin.ops.registeredCapabilities", {
              defaultValue: "Registered capabilities",
            })}
          </Typography.Title>
          <div className="space-y-3">
            {state.featuresPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t("admin.ops.loadingFeatureFlags", {
                  defaultValue: "Loading feature flags…",
                })}
              </p>
            ) : null}
            {state.featuresSuccess && state.features.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("admin.ops.noRegisteredFeatures", {
                  defaultValue: "No registered feature flags.",
                })}
              </p>
            ) : null}
            {state.features.map((feature) => (
              <div
                key={feature.key}
                className="flex items-center justify-between gap-4 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <code className="text-sm">{feature.key}</code>
                    {feature.public ? (
                      <Tag color="default">
                        {t("admin.ops.badgePublic", { defaultValue: "public" })}
                      </Tag>
                    ) : (
                      <Tag color="default">
                        {t("admin.ops.badgeInternal", {
                          defaultValue: "internal",
                        })}
                      </Tag>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t(
                      `admin.siteControl.features.${feature.key.replace(/\./g, "_")}`,
                      { defaultValue: feature.description },
                    )}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("admin.ops.disableBehavior", {
                      defaultValue: "disable: {{behavior}}",
                      behavior: t(
                        `admin.ops.disableBehaviorValue.${feature.disable_behavior}`,
                        { defaultValue: feature.disable_behavior },
                      ),
                    })}
                  </p>
                </div>
                <Button
                  type={feature.enabled ? "primary" : "default"}
                  size="small"
                  disabled={state.featuresPending || state.mutating}
                  onClick={() => dispatch({ type: "ToggleFeature", feature })}
                  aria-label={t("admin.ops.toggleFeatureAria", {
                    defaultValue: "{{action}} {{key}}",
                    action: feature.enabled
                      ? t("admin.ops.disable", { defaultValue: "Disable" })
                      : t("admin.ops.enable", { defaultValue: "Enable" }),
                    key: feature.key,
                  })}
                >
                  {feature.enabled ? (
                    <CheckOutlined className="mr-1 size-4" />
                  ) : (
                    <CloseOutlined className="mr-1 size-4" />
                  )}
                  {feature.enabled
                    ? t("admin.ops.enabled", { defaultValue: "Enabled" })
                    : t("admin.ops.disabled", { defaultValue: "Disabled" })}
                </Button>
              </div>
            ))}
          </div>
        </ProCard>

        <ProCard>
          <Typography.Title level={5}>
            {t("admin.ops.pluginRuntime", { defaultValue: "Plugin runtime" })}
          </Typography.Title>
          <div className="space-y-3">
            {state.pluginsPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t("admin.ops.loadingPluginStatus", {
                  defaultValue: "Loading plugin status…",
                })}
              </p>
            ) : null}
            {state.pluginsError ? (
              <div
                role="alert"
                aria-label={t("admin.ops.pluginStatusUnavailable", {
                  defaultValue: "Plugin status unavailable",
                })}
                className="flex items-center gap-2 text-sm text-destructive"
              >
                <WarningOutlined className="size-4" />{" "}
                {t("admin.ops.loadPluginStatusFailed", {
                  defaultValue: "Unable to load plugin status.",
                })}
              </div>
            ) : null}
            {state.pluginsSuccess
              ? state.pluginRows.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-4 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <code className="text-sm">{entry.key}</code>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {entry.reason ??
                          t("admin.ops.pluginReady", { defaultValue: "ready" })}
                      </p>
                    </div>
                    <Tag
                      color={
                        entry.state === "available" ? "green" : "default"
                      }
                    >
                      {entry.state === "available"
                        ? t("admin.ops.available", { defaultValue: "Available" })
                        : t("admin.ops.unavailable", {
                            defaultValue: "Unavailable",
                          })}
                    </Tag>
                    {entry.version ? (
                      <span className="text-xs text-muted-foreground">
                        v{entry.version}
                      </span>
                    ) : null}
                  </div>
                ))
              : null}
          </div>
        </ProCard>
      </div>
    </PageContainer>
  );
}
