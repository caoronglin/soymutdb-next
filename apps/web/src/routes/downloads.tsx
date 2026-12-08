/**
 * Downloads route — data file catalog fetched from API, grouped by category.
 */
import { createFileRoute } from "@tanstack/react-router";
import { DownloadsPageFeature } from "../features/downloads";

export const Route = createFileRoute("/downloads")({
  component: DownloadsComponent,
});

function DownloadsComponent() {
  return <DownloadsPageFeature />;
}
