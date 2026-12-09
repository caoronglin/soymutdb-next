// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async () => (await import("../../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", async () => (await import("../../test/antd-double")));
vi.mock("../../lib/auth-context", () => ({
  useAuth: () => ({ user: { effectiveRoles: ["administrator"] } }),
}));

const api = vi.hoisted(() => ({
  users: vi.fn(),
  overview: vi.fn(),
  seedRequests: vi.fn(),
  seedInventory: vi.fn(),
  tokens: vi.fn(),
  tokenCreate: vi.fn(),
  storageOverview: vi.fn(),
  storageObjects: vi.fn(),
  storageBackups: vi.fn(),
}));
vi.mock("@soymutdb/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@soymutdb/api-client")>();
  return {
    ...actual,
    adminGovernanceApi: {
      ...actual.adminGovernanceApi,
      iamUsers: api.users,
      iamOverview: api.overview,
      seedRequests: api.seedRequests,
      seedInventory: api.seedInventory,
      tokens: api.tokens,
      createToken: api.tokenCreate,
      storageOverview: api.storageOverview,
      storageObjects: api.storageObjects,
      storageBackups: api.storageBackups,
    },
  };
});
const { IamPage, SeedApprovalsPage, TokensPage, StoragePage } = await import("./index");

beforeEach(() => {
  api.users.mockReset();
  api.overview.mockReset();
  api.seedRequests.mockReset();
  api.seedInventory.mockReset();
  api.tokens.mockReset();
  api.tokenCreate.mockReset();
  api.storageOverview.mockReset();
  api.storageObjects.mockReset();
  api.storageBackups.mockReset();
});

function renderNode(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe("IAM governance states", () => {
  it("shows loading skeletons and em dashes rather than zero counters", () => {
    api.users.mockReturnValue(new Promise(() => {}));
    api.overview.mockReturnValue(new Promise(() => {}));
    renderNode(<IamPage />);
    expect(screen.getByRole("status", { name: "common.loading" })).toBeTruthy();
    expect(screen.getAllByTestId("statistic-value").every((node) => node.textContent === "—")).toBe(true);
  });

  it("names a failed load and retries the same query", async () => {
    api.users.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ items: [], total: 0 });
    api.overview.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
      users_total: 0, users_active: 0, users_locked: 0, roles: [], organizations: [],
    });
    renderNode(<IamPage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    await waitFor(() => expect(api.users).toHaveBeenCalledTimes(2));
  });

  it("renders actions column header and IAM row controls cleanly", async () => {
    api.users.mockResolvedValue({
      items: [{ id: "u-1", username: "alice", email: "a@b.c", role: "viewer", effective_roles: ["viewer"], is_active: true, is_superuser: false }],
      total: 1,
    });
    api.overview.mockResolvedValue({ users_total: 1, users_active: 1, users_locked: 0, roles: ["viewer"], organizations: [] });
    renderNode(<IamPage />);
    expect(await screen.findByRole("button", { name: "admin.governance.editRole" })).toBeTruthy();
    expect(screen.getByText("admin.governance.columns.actions")).toBeTruthy();
    expect(screen.getByRole("button", { name: "admin.governance.resetPassword" })).toBeTruthy();
  });
});

describe("Seed, Token, and Storage governance views", () => {
  it("renders seed inventory table alongside requests", async () => {
    api.seedRequests.mockResolvedValue({ items: [], total: 0, pending: 0 });
    api.seedInventory.mockResolvedValue({
      items: [{ id: "inv-1", mutant_line: "WM-01", seed_lot: "LOT-2026", quantity_grams: 45, location: "Vault-A", viability_pct: 96 }],
      total: 1,
    });
    renderNode(<SeedApprovalsPage />);
    expect(await screen.findByText("LOT-2026")).toBeTruthy();
    expect(screen.getByText("Vault-A")).toBeTruthy();
  });

  it("renders token scopes column and inactive revoked label", async () => {
    api.tokens.mockResolvedValue({
      items: [{ id: "tok-1", name: "ci-bot", prefix: "sm_ci", scopes: ["reads:public"], is_active: false, created_at: "2026-01-01", expires_at: null, last_used_at: null }],
      total: 1,
    });
    renderNode(<TokensPage />);
    expect(await screen.findByText("reads:public")).toBeTruthy();
    expect(screen.getByText("admin.governance.revoked")).toBeTruthy();
  });

  it("renders storage backups table", async () => {
    api.storageOverview.mockResolvedValue({
      object_store_reachable: true,
      object_store_detail: "ok",
      assets_total: 1,
      assets_ready: 1,
      assets_archived: 0,
      total_bytes: 2048,
      datasets_total: 1,
      provenance_rows: 1,
    });
    api.storageObjects.mockResolvedValue({ items: [], total: 0, total_bytes: 0 });
    api.storageBackups.mockResolvedValue({
      configured: true,
      detail: "ok",
      items: [{ id: "bk-9", created_at: "2026-12-01", size_bytes: 1024, status: "completed" }],
    });
    renderNode(<StoragePage />);
    expect(await screen.findByText("bk-9")).toBeTruthy();
  });
});
