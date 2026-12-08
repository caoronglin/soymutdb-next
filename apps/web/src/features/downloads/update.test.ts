import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { MAX_PREVIEW_SIZE } from "./model";
import { initDownloadsModel, updateDownloadsModel } from "./update";

const FASTA_FILE = {
  id: "1",
  name: "sample.fasta",
  file_url: "https://minio.test/sample.fasta",
  file_size: 1024,
  created_at: "2026-01-01T00:00:00Z",
  sha256: null,
  license: null,
  generated_at: null,
};

describe("downloads MVU update", () => {
  it("gates oversize or non-sequence files before emitting FetchSequenceText", () => {
    const harness = createMvuTestHarness(
      { init: initDownloadsModel, update: updateDownloadsModel },
      undefined,
    );

    harness.send({
      type: "RequestConvert",
      file: { ...FASTA_FILE, name: "variants.vcf.gz" },
    });
    harness.send({
      type: "RequestConvert",
      file: { ...FASTA_FILE, file_size: MAX_PREVIEW_SIZE + 1 },
    });
    expect(harness.effects).toEqual([]);

    harness.send({ type: "RequestConvert", file: FASTA_FILE });
    expect(harness.effects).toEqual([
      { type: "FetchSequenceText", file: FASTA_FILE },
    ]);

    harness.send({ type: "ConvertLoaded", file: FASTA_FILE, text: ">seq\nATG" });
    expect(harness.model.convert?.text).toBe(">seq\nATG");
  });

  it("manages preview and export assembly selection cleanly", () => {
    const harness = createMvuTestHarness(
      { init: initDownloadsModel, update: updateDownloadsModel },
      undefined,
    );

    harness.send({ type: "SelectExportAssembly", assemblyId: "2" });
    expect(harness.model.exportAssemblyId).toBe("2");

    harness.send({
      type: "PreviewPrepared",
      files: [
        {
          name: "sample.fasta",
          url: "https://minio.test/sample.fasta",
          size: 1024,
          format: "FASTA",
          visibility: "public",
        },
      ],
      index: 0,
    });
    expect(harness.model.preview?.index).toBe(0);

    harness.send({ type: "ClosePreview" });
    expect(harness.model.preview).toBeNull();
  });
});
