/**
 * Artifact-freshness guard for the Playwright lanes.
 *
 * `reuseExistingServer` is on for local runs, which is convenient but
 * dangerous: any leftover server on the port silently becomes the system
 * under test. That happened twice in this repository -- a stale preview
 * server (serving an older build under a different base path) was reused by
 * the public config, so the axe gate measured a build that was not the
 * committed one. A gate that can measure the wrong artifact is not a gate.
 *
 * The guard compares the entry scripts the server actually serves with the
 * entry scripts of the current build on disk. A mismatch fails the run with
 * an actionable message instead of producing a meaningless pass or fail.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface ArtifactFingerprint {
  /** Entry script paths, as referenced by the served index.html. */
  entries: string[];
  /** Digest over the sorted entry list plus the index.html bytes. */
  digest: string;
}

function readEntryScripts(html: string): string[] {
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  return [...new Set(scripts)].sort();
}

/** Fingerprint of a built artifact directory (the served index.html). */
export function fingerprintArtifact(distDir: string): ArtifactFingerprint {
  const indexPath = join(distDir, "index.html");
  const html = readFileSync(indexPath, "utf8");
  const entries = readEntryScripts(html);
  const digest = createHash("sha256")
    .update(entries.join("\n"))
    .update("\n--index--\n")
    .update(html)
    .digest("hex");
  return { entries, digest };
}

/**
 * Assert that the server at `baseURL` serves the artifact built in
 * `distDir`. Throws with an actionable message on mismatch.
 */
export async function assertServedArtifactIsCurrent(
  baseURL: string,
  distDir: string,
): Promise<void> {
  const expected = fingerprintArtifact(distDir);
  const response = await fetch(baseURL, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(
      `artifact freshness: ${baseURL} answered ${response.status}; ` +
        `the gate cannot measure an artifact it cannot load`,
    );
  }
  const servedHtml = await response.text();
  const served = readEntryScripts(servedHtml);
  if (served.length === 0) {
    throw new Error(
      `artifact freshness: ${baseURL} served no entry script; ` +
        `is something other than the built artifact listening on that port?`,
    );
  }
  // Compare the whole index fingerprint, not only the entry names. Two builds
  // can share a hashed bundle filename while changing prerendered route text,
  // metadata or inline boot state; that is still a different artifact and must
  // not be audited as the current one.
  const servedDigest = createHash("sha256")
    .update(served.join("\n"))
    .update("\n--index--\n")
    .update(servedHtml)
    .digest("hex");
  if (servedDigest !== expected.digest) {
    throw new Error(
      `artifact freshness: ${baseURL} serves a DIFFERENT build than ${distDir}.\n` +
        `  served:  ${served.join(", ")} (${servedDigest})\n` +
        `  current: ${expected.entries.join(", ")} (${expected.digest})\n` +
        `Stop the stale server on that port (or rebuild the artifact) before ` +
        `trusting this run.`,
    );
  }
}
