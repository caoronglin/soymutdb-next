import { useTranslation } from "react-i18next";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  DeleteOutlined,
  HolderOutlined,
  PlusOutlined,
  SettingOutlined,
  StarOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Drawer,
  Empty,
  Input,
  InputNumber,
  PageContainer,
  Pagination,
  ProTable,
  Select,
  Skeleton,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
  type ProColumns,
} from "@/lib/antd";
import type { Dispatch } from "@soymutdb/shared/mvu";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { PRO_LIST_SHELL } from "../../components/pro-table-shell";
import { cn } from "../../lib/cn";
import {
  DATA_VIEW_KIND_VALUES,
  DATA_VIEW_SOURCE_VALUES,
  DATA_VIEW_VISIBILITY_VALUES,
  draftIssueKey,
  formatCell,
  rowIdentityKey,
  searchableText,
  type DataViewKind,
  type DataViewSortDir,
  type DataViewSource,
  type DataViewVisibility,
  type DataViewsModel,
  type DataViewsMsg,
  type DataViewsViewState,
  type Row,
  type ViewDraft,
} from "./model";

function FieldHeader({
  field,
  position,
  count,
  searchable,
  onToggleSearchable,
  onToggleVisible,
  onMove,
}: {
  field: string;
  position: number;
  count: number;
  searchable: boolean;
  onToggleSearchable: (field: string) => void;
  onToggleVisible: (field: string) => void;
  onMove: (field: string, delta: number) => void;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field,
  });
  const isLastVisible = count <= 1;

  const searchableSwitch = (
    <Switch
      size="small"
      checked={searchable}
      aria-label={t("admin.dataViews.field.searchableAria", { field })}
      data-testid={`field-${field}-searchable`}
      onChange={() => onToggleSearchable(field)}
    />
  );
  const visibleSwitch = (
    <Switch
      size="small"
      checked
      disabled={isLastVisible}
      aria-label={t("admin.dataViews.field.visibleAria", { field })}
      data-testid={`field-${field}-visible`}
      onChange={() => onToggleVisible(field)}
    />
  );

  return (
    <div
      ref={setNodeRef}
      data-testid={`field-header-${field}`}
      className={cn("group/field flex flex-col gap-1 text-xs font-normal", isDragging && "opacity-50")}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("admin.dataViews.field.dragAria", { field })}
          className="cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HolderOutlined aria-hidden />
        </button>
        <span className="min-w-0 flex-1 truncate font-mono" title={field}>
          {field}
        </span>
        <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100">
          <Button
            size="small"
            type="text"
            aria-label={t("admin.dataViews.field.moveLeftAria", { field })}
            disabled={position === 0}
            onClick={() => onMove(field, -1)}
          >
            ‹
          </Button>
          <Button
            size="small"
            type="text"
            aria-label={t("admin.dataViews.field.moveRightAria", { field })}
            disabled={position === count - 1}
            onClick={() => onMove(field, 1)}
          >
            ›
          </Button>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="inline-flex w-[5.25rem] shrink-0 items-center gap-1">
          {searchableSwitch}
          <span className="text-muted-foreground">{t("admin.dataViews.field.searchable")}</span>
        </span>
        <span className="inline-flex w-[4.25rem] shrink-0 items-center gap-1">
          {isLastVisible ? (
            <Tooltip title={t("admin.dataViews.field.lastVisibleHint")}>
              <span className="inline-flex">{visibleSwitch}</span>
            </Tooltip>
          ) : (
            visibleSwitch
          )}
          <span className="text-muted-foreground">{t("admin.dataViews.field.visible")}</span>
        </span>
      </div>
    </div>
  );
}

