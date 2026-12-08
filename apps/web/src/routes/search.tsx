import { createFileRoute } from "@tanstack/react-router";
import { SearchPageFeature, type SearchRouteParams } from "../features/search";

export type { SearchRouteParams };

export const Route = createFileRoute("/search")({
  component: SearchComponent,
  validateSearch: (search: Record<string, unknown>): SearchRouteParams => ({
    q: search.q ? String(search.q) : undefined,
    types: Array.isArray(search.types)
      ? search.types.map(String)
      : typeof search.types === "string"
        ? [search.types]
        : undefined,
    cursor: search.cursor ? String(search.cursor) : undefined,
    limit:
      Number.isInteger(Number(search.limit)) &&
      Number(search.limit) >= 1 &&
      Number(search.limit) <= 50
        ? Number(search.limit)
        : undefined,
    assembly: search.assembly ? String(search.assembly) : undefined,
  }),
});

function SearchComponent() {
  return <SearchPageFeature useSearchParams={Route.useSearch} />;
}
