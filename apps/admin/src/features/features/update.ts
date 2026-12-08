import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import type { FeaturesEffect, FeaturesModel, FeaturesMsg } from "./model";

export function initFeaturesModel(): UpdateResult<FeaturesModel, FeaturesEffect> {
  return [{ toggleFailure: null }, Cmd.none()];
}

export function updateFeaturesModel(
  model: FeaturesModel,
  msg: FeaturesMsg,
): UpdateResult<FeaturesModel, FeaturesEffect> {
  switch (msg.type) {
    case "ToggleFeature":
      return [
        model,
        Cmd.of({
          type: "UpdateFeatureFlag",
          key: msg.feature.key,
          nextEnabled: !msg.feature.enabled,
        }),
      ];

    case "ToggleSucceeded":
      return [{ ...model, toggleFailure: null }, Cmd.none()];

    case "ToggleFailed":
      return [
        {
          ...model,
          toggleFailure: { key: msg.key, reason: msg.reason },
        },
        Cmd.none(),
      ];
  }
}
