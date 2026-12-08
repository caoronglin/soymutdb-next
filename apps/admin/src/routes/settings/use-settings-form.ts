import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { http, type SiteVariant } from "@soymutdb/api-client";
import {
  ANTD_PRIMARY_HEX,
  isValidAdminPrimaryColor,
  readAdminPrimaryColor,
  saveAdminPrimaryColor,
} from "../../lib/antd-theme";
import { SETTINGS_CARD_DOMAINS, type SettingsCard, type SettingsDomain } from "./domains";

export type SettingsSection =
  | "general"
  | "about"
  | "home"
  | "data"
  | "email"
  | "security"
  | "filePreview"
  | "footer"
  | "content";

export const settingsSectionLabels: Record<SettingsSection, string> = {
  general: "General settings",
  about: "About settings",
  home: "Homepage welcome settings",
  data: "Data & Storage settings",
  email: "Email & Notifications settings",
  security: "Security settings",
  filePreview: "File Preview settings",
  footer: "Footer settings",
  content: "Site content settings",
};

export function settingsSectionLabel(section: string): string {
  return settingsSectionLabels[section as SettingsSection] ?? section;
}

export const SITE_VARIANT_OPTIONS: Array<{ value: SiteVariant; label: string; description: string }> = [
  {
    value: "external",
    label: "External site",
    description: "Public-facing content served without authentication.",
  },
  {
    value: "internal",
    label: "Internal site",
    description: "Private content for authenticated viewers; deploy behind SSO or a private network.",
  },
];

type SiteContentBaseSection = "about" | "home" | "footer" | "content";

function siteVariantSection(base: SiteContentBaseSection, variant: SiteVariant): string {
  return base + "_" + variant;
}

export type ContentArea = "hero" | "tools" | "search" | "blast" | "help" | "generic";

export interface ContentField {
  key: string;
  area: ContentArea;
  label: string;
  textarea?: boolean;
  defaultValue: string;
  kind?: "string" | "color" | "integer" | "boolean" | "enum" | "email" | "url";
  allowedValues?: string[];
  maxLength?: number;
}

interface SettingsFieldSchema {
  kind: ContentField["kind"];
  default: string | number | boolean | null;
  allowed_values: string[];
  max_length: number;
}

interface SettingsSchemaResponse {
  sections?: Record<string, { fields?: Record<string, SettingsFieldSchema> }>;
}

export const CONTENT_AREA_LABELS: Record<ContentArea, string> = {
  hero: "Hero",
  tools: "Tool cards",
  search: "Search pages",
  blast: "BLAST",
  help: "Help",
  generic: "Generic UI",
};

export const CONTENT_AREA_ORDER: ContentArea[] = ["hero", "tools", "search", "blast", "help", "generic"];

function isConfigurationRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const initialSettingsLoadState: Record<SettingsSection, boolean> = {
  general: false,
  about: false,
  data: false,
  email: false,
  security: false,
  filePreview: false,
  footer: false,
  home: false,
  content: false,
};

const initialSettingsLoadErrorState: Record<SettingsSection, boolean> = {
  general: false,
  about: false,
  data: false,
  email: false,
  security: false,
  filePreview: false,
  footer: false,
  home: false,
  content: false,
};

