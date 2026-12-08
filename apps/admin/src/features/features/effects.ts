import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { capabilitiesApi } from "@soymutdb/api-client";
import type { MvuProgram } from "@soymutdb/shared/mvu";
import { useMvu } from "@soymutdb/ui-react";
import { App } from "@/lib/antd";
import { resolvePluginState } from "../../lib/capability-state";
import type {
  FeaturesEffect,
  FeaturesModel,
  FeaturesMsg,
  FeaturesViewState,
  PluginStatusEntry,
} from "./model";
import { initFeaturesModel, updateFeaturesModel } from "./update";
import { FeaturesView } from "./view";

const featuresProgram: MvuProgram<
  undefined,
  FeaturesModel,
  FeaturesMsg,
  FeaturesEffect
> = {
  init: () => initFeaturesModel(),
  update: updateFeaturesModel,
};

export function FeaturesFeature() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const mutateRef = React.useRef<(payload: { key: string; nextEnabled: boolean }) => void>(
    () => undefined,
  );

  const interpretEffect = React.useCallback((effect: FeaturesEffect) => {
    switch (effect.type) {
      case "UpdateFeatureFlag":
        mutateRef.current({ key: effect.key, nextEnabled: effect.nextEnabled });
        break;
    }
  }, []);

  const { model, dispatch } = useMvu(
    featuresProgram,
    interpretEffect,
    undefined,
  );

  const featuresQuery = useQuery({
    queryKey: ["admin-features"],
    queryFn: capabilitiesApi.adminGet,
  });

  const pluginsQuery = useQuery({
    queryKey: ["public-capabilities"],
    queryFn: capabilitiesApi.get,
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: ({ key, nextEnabled }: { key: string; nextEnabled: boolean }) =>
      capabilitiesApi.adminUpdate({ [key]: nextEnabled }),
    onSuccess: (_data, variables) => {
      dispatch({ type: "ToggleSucceeded" });
      void queryClient.invalidateQueries({ queryKey: ["admin-features"] });
      void queryClient.invalidateQueries({ queryKey: ["public-capabilities"] });
      message.success(
        t("admin.ops.toggleFeatureUpdated", {
          key: variables.key,
          defaultValue: "The {{key}} feature flag was updated.",
        }),
      );
    },
    onError: (error, variables) => {
      const reason = error instanceof Error ? error.message : String(error);
      dispatch({ type: "ToggleFailed", key: variables.key, reason });
      message.error(
        t("admin.ops.toggleFeatureFailed", {
          key: variables.key,
          defaultValue: "The {{key}} feature flag could not be updated.",
        }),
      );
    },
  });

  React.useEffect(() => {
    mutateRef.current = (payload) => mutation.mutate(payload);
  });

  const pluginRows: PluginStatusEntry[] = pluginsQuery.isSuccess
    ? Array.from(
        new Set(["jbrowse", ...Object.keys(pluginsQuery.data.plugins ?? {})]),
      ).map((key) => {
        const plugin = pluginsQuery.data.plugins?.[key];
        const status = resolvePluginState(
          { plugins: pluginsQuery.data.plugins },
          key,
        );
        return {
          key,
          state: status.state,
          reason: status.reason,
          version: plugin?.version,
        };
      })
    : [];

  const state: FeaturesViewState = {
    features: featuresQuery.data?.features ?? [],
    featuresPending: featuresQuery.isPending,
    featuresSuccess: featuresQuery.isSuccess,
    featuresError: Boolean(featuresQuery.error),
    mutating: mutation.isPending,
    toggleFailure: model.toggleFailure,
    pluginsPending: pluginsQuery.isPending,
    pluginsError: pluginsQuery.isError,
    pluginsSuccess: pluginsQuery.isSuccess,
    pluginRows,
  };

  return React.createElement(FeaturesView, { state, dispatch });
}
