// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async () => (await import("../../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", async () => (await import("../../test/antd-double")));

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@soymutdb/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@soymutdb/api-client")>();
  return { ...actual, http: { get: api.get, put: api.put } };
});
const { messageCalls } = await import("../../test/antd-double");
const { AppearanceSettingsForm } = await import("./appearance-form");

beforeEach(() => {
  messageCalls.length = 0;
  api.get.mockReset().mockResolvedValue({
    primaryColor: "#2f6f4f",
    siteName: "SoyMutDB",
    siteDescription: "Soybean mutant database",
  });
  api.put.mockReset().mockResolvedValue({});
});

function renderForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><AppearanceSettingsForm /></QueryClientProvider>);
}

describe("appearance settings", () => {
  it("disables save until a field changes and reset restores the saved state", async () => {
    renderForm();
    const name = await screen.findByDisplayValue("SoyMutDB");
    const save = screen.getByRole("button", { name: "Save appearance" });
    expect(save).toBeDisabled();
    fireEvent.change(name, { target: { value: "SoyMutDB preview" } });
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Reset changes" }));
    expect(name).toHaveValue("SoyMutDB");
    expect(save).toBeDisabled();
  });

  it("associates site identity labels with their controls", async () => {
    renderForm();
    expect(await screen.findByLabelText("Site Name")).toHaveValue("SoyMutDB");
    expect(screen.getByLabelText("Site Description")).toHaveValue(
      "Soybean mutant database",
    );
  });

  it("saves the edited identity and reports success through the app feedback boundary", async () => {
    renderForm();
    fireEvent.change(await screen.findByDisplayValue("SoyMutDB"), { target: { value: "SoyMutDB v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save appearance" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put.mock.calls[0][1].json).toMatchObject({
      primaryColor: "#2f6f4f",
      siteName: "SoyMutDB v2",
      siteDescription: "Soybean mutant database",
    });
    await waitFor(() => expect(messageCalls.some((call) => call.level === "success")).toBe(true));
    expect(screen.getByTestId("appearance-save-success")).toHaveAttribute("role", "status");
  });

  it("keeps a failed save visible in an inline alert", async () => {
    api.put.mockRejectedValueOnce(new Error("write rejected"));
    renderForm();
    fireEvent.change(await screen.findByDisplayValue("SoyMutDB"), { target: { value: "SoyMutDB v2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save appearance" }));
    const alert = await screen.findByTestId("appearance-save-error");
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveTextContent("Unable to save appearance settings.");
  });
});
