import { describe, expect, it } from "vitest";
import { theme } from "./antd";
import {
  BRAND_PRIMARY_HEX,
  BRAND_PRIMARY_HEX_DARK,
  createSoyMutdbTheme,
} from "@soymutdb/ui-react";
import { createAntdTheme } from "./antd-theme";

describe("SoyMutDB Ant Design theme", () => {
  it("uses the accessible brand step for each surface theme", () => {
    expect(createSoyMutdbTheme(false).token?.colorPrimary).toBe(BRAND_PRIMARY_HEX);
    expect(createSoyMutdbTheme(true).token?.colorPrimary).toBe(BRAND_PRIMARY_HEX_DARK);
    expect(createAntdTheme({ dark: true }).token?.colorPrimary).toBe(BRAND_PRIMARY_HEX_DARK);
  });

  it("derives a pale selected-navigation surface instead of solid brand fill", () => {
    for (const dark of [false, true]) {
      const config = createSoyMutdbTheme(dark);
      const menu = config.components?.Menu;
      expect(menu?.itemSelectedBg).toBeTruthy();
      expect(menu?.itemSelectedColor).toBeTruthy();
      expect(menu?.itemSelectedBg).not.toBe(config.token?.colorPrimary);
    }
  });

  it("re-derives selected navigation after an operator changes the primary colour", () => {
    const custom = createAntdTheme({ primaryColor: "#7c3aed" });
    const derived = theme.getDesignToken(custom);
    expect(custom.token?.colorPrimary).toBe("#7c3aed");
    expect(custom.components?.Menu?.itemSelectedBg).toBe(derived.colorPrimaryBg);
    expect(custom.components?.Menu?.itemSelectedColor).toBe(derived.colorPrimaryText);
    expect(custom.components?.Menu?.itemSelectedBg).not.toBe("#7c3aed");
  });

  it("honours the motion-off token", () => {
    expect(createAntdTheme({ motion: "off" }).token?.motion).toBe(false);
    expect(createAntdTheme({ motion: "minimal" }).token?.motionDurationFast).toBe("0.08s");
  });

  it("chooses readable text for light and dark primary fills", () => {
    expect(createAntdTheme({ primaryColor: "#2f6f4f" }).token?.colorTextLightSolid).toBe("#fff");
    expect(createAntdTheme({ primaryColor: "#f4d35e" }).token?.colorTextLightSolid).toBe("#000");
    expect(createAntdTheme({ primaryColor: "not-a-colour" }).token?.colorTextLightSolid).toBe("#fff");
    expect(createAntdTheme({ dark: true }).token?.colorTextLightSolid).toBe("#000");
  });
});
