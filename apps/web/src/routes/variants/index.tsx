/**
 * Variants index route — advanced filter + cursor-based pagination.
 */
import { createFileRoute } from "@tanstack/react-router";
import type { VariantSummary } from "@soymutdb/api-client";
import {
  IMPACTS,
  VARIANT_TYPES,
  VariantsPageFeature,
  type VariantImpactValue,
  type VariantTypeValue,
  type VariantsSearchParams,
} from "../../features/variants";

export const Route = createFileRoute("/variants/")({
  component: VariantsComponent,
  validateSearch: (search: Record<string, unknown>): VariantsSearchParams => ({
    assembly: String(search.assembly ?? ""),
    chromosome: String(search.chromosome ?? ""),
    variant_type: VARIANT_TYPES.includes(search.variant_type as VariantTypeValue)
      ? (search.variant_type as VariantTypeValue)
      : ("" as const),
    impact: IMPACTS.includes(search.impact as VariantImpactValue)
      ? (search.impact as VariantImpactValue)
      : ("" as const),
    mutant_line_public_id:
      typeof search.mutant_line_public_id === "string"
        ? search.mutant_line_public_id
        : "",
    cursor: search.cursor ? String(search.cursor) : undefined,
  }),
});

/**
 * Row identity for this table only: the variant id paired with the assembly the
 * row was read from. The id is release-scoped, not canonical, and the assembly
 * is nullable, so the pair is serialized rather than joined by a separator —
 * a `""` fallback or a ":" join could fold two different rows onto one key.
 */
const rowKey = (row: VariantSummary) =>
  JSON.stringify([row.variant_id, row.assembly ?? null]);

function VariantsComponent() {
  return (
    <VariantsPageFeature useSearchParams={Route.useSearch} rowKey={rowKey} />
  );
}
