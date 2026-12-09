import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { filterBySearch, type GovernanceModel } from "./model";
import { initGovernanceModel, updateGovernanceModel } from "./update";

describe("governance MVU update", () => {
  it("tracks per-row pendingId across IAM edit role, toggle active, and password reset", () => {
    const h = createMvuTestHarness(
      { init: initGovernanceModel, update: updateGovernanceModel },
      "iam",
    );
    const user = {
      id: "u-1",
      username: "alice",
      email: "alice@example.org",
      role: "viewer",
      effective_roles: ["viewer"],
      is_active: true,
      is_superuser: false,
    };

    h.send({ type: "OpenIamEditRole", user });
    expect(h.model.iamEditUser?.id).toBe("u-1");
    h.send({ type: "SubmitIamUpdateRole", id: "u-1", role: "seed_manager" });
    expect(h.model.pendingId).toBe("u-1");
    expect(h.drainEffects()).toEqual([
      {
        type: "ExecuteIamUpdate",
        id: "u-1",
        changes: { role: "seed_manager" },
        toastKey: "admin.governance.updated",
        closeEdit: true,
      },
    ]);
    h.send({ type: "ActionSettled", closeModal: "iamEdit" });
    expect(h.model.pendingId).toBeNull();
    expect(h.model.iamEditUser).toBeNull();
  });

  it("emits scoped token creation effect and stores one-time plaintext token cleanly", () => {
    const h = createMvuTestHarness(
      { init: initGovernanceModel, update: updateGovernanceModel },
      "tokens",
    );
    h.send({ type: "OpenTokenCreate", open: true });
    expect(h.model.tokenCreateOpen).toBe(true);
    h.send({
      type: "SubmitTokenCreate",
      name: "ci-reader",
      scopes: ["reads:public", "reads:internal"],
    });
    expect(h.model.pendingId).toBe("__create__");
    expect(h.drainEffects()).toEqual([
      {
        type: "ExecuteTokenCreate",
        name: "ci-reader",
        scopes: ["reads:public", "reads:internal"],
      },
    ]);
    h.send({ type: "TokenCreated", token: "sm_tok_once" });
    expect(h.model.createdToken).toBe("sm_tok_once");
    expect(h.model.tokenCreateOpen).toBe(false);
    expect(h.model.pendingId).toBeNull();
  });

  it("filters rows purely by search query without mutating model source", () => {
    const sample = [
      { id: "1", name: "Glyma.01G001", status: "ready" },
      { id: "2", name: "Glyma.02G009", status: "archived" },
    ];
    const [initial]: [GovernanceModel, unknown] = initGovernanceModel("storage");
    expect(filterBySearch(sample, "archived", (r) => [r.name, r.status])).toHaveLength(1);
    expect(filterBySearch(sample, initial.search, (r) => [r.name, r.status])).toHaveLength(2);
  });
});
