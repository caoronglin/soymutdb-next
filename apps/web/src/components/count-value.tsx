import { useTranslation } from "react-i18next";

/** Impact colour tokens, shared by every consequence readout on a gene page. */
export function impactColor(tone: "high" | "moderate" | "low"): string {
  return tone === "high"
    ? "var(--impact-high)"
    : tone === "moderate"
      ? "var(--impact-moderate)"
      : "var(--impact-low)";
}

/**
 * A count readout that refuses to invent zero.
 *
 * `value == null` means the API did not report this measurement, which is not
 * the same as measuring zero. Rendering `0` there states a fact the server
 * never asserted (HC-04), so the unknown case renders an em dash with a label
 * assistive technology can read.
 */
export function CountValue({
  value,
  tone,
}: {
  value?: number | null;
  tone?: "high" | "moderate" | "low";
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
      {tone ? (
        <span
          className="size-2 rounded-full"
          style={{ backgroundColor: impactColor(tone) }}
          aria-hidden
        />
      ) : null}
      {value == null ? (
        <span aria-label={t("genes.notMeasured")} title={t("genes.notMeasured")}>
          —
        </span>
      ) : (
        value.toLocaleString()
      )}
    </span>
  );
}
