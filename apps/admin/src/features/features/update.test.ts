import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { initFeaturesModel, updateFeaturesModel } from "./update";

describe("admin features MVU update", () => {
  it("dispatches flipped toggle state and clears or captures errors cleanly", () => {
    const harness = createMvuTestHarness(
      { init: initFeaturesModel, update: updateFeaturesModel },
      undefined,
    );

    harness.send({
      type: "ToggleFeature",
      feature: {
        key: "imports.module_tsv",
        enabled: true,
        default: true,
        public: true,
        description: "Module imports",
        disable_behavior: "reject_new",
      },
    });
    expect(harness.effects).toEqual([
      {
        type: "UpdateFeatureFlag",
        key: "imports.module_tsv",
        nextEnabled: false,
      },
    ]);

    harness.send({
      type: "ToggleFailed",
      key: "imports.module_tsv",
      reason: "locked",
    });
    expect(harness.model.toggleFailure).toEqual({
      key: "imports.module_tsv",
      reason: "locked",
    });

    harness.send({ type: "ToggleSucceeded" });
    expect(harness.model.toggleFailure).toBeNull();
  });
});
