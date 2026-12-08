import { BgColorsOutlined, GlobalOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { ColorPicker, Flex, Form, Input, ProCard, Select, Typography } from "@/lib/antd";
import { saveAdminPrimaryColor } from "../../lib/antd-theme";
import { SettingsLoadError, SettingsSaveButton } from "./shared";
import type { SettingsForm } from "./use-settings-form";

export function GeneralSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("general")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <GlobalOutlined className="size-4 text-primary" />
          {t("admin.settings.generalSection", { defaultValue: "General" })}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.generalSubtitle", { defaultValue: "Site-wide configuration" })}</Typography.Text>
        {form.sectionLoadError.general && <SettingsLoadError section="general" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.siteName", { defaultValue: "Site Name" })} htmlFor="site-name">
            <Input
              id="site-name"
              value={form.general.siteName}
              onChange={(event) => form.setGeneral({ ...form.general, siteName: event.target.value })}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.defaultLanguage", { defaultValue: "Default Language" })} htmlFor="default-lang">
            <Select
              id="default-lang"
              value={form.general.defaultLanguage}
              onChange={(value) => form.setGeneral({ ...form.general, defaultLanguage: value })}
              options={[
                { value: "en", label: t("admin.settings.languageEnglish", { defaultValue: "English" }) },
                { value: "zh", label: "中文" },
              ]}
            />
          </Form.Item>
        </div>
        <Form.Item label={t("admin.settings.siteDescription", { defaultValue: "Site Description" })} htmlFor="site-desc">
          <Input.TextArea
            id="site-desc"
            value={form.general.siteDescription}
            onChange={(event) => form.setGeneral({ ...form.general, siteDescription: event.target.value })}
            rows={2}
          />
        </Form.Item>
        <Form.Item label={null}>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-border bg-muted/20 p-4">
            <div className="flex min-w-0 items-center gap-2">
              <BgColorsOutlined className="text-primary" aria-hidden />
              <Flex vertical gap={4} className="min-w-0">
                <Typography.Text strong>{t("admin.settings.primaryColor", { defaultValue: "Primary color" })}</Typography.Text>
                <Typography.Text type="secondary">{t("admin.settings.primaryColorHint", { defaultValue: "Controls Ant Design buttons, links, tags, and selected states." })}</Typography.Text>
              </Flex>
            </div>
            <ColorPicker
              value={form.general.primaryColor}
              format="hex"
              showText
              aria-label={t("admin.settings.primaryColor", { defaultValue: "Primary color" })}
              presets={form.primaryColorPresets}
              onChangeComplete={(color) => {
                const next = color.toHexString();
                form.setGeneral((current) => ({ ...current, primaryColor: next }));
                saveAdminPrimaryColor(next);
              }}
            />
          </div>
        </Form.Item>
        <Form.Item label={null}>
          <SettingsSaveButton form={form} section="general" values={form.general} />
        </Form.Item>
      </Form>
    </ProCard>
  );
}
