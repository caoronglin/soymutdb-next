/** Framework-neutral SoyMutDB brand tokens used by the React design-system facade. */
export const brandTokens = {
  primary: "oklch(0.46 0.13 152)",
  primaryDark: "oklch(0.70 0.12 151)",
  radius: 10,
  fontFamily: '"HarmonyOS Sans SC", ui-sans-serif, system-ui, sans-serif',
} as const;

export type BrandTokens = typeof brandTokens;

/** Pick black or white text with the stronger WCAG contrast on a hex fill. */
export function readableTextOnPrimary(hex: string): string {
  const normalized = hex.startsWith("#") ? hex.slice(1) : hex;
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return "#fff";
  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);
  if ([red, green, blue].some((channel) => !Number.isFinite(channel))) return "#fff";
  const channels = [red / 255, green / 255, blue / 255];
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  const contrastWithWhite = 1.05 / (luminance + 0.05);
  const contrastWithBlack = (luminance + 0.05) / 0.05;
  return contrastWithBlack > contrastWithWhite ? "#000" : "#fff";
}

export function brandCssVariables(prefix = "smdb"): Record<string, string> {
  return {
    [`--${prefix}-primary`]: brandTokens.primary,
    [`--${prefix}-primary-dark`]: brandTokens.primaryDark,
    [`--${prefix}-radius`]: `${brandTokens.radius / 16}rem`,
    [`--${prefix}-font`]: brandTokens.fontFamily,
  };
}
