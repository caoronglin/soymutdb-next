import { describe, expect, it } from "vitest";
import { createMvuTestHarness } from "@soymutdb/shared/mvu";
import { contextForBlastJob, fastaHeaderId } from "./model";
import { initBlastModel, updateBlastModel } from "./update";

describe("blast MVU update & domain helpers", () => {
  it("resets selected database on engine/program switch and prevents duplicate genome browser lookups", () => {
    const harness = createMvuTestHarness(
      { init: initBlastModel, update: updateBlastModel },
      undefined,
    );

    harness.send({ type: "DatabaseChanged", database: "1" });
    expect(harness.model.form.database).toBe("1");

    harness.send({ type: "ProgramChanged", program: "blastn" });
    expect(harness.model.form.database).toBe("");

    harness.send({
      type: "ResolveGenomeBrowser",
      jobId: "job-1",
      hitSubjectId: "Glyma.01G000100",
    });
    harness.send({
      type: "ResolveGenomeBrowser",
      jobId: "job-1",
      hitSubjectId: "Glyma.01G000200",
    });
    expect(harness.model.resolvingHit).toBe("Glyma.01G000100");
    expect(harness.effects).toEqual([
      {
        type: "ResolveGenomeBrowserEffect",
        cancelKey: "blast-jbrowse-resolve",
        jobId: "job-1",
        hitSubjectId: "Glyma.01G000100",
      },
    ]);
  });

  it("extracts FASTA header ids and refuses incomplete job provenance", () => {
    expect(fastaHeaderId(">GlymaTest desc\nMKVL")).toBe("GlymaTest");
    expect(
      contextForBlastJob({ release_id: 4, assembly_name: "Wm82.a4.v1" }),
    ).toEqual({ release: "4", assembly: "Wm82.a4.v1" });
    expect(
      contextForBlastJob({ release_id: null, assembly_name: "Wm82.a4.v1" }),
    ).toBeNull();
    expect(
      contextForBlastJob({ release_id: 4, assembly_name: "  " }),
    ).toBeNull();
  });
});
