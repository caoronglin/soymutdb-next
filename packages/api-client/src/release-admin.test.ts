import { beforeEach, describe, expect, it, vi } from "vitest";
import { http } from "./auth";
import {
  createAdminRelease,
  getAdminReleaseDetail,
  listAdminReleaseDatasets,
  publishAdminRelease,
  readyAdminRelease,
  rollbackAdminRelease,
  validateAdminRelease,
} from "./release-admin";

vi.mock("./auth", () => ({
  http: { get: vi.fn(), post: vi.fn() },
}));

const mockGet = vi.mocked(http.get);
const mockPost = vi.mocked(http.post);

describe("release administration client", () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
  });

  it("lists ready data sets through the coordinated auth transport", async () => {
    mockGet.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 50 });
    await listAdminReleaseDatasets({ status: "ready", page: 2, page_size: 25 });
    expect(mockGet).toHaveBeenCalledWith("/admin/releases/datasets", {
      params: { status: "ready", page: 2, page_size: 25 },
    });
  });

  it("creates and reads a release without exposing a bare persistence id", async () => {
    mockPost.mockResolvedValue({ id: 7 });
    mockGet.mockResolvedValue({ id: 7 });
    await createAdminRelease({
      version: "v5.1.0",
      name: "Soybean v5.1",
      description: null,
      assembly: "Wm82v5.1",
      data_set_ids: [11, 12],
    });
    await getAdminReleaseDetail(7);
    expect(mockPost).toHaveBeenCalledWith("/admin/releases", {
      json: {
        version: "v5.1.0",
        name: "Soybean v5.1",
        description: null,
        assembly: "Wm82v5.1",
        data_set_ids: [11, 12],
      },
    });
    expect(mockGet).toHaveBeenCalledWith("/admin/releases/7");
  });

  it("uses the audited lifecycle endpoints and explicit confirmation", async () => {
    mockPost.mockResolvedValue({ id: 7 });
    await validateAdminRelease("7");
    await readyAdminRelease("7", {
      manifest: { version: "v5.1.0", provenance: { source: "fixture" } },
      readiness: { jbrowse: true, blast: true, downloads: true, api: true },
    });
    await publishAdminRelease("7", "approved");
    await rollbackAdminRelease("7", "regression");
    expect(mockPost).toHaveBeenNthCalledWith(1, "/admin/releases/7/validate");
    expect(mockPost).toHaveBeenNthCalledWith(2, "/admin/releases/7/ready", {
      json: {
        manifest: { version: "v5.1.0", provenance: { source: "fixture" } },
        readiness: { jbrowse: true, blast: true, downloads: true, api: true },
      },
    });
    expect(mockPost).toHaveBeenNthCalledWith(3, "/admin/releases/7/publish", {
      json: { confirm: true, reason: "approved" },
    });
    expect(mockPost).toHaveBeenNthCalledWith(4, "/admin/releases/7/rollback", {
      json: { confirm: true, reason: "regression" },
    });
  });
});
