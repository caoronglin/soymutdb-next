import { createFileRoute } from "@tanstack/react-router";
import { MutantsPageFeature, type MutantsSearchParams } from "../../features/mutants";

export const Route = createFileRoute("/mutants/")({
  component: MutantsIndex,
  validateSearch: (search: Record<string, unknown>): MutantsSearchParams => ({
    q: typeof search.q === "string" ? search.q : undefined,
    mutagen: typeof search.mutagen === "string" ? search.mutagen : "",
    page:
      Number.isSafeInteger(Number(search.page)) &&
      Number(search.page) > 0 &&
      Number(search.page) <= 1_000_000
        ? Number(search.page)
        : 1,
  }),
});

function MutantsIndex() {
  return (
    <MutantsPageFeature
      useSearchParams={Route.useSearch}
      useRouteNavigate={Route.useNavigate}
    />
  );
}
