import { assemblyOptionLabel, resolveAssemblyParam } from "../../lib/assembly-selection";

export const VARIANT_TYPES = ["SNP", "INS", "DEL", "MNV", "SV"] as const;
export type VariantTypeValue = (typeof VARIANT_TYPES)[number];

export const IMPACTS = ["HIGH", "MODERATE", "LOW", "MODIFIER"] as const;
export type VariantImpactValue = (typeof IMPACTS)[number];

export const VARIANTS_PAGE_SIZE = 25;

export interface VariantsSearchParams {
  assembly: string;
  chromosome: string;
  variant_type: VariantTypeValue | "";
  impact: VariantImpactValue | "";
  mutant_line_public_id: string;
  cursor?: string;
}

export interface VariantAssemblyEntry {
  id: string | number;
  name: string;
  species?: string | null;
  version?: string | null;
  is_default?: boolean;
}

export interface VariantRowItem {
  variant_id: string;
  chromosome: string;
  position: number;
  ref_allele: string;
  alt_allele: string;
  variant_type: string;
  impact?: string | null;
  gene_symbol?: string | null;
  assembly?: string | null;
}

export interface VariantsModel {
  cursorStack: Array<string | undefined>;
  filterSignature: string;
}

export interface VariantsFlags {
  initialFilterSignature: string;
}

export type VariantsMsg =
  | { type: "SetAssembly"; value?: string; current: VariantsSearchParams }
  | { type: "SetChromosome"; value: string; current: VariantsSearchParams }
  | {
      type: "SetVariantType";
      value: VariantTypeValue | "";
      current: VariantsSearchParams;
    }
  | {
      type: "SetImpact";
      value: VariantImpactValue | "";
      current: VariantsSearchParams;
    }
  | { type: "ClearMutantFilter"; current: VariantsSearchParams }
  | { type: "ResetFilters"; assembly: string }
  | { type: "NextPage"; nextCursor: string; current: VariantsSearchParams }
  | {
      type: "PreviousPage";
      prevCursor: string | undefined;
      current: VariantsSearchParams;
    }
  | { type: "SyncFilterSignature"; filterSignature: string }
  | { type: "RetryVariants" };

export type VariantsEffect =
  | { type: "NavigateVariants"; search: VariantsSearchParams }
  | { type: "RefetchVariants" };

export interface VariantsViewState<TRow extends VariantRowItem = VariantRowItem> {
  search: VariantsSearchParams;
  releaseId: string | null;
  assemblyName: string;
  selectedAssemblyId?: string;
  assembliesLoading: boolean;
  assembliesIsError: boolean;
  assemblyOptions: Array<{ value: string; label: string }>;
  assemblyStatus: "absent" | "resolved" | "unknown" | "ambiguous";
  ambiguousMatchesText: string;
  activeFilters: number;
  rows: TRow[];
  totalCount: number | null;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  atFirstPage: boolean;
  prevCursor: string | undefined;
  hasMore: boolean;
  nextCursor?: string;
  rowKey: (row: TRow) => string;
  getContent: (key: string, fallback: string) => string;
}

export function computeVariantsFilterSignature(params: {
  search: VariantsSearchParams;
  releaseId: string | null;
  siteVariant: string;
}): string {
  const { search, releaseId, siteVariant } = params;
  return [
    search.assembly,
    search.chromosome,
    search.variant_type,
    search.impact,
    search.mutant_line_public_id,
    releaseId,
    siteVariant,
  ].join("|");
}

export function countActiveVariantFilters(
  search: VariantsSearchParams,
): number {
  return [
    search.assembly,
    search.chromosome,
    search.variant_type,
    search.impact,
    search.mutant_line_public_id,
  ].filter(Boolean).length;
}

export function resolveVariantsAssemblyState(params: {
  assemblies: readonly VariantAssemblyEntry[];
  assemblyParam: string;
}): {
  assemblyStatus: "absent" | "resolved" | "unknown" | "ambiguous";
  selectedAssembly?: VariantAssemblyEntry;
  ambiguousMatchesText: string;
  assemblyOptions: Array<{ value: string; label: string }>;
} {
  const { assemblies, assemblyParam } = params;
  const defaultAssembly = assemblies.find((assembly) => assembly.is_default);
  const resolution = assemblyParam
    ? resolveAssemblyParam(assemblies, assemblyParam)
    : defaultAssembly
      ? {
          status: "resolved" as const,
          assembly: defaultAssembly,
          via: "id" as const,
        }
      : { status: "absent" as const };

  const formatLabel = (candidate: VariantAssemblyEntry) =>
    assemblyOptionLabel({
      id: candidate.id,
      name: candidate.name,
      species: candidate.species ?? "",
      version: candidate.version ?? "",
      is_default: Boolean(candidate.is_default),
    });

  return {
    assemblyStatus: resolution.status,
    selectedAssembly:
      resolution.status === "resolved" ? resolution.assembly : undefined,
    ambiguousMatchesText:
      resolution.status === "ambiguous"
        ? resolution.matches.map(formatLabel).join(", ")
        : "",
    assemblyOptions: assemblies.map((assembly) => ({
      value: String(assembly.id),
      label: formatLabel(assembly),
    })),
  };
}
