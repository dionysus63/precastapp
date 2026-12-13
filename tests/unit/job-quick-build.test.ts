import { describe, expect, it } from "vitest";
import {
  isQuickBuildStarted,
  jobQuickBuildState,
  mergeDraftIntoQuickBuild,
  rowIsQuotable,
  startFromLastSheet,
  withAddedStructure,
  withoutCreatedStructures,
} from "@/lib/quotes/job-quick-build";
import {
  parseOneOffDraftState,
  serializeOneOffDraftState,
  type OneOffDraftState,
} from "@/lib/quotes/one-off-draft";
import {
  createEmptySection,
  createEmptySetup,
  createRowFromSetup,
  type OneOffRow,
  type OneOffRowResult,
  type OneOffSection,
} from "@/lib/quotes/one-off-drill-sheets";

function row(id: string, structureNumber: string, openingCount = 2): OneOffRow {
  return {
    ...createRowFromSetup(createEmptySetup("CIRCULAR"), structureNumber, openingCount),
    id,
  };
}

function section(
  shape: "CIRCULAR" | "RECTANGULAR",
  rows: OneOffRow[] | null,
  openingCount = 2,
): OneOffSection {
  return { ...createEmptySection(shape), rows, openingCount };
}

function draft(
  shapeChoice: OneOffDraftState["shapeChoice"],
  circular: OneOffSection,
  rect: OneOffSection = createEmptySection("RECTANGULAR"),
): OneOffDraftState {
  return {
    version: 1,
    job: null,
    jobConfirmed: false,
    shapeChoice,
    circular,
    rect,
  };
}

const result = (patch: Partial<OneOffRowResult>): OneOffRowResult => ({
  wallHeightFeet: null,
  status: "",
  ready: false,
  config: null,
  unitPrice: null,
  ...patch,
});

describe("jobQuickBuildState", () => {
  it("files the grids under the job", () => {
    const circular = section("CIRCULAR", [row("a", "MH-1")]);
    const state = jobQuickBuildState("job1", "CIRCULAR", circular, createEmptySection("RECTANGULAR"));
    expect(state.job).toEqual({ mode: "existing", jobId: "job1" });
    expect(state.jobConfirmed).toBe(true);
    // What is stored reads back the same, so "nothing changed" can be told.
    expect(parseOneOffDraftState(serializeOneOffDraftState(state))).toEqual(state);
  });

  it("counts a picked shape or built rows as started", () => {
    const empty = { shapeChoice: null, circular: createEmptySection("CIRCULAR"), rect: createEmptySection("RECTANGULAR") };
    expect(isQuickBuildStarted(empty)).toBe(false);
    expect(isQuickBuildStarted({ ...empty, shapeChoice: "RECTANGULAR" })).toBe(true);
    expect(
      isQuickBuildStarted({ ...empty, circular: section("CIRCULAR", []) }),
    ).toBe(true);
  });
});

describe("rowIsQuotable", () => {
  it("takes a structure that calculates in full or prices from a depth", () => {
    expect(rowIsQuotable(row("a", "MH-1"), result({ ready: true }))).toBe(true);
    expect(rowIsQuotable(row("a", "MH-1"), result({ estimate: true }))).toBe(true);
  });

  it("leaves out a structure that does not price, or has no number", () => {
    expect(rowIsQuotable(row("a", "MH-1"), result({}))).toBe(false);
    expect(rowIsQuotable(row("a", "MH-1"), null)).toBe(false);
    expect(rowIsQuotable(row("a", "  "), result({ ready: true }))).toBe(false);
  });
});

describe("withoutCreatedStructures", () => {
  it("takes the made structures out and keeps the rest", () => {
    const grid = section("CIRCULAR", [row("a", "MH-1"), row("b", "MH-2"), row("c", "MH-3")]);
    const left = withoutCreatedStructures(grid, ["mh-1 ", "MH-3"]);
    expect(left.rows?.map((entry) => entry.structureNumber)).toEqual(["MH-2"]);
    expect(left.setup).toBe(grid.setup);
  });

  it("puts a grid with nothing left back to not built", () => {
    const grid = section("CIRCULAR", [row("a", "MH-1")]);
    expect(withoutCreatedStructures(grid, ["MH-1"]).rows).toBeNull();
    const untouched = section("CIRCULAR", null);
    expect(withoutCreatedStructures(untouched, ["MH-1"])).toBe(untouched);
  });
});

