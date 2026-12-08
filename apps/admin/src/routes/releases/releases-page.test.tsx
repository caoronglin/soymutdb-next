import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ReleasesPage from "../releases";

// The shared double, imported inside the factory: `vi.mock` is hoisted above
// the imports, so a factory closing over a top-level import hits the TDZ.
vi.mock("react-i18next", async () => (await import("../../test/mocks")).mockTranslation);
vi.mock("../../lib/auth-context", () => ({
  useAuth: () => ({ user: { effectiveRoles: auth.roles } }),
}));

/**
 * The antd facade is doubled; the page, its column definitions and its query
 * wiring are not. Each double renders what the page hands it — children,
 * `data-testid`, `color`, `disabled`, and one cell per column through the
 * column's own `render` — so every assertion below still exercises
 * `releases.tsx` rather than the double.
 */
vi.mock("@/lib/antd", () => {
  type Props = Record<string, unknown> & { children?: React.ReactNode };
  const testid = (props: Props) => props["data-testid"] as string | undefined;
  return {
    PageContainer: (props: Props) => (
      <section>
        <h1>{props.title as React.ReactNode}</h1>
        <p>{props.subTitle as React.ReactNode}</p>
        {props.extra as React.ReactNode}
        {props.children}
      </section>
    ),
    ProCard: (props: Props) => (
      <div data-testid={testid(props)} data-loading={String(Boolean(props.loading))}>
        {props.title as React.ReactNode}
        {props.children}
        {props.extra as React.ReactNode}
      </div>
    ),
    Alert: (props: Props) => (
      <div role="alert" data-testid={testid(props)}>
        {props.title as React.ReactNode}
        {props.description as React.ReactNode}
        {props.action as React.ReactNode}
      </div>
    ),
    Checkbox: (props: Props) => (
      <input
        type="checkbox"
        data-testid={testid(props)}
        checked={Boolean(props.checked)}
        disabled={Boolean(props.disabled)}
        onChange={props.onChange as React.ChangeEventHandler<HTMLInputElement>}
      />
    ),
    Skeleton: () => <div aria-busy="true" />,
    Modal: (props: Props) =>
      props.open === false ? null : (
        <div role="dialog" data-testid={testid(props)}>
          <div>{props.title as React.ReactNode}</div>
          {props.children as React.ReactNode}
          <div>{props.footer as React.ReactNode}</div>
        </div>
      ),
    Button: (props: Props) => (
      <button type="button" data-testid={testid(props)} disabled={Boolean(props.disabled) || Boolean(props.loading)} onClick={props.onClick as () => void}>
        {props.children}
      </button>
    ),
    Tag: (props: Props) => (
      <span data-color={props.color as string | undefined}>{props.children}</span>
    ),
    Space: (props: Props) => <div>{props.children}</div>,
    Input: Object.assign((props: Props) => (
      <input
        aria-label={props["aria-label"] as string | undefined}
        placeholder={props.placeholder as string | undefined}
        value={props.value as string | undefined}
        maxLength={props.maxLength as number | undefined}
        data-testid={testid(props)}
        onChange={props.onChange as React.ChangeEventHandler<HTMLInputElement>}
      />
    ), {
      TextArea: (props: Props) => (
        <textarea
          data-testid={testid(props)}
          value={props.value as string | undefined}
          maxLength={props.maxLength as number | undefined}
          onChange={props.onChange as React.ChangeEventHandler<HTMLTextAreaElement>}
        />
      ),
    }),
    Select: (props: Props) => {
      const options = props.options as Array<{ value: string; label: React.ReactNode }> | undefined;
      return (
        <select
          aria-label={props["aria-label"] as string | undefined}
          value={props.value as string | undefined}
          onChange={(event) => (props.onChange as (value: string) => void)?.(event.target.value)}
        >
          {options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    },
    Typography: {
      Text: (props: Props) => (
        <span data-code={String(Boolean(props.code))} data-text-type={props.type as string | undefined}>
          {props.children}
        </span>
      ),
      Title: (props: Props) => <h5>{props.children as React.ReactNode}</h5>,
    },
    Descriptions: (props: Props) => {
      const items = props.items as Array<{ key: string; label?: React.ReactNode; children?: React.ReactNode }> | undefined;
      return (
        <dl data-testid={testid(props)}>
          {items?.map((item) => (
            <React.Fragment key={item.key}>
              <dt>{item.label}</dt>
              <dd>{item.children}</dd>
            </React.Fragment>
          ))}
        </dl>
      );
    },
    ProTable: (props: Props) => {
      const columns = props.columns as Array<{ key?: string; render?: (value: unknown, row: Record<string, unknown>, index: number) => React.ReactNode }> | undefined;
      const dataSource = props.dataSource as Array<Record<string, unknown>> | undefined;
      const rowKey = (props.rowKey as string | undefined) ?? "id";
      return (
        <table>
          <tbody>
            {dataSource?.map((row, index) => (
              <tr key={String(row[rowKey])} data-testid="release-row">
                {columns?.map((column) => (
                  <td key={String(column.key)}>{column.render?.(row[String(column.key)], row, index)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    },
  };
});

const auth = vi.hoisted(() => ({ roles: ["administrator"] }));

const client = vi.hoisted(() => ({
  getAdminReleases: vi.fn(),
  getReleases: vi.fn(),
  getActiveRelease: vi.fn(),
  getAdminReleaseDetail: vi.fn(),
  getRelease: vi.fn(),
  listAdminReleaseDatasets: vi.fn(),
  createAdminRelease: vi.fn(),
  validateAdminRelease: vi.fn(),
  readyAdminRelease: vi.fn(),
  publishAdminRelease: vi.fn(),
  rollbackAdminRelease: vi.fn(),
  // Kept in the double on purpose: a regression that reintroduces the call
  // fails as an assertion ("must not be called") instead of a confusing
  // "not a function" crash inside the page.
  getReleaseProvenance: vi.fn(),
}));

vi.mock("@soymutdb/api-client", () => client);

const PUBLISHED = {
  id: "7",
  version: "v5.0.0",
  name: "Glycine max v5",
  description: "Soybean reference 5",
  variant_count: 1234,
  gene_count: 56,
  mutant_line_count: 7,
  status: "published",
  published_at: "2026-10-02T08:30:00Z",
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-10-02T08:30:00Z",
};

const DRAFT = {
  ...PUBLISHED,
  id: "3",
  version: "v5.1.0-rc1",
  status: "draft",
  published_at: null,
};

const READY = { ...DRAFT, id: "4", version: "v5.1.0-rc2", status: "ready" };

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ReleasesPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  auth.roles = ["administrator"];
  client.getAdminReleases.mockReset().mockResolvedValue([PUBLISHED, DRAFT, READY]);
  client.getActiveRelease
    .mockReset()
    .mockResolvedValue({ release_id: "7", version: "v5.0.0", published_at: "2026-10-02T08:30:00Z" });
  client.getAdminReleaseDetail.mockReset().mockResolvedValue({
    ...PUBLISHED,
    id: 7,
    assembly: "Wm82v5.0",
    manifest: { version: "v5.0.0", provenance: { source: "ci-run-1" } },
    readiness: { jbrowse: true, blast: true, downloads: true, api: true },
    active_release_id: 7,
    datasets: [{ id: 11, type: "genes", status: "ready", source_objects: [], provenance: {} }],
    audit_action: "release_published",
  });
  client.getRelease.mockReset().mockResolvedValue(PUBLISHED);
  client.getReleases.mockReset().mockResolvedValue([PUBLISHED]);
  client.listAdminReleaseDatasets.mockReset().mockResolvedValue({
    items: [{ id: 11, type: "genes", status: "ready", release_id: null, source_object_count: 1, created_at: null }],
    total: 1,
    page: 1,
    page_size: 200,
  });
  client.createAdminRelease.mockReset().mockResolvedValue(DRAFT);
  client.validateAdminRelease.mockReset().mockResolvedValue(DRAFT);
  client.readyAdminRelease.mockReset().mockResolvedValue(READY);
  client.publishAdminRelease.mockReset().mockResolvedValue(PUBLISHED);
  client.rollbackAdminRelease.mockReset().mockResolvedValue(PUBLISHED);
  client.getReleaseProvenance.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("admin release list contract", () => {
  it("requests the list without pagination the endpoint ignores", async () => {
    renderPage();
    await screen.findByTestId("releases-table");
    // `list_releases` accepts only `status`; `page`/`page_size` were sent and dropped.
    expect(client.getAdminReleases).toHaveBeenCalledWith();
  });

  it("renders the fields the API returns and badges the active release", async () => {
    renderPage();
    const rows = await screen.findAllByTestId("release-row");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("v5.0.0");
    expect(rows[0].textContent).toContain("Glycine max v5");
    // `published_at` is the release date. The old Assembly column had no field
    // behind it and rendered empty on every row.
    expect(rows[0].textContent).toContain("Oct 2, 2026");
    // `stableT` returns the key when a translation is missing, so `releases.active`
    // is what the badge reads here and in the app when the locale lacks the key.
    expect(screen.getByText("releases.active")).toBeTruthy();
    expect(rows[0].textContent).toContain("releases.active");
    expect(rows[1].textContent).not.toContain("releases.active");
    // An unpublished release has no date, and must not print a broken one.
    expect(rows[1].textContent).toContain("—");
  });

  it("reads the row action from a route the API serves, never the unserved provenance route", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("release-details-7"));
    await screen.findByTestId("release-detail-list");
    expect(client.getAdminReleaseDetail).toHaveBeenCalledWith("7");
    expect(client.getReleaseProvenance).not.toHaveBeenCalled();
    expect(screen.getByTestId("release-detail-heading").textContent).toContain("7");
    expect(screen.getByTestId("release-detail-list").textContent).toContain("Soybean reference 5");
    expect(screen.getByTestId("release-detail-list").textContent).toContain("Wm82v5.0");
    expect(screen.getByTestId("release-detail-list").textContent).toContain("ci-run-1");
  });

  it("uses public release reads and hides writes for non-administrators", async () => {
    auth.roles = ["curator"];
    renderPage();
    await screen.findByTestId("releases-table");
    expect(client.getReleases).toHaveBeenCalledWith();
    expect(client.getAdminReleases).not.toHaveBeenCalled();
    expect(screen.queryByTestId("release-create-open")).toBeNull();
    expect(screen.queryByTestId("release-validate-3")).toBeNull();
    fireEvent.click(screen.getByTestId("release-details-7"));
    await screen.findByTestId("release-detail-list");
    expect(client.getRelease).toHaveBeenCalledWith("7");
    expect(client.getAdminReleaseDetail).not.toHaveBeenCalled();
  });

  it("keeps the list readable when the active-release pointer fails", async () => {
    client.getActiveRelease.mockRejectedValue(new Error("no pointer"));
    renderPage();
    await screen.findByTestId("releases-table");
    expect(await screen.findByTestId("active-release-error")).toBeInTheDocument();
    expect(screen.getAllByTestId("release-row")).toHaveLength(3);
    expect(screen.queryByTestId("release-rollback-7")).toBeNull();
  });
});

describe("admin release lifecycle", () => {
  it("creates a draft from selected ready data sets", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("release-create-open"));
    fireEvent.change(await screen.findByTestId("release-create-version"), {
      target: { value: "v5.2.0" },
    });
    fireEvent.change(screen.getByTestId("release-create-name"), {
      target: { value: "Soybean v5.2" },
    });
    fireEvent.click(await screen.findByTestId("release-dataset-11"));
    fireEvent.click(screen.getByTestId("release-create-submit"));

    await waitFor(() =>
      expect(client.createAdminRelease).toHaveBeenCalledWith({
        version: "v5.2.0",
        name: "Soybean v5.2",
        description: null,
        assembly: null,
        data_set_ids: [11],
      }),
    );
  });

  it("disables already-assigned data sets and paginates the ready picker", async () => {
    client.listAdminReleaseDatasets.mockResolvedValue({
      items: [{ id: 11, type: "genes", status: "ready", release_id: 4, source_object_count: 1, created_at: null }],
      total: 51,
      page: 1,
      page_size: 50,
    });
    renderPage();
    fireEvent.click(await screen.findByTestId("release-create-open"));
    expect(await screen.findByTestId("release-dataset-11")).toBeDisabled();
    expect(screen.getByText("Already assigned to release #4")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("release-datasets-next"));
    await waitFor(() =>
      expect(client.listAdminReleaseDatasets).toHaveBeenCalledWith({
        status: "ready",
        page: 2,
        page_size: 50,
      }),
    );
  });

  it("validates a draft through the audited endpoint", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("release-validate-3"));
    await waitFor(() => expect(client.validateAdminRelease).toHaveBeenCalledWith("3"));
  });

  it("surfaces a rejected validation in the release row", async () => {
    client.validateAdminRelease.mockRejectedValueOnce(new Error("all data sets must be ready"));
    renderPage();
    fireEvent.click(await screen.findByTestId("release-validate-3"));
    expect(await screen.findByTestId("release-action-error")).toHaveTextContent(
      "all data sets must be ready",
    );
  });

  it("records all readiness evidence before marking a release ready", async () => {
    client.getAdminReleases.mockResolvedValue([
      PUBLISHED,
      { ...DRAFT, status: "validated" },
      READY,
    ]);
    renderPage();
    fireEvent.click(await screen.findByTestId("release-ready-3"));
    fireEvent.change(await screen.findByTestId("release-ready-manifest"), {
      target: {
        value: JSON.stringify({
          version: "v5.1.0-rc1",
          provenance: { source: "ci-run-42", digest: "abc" },
        }),
      },
    });
    for (const key of ["jbrowse", "blast", "downloads", "api"]) {
      fireEvent.click(await screen.findByTestId(`release-readiness-${key}`));
    }
    fireEvent.click(screen.getByTestId("release-ready-submit"));

    await waitFor(() =>
      expect(client.readyAdminRelease).toHaveBeenCalledWith("3", {
        manifest: {
          version: "v5.1.0-rc1",
          provenance: { source: "ci-run-42", digest: "abc" },
        },
        readiness: { jbrowse: true, blast: true, downloads: true, api: true },
      }),
    );
  });

  it("requires every readiness checkbox and resets evidence after cancel", async () => {
    client.getAdminReleases.mockResolvedValue([
      PUBLISHED,
      { ...DRAFT, status: "validated" },
      READY,
    ]);
    renderPage();
    fireEvent.click(await screen.findByTestId("release-ready-3"));
    expect(screen.getByTestId("release-ready-submit")).toBeDisabled();
    for (const key of ["jbrowse", "blast", "downloads"]) {
      fireEvent.click(screen.getByTestId(`release-readiness-${key}`));
    }
    expect(screen.getByTestId("release-ready-submit")).toBeDisabled();
    fireEvent.click(screen.getByTestId("release-readiness-api"));
    expect(screen.getByTestId("release-ready-submit")).toBeEnabled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "common.cancel" }));
    fireEvent.click(screen.getByTestId("release-ready-3"));
    expect(screen.getByTestId("release-readiness-jbrowse")).not.toBeChecked();
    expect(screen.getByTestId("release-ready-submit")).toBeDisabled();
  });

  it("rejects invalid manifest JSON without calling the readiness endpoint", async () => {
    client.getAdminReleases.mockResolvedValue([
      PUBLISHED,
      { ...DRAFT, status: "validated" },
      READY,
    ]);
    renderPage();
    fireEvent.click(await screen.findByTestId("release-ready-3"));
    for (const key of ["jbrowse", "blast", "downloads", "api"]) {
      fireEvent.click(screen.getByTestId(`release-readiness-${key}`));
    }
    fireEvent.change(screen.getByTestId("release-ready-manifest"), { target: { value: "{" } });
    fireEvent.click(screen.getByTestId("release-ready-submit"));
    expect(await screen.findByText("Manifest must be valid JSON.")).toBeInTheDocument();
    expect(client.readyAdminRelease).not.toHaveBeenCalled();
  });

  it("publishes a ready release only with a reason", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("release-publish-4"));
    expect(screen.getByTestId("release-reason-submit")).toBeDisabled();
    fireEvent.change(screen.getByTestId("release-reason"), {
      target: { value: "approved for public reads" },
    });
    fireEvent.click(screen.getByTestId("release-reason-submit"));
    await waitFor(() =>
      expect(client.publishAdminRelease).toHaveBeenCalledWith(
        "4",
        "approved for public reads",
      ),
    );
  });

  it("surfaces a rejected publish inside the reason dialog", async () => {
    client.publishAdminRelease.mockRejectedValueOnce(new Error("release is not ready"));
    renderPage();
    fireEvent.click(await screen.findByTestId("release-publish-4"));
    fireEvent.change(screen.getByTestId("release-reason"), { target: { value: "approved" } });
    fireEvent.click(screen.getByTestId("release-reason-submit"));
    expect(await screen.findByText("release is not ready")).toBeInTheDocument();
  });

  it("does not offer rollback for a published but inactive release", async () => {
    client.getAdminReleases.mockResolvedValue([
      PUBLISHED,
      { ...PUBLISHED, id: "8", version: "v5.0.1" },
    ]);
    renderPage();
    expect(await screen.findByTestId("release-rollback-7")).toBeInTheDocument();
    expect(screen.queryByTestId("release-rollback-8")).toBeNull();
  });

  it("rolls back the active release to the previous pointer", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("release-rollback-7"));
    fireEvent.change(screen.getByTestId("release-reason"), {
      target: { value: "regression in public reads" },
    });
    fireEvent.click(screen.getByTestId("release-reason-submit"));
    await waitFor(() =>
      expect(client.rollbackAdminRelease).toHaveBeenCalledWith(
        "7",
        "regression in public reads",
      ),
    );
  });
});

describe("admin release failure recovery", () => {
  it("recovers a failed release-detail request through the retry action", async () => {
    client.getAdminReleaseDetail.mockRejectedValueOnce(new Error("upstream 503"));
    renderPage();
    fireEvent.click(await screen.findByTestId("release-details-7"));

    await screen.findByTestId("release-detail-error");
    expect(client.getAdminReleaseDetail).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("release-detail-retry"));
    await screen.findByTestId("release-detail-list");
    expect(client.getAdminReleaseDetail).toHaveBeenCalledTimes(2);
  });

  it("recovers a failed list request through the retry action", async () => {
    client.getAdminReleases.mockRejectedValueOnce(new Error("upstream 503"));
    renderPage();

    await screen.findByTestId("releases-error");
    fireEvent.click(screen.getByTestId("releases-retry"));

    await screen.findByTestId("releases-table");
    await waitFor(() => expect(screen.getAllByTestId("release-row")).toHaveLength(3));
  });
});
