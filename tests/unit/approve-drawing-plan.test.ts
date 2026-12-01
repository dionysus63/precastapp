import { describe, expect, it } from "vitest";
import {
  ABOVE_HAS_NONE_NOTE,
  ABOVE_IS_FIRST_NOTE,
  CODE_NOT_HERE_NOTE,
  NO_CODE_ROW_NOTE,
  PICK_GONE_NOTE,
  drawingApprovalBlock,
  planDrawings,
  type DrawingStructureFacts,
} from "@/lib/approve-drawing/plan";
import {
  buildDrawingPgLabels,
  nextDrawingSourceLetter,
  parseDrawingPages,
  type DrawingScanPage,
  type DrawingScanSource,
} from "@/lib/approve-drawing/types";

function structure(
  id: string,
  patch: Partial<DrawingStructureFacts> = {},
): DrawingStructureFacts {
  return {
    id,
    structureNumber: id.toUpperCase(),
    description: `${id} description`,
    status: "SUBMITTED",
    needsSubmittal: false,
    needsDrillSheet: false,
    hasSubmittal: false,
    jobId: "job1",
    jobNumber: "26-014",
    projectName: "Mott St",
    sheetChangedAt: null,
    approvedCopy: null,
    ...patch,
  };
}

let nextSeq = 1;
function page(patch: Partial<DrawingScanPage> = {}): DrawingScanPage {
  const seq = patch.seq ?? nextSeq;
  nextSeq = seq + 1;
  return {
    seq,
    sourceId: "src1",
    sourcePage: seq,
    read: true,
    blank: false,
    code: null,
    codeBox: null,
    rotation: 0,
    readNote: null,
    pickedStructureId: null,
    sameAsAbove: false,
    leftOut: false,
    ...patch,
  };
}

function coded(tail: string, madeAt = "2026-11-30T15:00:00.000Z") {
  return { structureTail: tail, madeAt };
}

function plan(
  pages: DrawingScanPage[],
  structures: DrawingStructureFacts[],
  tails: Record<string, string[]> = {},
) {
  nextSeq = 1;
  return planDrawings({
    pages,
    structures: new Map(structures.map((entry) => [entry.id, entry])),
    idsByTail: new Map(Object.entries(tails)),
  });
}

