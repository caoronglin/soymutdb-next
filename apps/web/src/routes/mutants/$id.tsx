import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Alert, Descriptions, Empty, Skeleton, Table, type TableColumnsType } from "@/lib/antd";
import { getMutantLine, getMutantLinePhenotypes, isMutantLineId, type PhenotypeResponse } from "@soymutdb/api-client";
import { isMutantLineDetailRecord } from "../../lib/api-contract-guards";
import { FadeUp } from "../../components/route-motion";
import { queryKeys } from "../../lib/query-keys";
import { useReleaseId } from "../../lib/release-scope";
import { SITE_VARIANT } from "../../lib/site-variant";
import { phenotypeRowKey } from "../phenotypes/$lineId";

// Keep URL validation aligned with the public API contract. The server remains
// authoritative for normalization and existence; this gate only rejects blank,
// oversized, or unsafe path values before they reach the public endpoint.

export const Route = createFileRoute("/mutants/$id")({ component: MutantDetail });

function displayValue(value: string | null | undefined) {
  return value || "—";
}

function MutantDetail() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  // A release switch must invalidate this page's cached detail and phenotypes,
  // so the release is read as reactive state, not a render-time snapshot.
  const releaseId = useReleaseId();
  const mutantLineId = isMutantLineId(id) ? id : null;
  const lineQuery = useQuery({
    queryKey: mutantLineId ? queryKeys.mutants.detail(mutantLineId, releaseId, SITE_VARIANT) : ["mutant-line", null],
    queryFn: () => {
      if (!mutantLineId) throw new Error("Invalid mutant line ID");
      return getMutantLine(mutantLineId);
    },
    enabled: mutantLineId !== null,
  });
  const phenotypeQuery = useQuery({
    queryKey: mutantLineId
      ? queryKeys.mutants.phenotypes(mutantLineId, releaseId, SITE_VARIANT)
      : ["mutant-line-phenotypes", null],
    queryFn: () => {
      if (!mutantLineId) throw new Error("Invalid mutant line ID");
      return getMutantLinePhenotypes(mutantLineId);
    },
    enabled: mutantLineId !== null && lineQuery.isSuccess,
  });
  const phenotypeColumns: TableColumnsType<PhenotypeResponse> = [
    { title: t("mutants.phenotypes.category"), dataIndex: "trait_category", key: "trait_category" },
    { title: t("mutants.phenotypes.name"), dataIndex: "trait_name", key: "trait_name" },
    { title: t("mutants.phenotypes.value"), key: "value", render: (_, phenotype) => displayValue(phenotype.trait_value) },
    { title: t("mutants.phenotypes.unit"), dataIndex: "unit", key: "unit", render: displayValue },
    { title: t("mutants.phenotypes.description"), dataIndex: "description", key: "description", render: displayValue },
  ];

  // The generated type is a build-time contract only: a list/page envelope or a
  // proxy error body can arrive as a 200. Render the not-found state instead of
  // dereferencing a malformed record.
  const line = isMutantLineDetailRecord(lineQuery.data) ? lineQuery.data : undefined;

  if (mutantLineId && lineQuery.isLoading) {
    return (
      <div className="container-prose py-10 md:py-14" aria-busy="true">
        <h1 className="sr-only">{t("mutants.detail.loading")}</h1>
        <Skeleton active paragraph={{ rows: 7 }} aria-label={t("mutants.detail.loading")} />
      </div>
    );
  }

  if (!mutantLineId || lineQuery.isError || !line) {
    return (
      <div className="container-prose py-10 md:py-14">
        <h1 className="font-display text-3xl font-semibold tracking-tight">
          {t("mutants.detail.notFound")}
        </h1>
        <Empty className="mt-6" description={t("mutants.detail.notFound")} />
      </div>
    );
  }
  return (
    <FadeUp>
      <div className="container-prose py-10 md:py-14" data-testid="mutant-detail">
        <Link to="/mutants" search={{ mutagen: "" }} className="text-sm font-medium text-primary hover:underline">{t("mutants.detail.back")}</Link>
        <div className="mt-5">
          <p className="eyebrow">{t("mutants.eyebrow")}</p>
          <h1 data-testid="mutant-name" className="mt-2 font-display text-4xl font-semibold tracking-tight">{line.name}</h1>
          <p
            className="mt-2 font-mono text-sm text-muted-foreground"
            data-public-id={line.public_id}
            data-testid="mutant-public-id"
          >
            {t("mutantLines.lineId")}: {line.public_id}
          </p>
        </div>
        <section className="mt-8" aria-labelledby="mutant-line-details">
          <h2 id="mutant-line-details" className="font-display text-2xl font-semibold">{t("mutants.detail.details")}</h2>
          <Descriptions className="mt-4" bordered column={{ xs: 1, sm: 2 }} items={[
            { key: "species", label: t("mutants.fields.species"), children: line.species },
            { key: "cultivar", label: t("mutants.fields.cultivar"), children: displayValue(line.cultivar) },
            { key: "mutagen", label: t("mutants.fields.mutagen"), children: displayValue(line.mutagen) },
            { key: "generation", label: t("mutants.fields.generation"), children: displayValue(line.generation) },
            { key: "description", label: t("mutants.fields.description"), children: displayValue(line.description), span: 2 },
            { key: "phenotype-summary", label: t("mutants.fields.phenotypeSummary"), children: displayValue(line.phenotype_summary), span: 2 },
          ]} />
        </section>
        <section className="mt-10" aria-labelledby="mutant-phenotypes">
          <h2 id="mutant-phenotypes" className="font-display text-2xl font-semibold">{t("mutants.phenotypes.title")}</h2>
          <Alert className="mt-4" type="info" showIcon title={t("mutants.phenotypes.boundary")} />
          <div className="mt-5">
            {phenotypeQuery.isLoading ? <Skeleton active paragraph={{ rows: 4 }} aria-label={t("mutants.phenotypes.loading")} /> : phenotypeQuery.isError ? <Empty description={t("mutants.phenotypes.error")} /> : <Table<PhenotypeResponse> rowKey={(row) => phenotypeRowKey(row, line.public_id)} columns={phenotypeColumns} dataSource={phenotypeQuery.data ?? []} pagination={false} scroll={{ x: true }} locale={{ emptyText: <Empty description={t("mutants.phenotypes.empty")} /> }} />}
          </div>
        </section>
      </div>
    </FadeUp>
  );
}
