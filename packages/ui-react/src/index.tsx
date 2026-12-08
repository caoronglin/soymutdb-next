import { ConfigProvider, theme as antdTheme, type ThemeConfig } from "antd";
import type { PropsWithChildren } from "react";

import { brandTokens, readableTextOnPrimary } from "./design-tokens";
import type { EffectiveMotionMode } from "./motion-policy";

export {
  Affix,
  Alert,
  App,
  App as AntdApp,
  AutoComplete,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Carousel,
  Checkbox,
  ColorPicker,
  Collapse,
  Col,
  ConfigProvider,
  DatePicker,
  Descriptions,
  Divider,
  Drawer,
  Dropdown,
  Empty,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Layout,
  List,
  Menu,
  message,
  Modal,
  Pagination,
  Popconfirm,
  Popover,
  Progress,
  Radio,
  Result,
  Row,
  Select,
  Skeleton,
  Segmented,
  Space,
  Spin,
  Statistic,
  Steps,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  Upload,
  Watermark,
  theme,
} from "antd";
export {
  DrawerForm,
  ModalForm,
  PageContainer,
  ProCard,
  ProDescriptions,
  ProForm,
  ProFormSelect,
  ProFormText,
  ProLayout,
  ProTable,
  StatisticCard,
} from "@ant-design/pro-components";

export const BRAND_PRIMARY_HEX = "#2f6f4f";
/**
 * Dark-theme brand step.
 *
 * `BRAND_PRIMARY_HEX` cannot serve both themes: on the dark surface
 * (#080e09 body / #0f1711 card) the light-theme brand green measured
 * 2.69:1, and the brand wordmark -- an anchor, so it inherits antd's
 * `colorLink` -- was flagged as a serious contrast violation in dark
 * mode. #61b377 measures 8.5:1 on the dark body and 7.9:1 on the dark
 * card, and it is the same hue as the light step.
 */
export const BRAND_PRIMARY_HEX_DARK = "#61b377";
export const BRAND_PRIMARY_OKLCH = brandTokens.primary;
export const BRAND_PRIMARY_OKLCH_DARK = brandTokens.primaryDark;

export type { ThemeConfig };
export type { ProColumns } from "@ant-design/pro-components";
export type { FormProps } from "antd/es/form";
export type { InputRef } from "antd/es/input";
export type { MenuProps } from "antd/es/menu";
export type { ColumnsType as TableColumnsType, TableProps } from "antd/es/table";
export type { UploadFile, UploadProps } from "antd/es/upload";
export * from "./design-tokens";

export function createSoyMutdbTheme(dark = false): ThemeConfig {
  // The brand step is theme-dependent: the light hex is unreadable on the
  // dark surface, and the dark hex is too pale for the light surface.
  const brandHex = dark ? BRAND_PRIMARY_HEX_DARK : BRAND_PRIMARY_HEX;
  const seedTheme: ThemeConfig = {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: brandHex,
      colorInfo: brandHex,
      colorLink: brandHex,
      colorTextLightSolid: readableTextOnPrimary(brandHex),
      // Description greys must pass 4.5:1 in BOTH themes. Light: antd's
      // default rgba(0,0,0,0.45) (#8c8c8c) measured 3.36:1 and axe flagged
      // every AntD-internal description/placeholder text across the
      // portal; #6b6b6b measures 5.33:1. Dark: antd's own scale
      // (rgba(255,255,255,0.45) -> #777a78) measured 4.49:1 on the dark
      // body -- a rounding-error miss that is still a miss; #9ba3a0
      // measures 7.56:1 on the body and 7.07:1 on the dark card.
      ...(dark
        ? {
            colorTextTertiary: "#9ba3a0",
            colorTextDescription: "#9ba3a0",
            colorTextPlaceholder: "#9ba3a0",
            colorTextDisabled: "#9ba3a0",
          }
        : {
            colorTextTertiary: "#6b6b6b",
            colorTextDescription: "#6b6b6b",
            colorTextPlaceholder: "#6b6b6b",
            // antd's disabled grey (#bfbfbf on #f5f5f5) measures 1.69:1;
            // disabled controls are WCAG-exempt but axe still measures
            // them, and legible disabled state is strictly better.
            colorTextDisabled: "#6b6b6b",
          }),
      fontFamily: brandTokens.fontFamily,
      borderRadius: brandTokens.radius,
      fontSizeHeading1: 40,
      fontSizeHeading2: 30,
      fontSizeHeading3: 24,
      fontSizeHeading4: 20,
      fontSizeHeading5: 16,
    },
  };
  const derived = antdTheme.getDesignToken(seedTheme);
  return {
    ...seedTheme,
    components: {
      // Ant Design's selected-navigation pattern is a pale primary surface
      // with primary text, not a solid brand fill. Deriving both values from
      // the active algorithm keeps light, dark and operator-selected colours
      // readable without a one-off white-on-green override.
      Menu: {
        itemSelectedBg: derived.colorPrimaryBg,
        itemSelectedColor: derived.colorPrimaryText,
      },
    },
  };
}

export interface SoyMutdbProviderProps extends PropsWithChildren {
  dark?: boolean;
  theme?: ThemeConfig;
}

export function SoyMutdbProvider({
  children,
  dark = false,
  theme,
}: SoyMutdbProviderProps) {
  const base = createSoyMutdbTheme(dark);
  const resolvedTheme: ThemeConfig = {
    ...base,
    ...theme,
    token: { ...base.token, ...theme?.token },
    components: { ...base.components, ...theme?.components },
  };

  return <ConfigProvider theme={resolvedTheme}>{children}</ConfigProvider>;
}

export {
  parseMotionPreference,
  resolveMotionDecision,
  type EffectiveMotionMode,
  type MotionDecision,
  type MotionPreference,
  type MotionSessionCeiling,
  type MotionSignals,
} from "./motion-policy";

/** Ant Design motion durations derived from the resolved mode. */
export interface MotionDurations {
  base: number;
  fast: number;
  mid: number;
  slow: number;
}

/**
 * Map an effective motion mode onto Ant Design's duration tokens.
 *
 * Ant Design derives every component transition from these four tokens, so
 * setting them once moves the whole console instead of hand-animating each
 * component. `off` zeroes them rather than removing the token, because
 * components still read `motionDurationBase` when computing their own.
 */
export function motionTokens(effective: EffectiveMotionMode): MotionDurations {
  switch (effective) {
    case "off":
      return { base: 0, fast: 0, mid: 0, slow: 0 };
    case "minimal":
      return { base: 0.06, fast: 0.1, mid: 0.12, slow: 0.16 };
    default:
      return { base: 0.2, fast: 0.16, mid: 0.24, slow: 0.3 };
  }
}

export { useMvu, type UseMvuResult } from "./mvu/use-mvu";