describe("planDrawings", () => {
  it("matches pages by code, by hand and by the page above", () => {
    nextSeq = 1;
    const pages = [
      page({ code: coded("AAAAAAAA") }),
      page({ sameAsAbove: true }),
      page(),
      page({ pickedStructureId: "s2" }),
      page({ blank: true }),
      page({ leftOut: true, code: coded("AAAAAAAA") }),
      page({ read: false }),
    ];
    const result = plan(pages, [structure("s1"), structure("s2")], {
      AAAAAAAA: ["s1"],
    });

    expect(result.rows.map((row) => row.kind)).toEqual([
      "ready",
      "ready",
      "needsStructure",
      "ready",
      "blank",
      "leftOut",
      "reading",
    ]);
    expect(result.rows.map((row) => row.foundBy)).toEqual([
      "code",
      "above",
      null,
      "picked",
      null,
      null,
      null,
    ]);
    expect(result.rows[2]!.notes).toEqual([NO_CODE_ROW_NOTE]);
    // Two pages for s1 (the second by "Same as page above"), one for s2.
    expect(result.structures.map((entry) => entry.structureId)).toEqual(["s1", "s2"]);
    expect(result.structures[0]!.pages.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(result.rows[0]!.lead).toBe(true);
    expect(result.rows[1]!.lead).toBe(false);
    expect(result.counts).toMatchObject({
      pages: 7,
      reading: 1,
      codesRead: 2,
      needsYou: 1,
      drawings: 2,
      marksApproved: 2,
      leftOut: 2,
    });
  });

  it("a left-out page is skipped by Same as page above", () => {
    nextSeq = 1;
    const result = plan(
      [
        page({ code: coded("AAAAAAAA") }),
        page({ leftOut: true }),
        page({ sameAsAbove: true }),
      ],
      [structure("s1")],
      { AAAAAAAA: ["s1"] },
    );
    expect(result.rows[2]).toMatchObject({ kind: "ready", structureId: "s1" });
  });

  it("says why a page has no structure", () => {
    nextSeq = 1;
    const result = plan(
      [
        page({ sameAsAbove: true }),
        page({ code: coded("ZZZZZZZZ") }),
        page({ sameAsAbove: true }),
        page({ pickedStructureId: "gone" }),
        page({ code: coded("BBBBBBBB") }),
      ],
      [structure("s1"), structure("s2")],
      { BBBBBBBB: ["s1", "s2"] },
    );
    expect(result.rows.map((row) => row.kind)).toEqual(
      Array.from({ length: 5 }, () => "needsStructure"),
    );
    expect(result.rows.map((row) => row.notes[0])).toEqual([
      ABOVE_IS_FIRST_NOTE,
      CODE_NOT_HERE_NOTE,
      ABOVE_HAS_NONE_NOTE,
      PICK_GONE_NOTE,
      "More than one structure fits this code. Pick the structure",
    ]);
    expect(result.structures).toEqual([]);
  });

  it("holds back a structure that cannot be approved yet", () => {
    nextSeq = 1;
    const result = plan(
      [page({ code: coded("AAAAAAAA") }), page({ sameAsAbove: true })],
      [structure("s1", { status: "NOT_SUBMITTED", needsSubmittal: true })],
      { AAAAAAAA: ["s1"] },
    );
    expect(result.rows.map((row) => row.kind)).toEqual(["blocked", "blocked"]);
    expect(result.rows[0]!.notes[0]).toMatch(/submittal uploaded/);
    expect(result.rows[1]!.notes).toEqual([]);
    expect(result.structures).toEqual([]);
    expect(result.counts.needsYou).toBe(2);
  });

  it("notes a sheet changed since, a copy it replaces and a later status", () => {
    nextSeq = 1;
    const result = plan(
      [
        page({ code: coded("AAAAAAAA", "2026-11-20T15:00:00.000Z") }),
        page({ code: coded("BBBBBBBB", "2026-11-20T15:00:00.000Z") }),
      ],
      [
        structure("s1", {
          status: "IN_PRODUCTION",
          sheetChangedAt: "2026-11-21T09:00:00.000Z",
          approvedCopy: { fileId: "f1", filedAt: "2026-11-12T17:00:00.000Z" },
        }),
        // Saved the same minute the sheet was made: not a change.
        structure("s2", { sheetChangedAt: "2026-11-20T15:00:40.000Z" }),
      ],
      { AAAAAAAA: ["s1"], BBBBBBBB: ["s2"] },
    );
    expect(result.rows[0]!.notes).toEqual([
      "Sheet was changed in the app after this copy was made",
      expect.stringMatching(/^Replaces the copy approved 11-1[12]-2026$/),
      "Already in production: it keeps its status and gets this drawing",
    ]);
    expect(result.rows[1]!.notes).toEqual([]);
    expect(result.structures[0]).toMatchObject({
      marksApproved: false,
      replacesCopy: true,
      sheetMadeAt: "2026-11-20T15:00:00.000Z",
    });
    expect(result.structures[1]).toMatchObject({
      marksApproved: true,
      replacesCopy: false,
    });
  });
});

describe("drawingApprovalBlock", () => {
  it("uses the same gates as Approve for production", () => {
    expect(drawingApprovalBlock(structure("s", { needsDrillSheet: true }))).toMatch(
      /no drill sheet/,
    );
    expect(
      drawingApprovalBlock(
        structure("s", {
          status: "NOT_SUBMITTED",
          needsSubmittal: true,
          hasSubmittal: true,
        }),
      ),
    ).toMatch(/marked submitted/);
    expect(
      drawingApprovalBlock(
        structure("s", { status: "SUBMITTED", needsSubmittal: true, hasSubmittal: true }),
      ),
    ).toBeNull();
    expect(
      drawingApprovalBlock(structure("s", { status: "NOT_SUBMITTED" })),
    ).toBeNull();
    // Past approval nothing holds a drawing back.
    expect(
      drawingApprovalBlock(structure("s", { status: "MADE", needsSubmittal: true })),
    ).toBeNull();
  });
});

describe("dropped page records", () => {
  it("drops records that are not pages and fills in the rest", () => {
    const pages = parseDrawingPages([
      { seq: 2, sourceId: "a", sourcePage: 1, read: true, rotation: 450 },
      { seq: "x", sourceId: "a", sourcePage: 1 },
      null,
      {
        seq: 3,
        sourceId: "a",
        sourcePage: 2,
        read: true,
        code: { structureTail: "AAAAAAAA", madeAt: "2026-11-30T15:00:00.000Z" },
        pickedStructureId: "s1",
      },
    ]);
    expect(pages.map((entry) => entry.seq)).toEqual([2, 3]);
    expect(pages[0]).toMatchObject({
      rotation: 90,
      code: null,
      pickedStructureId: null,
      sameAsAbove: false,
      leftOut: false,
      blank: false,
    });
    expect(pages[1]!.code).toEqual({
      structureTail: "AAAAAAAA",
      madeAt: "2026-11-30T15:00:00.000Z",
    });
    expect(parseDrawingPages("nonsense")).toEqual([]);
  });

  it("letters the files and labels the pages", () => {
    const source = (id: string, letter: string): DrawingScanSource => ({
      id,
      letter,
      fileName: `${id}.pdf`,
      pageCount: 2,
      fileSize: 10,
      uploadedAt: "2026-11-30T15:00:00.000Z",
      uploadedBy: null,
    });
    const one = [source("a", "A")];
    const two = [source("a", "A"), source("b", "B")];
    nextSeq = 1;
    const pages = [
      page({ sourceId: "a", sourcePage: 1 }),
      page({ sourceId: "a", sourcePage: 2 }),
      page({ sourceId: "b", sourcePage: 1 }),
    ];
    expect([...buildDrawingPgLabels(one, pages.slice(0, 2)).values()]).toEqual([
      "1",
      "2",
    ]);
    expect([...buildDrawingPgLabels(two, pages).values()]).toEqual(["A1", "A2", "B1"]);
    expect(nextDrawingSourceLetter(two)).toBe("C");
  });
});
