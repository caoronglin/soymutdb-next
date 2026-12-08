import { GlobalOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import type { SiteVariant } from "@soymutdb/api-client";
import { Alert, Flex, ProCard, Select, Typography } from "@/lib/antd";
import { SITE_VARIANT_OPTIONS, type SettingsForm } from "./use-settings-form";

export function SiteVariantCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("variant")) return null;
  return (
    <ProCard className="border-primary/20 bg-primary/[0.03]">
      <Flex vertical gap={16}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Typography.Title level={5} className="mb-1 flex items-center gap-2 text-base">
              <GlobalOutlined className="size-4 text-primary" />
              {t("admin.settings.siteVariantTitle", { defaultValue: "Site variant content" })}
            </Typography.Title>
            <Typography.Text type="secondary">
              {t("admin.settings.siteVariantSubtitle", { defaultValue: "Choose which independently generated site you are editing. The choice is stored in a separate, audited settings namespace." })}
            </Typography.Text>
          </div>
          <div className="w-full shrink-0 sm:w-72">
            <Select
              id="site-variant"
              aria-label={t("admin.settings.siteVariantLabel", { defaultValue: "Site variant" })}
              value={form.siteVariant}
              className="w-full"
              onChange={(value) => {
                form.setSiteVariant(value as SiteVariant);
                form.setSectionLoaded((loaded) => ({ ...loaded, about: false, home: false, footer: false, content: false }));
                form.setSectionLoadError((errors) => ({ ...errors, about: false, home: false, footer: false, content: false }));
              }}
              options={SITE_VARIANT_OPTIONS.map((option) => ({
                value: option.value,
                label: option.value === "internal"
                  ? t("admin.settings.siteVariantInternal", { defaultValue: "Internal site" })
                  : t("admin.settings.siteVariantExternal", { defaultValue: "External site" }),
              }))}
            />
          </div>
        </div>
        <Alert
          type={form.siteVariant === "internal" ? "warning" : "info"}
          showIcon
          title={form.siteVariant === "internal"
            ? t("admin.settings.internalSiteSecurityNotice", { defaultValue: "Internal content is authenticated and must be deployed behind SSO, Cloudflare Access, VPN, or a private network. This selector is not a substitute for network access control." })
            : t("admin.settings.externalSiteNotice", { defaultValue: "External content is public and can be cached by the edge after a successful audited save." })}
        />
      </Flex>
    </ProCard>
  );
}
