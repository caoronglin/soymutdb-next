import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Dispatch } from "@soymutdb/shared/mvu";
import {
  Button,
  Empty,
  Input,
  Skeleton,
  Table,
  Typography,
  type TableColumnsType,
} from "@/lib/antd";
import { FadeUp } from "../../components/route-motion";
import {
  MUTANT_SEARCH_MAX_LENGTH,
  type MutantLineRow,
  type MutantsMsg,
  type MutantsSearchParams,
  type MutantsViewState,
} from "./model";

export function MutantsView<TRow extends MutantLineRow>({
  state,
  search,
  dispatch,
}: {
  state: MutantsViewState<TRow>;
  search: MutantsSearchParams;
  dispatch: Dispatch<MutantsMsg>;
}) {
  const { t } = useTranslation();

  const columns: TableColumnsType<TRow> = [
    {
      title: t("mutantLines.lineId", { defaultValue: "Public ID" }),
      dataIndex: "public_id",
      key: "public_id",
      render: (_, line) => (
        <Link
          to="/mutants/$id"
          params={{ id: line.public_id }}
          data-public-id={line.public_id}
          data-testid="mutant-row"
          className="font-mono text-xs text-primary hover:underline"
        >
          {line.public_id}
        </Link>
      ),
    },
    {
      title: t("mutants.columns.name"),
      dataIndex: "name",
      key: "name",
      render: (name, line) => (
        <Link to="/mutants/$id" params={{ id: line.public_id }}>
          {name}
        </Link>
      ),
    },
    {
      title: t("mutants.columns.cultivar"),
      dataIndex: "cultivar",
      key: "cultivar",
      render: (value) => value ?? "—",
    },
    {
      title: t("mutants.columns.mutagen"),
      dataIndex: "mutagen",
      key: "mutagen",
      render: (value) => value ?? "—",
    },
    {
      title: t("mutants.columns.linkedVariants"),
      dataIndex: "variant_count",
      key: "variant_count",
      align: "right",
    },
  ];

  return (
    <FadeUp>
      <div className="container-prose py-10 md:py-14">
        <div>
          <p className="eyebrow">{t("mutants.eyebrow")}</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
            {t("mutants.title")}
          </h1>
          <Typography.Paragraph type="secondary" className="mt-3 max-w-2xl">
            {t("mutants.subtitle")}
          </Typography.Paragraph>
        </div>

        <div className="mt-8 max-w-md">
          <label className="block" htmlFor="mutant-search">
            <span className="mb-2 block font-medium">
              {t("mutants.filter.label")}
            </span>
            <Input
              id="mutant-search"
              value={state.queryDraft}
              onChange={(event) =>
                dispatch({
                  type: "QueryDraftChanged",
                  value: event.target.value,
                })
              }
              onPressEnter={() => dispatch({ type: "ApplyFilters" })}
              placeholder={t("mutants.filter.placeholder")}
              maxLength={MUTANT_SEARCH_MAX_LENGTH}
              allowClear
            />
          </label>
          <label className="mt-4 block" htmlFor="mutagen-filter">
            <span className="mb-2 block font-medium">
              {t("mutants.filter.mutagenExact")}
            </span>
            <Input
              id="mutagen-filter"
              value={state.mutagenDraft}
              onChange={(event) =>
                dispatch({
                  type: "MutagenDraftChanged",
                  value: event.target.value,
                })
              }
              onPressEnter={() => dispatch({ type: "ApplyFilters" })}
            />
          </label>
          <div className="mt-3 flex gap-2">
            <Button
              type="primary"
              onClick={() => dispatch({ type: "ApplyFilters" })}
            >
              {t("mutants.filter.apply")}
            </Button>
            {state.hasFilters ? (
              <Button onClick={() => dispatch({ type: "ClearFilters" })}>
                {t("mutants.filter.clear")}
              </Button>
            ) : null}
          </div>
        </div>

        <section className="mt-6" aria-label={t("mutants.resultsAria")}>
          {state.isLoading ? (
            <Skeleton
              active
              paragraph={{ rows: 5 }}
              aria-label={t("mutants.loading")}
            />
          ) : state.isError && !state.hasData ? (
            <Empty
              description={
                <span>
                  {t("mutants.error")}
                  <Button onClick={() => dispatch({ type: "RetryMutants" })}>
                    {t("common.retry")}
                  </Button>
                </span>
              }
            />
          ) : (
            <>
              <Table<TRow>
                rowKey="public_id"
                columns={columns}
                dataSource={state.rows}
                pagination={false}
                scroll={{ x: "max-content" }}
                locale={{
                  emptyText: (
                    <Empty
                      description={
                        state.hasFilters
                          ? t("mutants.emptyFiltered")
                          : t("mutants.empty")
                      }
                    />
                  ),
                }}
              />
              {state.rows.length > 0 ? (
                <Typography.Text type="secondary" className="mt-3 block">
                  {t("mutants.pageWindow", {
                    start: state.offset + 1,
                    end: state.offset + state.rows.length,
                    page: state.targetPage,
                  })}
                </Typography.Text>
              ) : null}
              <nav
                className="mt-4 flex justify-center gap-3"
                aria-label={t("common.pagination")}
              >
                <Button
                  onClick={() =>
                    dispatch({
                      type: "ChangePage",
                      page: state.targetPage - 1,
                      current: search,
                    })
                  }
                  disabled={state.targetPage <= 1 || state.isFetching}
                >
                  {t("common.previous")}
                </Button>
                <Button
                  onClick={() =>
                    dispatch({
                      type: "ChangePage",
                      page: state.targetPage + 1,
                      current: search,
                    })
                  }
                  disabled={!state.hasNextPage || state.isFetching}
                >
                  {t("common.next")}
                </Button>
              </nav>
            </>
          )}
        </section>
      </div>
    </FadeUp>
  );
}
