import { beforeEach, describe, expect, it, vi } from "vitest";
import { http } from "./auth";
import {
  getStaticPublication,
  listStaticPublicationTargets,
  listStaticPublications,
  requestStaticPublication,
  rollbackStaticPublication,
} from "./static-publications";

vi.mock("./auth", () => ({
  http: { get: vi.fn(), post: vi.fn() },
}));

const mockGet = vi.mocked(http.get);
const mockPost = vi.mocked(http.post);

describe("static publication client", () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
  });

  it("lists configured targets and publication history", async () => {
    mockGet.mockResolvedValue({ items: [] });
    await listStaticPublicationTargets();
    await listStaticPublications({ target: "local", page: 2, page_size: 10 });
    expect(mockGet).toHaveBeenNthCalledWith(1, "/admin/publication/targets");
    expect(mockGet).toHaveBeenNthCalledWith(2, "/admin/publication", {
      params: { target: "local", page: 2, page_size: 10 },
    });
  });

  it("requests a real immutable artifact and reads its evidence", async () => {
    mockPost.mockResolvedValue({ id: 3 });
    mockGet.mockResolvedValue({ id: 3 });
    await requestStaticPublication({
      target: "local",
      release_id: 7,
      page_definition_version: null,
      build_artifact_url: "file:///opt/soymutdb/releases/7/digest.tar.gz",
    });
    await getStaticPublication(3);
    expect(mockPost).toHaveBeenCalledWith("/admin/publication/request", {
      json: {
        target: "local",
        release_id: 7,
        page_definition_version: null,
        build_artifact_url: "file:///opt/soymutdb/releases/7/digest.tar.gz",
      },
    });
    expect(mockGet).toHaveBeenCalledWith("/admin/publication/3");
  });

  it("rolls back with an audited reason", async () => {
    mockPost.mockResolvedValue({ id: 3 });
    await rollbackStaticPublication(3, "bad release");
    expect(mockPost).toHaveBeenCalledWith("/admin/publication/3/rollback", {
      json: { reason: "bad release" },
    });
  });
});
