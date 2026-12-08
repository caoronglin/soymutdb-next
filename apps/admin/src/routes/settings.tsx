import { useTranslation } from "react-i18next";
import { PageContainer } from "@/lib/antd";
import { ConfirmDialog } from "../components/confirm-dialog";
import type { SettingsDomain } from "./settings/domains";
import { DataSettingsCard, EmailSettingsCard, FilePreviewSettingsCard, SecuritySettingsCard } from "./settings/advanced-cards";
import { GeneralSettingsCard } from "./settings/general-card";
import { AboutSettingsCard, FooterSettingsCard, HomeSettingsCard } from "./settings/site-content-cards";
import { SiteContentSettingsCard } from "./settings/site-content-card";
import { SiteVariantCard } from "./settings/site-variant-card";
import { settingsSectionLabel, useSettingsForm } from "./settings/use-settings-form";

export default function SettingsPage({ domain }: { domain?: SettingsDomain }) {
  const { t } = useTranslation();
  const form = useSettingsForm(domain);

  return (
    <PageContainer
      title={t("admin.settings.title", { defaultValue: "System Settings" })}
      subTitle={t("admin.settings.subtitle", { defaultValue: "Configure global platform settings. Changes require administrator approval." })}
    >
      <div className="mx-auto max-w-5xl space-y-6">
        {form.saveFailure ? (
          <div
            role="alert"
            data-testid="settings-save-error"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <p>
              {t("admin.settings.saveFailed", {
                section: t(`admin.settings.section.${form.saveFailure.section}`, {
                  defaultValue: settingsSectionLabel(form.saveFailure.section),
                }),
                defaultValue: "The {{section}} settings could not be saved. The values on screen are unchanged.",
              })}
            </p>
            {form.saveFailure.reason ? (
              <p className="mt-1 text-xs">
                {t("common.errorReason", {
                  reason: form.saveFailure.reason,
                  defaultValue: "Server response: {{reason}}",
                })}
              </p>
            ) : null}
          </div>
        ) : null}

        <GeneralSettingsCard form={form} />
        <SiteVariantCard form={form} />
        <AboutSettingsCard form={form} />
        <HomeSettingsCard form={form} />
        <DataSettingsCard form={form} />
        <EmailSettingsCard form={form} />
        <SecuritySettingsCard form={form} />
        <FilePreviewSettingsCard form={form} />
        <SiteContentSettingsCard form={form} />
        <FooterSettingsCard form={form} />

        {form.saveTarget ? (
          <ConfirmDialog
            open={Boolean(form.saveTarget)}
            onOpenChange={(open) => !open && form.setSaveTarget(null)}
            title={t("admin.settings.settingsSaved", { defaultValue: "Settings Saved" })}
            description={t("admin.settings.settingsSavedDesc", {
              defaultValue: "The {{section}} settings have been updated successfully.",
              section: form.saveTarget,
            })}
            confirmLabel={t("admin.settings.ok", { defaultValue: "OK" })}
            onConfirm={() => form.setSaveTarget(null)}
          />
        ) : null}
      </div>
    </PageContainer>
  );
}
