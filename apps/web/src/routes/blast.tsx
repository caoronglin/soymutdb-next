/**
 * BLAST route — sequence homology search form + recent jobs.
 */
import { createFileRoute } from "@tanstack/react-router";
import { BlastPageFeature } from "../features/blast";

export const Route = createFileRoute("/blast")({
  component: BlastComponent,
});

function BlastComponent() {
  return <BlastPageFeature />;
}
