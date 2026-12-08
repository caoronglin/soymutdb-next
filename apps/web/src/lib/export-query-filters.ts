/**
 * Filter vocabulary of the export query builder.
 *
 * The backend derives its whitelist from the export-filter schema; this file
 * is the display mirror of that same set. It exists so the card can say what
 * it can query without an extra request. `export-query-filters.test.ts` pins
 * it against the generated client contract, so the mirror cannot silently
 * drift back into advertising a filter the API would refuse.
 */

/** Filters the export pipeline applies — one per `VariantExportFilters` field. */
export const SUPPORTED_EXPORT_QUERY_FILTERS = [
  "assembly", "chromosome", "start", "end", "ref", "alt", "gene_id",
  "variant_type", "consequence", "impact", "min_af", "max_af",
  "mutant_line_public_id", "gene_list", "species", "biotype",
  "go_term", "kegg_term", "expression_threshold", "homolog_species",
] as const;

/** Previously deferred filters — now backed across API schema and worker SQL. */
export const EXPORT_QUERY_UNSUPPORTED_LABELS = [] as const;