describe("mergeDraftIntoQuickBuild", () => {
  let next = 0;
  const newId = () => `new-${(next += 1)}`;

  it("takes the draft whole when the job has nothing yet", () => {
    const incoming = draft("CIRCULAR", section("CIRCULAR", [row("a", "MH-1")], 3));
    for (const base of [null, draft(null, createEmptySection("CIRCULAR"))]) {
      const merged = mergeDraftIntoQuickBuild("job1", base, incoming, newId);
      expect(merged.job).toEqual({ mode: "existing", jobId: "job1" });
      expect(merged.shapeChoice).toBe("CIRCULAR");
      expect(merged.circular).toBe(incoming.circular);
    }
  });

  it("adds the draft's structures after the job's, with ids that do not clash", () => {
    const base = draft("CIRCULAR", section("CIRCULAR", [row("a", "MH-1"), row("b", "MH-2")], 2));
    const incoming = draft(
      "CIRCULAR",
      section("CIRCULAR", [row("a", "MH-3", 4), row("z", "MH-4", 4)], 4),
    );
    const merged = mergeDraftIntoQuickBuild("job1", base, incoming, newId);
    const rows = merged.circular.rows ?? [];
    expect(rows.map((entry) => entry.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
      "MH-3",
      "MH-4",
    ]);
    expect(new Set(rows.map((entry) => entry.id)).size).toBe(4);
    expect(rows[3].id).toBe("z");
    // Every structure lines up with the wider grid.
    expect(merged.circular.openingCount).toBe(4);
    expect(rows.every((entry) => entry.openings.length === 4)).toBe(true);
    // The job's own setup stays.
    expect(merged.circular.setup).toBe(base.circular.setup);
  });

  it("shows both grids when the draft brings the other shape", () => {
    const base = draft("CIRCULAR", section("CIRCULAR", [row("a", "MH-1")]));
    const incoming = draft(
      "RECTANGULAR",
      // Circular rows the draft was not using stay behind.
      section("CIRCULAR", [row("x", "MH-9")]),
      section("RECTANGULAR", [row("r", "CB-1")]),
    );
    const merged = mergeDraftIntoQuickBuild("job1", base, incoming, newId);
    expect(merged.shapeChoice).toBe("BOTH");
    expect(merged.circular.rows?.map((entry) => entry.structureNumber)).toEqual(["MH-1"]);
    expect(merged.rect.rows?.map((entry) => entry.structureNumber)).toEqual(["CB-1"]);
  });

  it("changes nothing for a draft with no structures", () => {
    const base = draft("CIRCULAR", section("CIRCULAR", [row("a", "MH-1")]));
    const merged = mergeDraftIntoQuickBuild(
      "job1",
      base,
      draft("RECTANGULAR", createEmptySection("CIRCULAR")),
      newId,
    );
    expect(merged.shapeChoice).toBe("CIRCULAR");
    expect(merged.circular).toBe(base.circular);
    expect(merged.rect).toBe(base.rect);
  });
});

/** A saved drill sheet as the grid reads it. */
function sheetRow(structureNumber: string, templateId: string): OneOffRow {
  return {
    ...row(`sheet-${structureNumber}`, structureNumber),
    templateId,
    diameterFeet: "4",
    castingProductId: `casting-of-${structureNumber}`,
    pipeType: "PVC",
    pipeSize: "8",
    rimElevation: "100",
  };
}

