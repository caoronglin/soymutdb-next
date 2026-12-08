export interface FeatureDefinitionItem {
  key: string;
  enabled: boolean;
  default: boolean;
  public: boolean;
  description: string;
  disable_behavior: string;
}

export interface PluginStatusEntry {
  key: string;
  state: "available" | "unavailable" | "loading" | "error";
  reason?: string | null;
  version?: string | null;
}

export interface ToggleFailureState {
  key: string;
  reason: string;
}

export interface FeaturesModel {
  toggleFailure: ToggleFailureState | null;
}

export type FeaturesMsg =
  | { type: "ToggleFeature"; feature: FeatureDefinitionItem }
  | { type: "ToggleSucceeded" }
  | { type: "ToggleFailed"; key: string; reason: string };

export type FeaturesEffect = {
  type: "UpdateFeatureFlag";
  key: string;
  nextEnabled: boolean;
};

export interface FeaturesViewState {
  features: FeatureDefinitionItem[];
  featuresPending: boolean;
  featuresSuccess: boolean;
  featuresError: boolean;
  mutating: boolean;
  toggleFailure: ToggleFailureState | null;
  pluginsPending: boolean;
  pluginsError: boolean;
  pluginsSuccess: boolean;
  pluginRows: PluginStatusEntry[];
}
