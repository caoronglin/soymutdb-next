import { GlobalOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Form, Input, ProCard, Typography } from "@/lib/antd";
import { RichEditor } from "../../components/rich-editor/rich-editor";
import { SettingsLoadError, SettingsSaveButton } from "./shared";
import type { SettingsForm } from "./use-settings-form";

export function AboutSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("about")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <GlobalOutlined className="size-4 text-primary" />
          {t("admin.about.title")}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.about.description")}</Typography.Text>
        {form.sectionLoadError.about && <SettingsLoadError section="about" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.titleEnglish", { defaultValue: "Title (English)" })} htmlFor="about-title-en">
            <Input
              id="about-title-en"
              value={form.about.title_en}
              onChange={(event) => form.setAbout({ ...form.about, title_en: event.target.value })}
              placeholder={t("admin.settings.placeholderAboutTitle", { defaultValue: "About SoyMutDB" })}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.titleChinese", { defaultValue: "Title (Chinese)" })} htmlFor="about-title-zh">
            <Input
              id="about-title-zh"
              value={form.about.title_zh}
              onChange={(event) => form.setAbout({ ...form.about, title_zh: event.target.value })}
              placeholder={t("admin.settings.placeholderAboutTitle")}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.summaryEnglish", { defaultValue: "Summary (English)" })} htmlFor="about-summary-en">
            <Input.TextArea
              id="about-summary-en"
              value={form.about.summary_en}
              onChange={(event) => form.setAbout({ ...form.about, summary_en: event.target.value })}
              rows={2}
              placeholder={t("admin.settings.placeholderAboutSummary", { defaultValue: "Short introduction shown on the About page" })}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.summaryChinese", { defaultValue: "Summary (Chinese)" })} htmlFor="about-summary-zh">
            <Input.TextArea
              id="about-summary-zh"
              value={form.about.summary_zh}
              onChange={(event) => form.setAbout({ ...form.about, summary_zh: event.target.value })}
              rows={2}
              placeholder={t("admin.settings.placeholderAboutSummary")}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.contentEnglishLabel", { defaultValue: "Content (English)" })}>
            <RichEditor
              value={form.about.content_en}
              onChange={(html) => form.setAbout({ ...form.about, content_en: html })}
              placeholder={t("admin.settings.placeholderAboutContentEnglish", { defaultValue: "Full page content in English (rich text / Markdown supported)" })}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.contentChineseLabel", { defaultValue: "Content (Chinese)" })}>
            <RichEditor
              value={form.about.content_zh}
              onChange={(html) => form.setAbout({ ...form.about, content_zh: html })}
              placeholder={t("admin.settings.placeholderAboutContentChinese")}
            />
          </Form.Item>
        </div>
        <Form.Item label={null}>
          <SettingsSaveButton form={form} section={form.aboutSection} loadingSection="about" values={form.about} />
        </Form.Item>
      </Form>
    </ProCard>
  );
}

export function HomeSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("home")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <GlobalOutlined className="size-4 text-primary" />
          {t("admin.settings.homeContentSection", { defaultValue: "Homepage welcome" })}
        </Typography.Title>
        <Typography.Text type="secondary">
          {t("admin.settings.homeContentSubtitle", { defaultValue: "Variant-specific bilingual welcome content for the generated homepage." })}
        </Typography.Text>
        {form.sectionLoadError.home && <SettingsLoadError section="home" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.contentEnglishLabel", { defaultValue: "Content (English)" })}>
            <RichEditor
              value={form.home.welcome_en}
              onChange={(html) => form.setHome({ ...form.home, welcome_en: html })}
              placeholder={t("admin.settings.homeWelcomeEnglishPlaceholder", { defaultValue: "Welcome content in English" })}
            />
          </Form.Item>
          <Form.Item label={t("admin.settings.contentChineseLabel", { defaultValue: "Content (Chinese)" })}>
            <RichEditor
              value={form.home.welcome_zh}
              onChange={(html) => form.setHome({ ...form.home, welcome_zh: html })}
              placeholder={t("admin.settings.homeWelcomeChinesePlaceholder", { defaultValue: "Homepage welcome content (Chinese)" })}
            />
          </Form.Item>
        </div>
        <Form.Item label={null}>
          <SettingsSaveButton form={form} section={form.homeSection} loadingSection="home" values={form.home} />
        </Form.Item>
      </Form>
    </ProCard>
  );
}

export function FooterSettingsCard({ form }: { form: SettingsForm }) {
  const { t } = useTranslation();
  if (!form.isCardVisible("footer")) return null;
  return (
    <ProCard>
      <div>
        <Typography.Title level={5} className="flex items-center gap-2 text-base">
          <GlobalOutlined className="size-4 text-primary" />
          {t("admin.settings.footerSection", { defaultValue: "Footer" })}
        </Typography.Title>
        <Typography.Text type="secondary">{t("admin.settings.footerSubtitle", { defaultValue: "Editable footer contact information" })}</Typography.Text>
        {form.sectionLoadError.footer && <SettingsLoadError section="footer" />}
      </div>
      <Form layout="vertical" component={false}>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label={t("admin.settings.contactPerson", { defaultValue: "Contact Person" })} htmlFor="footer-contact-person">
            <Input id="footer-contact-person" value={form.footer.contact_person} onChange={(event) => form.setFooter({ ...form.footer, contact_person: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.contactPhone", { defaultValue: "Contact Phone" })} htmlFor="footer-contact-phone">
            <Input id="footer-contact-phone" value={form.footer.contact_phone} onChange={(event) => form.setFooter({ ...form.footer, contact_phone: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.contactEmail", { defaultValue: "Contact Email" })} htmlFor="footer-contact-email">
            <Input id="footer-contact-email" value={form.footer.contact_email} onChange={(event) => form.setFooter({ ...form.footer, contact_email: event.target.value })} />
          </Form.Item>
          <Form.Item label={t("admin.settings.address", { defaultValue: "Address" })} htmlFor="footer-address">
            <Input id="footer-address" value={form.footer.address} onChange={(event) => form.setFooter({ ...form.footer, address: event.target.value })} />
          </Form.Item>
          <Form.Item className="sm:col-span-2" label={t("admin.settings.copyright", { defaultValue: "Copyright" })} htmlFor="footer-copyright">
            <Input
              id="footer-copyright"
              value={form.footer.copyright}
              onChange={(event) => form.setFooter({ ...form.footer, copyright: event.target.value })}
              placeholder={t("admin.settings.placeholderCopyright", { defaultValue: "© {{year}} SoyMutDB. All rights reserved." })}
            />
          </Form.Item>
        </div>
        <Form.Item label={null}>
          <SettingsSaveButton form={form} section={form.footerSection} loadingSection="footer" values={form.footer} />
        </Form.Item>
      </Form>
    </ProCard>
  );
}
