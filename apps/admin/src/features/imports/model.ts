export interface ImportsModel {
  searchDraft: string;
}

export interface ImportsFlags {
  initialSearch: string;
}

export type ImportsMsg =
  | { type: "SearchInputChanged"; value: string }
  | { type: "PageChanged"; page: number }
  | { type: "SyncSearchFromStore"; value: string };

export type ImportsEffect =
  | { type: "ApplyImportSearch"; search: string; page: number }
  | { type: "SetImportPage"; page: number };

export interface ImportsStatsSummary {
  total: number;
  running: number;
  completed: number;
  failed: number;
}

export interface ImportsViewState<
  TTask extends { id: string | number } = { id: string | number },
  TModel = unknown,
  TColumn = unknown,
> {
  newImportHref: string;
  capabilitiesPending: boolean;
  capabilitiesError: boolean;
  capabilitiesSuccess: boolean;
  moduleImportDisabled: boolean;
  isError: boolean;
  isLoading: boolean;
  hasData: boolean;
  stats: ImportsStatsSummary;
  search: string;
  taskListState: string;
  tasks: TTask[];
  page: number;
  total: number;
  columns: TColumn[];
  taskModel: TModel;
}
