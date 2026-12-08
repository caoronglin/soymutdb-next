// @vitest-environment jsdom
import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async () => (await import("../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", async () => (await import("../test/antd-double")));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children?: React.ReactNode }) => <a href="/imports">{children}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock("../lib/dashboard", () => ({
  useDashboardData: () => ({
    homepage: { data: {}, isPending: false, isError: false, refetch: vi.fn() },
    stats: { data: {}, isPending: false, isError: false, refetch: vi.fn() },
    series: { data: {}, isPending: false, isError: false, refetch: vi.fn() },
    importThroughput: [],
    queryLatency: [],
    storageGrowth: [],
  }),
}));
vi.mock("../components/charts/import-throughput", () => ({ ImportThroughputChart: () => null }));
vi.mock("../components/charts/query-latency", () => ({ QueryLatencyChart: () => null }));
vi.mock("../components/charts/storage-growth", () => ({ StorageGrowthChart: () => null }));

import SystemOverviewPage from "./index";

describe("system overview metrics", () => {
  it("renders an em dash for missing measurements instead of fabricating zero", () => {
    render(<SystemOverviewPage />);
    const values = screen.getAllByTestId("statistic-value").map((node) => node.textContent);
    expect(values).toEqual(["—", "—", "—", "—", "—", "—", "—"]);
    expect(screen.queryByText("0 ms")).toBeNull();
  });
});