describe("startFromLastSheet", () => {
  it("takes the template, casting, pipe and prefix of the last sheet in number order", () => {
    const start = startFromLastSheet(
      "CIRCULAR",
      [sheetRow("MH-10", "t1"), sheetRow("MH-2", "t2"), sheetRow("MH-9", "t1")],
      ["t1", "t2"],
    );
    expect(start?.fromNumber).toBe("MH-10");
    expect(start?.setup).toMatchObject({
      templateId: "t1",
      diameterFeet: "4",
      castingProductId: "casting-of-MH-10",
      pipeType: "PVC",
      pipeSize: "8",
      quantity: "1",
      prefix: "MH-",
    });
  });

  it("passes over a sheet whose template is no longer offered", () => {
    const start = startFromLastSheet(
      "CIRCULAR",
      [sheetRow("MH-1", "t1"), sheetRow("MH-2", "retired")],
      ["t1"],
    );
    expect(start?.fromNumber).toBe("MH-1");
  });

  it("keeps the shape's own prefix when the last number ends in no digits", () => {
    const start = startFromLastSheet(
      "RECTANGULAR",
      [sheetRow("Grease Trap", "t1")],
      ["t1"],
    );
    expect(start?.setup.prefix).toBe("CB-");
    expect(start?.setup.diameterFeet).toBe("");
  });

  it("has nothing to go by without a sheet", () => {
    expect(startFromLastSheet("CIRCULAR", [], ["t1"])).toBeNull();
  });
});

describe("withAddedStructure", () => {
  const start = startFromLastSheet("CIRCULAR", [sheetRow("MH-4", "t1")], ["t1"]);

  it("starts an empty Quick Build with one structure from the last sheet", () => {
    const next = withAddedStructure(null, "CIRCULAR", start, [
      "MH-1",
      "MH-2",
      "MH-3",
      "MH-4",
    ]);
    expect(next.shapeChoice).toBe("CIRCULAR");
    expect(next.added?.structureNumber).toBe("MH-5");
    expect(next.fromNumber).toBe("MH-4");
    expect(next.circular.rows).toHaveLength(1);
    expect(next.circular.rows?.[0]).toMatchObject({
      id: next.added?.rowId,
      structureNumber: "MH-5",
      templateId: "t1",
      castingProductId: "casting-of-MH-4",
      pipeType: "PVC",
      pipeSize: "8",
      rimElevation: "",
    });
    expect(next.circular.setup.startNumber).toBe("5");
    expect(next.rect.rows).toBeNull();
  });

  it("adds to a grid that has structures from the grid's own setup", () => {
    const base = draft(
      "CIRCULAR",
      {
        ...section("CIRCULAR", [row("a", "DMH-1"), row("b", "DMH-2")], 3),
        setup: { ...createEmptySetup("CIRCULAR"), templateId: "grid", prefix: "DMH-" },
      },
      section("RECTANGULAR", null),
    );
    const next = withAddedStructure(base, "CIRCULAR", start, ["MH-4", "DMH-7"]);
    expect(next.added?.structureNumber).toBe("DMH-8");
    expect(next.fromNumber).toBeNull();
    expect(next.circular.rows?.map((entry) => entry.structureNumber)).toEqual([
      "DMH-1",
      "DMH-2",
      "DMH-8",
    ]);
    expect(next.circular.rows?.[2].templateId).toBe("grid");
    expect(next.circular.rows?.[2].openings).toHaveLength(3);
  });

  it("shows both grids when the other shape is already in use", () => {
    const base = draft(
      "RECTANGULAR",
      section("CIRCULAR", null),
      section("RECTANGULAR", [row("a", "MH-5")]),
    );
    const next = withAddedStructure(base, "CIRCULAR", start, ["MH-4"]);
    expect(next.shapeChoice).toBe("BOTH");
    // MH-5 is taken by the other grid.
    expect(next.added?.structureNumber).toBe("MH-6");
    expect(next.rect.rows).toHaveLength(1);
  });

  it("only picks the shape when there is no sheet to start from", () => {
    const next = withAddedStructure(null, "RECTANGULAR", null, ["MH-1"]);
    expect(next.shapeChoice).toBe("RECTANGULAR");
    expect(next.added).toBeNull();
    expect(next.rect.rows).toBeNull();
    expect(next.circular.rows).toBeNull();
  });
});
