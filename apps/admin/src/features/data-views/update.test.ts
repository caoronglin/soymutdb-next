import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { draftIssueKey, type DataViewRecord } from "./model";
import { initDataViewsModel, updateDataViewsModel } from "./update";

const SAMPLE_VIEW: DataViewRecord = {
  id: 5,
  name: "Genes by chromosome",
  source: "genes",
  view_type: "grid",
  visibility: "visible",
  visible_fields: ["gene_id", "symbol"],
  searchable_fields: [],
  filters: {},
  sort_field: null,
  sort_dir: null,
  group_field: null,
  title_field: null,
  page_size: 25,
  is_default: true,
  notes: null,
};

describe("data-views MVU update", () => {
  it("resets activeViewId, page, and search on source change", () => {
    const h = createMvuTestHarness(
      { init: initDataViewsModel, update: updateDataViewsModel },
      undefined,
    );
    h.send({ type: "ActiveViewSelected", viewId: 5 });
    h.send({ type: "SearchChanged", value: "alpha" });
    h.send({ type: "PageChanged", page: 3 });

    h.send({ type: "SourceChanged", source: "variants" });
    expect(h.model.source).toBe("variants");
    expect(h.model.activeViewId).toBeNull();
    expect(h.model.page).toBe(1);
    expect(h.model.search).toBe("");
  });

  it("validates draft issues and emits ExecutePatchView on valid mutations", () => {
    const h = createMvuTestHarness(
      { init: initDataViewsModel, update: updateDataViewsModel },
      undefined,
    );
    h.send({ type: "StartCreate" });
    expect(h.model.viewEditor).not.toBeNull();
    expect(draftIssueKey(h.model.viewEditor!.draft)).toBe("name");

    // Nameless save does not emit an effect
    h.send({ type: "SubmitSave" });
    expect(h.drainEffects()).toEqual([]);

    h.send({ type: "HideField", view: SAMPLE_VIEW, field: "symbol" });
    expect(h.drainEffects()).toEqual([
      { type: "ExecutePatchView", view: SAMPLE_VIEW, patch: { visible_fields: ["gene_id"] } },
    ]);

    // Refuses hiding last visible column
    h.send({
      type: "HideField",
      view: { ...SAMPLE_VIEW, visible_fields: ["gene_id"] },
      field: "gene_id",
    });
    expect(h.drainEffects()).toEqual([]);

    // Boundary check on MoveField
    h.send({ type: "MoveField", view: SAMPLE_VIEW, field: "gene_id", delta: -1 });
    expect(h.drainEffects()).toEqual([]);

    h.send({ type: "MoveField", view: SAMPLE_VIEW, field: "gene_id", delta: 1 });
    expect(h.drainEffects()).toEqual([
      {
        type: "ExecutePatchView",
        view: SAMPLE_VIEW,
        patch: { visible_fields: ["symbol", "gene_id"] },
      },
    ]);
  });

  it("tracks delete modal and rejected delete errors purely", () => {
    const h = createMvuTestHarness(
      { init: initDataViewsModel, update: updateDataViewsModel },
      undefined,
    );
    h.send({ type: "RequestDelete", view: SAMPLE_VIEW });
    expect(h.model.deleteTarget?.id).toBe(5);
    h.send({ type: "ConfirmDelete", view: SAMPLE_VIEW });
    expect(h.drainEffects()).toEqual([{ type: "ExecuteDeleteView", view: SAMPLE_VIEW }]);

    h.send({ type: "DeleteFailed", reason: "delete rejected" });
    expect(h.model.deleteError).toBe("delete rejected");
    h.send({ type: "DeleteSucceeded" });
    expect(h.model.deleteTarget).toBeNull();
    expect(h.model.deleteError).toBeNull();
  });
});
