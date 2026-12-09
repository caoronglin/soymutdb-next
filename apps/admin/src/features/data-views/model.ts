export type DataViewSource = "genes" | "variants" | "mutant_lines";
export type DataViewKind = "grid" | "kanban" | "gallery";
export type DataViewVisibility = "visible" | "hidden";
export type DataViewSortDir = "asc" | "desc";

export const DATA_VIEW_SOURCE_VALUES: readonly DataViewSource[] = ["genes", "variants", "mutant_lines"];
export const DATA_VIEW_KIND_VALUES: readonly DataViewKind[] = ["grid", "kanban", "gallery"];
export const DATA_VIEW_VISIBILITY_VALUES: readonly DataViewVisibility[] = [
  "visible",
  "hidden",
];

export type Row = Record<string, unknown>;

export interface DataViewRecord {
  id: number;
  name: string;
  source: DataViewSource;
  view_type: DataViewKind;
  visibility: DataViewVisibility;
  visible_fields: string[];
  searchable_fields: string[];
  filters: Record<string, string>;
  sort_field: string | null;
  sort_dir: DataViewSortDir | null;
  group_field: string | null;
  title_field: string | null;
  page_size: number;
  is_default: boolean;
  notes: string | null;
}

export interface DataViewSourceInfo {
  source: DataViewSource;
  fields: string[];
  default_fields: string[];
  filter_fields: string[];
}

export interface AdminDataViewList {
  items: DataViewRecord[];
  total: number;
}

export interface ViewDraft {
  name: string;
  view_type: DataViewKind;
  visibility: DataViewVisibility;
  filter_rows: Array<{ key: string; value: string }>;
  sort_field: string | null;
  sort_dir: DataViewSortDir | null;
  group_field: string | null;
  title_field: string | null;
  page_size: number;
  is_default: boolean;
  notes: string;
}

export interface ViewEditorState {
  mode: "create" | "edit";
  viewId: number | null;
  draft: ViewDraft;
}

export const ROW_IDENTITY_FIELD: Record<DataViewSource, string> = {
  genes: "gene_id",
  variants: "variant_id",
  mutant_lines: "public_id",
};

export function rowIdentityKey(source: DataViewSource, row: Row, index: number): string {
  return String(row[ROW_IDENTITY_FIELD[source]] ?? index);
}

export function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function searchableText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join(" ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function emptyDraft(): ViewDraft {
  return {
    name: "",
    view_type: "grid",
    visibility: "visible",
    filter_rows: [],
    sort_field: null,
    sort_dir: null,
    group_field: null,
    title_field: null,
    page_size: 25,
    is_default: false,
    notes: "",
  };
}

export function draftFromView(view: DataViewRecord): ViewDraft {
  return {
    name: view.name,
    view_type: view.view_type,
    visibility: view.visibility,
    filter_rows: Object.entries(view.filters).map(([key, value]) => ({ key, value })),
    sort_field: view.sort_field,
    sort_dir: view.sort_dir,
    group_field: view.group_field,
    title_field: view.title_field,
    page_size: view.page_size,
    is_default: view.is_default,
    notes: view.notes ?? "",
  };
}

export function draftFilters(draft: ViewDraft): Record<string, string> {
  const filters: Record<string, string> = {};
  for (const row of draft.filter_rows) {
    if (!row.key || !row.value.trim()) continue;
    filters[row.key] = row.value.trim();
  }
  return filters;
}

export function draftIssueKey(draft: ViewDraft): string | null {
  if (!draft.name.trim()) return "name";
  if (draft.view_type === "kanban" && !draft.group_field) return "group";
  if (draft.sort_dir && !draft.sort_field) return "sort";
  return null;
}

export function reorderFields(fields: readonly string[], from: number, to: number): string[] {
  const next = [...fields];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(to, 0, moved);
  return next;
}

export interface DataViewsModel {
  readonly source: DataViewSource;
  readonly activeViewId: number | null;
  readonly showHidden: boolean;
  readonly search: string;
  readonly page: number;
  readonly viewEditor: ViewEditorState | null;
  readonly deleteTarget: DataViewRecord | null;
  readonly deleteError: string | null;
  readonly saveError: string | null;
}

export type DataViewsMsg =
  | { type: "SourceChanged"; source: DataViewSource }
  | { type: "ActiveViewSelected"; viewId: number }
  | { type: "ActiveViewChanged"; viewId: number | null }
  | { type: "ShowHiddenToggled"; checked: boolean }
  | { type: "SearchChanged"; value: string }
  | { type: "PageChanged"; page: number }
  | { type: "StartCreate" }
  | { type: "StartEdit"; view: DataViewRecord }
  | { type: "CloseEditor" }
  | { type: "PatchDraft"; patch: Partial<ViewDraft> }
  | { type: "SubmitSave" }
  | { type: "SaveSucceeded"; view: DataViewRecord }
  | { type: "SaveFailed"; reason: string }
  | { type: "ToggleSearchableField"; view: DataViewRecord; field: string }
  | { type: "HideField"; view: DataViewRecord; field: string }
  | { type: "AddField"; view: DataViewRecord; field: string }
  | { type: "MoveField"; view: DataViewRecord; field: string; delta: number }
  | { type: "ReorderFields"; view: DataViewRecord; activeId: string; overId: string }
  | { type: "SetDefaultView"; view: DataViewRecord }
  | { type: "SetDefaultSucceeded"; view: DataViewRecord }
  | { type: "RequestDelete"; view: DataViewRecord }
  | { type: "CancelDelete" }
  | { type: "ConfirmDelete"; view: DataViewRecord }
  | { type: "DeleteSucceeded" }
  | { type: "DeleteFailed"; reason: string };

export type DataViewsEffect =
  | {
      type: "ExecutePatchView";
      view: DataViewRecord;
      patch: Partial<Pick<DataViewRecord, "searchable_fields" | "visible_fields">>;
    }
  | { type: "ExecuteSaveView"; source: DataViewSource; editor: ViewEditorState }
  | { type: "ExecuteSetDefault"; view: DataViewRecord }
  | { type: "ExecuteDeleteView"; view: DataViewRecord };

export interface DataViewsViewState {
  views: DataViewRecord[];
  viewsLoading: boolean;
  viewsError: boolean;
  sourceInfo: DataViewSourceInfo | undefined;
  activeView: DataViewRecord | null;
  rows: Row[];
  rowsLoading: boolean;
  rowsError: boolean;
  hasMore: boolean;
  hasNextCursorPage: boolean;
  fetchingNextCursorPage: boolean;
  knownTotal: number | null;
  saving: boolean;
  settingDefault: boolean;
  deleting: boolean;
  onFetchNextCursorPage: () => void;
}
