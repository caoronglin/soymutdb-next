import { Link, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowRightOutlined as ArrowRight,
  DeploymentUnitOutlined as Dna,
  ExperimentOutlined as Beaker,
  FileTextOutlined as FileText,
  SearchOutlined as SearchIcon,
} from "@ant-design/icons";
import type { Dispatch } from "@soymutdb/shared/mvu";
import { Button, Card, Checkbox, Empty, Input, Select, Skeleton, Tag } from "@/lib/antd";
import { HighlightText } from "../../components/highlight-text";
import { CopyValue } from "../../components/copy-value";
import { FadeUp } from "../../components/route-motion";
import {
  SEARCH_RESULT_TYPES,
  type SearchMsg,
  type SearchResultItem,
  type SearchResultTypeValue,
  type SearchViewState,
} from "./model";

const RESULT_ICONS: Record<string, typeof Dna> = {
  gene: Dna,
  variant: Dna,
  mutant_line: Beaker,
};

export function SearchView({
  state,
  dispatch,
}: {
  state: SearchViewState;
  dispatch: Dispatch<SearchMsg>;
}) {
  const { t } = useTranslation();

  if (!state.isPortalSearchPage) {
    return (
      <div className="container-prose section-rhythm">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="container-prose section-rhythm">
      <FadeUp>
        <p className="eyebrow">{t("nav.search")}</p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
          {t("search.heroTitle")}
        </h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          {t("search.portalDescription")}
        </p>
      </FadeUp>

      <div className="mt-10" role="search">
        <Input.Search
          size="large"
          allowClear
          enterButton
          value={state.input}
          onChange={(event) =>
            dispatch({ type: "InputChanged", value: event.target.value })
          }
          onSearch={(raw) =>
            dispatch({
              type: "SubmitSearch",
              raw,
              selectedTypes: state.selectedTypes,
              assembly: state.assembly,
              limit: state.limit,
            })
          }
          placeholder={t("search.portalPlaceholder")}
          aria-label={t("common.search")}
          data-testid="search-portal-input"
        />
      </div>

      {!state.internalSite ? (
        <fieldset className="mt-4 flex flex-wrap items-center gap-3">
          <legend className="mb-2 text-sm font-medium">
            {t("search.typeFilter.label")}
          </legend>
          <Button
            size="small"
            onClick={() =>
              dispatch({
                type: "UpdateTypes",
                values: [],
                q: state.queryText,
                assembly: state.assembly,
                limit: state.limit,
              })
            }
            aria-pressed={!state.selectedTypes?.length}
          >
            {t("search.typeFilter.all")}
          </Button>
          <Checkbox.Group
            value={state.selectedTypes ?? []}
            options={SEARCH_RESULT_TYPES.map((value) => ({
              value,
              label: t(
                `search.typeFilter.${value === "mutant_line" ? "mutantLine" : value}`,
              ),
            }))}
            onChange={(values) =>
              dispatch({
                type: "UpdateTypes",
                values: values as SearchResultTypeValue[],
                q: state.queryText,
                assembly: state.assembly,
                limit: state.limit,
              })
            }
          />
        </fieldset>
      ) : null}

      {!state.internalSite ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-3"
          data-testid="search-assembly-scope"
        >
          <label htmlFor="search-assembly" className="text-sm font-medium">
            {t("search.assemblyLabel")}
          </label>
          <Select
            id="search-assembly"
            className="min-w-[240px]"
            allowClear
            value={
              state.assemblyGate.kind === "scoped"
                ? String(state.assemblyGate.assembly.id)
                : undefined
            }
            placeholder={t("search.assemblyPlaceholder")}
            loading={state.assembliesLoading}
            options={state.assemblyOptions}
            onChange={(value) =>
              dispatch({
                type: "SelectAssembly",
                value: typeof value === "string" ? value : undefined,
                q: state.queryText,
                selectedTypes: state.selectedTypes,
                limit: state.limit,
              })
            }
            data-testid="search-assembly-select"
          />
        </div>
      ) : null}

      {state.assemblyGate.kind === "blocked" ? (
        <Card
          className="mt-6 border-destructive/40"
          data-testid="search-assembly-blocked"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <p className="font-medium">
                {state.assemblyGate.reason === "ambiguous"
                  ? t("search.ambiguousAssembly", {
                      matches: state.ambiguousMatches.join(", "),
                    })
                  : state.assemblyGate.reason === "unavailable"
                    ? t("home.assembliesUnavailable")
                    : t("search.assemblyUnavailable")}
              </p>
              {state.assemblyGate.reason === "unavailable" ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("search.assemblyUnavailable")}
                </p>
              ) : null}
            </div>
            {state.assemblyGate.reason === "unavailable" ? (
              <Button onClick={() => dispatch({ type: "RetryAssemblies" })}>
                {t("common.retry")}
              </Button>
            ) : (
              <Button
                onClick={() =>
                  dispatch({
                    type: "SelectAssembly",
                    value: undefined,
                    q: state.queryText,
                    selectedTypes: state.selectedTypes,
                    limit: state.limit,
                  })
                }
              >
                {t("common.reset")}
              </Button>
            )}
          </div>
        </Card>
      ) : null}

      {!state.queryText ? (
        <div className="mt-12">
          <Empty
            image={
              <SearchIcon
                style={{ fontSize: 40, color: "var(--muted-foreground)" }}
              />
            }
            description={
              <>
                <p className="font-medium">{t("search.emptyPromptTitle")}</p>
                <p className="text-sm text-muted-foreground">
                  {t("search.emptyPromptDescription")}
                </p>
              </>
            }
          />
        </div>
      ) : null}

      {state.queryText && state.isError ? (
        <Card className="mt-10 border-destructive/40">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <p className="font-medium">{t("search.errorTitle")}</p>
              <p className="text-sm text-muted-foreground">
                {t("common.requestId")}:{" "}
                {state.requestId ?? t("common.notAvailable")}
              </p>
            </div>
            <Button onClick={() => dispatch({ type: "RetrySearch" })}>
              {t("common.retry")}
            </Button>
          </div>
        </Card>
      ) : null}

      {state.queryText &&
      (state.isLoading || state.assemblyGate.kind === "pending") &&
      !state.hasData ? (
        <div data-testid="search-results" className="mt-10 grid gap-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      ) : null}

      {state.crossAssembly && !state.assemblyContextMissing ? (
        <div
          className="mt-6 rounded-xl border border-border/70 bg-card p-4"
          data-testid="search-ambiguous-notice"
        >
          <p className="font-medium">{t("search.ambiguousNotice")}</p>
          {state.assemblyBreakdown.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {state.assemblyBreakdown.map((entry) => (
                <li key={entry.id}>
                  <Button
                    size="small"
                    data-testid={`search-assembly-option-${entry.id}`}
                    onClick={() =>
                      dispatch({
                        type: "SelectAssembly",
                        value: entry.id,
                        q: state.queryText,
                        selectedTypes: state.selectedTypes,
                        limit: state.limit,
                      })
                    }
                  >
                    <span className="font-mono">{entry.label}</span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {(state.hasCatalog || state.hasDirectory) &&
      !state.assemblyContextMissing ? (
        <section
          data-testid="search-results"
          className="mt-10"
          aria-label={t("search.resultsAria")}
        >
          <div className="mb-4 flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {t("search.resultsFor")}{" "}
              <span className="font-mono text-foreground">
                “{state.queryText}”
              </span>
              {state.isRefreshing ? (
                <span> · {t("search.refreshing")}</span>
              ) : null}
            </span>
            {state.totalCount !== null ? (
              <span>
                {t("search.resultCount", { count: state.totalCount })}
              </span>
            ) : null}
          </div>
          {state.results.length === 0 ? (
            <Empty
              image={
                <SearchIcon
                  style={{ fontSize: 40, color: "var(--muted-foreground)" }}
                />
              }
              description={
                <>
                  <p className="font-medium">{t("search.noResults")}</p>
                  <p className="text-sm text-muted-foreground">
                    {t("search.noMatchesDescription")}
                  </p>
                </>
              }
            />
          ) : (
            <div className="grid gap-3">
              {state.results.map((result) => (
                <ResultRow
                  key={`${result.type}-${result.id}-${result.internal_id ?? "public"}`}
                  result={result}
                  assemblyLabels={state.assemblyLabels}
                  query={state.queryText}
                  internalSite={state.internalSite}
                />
              ))}
            </div>
          )}
          {state.hasCatalog && !state.internalSite ? (
            <nav
              className="mt-6 flex justify-center gap-3"
              aria-label={t("common.pagination")}
            >
              <Button
                onClick={() =>
                  dispatch({
                    type: "PreviousPage",
                    scope: state.scope,
                    cursorIndex: state.cursorIndex,
                    q: state.queryText,
                    types: state.types,
                    assembly: state.assembly,
                    limit: state.limit,
                  })
                }
                disabled={!state.scopedCursor || state.isFetching}
              >
                {t(state.cursorIndex > 0 ? "common.previous" : "genes.first")}
              </Button>
              <Button
                onClick={() => {
                  if (!state.nextCursor) return;
                  dispatch({
                    type: "NextPage",
                    scope: state.scope,
                    nextCursor: state.nextCursor,
                    currentScopedCursor: state.scopedCursor,
                    cursorIndex: state.cursorIndex,
                    q: state.queryText,
                    types: state.types,
                    assembly: state.assembly,
                    limit: state.limit,
                  });
                }}
                disabled={
                  !state.hasMore ||
                  !state.nextCursor ||
                  state.isFetching ||
                  state.isError
                }
              >
                {t("common.next")}
              </Button>
            </nav>
          ) : null}
          {state.hasDirectory ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {t("search.internalNotPaginated")}
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="mt-14 pb-10">
        <Outlet />
      </div>
    </div>
  );
}

function ResultRow({
  result,
  assemblyLabels,
  query,
  internalSite,
}: {
  result: SearchResultItem;
  assemblyLabels?: Map<string, string>;
  query?: string;
  internalSite: boolean;
}) {
  const { t } = useTranslation();
  const Icon = RESULT_ICONS[result.type] ?? FileText;
  const publicId = result.public_id ?? result.id;
  const assemblyLabel =
    result.assembly ??
    (result.assembly_id != null
      ? assemblyLabels?.get(String(result.assembly_id))
      : undefined);
  const context = [
    result.release_id != null
      ? `${t("search.releaseLabel")} ${result.release_id}`
      : undefined,
    result.match_type,
    result.source,
  ]
    .filter(Boolean)
    .join(" · ");

  const content = (
    <Card
      data-testid={result.url ? "search-result-row" : "search-result-disabled"}
      data-url={result.url ?? undefined}
      data-public-id={publicId}
      className={!result.url ? "opacity-60" : "card-lift"}
      aria-disabled={!result.url}
    >
      <div className="flex items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Tag className="font-mono text-[10px] uppercase">{result.type}</Tag>
            {assemblyLabel ? (
              <Tag
                data-testid="search-result-assembly"
                className="font-mono text-[10px] uppercase"
              >
                {assemblyLabel}
              </Tag>
            ) : null}
            <p className="truncate font-medium">
              <HighlightText text={result.name ?? publicId} query={query} />
            </p>
            <code className="font-mono text-xs text-muted-foreground">
              <HighlightText text={publicId} query={query} />
            </code>
            {internalSite && result.internal_id ? (
              <span
                className="flex items-center gap-1"
                data-testid="search-internal-id"
              >
                <code className="font-mono text-xs text-muted-foreground">
                  {result.internal_id}
                </code>
                <CopyValue
                  value={result.internal_id}
                  variant="text"
                  size="small"
                  label={t("common.copy")}
                />
              </span>
            ) : null}
          </div>
          {result.description ? (
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {result.description}
            </p>
          ) : null}
          {context ? (
            <p
              className="mt-1 text-xs text-muted-foreground"
              data-testid="search-result-context"
            >
              {context}
            </p>
          ) : null}
        </div>
        <ArrowRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </div>
    </Card>
  );

  return result.url ? (
    <Link
      to={result.url}
      className="block"
      aria-label={t("search.viewResult", { name: result.name ?? publicId })}
    >
      {content}
    </Link>
  ) : (
    <div tabIndex={-1}>{content}</div>
  );
}
