import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CountValue } from "./count-value";

describe("CountValue", () => {
  it("renders a reported count", () => {
    render(<CountValue value={1234} />);
    // Locale formatting is the point: the readout is a number, not a raw field.
    expect(screen.getByText((1234).toLocaleString())).toBeTruthy();
  });

  it("renders an em dash when the API did not report the count", () => {
    render(<CountValue value={null} />);
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("treats an absent value as unknown rather than zero", () => {
    render(<CountValue />);
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("labels the unknown state for assistive technology", () => {
    render(<CountValue value={null} />);
    // The glyph alone is ambiguous, so it carries an accessible name. This
    // asserts the name is present and identical to the tooltip; which language
    // it renders in is the i18n suite's business, not this component's.
    const dash = screen.getByText("—");
    const label = dash.getAttribute("aria-label");
    expect(label).toBeTruthy();
    expect(label).toBe(dash.getAttribute("title"));
    expect(label).not.toBe("—");
  });

  it("renders a measured zero as zero", () => {
    // The distinction matters: a real zero is a measurement.
    render(<CountValue value={0} />);
    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.queryByText("—")).toBeNull();
  });
});