export function useSettingsForm(domain?: SettingsDomain) {
  const { t } = useTranslation();
  const isCardVisible = (card: SettingsCard) => !domain || SETTINGS_CARD_DOMAINS[card].includes(domain);
  const queryClient = useQueryClient();
  const [saveTarget, setSaveTarget] = useState<string | null>(null);
  const [saveFailure, setSaveFailure] = useState<{ section: string; reason: string } | null>(null);
  const [sectionLoaded, setSectionLoaded] = useState(initialSettingsLoadState);
  const [sectionLoadError, setSectionLoadError] = useState(initialSettingsLoadErrorState);
  const [siteVariant, setSiteVariant] = useState<SiteVariant>("external");
  const aboutSection = siteVariantSection("about", siteVariant);
  const homeSection = siteVariantSection("home", siteVariant);
  const footerSection = siteVariantSection("footer", siteVariant);
  const contentSection = siteVariantSection("content", siteVariant);

  const [general, setGeneral] = useState({
    siteName: "SoyMutDB",
    siteDescription: "Comprehensive multi-species mutant database for functional genomics research (soybean as the first/default species)",
    defaultLanguage: "en",
    defaultTheme: "light",
    primaryColor: readAdminPrimaryColor(),
  });
  const [data, setData] = useState({
    defaultAssembly: "Wm82v4.0",
    maxExportRecords: "10000",
    cacheTtlSeconds: "300",
  });
  const [email, setEmail] = useState({
    smtpHost: "",
    smtpPort: "587",
    fromAddress: "noreply@soymutdb.org",
    enableNotifications: "true",
  });
  const [security, setSecurity] = useState({
    sessionTimeoutMinutes: "60",
    maxLoginAttempts: "5",
    requireTwoFactor: "false",
    passwordMinLength: "8",
  });
  const [filePreview, setFilePreview] = useState({
    enabled: "true",
    max_size_mb: "10",
    enabled_formats: "fasta,vcf,gff3,csv,tsv,png,jpg,svg,txt",
  });
  const [about, setAbout] = useState({
    title_en: "",
    title_zh: "",
    summary_en: "",
    summary_zh: "",
    content_en: "",
    content_zh: "",
  });
  const [home, setHome] = useState({ welcome_en: "", welcome_zh: "" });
  const [footer, setFooter] = useState({
    contact_person: "",
    contact_phone: "",
    contact_email: "",
    copyright: "© {{year}} SoyMutDB. All rights reserved.",
    address: "",
  });
  const [siteContent, setSiteContent] = useState<Record<string, string>>({});

  const contentSchemaQuery = useQuery({
    queryKey: ["admin-settings-schema"],
    queryFn: () => http.get<SettingsSchemaResponse>("/admin/settings/schema"),
    staleTime: 5 * 60_000,
  });
  const contentFields = useMemo<ContentField[]>(() => {
    const fields = contentSchemaQuery.data?.sections?.[contentSection]?.fields;
    if (!fields) return [];
    return Object.entries(fields).map(([key, schema]) => {
      const area = key.split(".")[0];
      const safeArea: ContentArea = CONTENT_AREA_ORDER.includes(area as ContentArea)
        ? (area as ContentArea)
        : "generic";
      return {
        key,
        area: safeArea,
        label: key,
        textarea: key.endsWith(".desc") || key.endsWith(".subtitle") || key.endsWith(".a") || key.endsWith(".q"),
        defaultValue: schema.default == null ? "" : String(schema.default),
        kind: schema.kind,
        allowedValues: schema.allowed_values,
        maxLength: schema.max_length,
      };
    });
  }, [contentSchemaQuery.data, contentSection]);

  const primaryColorPresets = useMemo(
    () => [{
      label: t("admin.settings.colorPresets", { defaultValue: "SoyMutDB palette" }),
      colors: [ANTD_PRIMARY_HEX, "#1677ff", "#722ed1", "#eb2f96", "#d4380d", "#08979c"],
    }],
    [t],
  );

  useEffect(() => {
    http.get("/admin/settings/general").then((res: unknown) => {
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, general: true }));
        return;
      }
      setGeneral({
        siteName: String(res.siteName ?? "SoyMutDB"),
        siteDescription: String(
          res.siteDescription ??
            "Comprehensive multi-species mutant database for functional genomics research (soybean as the first/default species)",
        ),
        defaultLanguage: String(res.defaultLanguage ?? "en"),
        defaultTheme: String(res.defaultTheme ?? "light"),
        primaryColor: (() => {
          const candidate = String(res.primaryColor ?? readAdminPrimaryColor());
          return isValidAdminPrimaryColor(candidate) ? candidate.toLowerCase() : ANTD_PRIMARY_HEX;
        })(),
      });
      const primaryColor = String(res.primaryColor ?? readAdminPrimaryColor());
      if (isValidAdminPrimaryColor(primaryColor)) saveAdminPrimaryColor(primaryColor);
      setSectionLoadError((errors) => ({ ...errors, general: false }));
      setSectionLoaded((loaded) => ({ ...loaded, general: true }));
    }).catch(() => setSectionLoadError((errors) => ({ ...errors, general: true })));
  }, []);

  useEffect(() => {
    http.get("/admin/settings/data").then((res: unknown) => {
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, data: true }));
        return;
      }
      setData({
        defaultAssembly: String(res.defaultAssembly ?? "Wm82v4.0"),
        maxExportRecords: String(res.maxExportRecords ?? "10000"),
        cacheTtlSeconds: String(res.cacheTtlSeconds ?? "300"),
      });
      setSectionLoadError((errors) => ({ ...errors, data: false }));
      setSectionLoaded((loaded) => ({ ...loaded, data: true }));
    }).catch(() => setSectionLoadError((errors) => ({ ...errors, data: true })));
  }, []);

  useEffect(() => {
    http.get("/admin/settings/email").then((res: unknown) => {
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, email: true }));
        return;
      }
      setEmail({
        smtpHost: String(res.smtpHost ?? ""),
        smtpPort: String(res.smtpPort ?? "587"),
        fromAddress: String(res.fromAddress ?? "noreply@soymutdb.org"),
        enableNotifications: String(res.enableNotifications ?? "true"),
      });
      setSectionLoadError((errors) => ({ ...errors, email: false }));
      setSectionLoaded((loaded) => ({ ...loaded, email: true }));
    }).catch(() => setSectionLoadError((errors) => ({ ...errors, email: true })));
  }, []);

  useEffect(() => {
    http.get("/admin/settings/security").then((res: unknown) => {
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, security: true }));
        return;
      }
      setSecurity({
        sessionTimeoutMinutes: String(res.sessionTimeoutMinutes ?? "60"),
        maxLoginAttempts: String(res.maxLoginAttempts ?? "5"),
        requireTwoFactor: String(res.requireTwoFactor ?? "false"),
        passwordMinLength: String(res.passwordMinLength ?? "8"),
      });
      setSectionLoadError((errors) => ({ ...errors, security: false }));
      setSectionLoaded((loaded) => ({ ...loaded, security: true }));
    }).catch(() => setSectionLoadError((errors) => ({ ...errors, security: true })));
  }, []);

  useEffect(() => {
    http.get("/admin/settings/file_preview").then((res: unknown) => {
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, filePreview: true }));
        return;
      }
      setFilePreview({
        enabled: String(res.enabled ?? "true"),
        max_size_mb: String(res.max_size_mb ?? "10"),
        enabled_formats: String(res.enabled_formats ?? "fasta,vcf,gff3,csv,tsv,png,jpg,svg,txt"),
      });
      setSectionLoadError((errors) => ({ ...errors, filePreview: false }));
      setSectionLoaded((loaded) => ({ ...loaded, filePreview: true }));
    }).catch(() => setSectionLoadError((errors) => ({ ...errors, filePreview: true })));
  }, []);

  useEffect(() => {
    let cancelled = false;
    http.get("/admin/settings/" + aboutSection).then((res: unknown) => {
      if (cancelled) return;
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, about: true }));
        return;
      }
      setAbout({
        title_en: String(res.title_en ?? ""),
        title_zh: String(res.title_zh ?? ""),
        summary_en: String(res.summary_en ?? ""),
        summary_zh: String(res.summary_zh ?? ""),
        content_en: String(res.content_en ?? ""),
        content_zh: String(res.content_zh ?? ""),
      });
      setSectionLoadError((errors) => ({ ...errors, about: false }));
      setSectionLoaded((loaded) => ({ ...loaded, about: true }));
    }).catch(() => {
      if (!cancelled) setSectionLoadError((errors) => ({ ...errors, about: true }));
    });
    return () => { cancelled = true; };
  }, [aboutSection]);

  useEffect(() => {
    let cancelled = false;
    http.get("/admin/settings/" + footerSection).then((res: unknown) => {
      if (cancelled) return;
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, footer: true }));
        return;
      }
      setFooter({
        contact_person: String(res.contact_person ?? ""),
        contact_phone: String(res.contact_phone ?? ""),
        contact_email: String(res.contact_email ?? ""),
        copyright: String(res.copyright ?? "© {{year}} SoyMutDB. All rights reserved."),
        address: String(res.address ?? ""),
      });
      setSectionLoadError((errors) => ({ ...errors, footer: false }));
      setSectionLoaded((loaded) => ({ ...loaded, footer: true }));
    }).catch(() => {
      if (!cancelled) setSectionLoadError((errors) => ({ ...errors, footer: true }));
    });
    return () => { cancelled = true; };
  }, [footerSection]);

  useEffect(() => {
    let cancelled = false;
    http.get("/admin/settings/" + homeSection).then((res: unknown) => {
      if (cancelled) return;
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, home: true }));
        return;
      }
      setHome({
        welcome_en: String(res.welcome_en ?? ""),
        welcome_zh: String(res.welcome_zh ?? ""),
      });
      setSectionLoadError((errors) => ({ ...errors, home: false }));
      setSectionLoaded((loaded) => ({ ...loaded, home: true }));
    }).catch(() => {
      if (!cancelled) setSectionLoadError((errors) => ({ ...errors, home: true }));
    });
    return () => { cancelled = true; };
  }, [homeSection]);

  useEffect(() => {
    if (contentSchemaQuery.isError) return;
    const schemaFields = contentSchemaQuery.data?.sections?.[contentSection]?.fields;
    if (!schemaFields) return;
    let cancelled = false;
    http.get("/admin/settings/" + contentSection).then((res: unknown) => {
      if (cancelled) return;
      if (!isConfigurationRecord(res)) {
        setSectionLoadError((errors) => ({ ...errors, content: true }));
        return;
      }
      const merged: Record<string, string> = {};
      for (const [key, schema] of Object.entries(schemaFields)) {
        const value = res[key];
        merged[key] = typeof value === "string" ? value : String(schema.default ?? "");
      }
      setSiteContent(merged);
      setSectionLoadError((errors) => ({ ...errors, content: false }));
      setSectionLoaded((loaded) => ({ ...loaded, content: true }));
    }).catch(() => {
      if (!cancelled) setSectionLoadError((errors) => ({ ...errors, content: true }));
    });
    return () => { cancelled = true; };
  }, [contentSchemaQuery.data, contentSchemaQuery.isError, contentSection]);

  const saveMutation = useMutation({
    mutationFn: async (params: { section: string; values: Record<string, string> }) =>
      http.put(`/admin/settings/${params.section}`, { json: params.values }),
    onSuccess: (_response, params) => {
      queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      setSaveFailure(null);
      setSaveTarget(params.section);
    },
    onError: (error, params) => {
      setSaveTarget(null);
      setSaveFailure({
        section: params.section,
        reason: error instanceof Error ? error.message : String(error),
      });
    },
  });

  const handleSave = (section: string, values: Record<string, string>) => {
    setSaveTarget(null);
    setSaveFailure(null);
    saveMutation.mutate({ section, values });
  };

  return {
    isCardVisible,
    saveTarget,
    setSaveTarget,
    saveFailure,
    sectionLoaded,
    setSectionLoaded,
    sectionLoadError,
    setSectionLoadError,
    siteVariant,
    setSiteVariant,
    aboutSection,
    homeSection,
    footerSection,
    contentSection,
    general,
    setGeneral,
    data,
    setData,
    email,
    setEmail,
    security,
    setSecurity,
    filePreview,
    setFilePreview,
    about,
    setAbout,
    home,
    setHome,
    footer,
    setFooter,
    siteContent,
    setSiteContent,
    contentSchemaQuery,
    contentFields,
    primaryColorPresets,
    saveMutation,
    handleSave,
  };
}

export type SettingsForm = ReturnType<typeof useSettingsForm>;
