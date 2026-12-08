import { DatabaseOutlined, EyeOutlined, MailOutlined, SafetyOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Badge, Button, Form, Input, ProCard, Typography } from "@/lib/antd";
import { SettingsLoadError, SettingsSaveButton } from "./shared";
import type { SettingsForm } from "./use-settings-form";

export function DataSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("data")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <DatabaseOutlined className="size-4 text-primary" />
          {t("admin.settings.dataSection", { defaultValue: "Data & Storage" })}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.dataSubtitle", { defaultValue: "Database and storage configuration" })}</Typography.Text>
        {form.sectionLoadError.data && <SettingsLoadError section="data" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.defaultAssembly", { defaultValue: "Default Assembly" })} htmlFor="default-assembly">
            <Input id="default-assembly" value={form.data.defaultAssembly} onChange={(event) => form.setData({ ...form.data, defaultAssembly: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.maxExportRecords", { defaultValue: "Max Export Records" })} htmlFor="max-export">
            <Input id="max-export" type="number" value={form.data.maxExportRecords} onChange={(event) => form.setData({ ...form.data, maxExportRecords: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.cacheTtlSeconds", { defaultValue: "Cache TTL (seconds)" })} htmlFor="cache-ttl">
            <Input id="cache-ttl" type="number" value={form.data.cacheTtlSeconds} onChange={(event) => form.setData({ ...form.data, cacheTtlSeconds: event.target.value })} />
          </Form.Item>
        </div>
        <Form.Item label={null}><SettingsSaveButton form={form} section="data" values={form.data} /></Form.Item>
      </Form>
    </ProCard>
  );
}

export function EmailSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("email")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <MailOutlined className="size-4 text-primary" />
          {t("admin.settings.emailSection", { defaultValue: "Email & Notifications" })}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.emailSubtitle", { defaultValue: "SMTP configuration for system emails" })}</Typography.Text>
        {form.sectionLoadError.email && <SettingsLoadError section="email" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.smtpHost", { defaultValue: "SMTP Host" })} htmlFor="smtp-host">
            <Input id="smtp-host" value={form.email.smtpHost} onChange={(event) => form.setEmail({ ...form.email, smtpHost: event.target.value })} placeholder={t("admin.settings.placeholderSmtpHost", { defaultValue: "smtp.gmail.com" })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.smtpPort", { defaultValue: "SMTP Port" })} htmlFor="smtp-port">
            <Input id="smtp-port" type="number" value={form.email.smtpPort} onChange={(event) => form.setEmail({ ...form.email, smtpPort: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.fromAddress", { defaultValue: "From Address" })} htmlFor="from-addr">
            <Input id="from-addr" type="email" value={form.email.fromAddress} onChange={(event) => form.setEmail({ ...form.email, fromAddress: event.target.value })} />
          </Form.Item>
        </div>
        <Form.Item label={null}><SettingsSaveButton form={form} section="email" values={form.email} /></Form.Item>
      </Form>
    </ProCard>
  );
}

export function SecuritySettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("security")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <SafetyOutlined className="size-4 text-primary" />
          {t("admin.settings.securitySection", { defaultValue: "Security" })}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.securitySubtitle", { defaultValue: "Authentication and access control" })}</Typography.Text>
        {form.sectionLoadError.security && <SettingsLoadError section="security" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.sessionTimeout", { defaultValue: "Session Timeout (minutes)" })} htmlFor="session-timeout">
            <Input id="session-timeout" type="number" value={form.security.sessionTimeoutMinutes} onChange={(event) => form.setSecurity({ ...form.security, sessionTimeoutMinutes: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.maxLoginAttempts", { defaultValue: "Max Login Attempts" })} htmlFor="max-login">
            <Input id="max-login" type="number" value={form.security.maxLoginAttempts} onChange={(event) => form.setSecurity({ ...form.security, maxLoginAttempts: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.passwordMinLength", { defaultValue: "Password Min Length" })} htmlFor="pw-min">
            <Input id="pw-min" type="number" value={form.security.passwordMinLength} onChange={(event) => form.setSecurity({ ...form.security, passwordMinLength: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.twoFactorAuth", { defaultValue: "Two-Factor Auth" })}>
            <div className="flex items-center gap-2">
              <Badge color={form.security.requireTwoFactor === "true" ? "success" : "secondary"}>
                {form.security.requireTwoFactor === "true" ? t("admin.settings.required", { defaultValue: "Required" }) : t("admin.settings.optional", { defaultValue: "Optional" })}
              </Badge>
              <Button type="default" size="small" onClick={() => form.setSecurity({ ...form.security, requireTwoFactor: form.security.requireTwoFactor === "true" ? "false" : "true" })}>
                {t("admin.settings.toggle", { defaultValue: "Toggle" })}
              </Button>
            </div>
          </Form.Item>
        </div>
        <Form.Item label={null}><SettingsSaveButton form={form} section="security" values={form.security} /></Form.Item>
      </Form>
    </ProCard>
  );
}

export function FilePreviewSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("filePreview")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <EyeOutlined className="size-4 text-primary" />
          {t("admin.file_preview")}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.filePreviewSubtitle", { defaultValue: "Configure inline file preview behavior" })}</Typography.Text>
        {form.sectionLoadError.filePreview && <SettingsLoadError section="filePreview" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.file_preview_enabled")}>
            <div className="flex items-center gap-2">
              <Badge color={form.filePreview.enabled === "true" ? "success" : "secondary"}>
                {form.filePreview.enabled === "true" ? t("admin.settings.enabled", { defaultValue: "Enabled" }) : t("admin.settings.disabled", { defaultValue: "Disabled" })}
              </Badge>
              <Button type="default" size="small" onClick={() => form.setFilePreview({ ...form.filePreview, enabled: form.filePreview.enabled === "true" ? "false" : "true" })}>
                {t("admin.settings.toggle", { defaultValue: "Toggle" })}
              </Button>
            </div>
          </Form.Item>
          <Form.Item label={t("admin.file_preview_max_size")} htmlFor="fp-max-size">
            <Input id="fp-max-size" type="number" min={1} max={100} value={form.filePreview.max_size_mb} onChange={(event) => form.setFilePreview({ ...form.filePreview, max_size_mb: event.target.value })} />
          </Form.Item>
          <Form.Item className="sm:col-span-2" label={t("admin.file_preview_formats")} htmlFor="fp-formats" extra={t("admin.settings.filePreviewFormatsHelp", { defaultValue: "Comma-separated list of supported file formats." })}>
            <Input id="fp-formats" value={form.filePreview.enabled_formats} onChange={(event) => form.setFilePreview({ ...form.filePreview, enabled_formats: event.target.value })} placeholder="fasta,vcf,gff3,csv,tsv,png,jpg,svg,txt" />
          </Form.Item>
        </div>
        <Form.Item label={null}><SettingsSaveButton form={form} section="file_preview" loadingSection="filePreview" values={form.filePreview} /></Form.Item>
      </Form>
    </ProCard>
  );
}
