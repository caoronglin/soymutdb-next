/**
 * No-SQL query builder for the unified download centre.
 *
 * It does not invent a second retrieval engine: the filter set is submitted
 * to the existing ``POST /exports/query`` pipeline, which refuses any filter
 * with no backing query capability. The card surfaces that boundary honestly
 * and shows an explicit empty state when the release has no assemblies — a
 * form that can never produce an artifact is worse than no form.
 */

import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, Select, Typography } from "@/lib/antd";
import { submitExportQuery, type ExportQueryFilters } from "@soymutdb/api-client";
import { useIsResearcher } from "../lib/use-current-user";
import {
  EXPORT_QUERY_UNSUPPORTED_LABELS,
  SUPPORTED_EXPORT_QUERY_FILTERS,
} from "../lib/export-query-filters";

export interface ExportQueryCardProps {
  assemblies: { id: number | string; name: string; is_default?: boolean }[];
  defaultAssemblyId?: string;
}

const FORMATS = ["vcf", "tsv", "csv", "json", "bed"] as const;

export function ExportQueryCard({ assemblies, defaultAssemblyId }: ExportQueryCardProps) {
  const { t } = useTranslation();
  const { isResearcher, isLoading } = useIsResearcher();
  const [assemblyId, setAssemblyId] = React.useState<string | undefined>(defaultAssemblyId);
  const [format, setFormat] = React.useState<string>("tsv");
  const [chromosome, setChromosome] = React.useState("");
  const [impact, setImpact] = React.useState("");
  const [variantType, setVariantType] = React.useState("");
  const [geneList, setGeneList] = React.useState("");
  const [species, setSpecies] = React.useState("");
  const [biotype, setBiotype] = React.useState("");
  const [goTerm, setGoTerm] = React.useState("");
  const [keggTerm, setKeggTerm] = React.useState("");
  const [expressionThreshold, setExpressionThreshold] = React.useState("");
  const [homologSpecies, setHomologSpecies] = React.useState("");
  const [state, setState] = React.useState<
    { status: "idle" } | { status: "loading" } | { status: "success"; id: string } | { status: "error"; message: string }
  >({ status: "idle" });

  const selected = assemblies.find((a) => String(a.id) === assemblyId)
    ?? assemblies.find((a) => a.is_default);
  const empty = assemblies.length === 0;

  const submit = async () => {
    if (!selected || !isResearcher) return;
    const filters: ExportQueryFilters = { assembly: selected.name };
    if (chromosome.trim()) filters.chromosome = chromosome.trim();
    if (variantType) filters.variant_type = variantType;
    if (impact) filters.impact = impact;

    const parsedGenes = geneList
      .split(/[\s,]+/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (parsedGenes.length > 0) filters.gene_list = parsedGenes;

    if (species.trim()) filters.species = species.trim();
    if (biotype.trim()) filters.biotype = biotype.trim();
    if (goTerm.trim()) filters.go_term = goTerm.trim();
    if (keggTerm.trim()) filters.kegg_term = keggTerm.trim();

    const trimmedThreshold = expressionThreshold.trim();
    if (trimmedThreshold) {
      const numericThreshold = Number(trimmedThreshold);
      if (Number.isFinite(numericThreshold) && numericThreshold >= 0) {
        filters.expression_threshold = numericThreshold;
      }
    }

    if (homologSpecies.trim()) filters.homolog_species = homologSpecies.trim();

    setState({ status: "loading" });
    try {
      const result = await submitExportQuery({ format, filters });
      setState({ status: "success", id: result.export_id });
    } catch (error) {
      setState({
        status: "error",
        message: error instanceof Error ? error.message : t("downloads.queryBuilderFailed"),
      });
    }
  };

  return (
    <Card className="mt-6 border-dashed" data-testid="export-query-card">
      <div className="p-6">
        <p className="font-medium">{t("downloads.queryBuilderTitle")}</p>
        <p className="text-sm text-muted-foreground">
          {t("downloads.queryBuilderDescription")}
        </p>

        {empty ? (
          <Typography.Text type="secondary" data-testid="export-query-empty">
            {t("downloads.queryBuilderEmpty")}
          </Typography.Text>
        ) : (
          <div className="mt-4 flex flex-wrap items-end gap-3" data-testid="export-query-form">
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderAssembly")}
              <Select
                data-testid="export-query-assembly"
                value={selected ? String(selected.id) : undefined}
                onChange={(value) => setAssemblyId(String(value))}
                options={assemblies.map((a) => ({ value: String(a.id), label: a.name }))}
                style={{ minWidth: 180 }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderFormat")}
              <Select
                data-testid="export-query-format"
                value={format}
                onChange={(value) => setFormat(String(value))}
                options={FORMATS.map((f) => ({ value: f, label: f.toUpperCase() }))}
                style={{ minWidth: 100 }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderChromosome")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-chromosome"
                value={chromosome}
                onChange={(event) => setChromosome(event.target.value)}
                placeholder="chr01"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderVariantType")}
              <Select
                data-testid="export-query-variant-type"
                value={variantType || undefined}
                onChange={(value) => setVariantType(value ? String(value) : "")}
                allowClear
                options={["SNP", "INS", "DEL", "MNV", "SV"].map((v) => ({ value: v, label: v }))}
                style={{ minWidth: 110 }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderImpact")}
              <Select
                data-testid="export-query-impact"
                value={impact || undefined}
                onChange={(value) => setImpact(value ? String(value) : "")}
                allowClear
                options={["HIGH", "MODERATE", "LOW", "MODIFIER"].map((v) => ({ value: v, label: v }))}
                style={{ minWidth: 130 }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderGeneList")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-gene-list"
                value={geneList}
                onChange={(event) => setGeneList(event.target.value)}
                placeholder="Glyma.01G000100, Glyma.01G000200"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderSpecies")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-species"
                value={species}
                onChange={(event) => setSpecies(event.target.value)}
                placeholder={t("downloads.queryBuilderSpeciesPlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderBiotype")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-biotype"
                value={biotype}
                onChange={(event) => setBiotype(event.target.value)}
                placeholder={t("downloads.queryBuilderBiotypePlaceholder")}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderGoTerm")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-go-term"
                value={goTerm}
                onChange={(event) => setGoTerm(event.target.value)}
                placeholder="GO:0005634"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderKeggTerm")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-kegg-term"
                value={keggTerm}
                onChange={(event) => setKeggTerm(event.target.value)}
                placeholder="K00001"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderExpressionThreshold")}
              <input
                type="number"
                min={0}
                step="any"
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-expression-threshold"
                value={expressionThreshold}
                onChange={(event) => setExpressionThreshold(event.target.value)}
                placeholder="1.5"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {t("downloads.queryBuilderHomologSpecies")}
              <input
                className="rounded border px-2 py-1 text-sm"
                data-testid="export-query-homolog-species"
                value={homologSpecies}
                onChange={(event) => setHomologSpecies(event.target.value)}
                placeholder={t("downloads.queryBuilderHomologSpeciesPlaceholder")}
              />
            </label>
            <Button
              type="primary"
              data-testid="export-query-submit"
              loading={state.status === "loading"}
              disabled={!isResearcher || isLoading || !selected}
              onClick={() => void submit()}
            >
              {t("downloads.queryBuilderSubmit")}
            </Button>
          </div>
        )}

        {state.status === "success" ? (
          <Typography.Text data-testid="export-query-success">
            {t("downloads.queryBuilderSubmitted")}: {state.id}
          </Typography.Text>
        ) : null}
        {state.status === "error" ? (
          <Typography.Text type="danger" data-testid="export-query-error">
            {state.message}
          </Typography.Text>
        ) : null}

        <Typography.Text type="secondary" className="mt-3 block text-xs" data-testid="export-query-summary">
          {EXPORT_QUERY_UNSUPPORTED_LABELS.length > 0 ? (
            <>
              {t("downloads.queryBuilderUnsupported")}{" "}
              {EXPORT_QUERY_UNSUPPORTED_LABELS.join(", ")}.{" "}
            </>
          ) : null}
          {SUPPORTED_EXPORT_QUERY_FILTERS.length} {t("downloads.queryBuilderFiltersCount")}
        </Typography.Text>
      </div>
    </Card>
  );
}
