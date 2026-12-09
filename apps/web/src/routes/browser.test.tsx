import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTranslation as getMockTranslation } from "react-i18next";

const runtime = vi.hoisted(() => ({
  search: {
    assembly: "Wm82.a4.v1",
    locus: "chr06:12000000-18000000",
    release: "4",
    tracks: undefined as string[] | undefined,
  },
  navigate: vi.fn(),
  reanalyze: vi.fn(),
  listAssemblies: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => runtime.search }),
  useNavigate: () => runtime.navigate,
}));

vi.mock("react-i18next", () => {
  const translation = { t: (key: string) => key };
  return { useTranslation: () => translation };
});

vi.mock("@soymutdb/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@soymutdb/api-client")>();
  return {
    ...actual,
    reanalyzeGenomeSnpIndex: runtime.reanalyze,
    listAssemblies: runtime.listAssemblies,
  };
});

vi.mock("../components/route-motion", () => ({
  FadeUp: ({ children }: { children: React.ReactNode }) => children,
}));

import { Route } from "./browser";

const Page = (Route.options as { component: React.ComponentType }).component;

function mountPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  runtime.search = {
    assembly: "Wm82.a4.v1",
    locus: "chr06:12000000-18000000",
    release: "4",
    tracks: undefined,
  };
  runtime.navigate.mockReset();
  runtime.reanalyze.mockReset().mockRejectedValue(new Error("offline fallback"));
  runtime.listAssemblies.mockReset().mockResolvedValue([]);
});

afterEach(cleanup);

describe("native genome workbench /browser route", () => {
  it("keeps the mocked translator identical across hook calls", () => {
    expect(getMockTranslation().t).toBe(getMockTranslation().t);
  });

  it("renders the native workbench inline without any JBrowse iframe", () => {
    mountPage();
    const wb = screen.getByTestId("genome-workbench");
    expect(wb).toBeTruthy();
    expect(wb.getAttribute("data-assembly")).toBe("Wm82.a4.v1");
    expect(wb.getAttribute("data-release")).toBe("4");
    expect(screen.queryByTestId("browser-iframe")).toBeNull();
    expect(screen.getByTestId("browser-ready")).toBeTruthy();
  });

  it("updates new-tab link and release context when URL search changes", () => {
    const { rerender } = mountPage();
    runtime.search = { ...runtime.search, release: "9" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={qc}>
        <Page />
      </QueryClientProvider>,
    );
    const link = screen.getByTestId("browser-open-new-tab");
    expect(new URL(link.getAttribute("href")!).searchParams.get("release")).toBe("9");
    expect(screen.getByTestId("genome-workbench").getAttribute("data-release")).toBe("9");
  });

  it("navigates via the locus search input and updates the URL", () => {
    mountPage();
    const input = screen.getByTestId("browser-locus-input");
    fireEvent.change(input, { target: { value: "chr10:34000000-38000000" } });
    fireEvent.submit(input.closest("form")!);
    expect(runtime.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/browser",
        replace: true,
        search: expect.objectContaining({ locus: "chr10:34000000-38000000" }),
      }),
    );
  });

  it("renders assembly picker context gate when assembly or release is missing", async () => {
    runtime.search = { assembly: "", locus: "", release: "", tracks: undefined };
    runtime.listAssemblies.mockResolvedValue([
      { id: 1, name: "Wm82.a6.v1", species: "Glycine max", release_id: 7 },
    ]);
    mountPage();
    expect(screen.getByTestId("browser-missing-context")).toBeTruthy();
    expect(screen.queryByTestId("genome-workbench")).toBeNull();
  });
});
