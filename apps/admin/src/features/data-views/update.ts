import { Cmd, type UpdateResult } from "@soymutdb/shared/mvu";
import {
  draftFromView,
  draftIssueKey,
  emptyDraft,
  reorderFields,
  type DataViewsEffect,
  type DataViewsModel,
  type DataViewsMsg,
} from "./model";

export function initDataViewsModel(): UpdateResult<DataViewsModel, DataViewsEffect> {
  return [
    {
      source: "genes",
      activeViewId: null,
      showHidden: false,
      search: "",
      page: 1,
      viewEditor: null,
      deleteTarget: null,
      deleteError: null,
      saveError: null,
    },
    Cmd.none(),
  ];
}

export function updateDataViewsModel(
  model: DataViewsModel,
  msg: DataViewsMsg,
): UpdateResult<DataViewsModel, DataViewsEffect> {
  switch (msg.type) {
    case "SourceChanged":
      return [
        {
          ...model,
          source: msg.source,
          activeViewId: null,
          page: 1,
          search: "",
        },
        Cmd.none(),
      ];

    case "ActiveViewSelected":
      return [
        {
          ...model,
          activeViewId: msg.viewId,
          page: 1,
          search: "",
        },
        Cmd.none(),
      ];

    case "ActiveViewChanged":
      if (model.page === 1 && model.search === "") return [model, Cmd.none()];
      return [
        {
          ...model,
          page: 1,
          search: "",
        },
        Cmd.none(),
      ];

    case "ShowHiddenToggled":
      return [{ ...model, showHidden: msg.checked }, Cmd.none()];

    case "SearchChanged":
      return [{ ...model, search: msg.value }, Cmd.none()];

    case "PageChanged":
      return [{ ...model, page: Math.max(1, msg.page) }, Cmd.none()];

    case "StartCreate":
      return [
        {
          ...model,
          saveError: null,
          viewEditor: { mode: "create", viewId: null, draft: emptyDraft() },
        },
        Cmd.none(),
      ];

    case "StartEdit":
      return [
        {
          ...model,
          saveError: null,
          viewEditor: { mode: "edit", viewId: msg.view.id, draft: draftFromView(msg.view) },
        },
        Cmd.none(),
      ];

    case "CloseEditor":
      return [{ ...model, viewEditor: null, saveError: null }, Cmd.none()];

    case "PatchDraft":
      if (!model.viewEditor) return [model, Cmd.none()];
      return [
        {
          ...model,
          viewEditor: {
            ...model.viewEditor,
            draft: { ...model.viewEditor.draft, ...msg.patch },
          },
        },
        Cmd.none(),
      ];

    case "SubmitSave": {
      if (!model.viewEditor || draftIssueKey(model.viewEditor.draft)) return [model, Cmd.none()];
      return [
        model,
        Cmd.of({
          type: "ExecuteSaveView",
          source: model.source,
          editor: model.viewEditor,
        }),
      ];
    }

    case "SaveSucceeded":
      return [
        {
          ...model,
          saveError: null,
          viewEditor: null,
          activeViewId: msg.view.id,
          source: msg.view.source,
          showHidden: msg.view.visibility === "hidden" ? true : model.showHidden,
        },
        Cmd.none(),
      ];

    case "SaveFailed":
      return [{ ...model, saveError: msg.reason }, Cmd.none()];

    case "ToggleSearchableField": {
      const current = msg.view.searchable_fields;
      const next = current.includes(msg.field)
        ? current.filter((item) => item !== msg.field)
        : [...current, msg.field];
      return [
        model,
        Cmd.of({
          type: "ExecutePatchView",
          view: msg.view,
          patch: { searchable_fields: next },
        }),
      ];
    }

    case "HideField": {
      const current = msg.view.visible_fields;
      if (current.length <= 1) return [model, Cmd.none()];
      return [
        model,
        Cmd.of({
          type: "ExecutePatchView",
          view: msg.view,
          patch: { visible_fields: current.filter((item) => item !== msg.field) },
        }),
      ];
    }

    case "AddField": {
      if (msg.view.visible_fields.includes(msg.field)) return [model, Cmd.none()];
      return [
        model,
        Cmd.of({
          type: "ExecutePatchView",
          view: msg.view,
          patch: { visible_fields: [...msg.view.visible_fields, msg.field] },
        }),
      ];
    }

    case "MoveField": {
      const current = msg.view.visible_fields;
      const from = current.indexOf(msg.field);
      const to = from + msg.delta;
      if (from < 0 || to < 0 || to >= current.length) return [model, Cmd.none()];
      return [
        model,
        Cmd.of({
          type: "ExecutePatchView",
          view: msg.view,
          patch: { visible_fields: reorderFields(current, from, to) },
        }),
      ];
    }

    case "ReorderFields": {
      if (msg.activeId === msg.overId) return [model, Cmd.none()];
      const current = msg.view.visible_fields;
      const from = current.indexOf(msg.activeId);
      const to = current.indexOf(msg.overId);
      if (from < 0 || to < 0) return [model, Cmd.none()];
      return [
        model,
        Cmd.of({
          type: "ExecutePatchView",
          view: msg.view,
          patch: { visible_fields: reorderFields(current, from, to) },
        }),
      ];
    }

    case "SetDefaultView":
      return [model, Cmd.of({ type: "ExecuteSetDefault", view: msg.view })];

    case "SetDefaultSucceeded":
      return [{ ...model, activeViewId: msg.view.id }, Cmd.none()];

    case "RequestDelete":
      return [{ ...model, deleteError: null, deleteTarget: msg.view }, Cmd.none()];

    case "CancelDelete":
      return [{ ...model, deleteError: null, deleteTarget: null }, Cmd.none()];

    case "ConfirmDelete":
      return [model, Cmd.of({ type: "ExecuteDeleteView", view: msg.view })];

    case "DeleteSucceeded":
      return [
        {
          ...model,
          deleteTarget: null,
          deleteError: null,
          activeViewId: null,
        },
        Cmd.none(),
      ];

    case "DeleteFailed":
      return [{ ...model, deleteError: msg.reason }, Cmd.none()];
  }
}
