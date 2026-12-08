// @vitest-environment jsdom
import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-i18next", async () => (await import("../test/mocks")).mockTranslation);
vi.mock("@/lib/antd", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement> & { onClear?: () => void }) => (
    <div>
      <input {...props} />
      <button type="button" onClick={props.onClear}>clear</button>
    </div>
  ),
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{props.children}</button>
  ),
}));

import { PortalSearchBox } from "./portal-search-box";

beforeEach(() => navigate.mockReset());

describe("PortalSearchBox", () => {
  it("submits a trimmed identifier through the shareable search route", () => {
    render(<PortalSearchBox />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Glyma.01G000100  " } });
    fireEvent.click(screen.getByTestId("portal-search-box-submit"));
    expect(navigate).toHaveBeenCalledWith({ to: "/search", search: { q: "Glyma.01G000100" } });
  });

  it("supports native form submission and clearing without losing the helper text", () => {
    render(<PortalSearchBox defaultValue="Glyma.01G000100" />);
    expect(screen.getByText(/Supports gene IDs/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "clear" }));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
    fireEvent.submit(screen.getByRole("search"));
    expect(navigate).toHaveBeenCalledWith({ to: "/search", search: { q: undefined } });
  });
});
