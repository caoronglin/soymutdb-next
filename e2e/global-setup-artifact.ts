/**
 * Global setup: refuse to run against a stale build.
 *
 * `reuseExistingServer` is on for local runs, so any leftover server
 * silently becomes the system under test. Twice in this repository a stale
 * preview (an older build under a different base path) was measured
 * instead of the committed artifact — once producing a phantom axe
 * failure, once hiding a real one. A gate that can measure the wrong
 * artifact is not a gate, so the run stops before the first test.
 */
import { assertServedArtifactIsCurrent } from "./artifact-freshness";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:4173/";
const DIST_DIR = process.env.E2E_DIST_DIR ?? "../apps/web/dist/external";

export default async function globalSetup(): Promise<void> {
  await assertServedArtifactIsCurrent(BASE_URL, DIST_DIR);
}
