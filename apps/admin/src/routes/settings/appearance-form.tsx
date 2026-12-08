import { BgColorsOutlined, SaveOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { http } from "@soymutdb/api-client";
import { Alert, App, Button, ColorPicker, Form, Input, ProCard, Skeleton, Typography } from "@/lib/antd";
import { readableTextOnPrimary } from "@soymutdb/ui-react";
import {
  ANTD_PRIMARY_HEX,
  isValidAdminPrimaryColor,
  readAdminPrimaryColor,
  saveAdminPrimaryColor,
} from "@/lib/antd-theme";

type GeneralSettings = Record<string, unknown>;

function normalizedColor(value: unknown): string {
  const candidate = String(value ?? readAdminPrimaryColor());
  return isValidAdminPrimaryColor(candidate) ? candidate.toLowerCase() : ANTD_PRIMARY_HEX;
}

function identityFrom(data: GeneralSettings | undefined) {
  return {
    siteName: String(data?.siteName ?? ""),
    siteDescription: String(data?.siteDescription ?? ""),
  };
}

export function AppearanceSettingsForm() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [pendingColor, setPendingColor] = useState<string | null>(null);
  const [identity, setIdentity] = useState({ siteName: "", siteDescription: "" });
  const query = useQuery({
    queryKey: ["admin-settings", "general"],
    queryFn: () => http.get<GeneralSettings>("/admin/settings/general"),
  });

  // The site name and description used to live on `/settings/site`, which now
  // redirects here. Editing them on the page they actually reach is the
  // difference between a setting and a dead field.
  useEffect(() => {
    if (query.data) setIdentity(identityFrom(query.data));
  }, [query.data]);

  const savedColor = normalizedColor(query.data?.primaryColor);
  const currentColor = pendingColor ?? savedColor;
  const savedIdentity = identityFrom(query.data);
  const dirty =
    currentColor !== savedColor ||
    identity.siteName !== savedIdentity.siteName ||
    identity.siteDescription !== savedIdentity.siteDescription;

  const reset = () => {
    setPendingColor(null);
    setIdentity(savedIdentity);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...(query.data ?? {}),
        primaryColor: currentColor,
        ...identity,
      };
      return http.put("/admin/settings/general", { json: payload });
    },
    onSuccess: () => {
      const payload = {
        ...(query.data ?? {}),
        primaryColor: currentColor,
        ...identity,
      };
      saveAdminPrimaryColor(currentColor);
      setPendingColor(null);
      queryClient.setQueryData(["admin-settings", "general"], payload);
      void queryClient.invalidateQueries({ queryKey: ["admin-settings", "general"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      message.success(t("admin.settings.appearanceForm.saved", { defaultValue: "Appearance saved." }));
    },
    onError: () => {
      message.error(t("admin.settings.appearanceForm.saveError", { defaultValue: "Unable to save appearance settings." }));
    },
  });

  return (
    <ProCard>
      <div className="space-y-5">
        <div>
          <Typography.Title level={5} className="mb-1 flex items-center gap-2 text-base">
            <BgColorsOutlined className="size-4 text-primary" aria-hidden />
            {t("admin.settings.appearanceForm.title", { defaultValue: "Appearance" })}
          </Typography.Title>
          <Typography.Text type="secondary">
            {t("admin.settings.appearanceForm.description", {
              defaultValue: "Configure the administrator interface primary colour.",
            })}
          </Typography.Text>
        </div>

        {query.isLoading ? (
          <div role="status" aria-label={t("common.loading")}>
            <Skeleton active title={false} paragraph={{ rows: 4 }} />
          </div>
        ) : null}

        {query.isError ? (
          <Alert
            type="error"
            showIcon
            title={t("admin.settings.appearanceForm.loadError", { defaultValue: "Unable to load appearance settings." })}
            action={
              <Button type="link" size="small" onClick={() => void query.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : null}

        {!query.isLoading && !query.isError ? (
          <Form layout="vertical" onFinish={() => saveMutation.mutate()}>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)]">
              <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="appearance-theme-heading">
                <Typography.Title level={5} id="appearance-theme-heading" className="text-base">
                  {t("admin.settings.appearanceForm.title", { defaultValue: "Appearance" })}
                </Typography.Title>
                <Form.Item
                  label={t("admin.settings.appearanceForm.primaryColor", { defaultValue: "Primary color" })}
                  extra={t("admin.settings.appearanceForm.primaryColorHelp", {
                    defaultValue: "Controls Ant Design buttons, links, tags, and selected states.",
                  })}
                >
                  <ColorPicker
                    value={currentColor}
                    format="hex"
                    showText
                    aria-label={t("admin.settings.appearanceForm.primaryColor", { defaultValue: "Primary color" })}
                    onChangeComplete={(color) => setPendingColor(color.toHexString())}
                  />
                </Form.Item>
                <div className="mt-2 flex flex-wrap items-center gap-2" aria-hidden>
                  <span
                    className="inline-flex h-9 items-center rounded-md px-3 text-sm"
                    style={{ backgroundColor: currentColor, color: readableTextOnPrimary(currentColor) }}
                  >
                    {t("common.preview", { defaultValue: "Preview" })}
                  </span>
                  <span
                    className="inline-flex h-9 items-center rounded-md border px-3 text-sm"
                    style={{ borderColor: currentColor, color: currentColor }}
                  >
                    {t("common.preview", { defaultValue: "Preview" })}
                  </span>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="appearance-site-heading">
                <Typography.Title level={5} id="appearance-site-heading" className="text-base">
                  {t("admin.settings.siteForm.title", { defaultValue: "Site information" })}
                </Typography.Title>
                <Typography.Paragraph type="secondary" className="mb-3 text-sm">
                  {t("admin.settings.siteForm.description", {
                    defaultValue: "Configure the public site identity and default language.",
                  })}
                </Typography.Paragraph>
                <Form.Item
                  htmlFor="appearance-site-name"
                  label={t("admin.settings.siteForm.siteName", { defaultValue: "Site Name" })}
                >
                  <Input
                    id="appearance-site-name"
                    value={identity.siteName}
                    autoComplete="off"
                    onChange={(event) =>
                      setIdentity((current) => ({ ...current, siteName: event.target.value }))
                    }
                  />
                </Form.Item>
                <Form.Item
                  htmlFor="appearance-site-description"
                  label={t("admin.settings.siteForm.siteDescription", { defaultValue: "Site Description" })}
                >
                  <Input.TextArea
                    id="appearance-site-description"
                    value={identity.siteDescription}
                    rows={3}
                    onChange={(event) =>
                      setIdentity((current) => ({ ...current, siteDescription: event.target.value }))
                    }
                  />
                </Form.Item>
              </section>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="space-y-1">
                <Typography.Text type={dirty ? "warning" : "secondary"} role="status" className="text-sm">
                  {dirty
                    ? t("admin.settings.appearanceForm.unsaved", { defaultValue: "You have unsaved changes." })
                    : t("admin.settings.appearanceForm.upToDate", { defaultValue: "No unsaved changes." })}
                </Typography.Text>
                {saveMutation.isError ? (
                  <p role="alert" data-testid="appearance-save-error" className="text-sm text-destructive">
                    {t("admin.settings.appearanceForm.saveError", { defaultValue: "Unable to save appearance settings." })}
                  </p>
                ) : null}
                {saveMutation.isSuccess && !dirty ? (
                  <p role="status" data-testid="appearance-save-success" className="text-sm text-success">
                    {t("admin.settings.appearanceForm.saved", { defaultValue: "Appearance saved." })}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={reset} disabled={!dirty || saveMutation.isPending}>
                  {t("admin.settings.appearanceForm.reset", { defaultValue: "Reset changes" })}
                </Button>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<SaveOutlined aria-hidden />}
                  loading={saveMutation.isPending}
                  disabled={!dirty}
                >
                  {t("admin.settings.appearanceForm.save", { defaultValue: "Save appearance" })}
                </Button>
              </div>
            </div>
          </Form>
        ) : null}
      </div>
    </ProCard>
  );
}
