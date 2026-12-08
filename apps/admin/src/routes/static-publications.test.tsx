// @vitest-environment jsdom
import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async () => (await import("../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", async () => (await import("../test/antd-double")));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: { effectiveRoles: ["administrator"] } }),
}));

const api = vi.hoisted(() => ({
  targets: vi.fn(),
  releases: vi.fn(),
  publications: vi.fn(),
  detail: vi.fn(),
  request: vi.fn(),
  rollback: vi.fn(),
}));

vi.mock("@soymutdb/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@soymutdb/api-client")>();
  return {
    ...actual,
    getAdminReleases: api.releases,
    listStaticPublicationTargets: api.targets,
    listStaticPublications: api.publications,
    getStaticPublication: api.detail,
    requestStaticPublication: api.request,
    rollbackStaticPublication: api.rollback,
  };
});

const StaticPublicationsPage = (await import("./static-publications")).default;

const PUBLICATION = {
  id: 3,
  publication_id: 3,
  target: "local",
  status: "published",
  release_id: 7,
  page_definition_version: null,
  manifest_digest: "a".repeat(64),
  artifact_url: "/opt/soymutdb/current",
  build_artifact_url: "file:///opt/soymutdb/releases/7/digest.tar.gz",
  remote_id: "deployment-3",
  previous_publication_id: 2,
  superseded_by_publication_id: null,
  error_message: null,
  requested_by: "admin",
  rollback_status: null,
  is_live: true,
  created_at: "2026-11-25T12:00:00Z",
  updated_at: "2026-11-25T12:01:00Z",
};

beforeEach(() => {
  api.targets.mockReset().mockResolvedValue({
    items: [{ target: "local", description: "Local immutable deployment", is_configured: true }],
  });
  api.releases.mockReset().mockResolvedValue([
    { id: "7", version: "v5.0.0", name: "Soybean v5", status: "published" },
  ]);
  api.publications.mockReset().mockResolvedValue({
    items: [PUBLICATION],
    total: 1,
    page: 1,
    page_size: 100,
  });
  api.request.mockReset().mockResolvedValue(PUBLICATION);
  api.detail.mockReset().mockResolvedValue(PUBLICATION);
  api.rollback.mockReset().mockResolvedValue({
    ...PUBLICATION,
    rollback_status: "requested",
  });
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <StaticPublicationsPage />
    </QueryClientProvider>,
  );
}

describe("static publication console", () => {
  it("shows measured target and publication state", async () => {
    renderPage();
    expect(await screen.findByTestId("publication-detail-3")).toBeInTheDocument();
    expect(screen.getByText("Local immutable deployment")).toBeInTheDocument();
    expect(screen.getByText("published")).toBeInTheDocument();
  });

  it("requests a published release with a real immutable artifact", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("publication-request-open"));
    fireEvent.change(screen.getByTestId("publication-request-release"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByTestId("publication-request-artifact"), {
      target: { value: "file:///opt/soymutdb/releases/7/digest.tar.gz" },
    });
    fireEvent.click(screen.getByTestId("publication-request-submit"));

    await waitFor(() =>
      expect(api.request).toHaveBeenCalledWith({
        target: "local",
        release_id: 7,
        page_definition_version: null,
        build_artifact_url: "file:///opt/soymutdb/releases/7/digest.tar.gz",
      }),
    );
  });

  it("opens the deployment evidence and rolls back with a reason", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("publication-detail-3"));
    expect(await screen.findByText("a".repeat(64))).toBeInTheDocument();
    expect(api.detail).toHaveBeenCalledWith(3);
    expect(screen.getByText("Live deployment")).toBeInTheDocument();
    expect(screen.getByText("Rollback status")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("publication-rollback-3"));
    fireEvent.change(screen.getByTestId("publication-rollback-reason"), {
      target: { value: "broken static output" },
    });
    fireEvent.click(screen.getByTestId("publication-rollback-submit"));
    await waitFor(() => expect(api.rollback).toHaveBeenCalledWith(3, "broken static output"));
  });

  it("does not offer rollback for historical or pending publications", async () => {
    api.publications.mockResolvedValue({
      items: [
        { ...PUBLICATION, is_live: false },
        { ...PUBLICATION, id: 4, publication_id: 4, rollback_status: "requested" },
      ],
      total: 2,
      page: 1,
      page_size: 100,
    });
    renderPage();
    expect(await screen.findByTestId("publication-detail-3")).toBeInTheDocument();
    expect(screen.queryByTestId("publication-rollback-3")).toBeNull();
    expect(screen.queryByTestId("publication-rollback-4")).toBeNull();
  });

  it("rejects invalid page versions and artifact URLs before requesting", async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId("publication-request-open"));
    fireEvent.change(screen.getByTestId("publication-request-release"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByTestId("publication-request-page-version"), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByTestId("publication-request-artifact"), {
      target: { value: "ftp://example.invalid/release.tar.gz" },
    });
    expect(screen.getByTestId("publication-request-submit")).toBeDisabled();
    expect(api.request).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("publication-request-page-version"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByTestId("publication-request-artifact"), {
      target: { value: "https://objects.example/releases/7/digest.tar.gz" },
    });
    expect(screen.getByTestId("publication-request-submit")).toBeEnabled();
  });

  it("does not offer a request when no target is configured", async () => {
    api.targets.mockResolvedValue({ items: [] });
    renderPage();
    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent("No publication target is configured.");
    fireEvent.click(screen.getByTestId("publication-request-open"));
    expect(screen.getByTestId("publication-request-submit")).toBeDisabled();
  });

  it("disables rollback with an explanatory tooltip on remote targets without rollback support", async () => {
    api.targets.mockResolvedValue({
      items: [
        { target: "local", description: "Local immutable deployment", is_configured: true, supports_rollback: true },
        { target: "github_pages", description: "GitHub Pages", is_configured: true, supports_rollback: false },
        { target: "cloudflare_pages", description: "Cloudflare Pages", is_configured: true, supports_rollback: false },
      ],
    });
    api.publications.mockResolvedValue({
      items: [
        { ...PUBLICATION, id: 3, publication_id: 3, target: "local" },
        { ...PUBLICATION, id: 4, publication_id: 4, target: "github_pages" },
        { ...PUBLICATION, id: 5, publication_id: 5, target: "cloudflare_pages" },
      ],
      total: 3,
      page: 1,
      page_size: 100,
    });
    renderPage();
    expect(await screen.findByTestId("publication-rollback-3")).toBeEnabled();
    const githubBtn = screen.getByTestId("publication-rollback-4");
    const cfBtn = screen.getByTestId("publication-rollback-5");
    expect(githubBtn).toBeDisabled();
    expect(cfBtn).toBeDisabled();
    expect(githubBtn.getAttribute("title")).toContain("do not support rollback");
    expect(cfBtn.getAttribute("title")).toContain("do not support rollback");
  });
});
