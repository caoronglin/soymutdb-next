import { describe, expect, it } from "vitest";
import { summarizeImportPage } from "./import-task-stats";

describe("import page statistics", () => {
  it("keeps the filtered total separate from visible status counts", () => {
    expect(summarizeImportPage([
      { status: "uploading" }, { status: "validating" }, { status: "ingesting" },
      { status: "failed" }, { status: "ready" }, { status: "published" },
      { status: "rolled_back" }, { status: "unknown" },
    ], 200)).toEqual({ total: 200, running: 3, failed: 1, completed: 2 });
  });

  it("does not invent counts for tasks on another page", () => {
    expect(summarizeImportPage([], 100)).toEqual({
      total: 100, running: 0, failed: 0, completed: 0,
    });
  });
});