export function DataViewsView({
  model,
  dispatch,
  viewState,
}: {
  model: DataViewsModel;
  dispatch: Dispatch<DataViewsMsg>;
  viewState: DataViewsViewState;
}) {
  const { t } = useTranslation();
  const { activeView, sourceInfo, views } = viewState;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const visibleFields = activeView?.visible_fields ?? [];
  const searchableFields = activeView?.searchable_fields ?? [];
  const addableFields = (sourceInfo?.fields ?? []).filter((field) => !visibleFields.includes(field));

  const searchTerm = model.search.trim().toLowerCase();
  const filteredRows =
    !searchTerm || searchableFields.length === 0
      ? viewState.rows
      : viewState.rows.filter((row) =>
          searchableFields.some((field) =>
            searchableText(row[field]).toLowerCase().includes(searchTerm),
          ),
        );

  const patchDraft = (patch: Partial<ViewDraft>) => dispatch({ type: "PatchDraft", patch });

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || !activeView) return;
    dispatch({
      type: "ReorderFields",
      view: activeView,
      activeId: String(active.id),
      overId: String(over.id),
    });
  };

  const fieldOptions = (sourceInfo?.fields ?? []).map((field) => ({
    value: field,
    label: <code>{field}</code>,
  }));
  const filterOptions = (sourceInfo?.filter_fields ?? []).map((field) => ({
    value: field,
    label: <code>{field}</code>,
  }));

  const dataColumns: ProColumns<Row>[] = visibleFields.map((field, position) => ({
    title: (
      <FieldHeader
        field={field}
        position={position}
        count={visibleFields.length}
        searchable={searchableFields.includes(field)}
        onToggleSearchable={(f) => activeView && dispatch({ type: "ToggleSearchableField", view: activeView, field: f })}
        onToggleVisible={(f) => activeView && dispatch({ type: "HideField", view: activeView, field: f })}
        onMove={(f, delta) => activeView && dispatch({ type: "MoveField", view: activeView, field: f, delta })}
      />
    ),
    dataIndex: field,
    key: field,
    render: (value) => {
      const text = formatCell(value);
      return (
        <span className="block truncate" title={text}>
          {text}
        </span>
      );
    },
  }));

  const activeFilters = Object.entries(activeView?.filters ?? {});
  const rowCount = viewState.knownTotal ?? filteredRows.length;
  const issueKey = model.viewEditor ? draftIssueKey(model.viewEditor.draft) : null;

  function renderRows() {
    if (!activeView) {
      return <Empty description={t("admin.dataViews.noActiveView")} />;
    }
    if (viewState.rowsError) {
      return (
        <div role="alert" data-testid="data-views-rows-error" className="text-sm text-destructive">
          {t("admin.dataViews.rowsError")}
        </div>
      );
    }
    return (
      <>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={visibleFields} strategy={horizontalListSortingStrategy}>
            <ProTable<Row>
              {...PRO_LIST_SHELL}
              scroll={{}}
              tableLayout="fixed"
              rowKey={(row, index) => rowIdentityKey(activeView.source, row, index ?? 0)}
              size="small"
              loading={viewState.rowsLoading}
              dataSource={filteredRows}
              pagination={false}
              columns={dataColumns}
              locale={{
                emptyText: t(searchTerm ? "admin.dataViews.searchNoMatch" : "common.noData"),
              }}
              data-testid="data-views-table"
            />
          </SortableContext>
        </DndContext>
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {activeView.source === "genes" ? (
            <Pagination
              current={model.page}
              pageSize={activeView.page_size}
              total={viewState.knownTotal ?? 0}
              onChange={(nextPage) => dispatch({ type: "PageChanged", page: nextPage })}
              data-testid="data-views-pagination"
            />
          ) : null}
          {activeView.source === "variants" ? (
            viewState.hasNextCursorPage ? (
              <Button
                onClick={viewState.onFetchNextCursorPage}
                loading={viewState.fetchingNextCursorPage}
              >
                {t("admin.dataViews.loadMore")}
              </Button>
            ) : null
          ) : (
            <Space>
              <Button
                disabled={model.page <= 1}
                onClick={() => dispatch({ type: "PageChanged", page: Math.max(1, model.page - 1) })}
              >
                {t("common.previous")}
              </Button>
              <Button
                disabled={!viewState.hasMore}
                onClick={() => dispatch({ type: "PageChanged", page: model.page + 1 })}
              >
                {t("common.next")}
              </Button>
            </Space>
          )}
        </div>
      </>
    );
  }

  return (
    <PageContainer
      title={t("admin.dataViews.title")}
      subTitle={t("admin.dataViews.subtitle")}
      extra={[
        <Button
          key="new"
          type="primary"
          icon={<PlusOutlined />}
          disabled={!sourceInfo}
          data-testid="data-views-new"
          onClick={() => dispatch({ type: "StartCreate" })}
        >
          {t("admin.dataViews.newView")}
        </Button>,
        <Button
          key="settings"
          icon={<SettingOutlined />}
          disabled={!activeView}
          data-testid="data-views-settings"
          onClick={() => activeView && dispatch({ type: "StartEdit", view: activeView })}
        >
          {t("admin.dataViews.viewSettings")}
        </Button>,
        activeView && !activeView.is_default ? (
          <Button
            key="default"
            icon={<StarOutlined />}
            loading={viewState.settingDefault}
            data-testid="data-views-set-default"
            onClick={() => dispatch({ type: "SetDefaultView", view: activeView })}
          >
            {t("admin.dataViews.setDefault")}
          </Button>
        ) : null,
        <Button
          key="delete"
          danger
          icon={<DeleteOutlined />}
          disabled={!activeView}
          data-testid="data-views-delete"
          onClick={() => activeView && dispatch({ type: "RequestDelete", view: activeView })}
        >
          {t("common.delete")}
        </Button>,
      ]}
    >
      <div className="space-y-3">
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2"
          data-testid="data-views-toolbar"
        >
          <Select
            value={model.source}
            aria-label={t("admin.dataViews.sourceLabel")}
            style={{ width: 150 }}
            data-testid="data-views-source"
            options={DATA_VIEW_SOURCE_VALUES.map((value) => ({
              value,
              label: t(`admin.dataViews.source.${value}`),
            }))}
            onChange={(value: DataViewSource) => dispatch({ type: "SourceChanged", source: value })}
          />
          <Select
            value={activeView ? activeView.id : undefined}
            aria-label={t("admin.dataViews.viewSelect")}
            placeholder={t("admin.dataViews.noActiveView")}
            style={{ minWidth: 200 }}
            data-testid="data-views-view-select"
            options={views.map((view) => ({ value: view.id, label: view.name }))}
            onChange={(value: number) => dispatch({ type: "ActiveViewSelected", viewId: Number(value) })}
          />
          {activeView?.is_default ? (
            <Tag color="green">{t("admin.dataViews.defaultTag")}</Tag>
          ) : null}
          {activeView?.visibility === "hidden" ? (
            <Tag color="orange">{t("admin.dataViews.visibility.hidden")}</Tag>
          ) : null}
          {activeView && searchableFields.length > 0 ? (
            <Input
              value={model.search}
              allowClear
              style={{ width: 200 }}
              aria-label={t("admin.dataViews.searchPlaceholder", {
                fields: searchableFields.join(", "),
              })}
              placeholder={t("admin.dataViews.searchPlaceholder", {
                fields: searchableFields.join(", "),
              })}
              onChange={(event) => dispatch({ type: "SearchChanged", value: event.target.value })}
              data-testid="data-views-search"
            />
          ) : null}
          {activeView && addableFields.length > 0 ? (
            <Select
              key={`add-field-${visibleFields.length}`}
              value={undefined}
              aria-label={t("admin.dataViews.addField", { count: addableFields.length })}
              placeholder={t("admin.dataViews.addField", { count: addableFields.length })}
              style={{ width: 170 }}
              data-testid="data-views-add-field"
              options={addableFields.map((field) => ({ value: field, label: field }))}
              onChange={(value: string) => dispatch({ type: "AddField", view: activeView, field: String(value) })}
            />
          ) : null}
          <label className="inline-flex items-center gap-2 text-sm">
            <Switch
              checked={model.showHidden}
              aria-label={t("admin.dataViews.showHidden")}
              onChange={(checked: boolean) => dispatch({ type: "ShowHiddenToggled", checked })}
              data-testid="data-views-show-hidden"
            />
            {t("admin.dataViews.showHidden")}
          </label>
          {activeFilters.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1 text-xs">
              <span className="text-muted-foreground">{t("admin.dataViews.filtersLabel")}</span>
              {activeFilters.map(([key, value]) => (
                <Tag key={key}>
                  <code>{key}</code>={value}
                </Tag>
              ))}
            </span>
          ) : null}
          <span
            className="ml-auto text-xs text-muted-foreground"
            data-testid="data-views-summary"
          >
            {t("admin.dataViews.summary", {
              rows: rowCount,
              columns: visibleFields.length,
              searchable: searchableFields.length,
            })}
            {activeFilters.length > 0
              ? ` · ${t("admin.dataViews.activeFilters", { count: activeFilters.length })}`
              : ""}
          </span>
        </div>

        {viewState.viewsError ? (
          <div role="alert" data-testid="data-views-list-error" className="text-sm text-destructive">
            {t("admin.dataViews.loadError")}
          </div>
        ) : viewState.viewsLoading ? (
          <Skeleton active />
        ) : views.length === 0 ? (
          <Empty description={t("admin.dataViews.empty")} />
        ) : (
          <>
            {activeView && activeView.view_type !== "grid" ? (
              <Typography.Text
                type="secondary"
                className="block text-xs"
                data-testid="data-views-layout-note"
              >
                {t(`admin.dataViews.layoutNote.${activeView.view_type}`)}
              </Typography.Text>
            ) : null}
            {renderRows()}
          </>
        )}
      </div>

      <Drawer
        open={Boolean(model.viewEditor)}
        size={520}
        title={t(model.viewEditor?.mode === "edit" ? "admin.dataViews.editView" : "admin.dataViews.newView")}
        onClose={() => dispatch({ type: "CloseEditor" })}
        data-testid="data-views-editor"
      >
        {model.viewEditor ? (
          <div className="space-y-4">
            <Tag>{t(`admin.dataViews.source.${model.source}`)}</Tag>
            <label className="block text-sm">
              {t("admin.dataViews.name")}
              <Input
                value={model.viewEditor.draft.name}
                placeholder={t("admin.dataViews.namePlaceholder")}
                onChange={(event) => patchDraft({ name: event.target.value })}
                data-testid="data-views-name"
              />
            </label>

            <div className="text-sm">
              {t("admin.dataViews.viewTypeLabel")}
              <p className="text-xs text-muted-foreground">{t("admin.dataViews.viewTypeHint")}</p>
              <Select
                value={model.viewEditor.draft.view_type}
                aria-label={t("admin.dataViews.viewTypeLabel")}
                options={DATA_VIEW_KIND_VALUES.map((value) => ({
                  value,
                  label: t(`admin.dataViews.viewType.${value}`),
                }))}
                onChange={(value: DataViewKind) => patchDraft({ view_type: value })}
                data-testid="data-views-view-type"
              />
            </div>

            <div className="text-sm">
              {t("admin.dataViews.visibilityLabel")}
              <p className="text-xs text-muted-foreground">
                {t("admin.dataViews.visibilityHint")}
              </p>
              <Select
                value={model.viewEditor.draft.visibility}
                aria-label={t("admin.dataViews.visibilityLabel")}
                options={DATA_VIEW_VISIBILITY_VALUES.map((value) => ({
                  value,
                  label: t(`admin.dataViews.visibility.${value}`),
                }))}
                onChange={(value: DataViewVisibility) => patchDraft({ visibility: value })}
                data-testid="data-views-visibility"
              />
            </div>

            <div className="text-sm">
              {t("admin.dataViews.filtersLabel")}
              <Space orientation="vertical">
                {model.viewEditor.draft.filter_rows.map((row, index) => (
                  <Space key={index}>
                    <Select
                      value={row.key}
                      aria-label={t("admin.dataViews.filterKey")}
                      options={filterOptions}
                      onChange={(value: string) =>
                        patchDraft({
                          filter_rows: model.viewEditor!.draft.filter_rows.map((item, position) =>
                            position === index ? { ...item, key: value } : item,
                          ),
                        })
                      }
                    />
                    <Input
                      value={row.value}
                      aria-label={t("admin.dataViews.filterValue")}
                      placeholder={t("admin.dataViews.filterValue")}
                      onChange={(event) =>
                        patchDraft({
                          filter_rows: model.viewEditor!.draft.filter_rows.map((item, position) =>
                            position === index ? { ...item, value: event.target.value } : item,
                          ),
                        })
                      }
                    />
                    <Button
                      size="small"
                      type="text"
                      danger
                      aria-label={t("admin.dataViews.removeFilter")}
                      onClick={() =>
                        patchDraft({
                          filter_rows: model.viewEditor!.draft.filter_rows.filter(
                            (_, position) => position !== index,
                          ),
                        })
                      }
                    >
                      ×
                    </Button>
                  </Space>
                ))}
                <Button
                  size="small"
                  onClick={() =>
                    patchDraft({
                      filter_rows: [
                        ...model.viewEditor!.draft.filter_rows,
                        { key: sourceInfo?.filter_fields[0] ?? "", value: "" },
                      ],
                    })
                  }
                >
                  + {t("admin.dataViews.addFilter")}
                </Button>
              </Space>
            </div>

            <Space wrap>
              <label className="block text-sm">
                {t("admin.dataViews.sortField")}
                <Select
                  value={model.viewEditor.draft.sort_field ?? ""}
                  aria-label={t("admin.dataViews.sortField")}
                  options={[{ value: "", label: t("admin.dataViews.none") }, ...fieldOptions]}
                  onChange={(value: string) =>
                    patchDraft({
                      sort_field: value || null,
                      sort_dir: value ? model.viewEditor!.draft.sort_dir ?? "asc" : null,
                    })
                  }
                />
              </label>
              <label className="block text-sm">
                {t("admin.dataViews.sortDirection")}
                <Select
                  value={model.viewEditor.draft.sort_dir ?? ""}
                  aria-label={t("admin.dataViews.sortDirection")}
                  options={[
                    { value: "", label: t("admin.dataViews.none") },
                    { value: "asc", label: t("admin.dataViews.asc") },
                    { value: "desc", label: t("admin.dataViews.desc") },
                  ]}
                  onChange={(value: string) =>
                    patchDraft({ sort_dir: (value || null) as DataViewSortDir | null })
                  }
                />
              </label>
            </Space>

            <Space wrap>
              <label className="block text-sm">
                {t("admin.dataViews.groupField")}
                <Select
                  value={model.viewEditor.draft.group_field ?? ""}
                  aria-label={t("admin.dataViews.groupField")}
                  options={[{ value: "", label: t("admin.dataViews.none") }, ...fieldOptions]}
                  onChange={(value: string) => patchDraft({ group_field: value || null })}
                />
              </label>
              <label className="block text-sm">
                {t("admin.dataViews.titleField")}
                <Select
                  value={model.viewEditor.draft.title_field ?? ""}
                  aria-label={t("admin.dataViews.titleField")}
                  options={[{ value: "", label: t("admin.dataViews.none") }, ...fieldOptions]}
                  onChange={(value: string) => patchDraft({ title_field: value || null })}
                />
              </label>
            </Space>

            <Space wrap>
              <label className="block text-sm">
                {t("admin.dataViews.pageSize")}
                <InputNumber
                  value={model.viewEditor.draft.page_size}
                  min={5}
                  max={200}
                  onChange={(value) => {
                    const next = typeof value === "number" ? value : 25;
                    patchDraft({ page_size: next });
                  }}
                />
              </label>
              <label className="block text-sm">
                {t("admin.dataViews.defaultTag")}
                <Switch
                  checked={model.viewEditor.draft.is_default}
                  aria-label={t("admin.dataViews.defaultTag")}
                  onChange={(checked) => patchDraft({ is_default: checked })}
                />
              </label>
            </Space>

            <label className="block text-sm">
              {t("admin.dataViews.notes")}
              <Input.TextArea
                value={model.viewEditor.draft.notes}
                onChange={(event) => patchDraft({ notes: event.target.value })}
              />
            </label>

            {issueKey ? (
              <Alert
                type="warning"
                showIcon
                title={t(`admin.dataViews.issue.${issueKey}`)}
                data-testid="data-views-draft-issue"
              />
            ) : null}
            {model.saveError ? (
              <div role="alert" data-testid="data-views-save-error" className="text-sm text-destructive">
                {t("admin.dataViews.saveFailed", {
                  reason: model.saveError,
                  defaultValue: "Could not save the view: {{reason}}",
                })}
              </div>
            ) : null}

            <Space>
              <Button
                type="primary"
                loading={viewState.saving}
                disabled={Boolean(issueKey)}
                onClick={() => dispatch({ type: "SubmitSave" })}
              >
                {t("common.save")}
              </Button>
              <Button onClick={() => dispatch({ type: "CloseEditor" })}>{t("common.cancel")}</Button>
            </Space>
          </div>
        ) : null}
      </Drawer>

      {model.deleteTarget ? (
        <ConfirmDialog
          open={Boolean(model.deleteTarget)}
          onOpenChange={(open) => {
            if (!open) dispatch({ type: "CancelDelete" });
          }}
          title={t("admin.dataViews.deleteTitle")}
          description={t("admin.dataViews.deleteConfirm", { name: model.deleteTarget.name })}
          confirmLabel={t("common.delete")}
          severity="destructive"
          onConfirm={() => {
            if (model.deleteTarget) dispatch({ type: "ConfirmDelete", view: model.deleteTarget });
          }}
          loading={viewState.deleting}
          error={
            model.deleteError ? (
              <span data-testid="data-views-delete-error">
                {t("admin.dataViews.saveFailed", {
                  reason: model.deleteError,
                  defaultValue: "Could not save the view: {{reason}}",
                })}
              </span>
            ) : null
          }
        />
      ) : null}
    </PageContainer>
  );
}
