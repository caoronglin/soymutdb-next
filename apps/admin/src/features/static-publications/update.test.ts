import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { canRollbackTarget } from "./model";
import {
  initStaticPublicationsModel,
  updateStaticPublicationsModel,
} from "./update";

const REMOTE_PUB = {
  id: 9,
  publication_id: 9,
  target: "github_pages" as const,
  status: "published",
  release_id: 7,
  rollback_status: null,
  is_live: true,
  created_at: "2026-12-01T00:00:00Z",
};

const LOCAL_PUB = {
  ...REMOTE_PUB,
  id: 3,
  publication_id: 3,
  target: "local" as const,
};

describe("static-publications MVU & rollback capability guard", () => {
  it("allows rollback only for targets with supports_rollback=true and blocks remote targets", () => {
    const targets = [
      {
        target: "local",
        description: "Local",
        is_configured: true,
        supports_rollback: true,
      },
      {
        target: "github_pages",
        description: "GitHub Pages",
        is_configured: true,
        supports_rollback: false,
      },
      {
        target: "cloudflare_pages",
        description: "Cloudflare Pages",
        is_configured: true,
        supports_rollback: false,
      },
    ];

    expect(canRollbackTarget("local", targets)).toBe(true);
    expect(canRollbackTarget("github_pages", targets)).toBe(false);
    expect(canRollbackTarget("cloudflare_pages", targets)).toBe(false);

    const harness = createMvuTestHarness(
      {
        init: initStaticPublicationsModel,
        update: updateStaticPublicationsModel,
      },
      undefined,
    );

    harness.send({
      type: "OpenRollbackModal",
      publication: REMOTE_PUB,
      rollbackSupported: false,
    });
    expect(harness.model.rollbackTarget).toBeNull();
    expect(harness.effects).toEqual([]);

    harness.send({
      type: "OpenRollbackModal",
      publication: LOCAL_PUB,
      rollbackSupported: true,
    });
    expect(harness.model.rollbackTarget?.id).toBe(3);

    harness.send({ type: "SetRollbackReason", reason: "broken build" });
    harness.send({ type: "SubmitRollback", rollbackSupported: true });
    expect(harness.effects).toEqual([
      {
        type: "ExecutePublicationRollback",
        publicationId: 3,
        reason: "broken build",
      },
    ]);
  });
});
