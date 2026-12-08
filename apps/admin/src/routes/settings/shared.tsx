import { SaveOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { Alert, Button } from "@/lib/antd";
import { settingsSectionLabels, type SettingsForm, type SettingsSection } from "./use-settings-form";

export function SettingsLoadError({ section }: { section: SettingsSection }) {
  const { t } = useTranslation();
  const sectionLabel = t(`admin.settings.section.${section}`, {
    defaultValue: settingsSectionLabels[section],
  });
  return (
    <Alert
      className="mt-2"
      type="error"
      showIcon
      title={t("admin.settings.loadError", {
        defaultValue: "Unable to load {{section}}. Refresh the page and try again.",
        section: sectionLabel,
      })}
    />
  );
}

export function SettingsSaveButton({
  form,
  section,
  values,
  loadingSection,
  extraDisabled = false,
}: {
  form: SettingsForm;
  section: string;
  values: Record<string, string>;
  loadingSection?: SettingsSection;
  extraDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const loadedKey = loadingSection ?? (section as SettingsSection);
  return (
    <div className="flex justify-end">
      <Button
        data-testid={`settings-save-${section}`}
        onClick={() => form.handleSave(section, values)}
        disabled={!form.sectionLoaded[loadedKey] || form.saveMutation.isPending || extraDisabled}
      >
        <SaveOutlined aria-hidden className="size-4" />
        {t("admin.settings.saveChanges", { defaultValue: "Save Changes" })}
      </Button>
    </div>
  );
}
