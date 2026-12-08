import { GlobalOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Form, Input, ProCard, Typography } from "@/lib/antd";
import { MediaPicker } from "../../components/media-picker";
import { SettingsLoadError, SettingsSaveButton } from "./shared";
import { CONTENT_AREA_LABELS, CONTENT_AREA_ORDER, type SettingsForm } from "./use-settings-form";

export function SiteContentSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("content")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <GlobalOutlined className="size-4 text-primary" />
          {t("admin.settings.siteContentSection", { defaultValue: "Site Content" })}
        </Typography.Title>
        <Typography.Text type="secondary">
          {t("admin.settings.siteContentSubtitle", { defaultValue: "Backend-editable frontend text and image URLs (served by GET /site/content)." })}
        </Typography.Text>
        {(form.sectionLoadError.content || form.contentSchemaQuery.isError) && <SettingsLoadError section="content" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="space-y-4">
          {CONTENT_AREA_ORDER.map((area) => (
            <div key={area} className="space-y-2">
              <Typography.Title level={5} className="mb-1">
                {t(`admin.settings.contentArea.${area}`, { defaultValue: CONTENT_AREA_LABELS[area] })}
              </Typography.Title>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {form.contentFields.filter((field) => field.area === area).map((field) => (
                  <Form.Item key={field.key} label={field.label} htmlFor={`content-${field.key}`}>
                    {field.textarea ? (
                      <Input.TextArea
                        id={`content-${field.key}`}
                        rows={2}
                        value={form.siteContent[field.key] ?? ""}
                        onChange={(event) => form.setSiteContent({ ...form.siteContent, [field.key]: event.target.value })}
                      />
                    ) : field.key.endsWith(".image") ? (
                      <div className="space-y-2">
                        <MediaPicker
                          value={form.siteContent[field.key] || null}
                          previewUrl={form.siteContent[field.key] || null}
                          previewAlt={field.key}
                          purpose={null}
                          onChange={(asset) => form.setSiteContent({ ...form.siteContent, [field.key]: asset?.public_url ?? "" })}
                        />
                        <Input
                          id={`content-${field.key}`}
                          value={form.siteContent[field.key] ?? ""}
                          placeholder="https://…"
                          onChange={(event) => form.setSiteContent({ ...form.siteContent, [field.key]: event.target.value })}
                        />
                      </div>
                    ) : (
                      <Input
                        id={`content-${field.key}`}
                        value={form.siteContent[field.key] ?? ""}
                        onChange={(event) => form.setSiteContent({ ...form.siteContent, [field.key]: event.target.value })}
                      />
                    )}
                  </Form.Item>
                ))}
              </div>
            </div>
          ))}
        </div>
        <Form.Item label={null}>
          <SettingsSaveButton
            form={form}
            section={form.contentSection}
            loadingSection="content"
            values={form.siteContent}
            extraDisabled={form.contentSchemaQuery.isPending || form.contentSchemaQuery.isError}
          />
        </Form.Item>
      </Form>
    </ProCard>
  );
}
