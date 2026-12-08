// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async () => (await import("../../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", async () => (await import("../../test/antd-double")));
vi.mock("../../lib/auth-context", () => ({
  useAuth: () => ({ user: { effectiveRoles: ["administrator"] } }),
}));

const api = vi.hoisted(() => ({ users: vi.fn(), overview: vi.fn() }));
vi.mock("@soymutdb/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@soymutdb/api-client")>();
  return {
    ...actual,
    adminGovernanceApi: { ...actual.adminGovernanceApi, iamUsers: api.users, iamOverview: api.overview },
  };
});
const { IamPage } = await import("./index");

beforeEach(() => {
  api.users.mockReset();
  api.overview.mockReset();
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><IamPage /></QueryClientProvider>);
}

describe("IAM governance states", () => {
  it("shows loading skeletons and em dashes rather than zero counters", () => {
    api.users.mockReturnValue(new Promise(() => {}));
    api.overview.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("status", { name: "common.loading" })).toBeTruthy();
    expect(screen.getAllByTestId("statistic-value").every((node) => node.textContent === "—")).toBe(true);
  });

  it("names a failed load and retries the same query", async () => {
    api.users.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ items: [], total: 0 });
    api.overview.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
      users_total: 0, users_active: 0, users_locked: 0, roles: [], organizations: [],
    });
    renderPage();
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    await waitFor(() => expect(api.users).toHaveBeenCalledTimes(2));
  });
});
