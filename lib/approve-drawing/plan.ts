import type { DrawingScanPage } from "@/lib/approve-drawing/types";
import type { ScanRotation } from "@/lib/ticket-scan/types";

/**
 * Production → Approve Drawing: what each dropped page is and what Approve
 * would do with it. Pure rules, no database: the service hands in what the
 * database knows about the structures named on the pages.
 */

/** What the database knows about one structure a page points at. */
export type DrawingStructureFacts = {
  id: string;
  structureNumber: string | null;
  description: string | null;
  /** StructureStatus: NOT_SUBMITTED, SUBMITTED, APPROVED, IN_PRODUCTION, MADE, SHIPPED. */
  status: string;
  needsSubmittal: boolean;
  /** A quoted structure whose drill sheet has not been created yet. */
  needsDrillSheet: boolean;
  /** At least one job-specific submittal is uploaded. */
  hasSubmittal: boolean;
  jobId: string | null;
  jobNumber: string | null;
  projectName: string | null;
  /** When the app's own sheet was last saved (ISO), if it has one. */
  sheetChangedAt: string | null;
  /** The approved copy already on file: its id and when it was filed (ISO). */
  approvedCopy: { fileId: string; filedAt: string } | null;
};

export type DrawingRowKind =
  /** The server has not looked at the page yet. */
  | "reading"
  /** Goes into its structure's approved drawing on Approve. */
  | "ready"
  /** No structure yet: pick one, or leave the page out. */
  | "needsStructure"
  /** It has a structure, but that structure cannot be approved yet. */
  | "blocked"
  /** A blank back side, dropped unless put back. */
  | "blank"
  /** Left out by hand. */
  | "leftOut";

export type DrawingFoundBy = "code" | "picked" | "above";

export type DrawingPlanRow = {
  seq: number;
  kind: DrawingRowKind;
  foundBy: DrawingFoundBy | null;
  structureId: string | null;
  /** First page of its structure in this batch: carries the structure's notes. */
  lead: boolean;
  /** What the person should know about this row, in plain words. */
  notes: string[];
};

export type DrawingStructurePage = {
  seq: number;
  sourceId: string;
  sourcePage: number;
  rotation: ScanRotation;
};

/** One structure Approve would file a drawing for. */
export type DrawingStructurePlan = {
  structureId: string;
  /** Its pages, in the order they were dropped: the pages of the filed PDF. */
  pages: DrawingStructurePage[];
  /** Not Submitted or Submitted now: Approve marks it approved. */
  marksApproved: boolean;
  /** It already has an approved copy, which is kept as an earlier version. */
  replacesCopy: boolean;
  /** When the signed sheet was made (ISO), from the newest code among its pages. */
  sheetMadeAt: string | null;
  notes: string[];
};

export type DrawingPlanCounts = {
  pages: number;
  /** Pages the server has not looked at yet. */
  reading: number;
  codesRead: number;
  /** Rows waiting for a person: no structure, or a structure that is blocked. */
  needsYou: number;
  /** Structures Approve would file a drawing for. */
  drawings: number;
  /** Of those, the ones Approve would also mark approved. */
  marksApproved: number;
  /** Pages left out, by hand or as blank backs. */
  leftOut: number;
};

export type DrawingPlan = {
  rows: DrawingPlanRow[];
  structures: DrawingStructurePlan[];
  counts: DrawingPlanCounts;
};

export const NO_CODE_ROW_NOTE = "Pick the structure for this page";
export const CODE_NOT_HERE_NOTE =
  "This code is not for a structure on this server. Pick the structure, or leave the page out";
export const PICK_GONE_NOTE =
  "The structure picked for this page no longer exists. Pick it again";
export const ABOVE_HAS_NONE_NOTE =
  "The page above has no structure yet. Pick one there first";
export const ABOVE_IS_FIRST_NOTE =
  "There is no page above this one. Pick the structure";

/** A minute is the grain of the code's stamp, so allow that much slack. */
export const SHEET_CHANGE_SLACK_MS = 60_000;

/** "11-12-2026" from an ISO time, in the server's time zone. */
export function drawingDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${date.getFullYear()}`;
}

/**
 * Why a structure cannot be approved from Approve Drawing, or null when it
 * can. The same gates as "Approve for production" on the Production board.
 */
export function drawingApprovalBlock(
  structure: DrawingStructureFacts,
): string | null {
  if (structure.needsDrillSheet) {
    return "This structure has no drill sheet yet. Create it first, or leave the page out";
  }
  const beforeApproval =
    structure.status === "NOT_SUBMITTED" || structure.status === "SUBMITTED";
  if (!beforeApproval || !structure.needsSubmittal) {
    return null;
  }
  if (!structure.hasSubmittal) {
    return "This structure needs its job-specific submittal uploaded before it can be approved";
  }
  if (structure.status !== "SUBMITTED") {
    return "This structure has to be marked submitted before it can be approved";
  }
  return null;
}

/** What Approve would say about a structure that is past approval already. */
function statusNote(status: string): string | null {
  switch (status) {
    case "IN_PRODUCTION":
      return "Already in production: it keeps its status and gets this drawing";
    case "MADE":
      return "Already made: it keeps its status and gets this drawing";
    case "SHIPPED":
      return "Already shipped: it keeps its status and gets this drawing";
    default:
      return null;
  }
}

type Resolved =
  | { structureId: string; foundBy: DrawingFoundBy }
  | { structureId: null; foundBy: DrawingFoundBy | null; note: string };

export function planDrawings(input: {
  pages: DrawingScanPage[];
  /** Structures by id. */
  structures: Map<string, DrawingStructureFacts>;
  /** Structure ids by the code's tail (capitals). Normally one each. */
  idsByTail: Map<string, string[]>;
}): DrawingPlan {
  const { structures, idsByTail } = input;
  const pages = [...input.pages].sort((a, b) => a.seq - b.seq);

  const resolved = new Map<number, Resolved>();
  /** The structure of the last page that is in play, for "Same as page above". */
  let above: { seq: number; structureId: string | null } | null = null;

  const inPlay = (page: DrawingScanPage) =>
    page.read && !page.leftOut && !page.blank;

  for (const page of pages) {
    if (!inPlay(page)) {
      continue;
    }
    let result: Resolved;
    if (page.pickedStructureId) {
      result = structures.has(page.pickedStructureId)
        ? { structureId: page.pickedStructureId, foundBy: "picked" }
        : { structureId: null, foundBy: "picked", note: PICK_GONE_NOTE };
    } else if (page.sameAsAbove) {
      if (!above) {
        result = { structureId: null, foundBy: "above", note: ABOVE_IS_FIRST_NOTE };
      } else if (!above.structureId) {
        result = { structureId: null, foundBy: "above", note: ABOVE_HAS_NONE_NOTE };
      } else {
        result = { structureId: above.structureId, foundBy: "above" };
      }
    } else if (page.code) {
      const ids = (idsByTail.get(page.code.structureTail) ?? []).filter((id) =>
        structures.has(id),
      );
      if (ids.length === 1) {
        result = { structureId: ids[0]!, foundBy: "code" };
      } else if (ids.length === 0) {
        result = { structureId: null, foundBy: "code", note: CODE_NOT_HERE_NOTE };
      } else {
        result = {
          structureId: null,
          foundBy: "code",
          note: "More than one structure fits this code. Pick the structure",
        };
      }
    } else {
      result = { structureId: null, foundBy: null, note: NO_CODE_ROW_NOTE };
    }
    resolved.set(page.seq, result);
    above = { seq: page.seq, structureId: result.structureId };
  }

  // Group the pages by structure, in the order their first page was dropped.
  const groups = new Map<string, DrawingScanPage[]>();
  for (const page of pages) {
    const result = resolved.get(page.seq);
    if (!result?.structureId) {
      continue;
    }
    const group = groups.get(result.structureId) ?? [];
    group.push(page);
    groups.set(result.structureId, group);
  }

  const structurePlans: DrawingStructurePlan[] = [];
  const blockByStructure = new Map<string, string>();
  const notesByStructure = new Map<string, string[]>();
  for (const [structureId, groupPages] of groups) {
    const structure = structures.get(structureId)!;
    const block = drawingApprovalBlock(structure);
    if (block) {
      blockByStructure.set(structureId, block);
      continue;
    }

    const notes: string[] = [];
    const madeTimes = groupPages
      .filter((page) => page.code && !page.pickedStructureId && !page.sameAsAbove)
      .map((page) => Date.parse(page.code!.madeAt))
      .filter((time) => !Number.isNaN(time));
    const newestMade = madeTimes.length > 0 ? Math.max(...madeTimes) : null;
    if (
      newestMade != null &&
      structure.sheetChangedAt &&
      Date.parse(structure.sheetChangedAt) > newestMade + SHEET_CHANGE_SLACK_MS
    ) {
      notes.push("Sheet was changed in the app after this copy was made");
    }
    if (structure.approvedCopy) {
      notes.push(
        `Replaces the copy approved ${drawingDateLabel(structure.approvedCopy.filedAt)}`,
      );
    }
    const past = statusNote(structure.status);
    if (past) {
      notes.push(past);
    }
    notesByStructure.set(structureId, notes);

    structurePlans.push({
      structureId,
      pages: groupPages.map((page) => ({
        seq: page.seq,
        sourceId: page.sourceId,
        sourcePage: page.sourcePage,
        rotation: page.rotation,
      })),
      marksApproved:
        structure.status === "NOT_SUBMITTED" || structure.status === "SUBMITTED",
      replacesCopy: structure.approvedCopy != null,
      sheetMadeAt: newestMade != null ? new Date(newestMade).toISOString() : null,
      notes,
    });
  }

  const leadSeq = new Map<string, number>();
  for (const [structureId, groupPages] of groups) {
    leadSeq.set(structureId, groupPages[0]!.seq);
  }

  const rows: DrawingPlanRow[] = pages.map((page) => {
    const base = { seq: page.seq, structureId: null, lead: false, notes: [] };
    if (!page.read) {
      return { ...base, kind: "reading", foundBy: null };
    }
    if (page.leftOut) {
      return { ...base, kind: "leftOut", foundBy: null };
    }
    if (page.blank) {
      return { ...base, kind: "blank", foundBy: null };
    }
    const result = resolved.get(page.seq)!;
    if (!result.structureId) {
      const note = "note" in result ? result.note : NO_CODE_ROW_NOTE;
      return {
        ...base,
        kind: "needsStructure",
        foundBy: result.foundBy,
        notes: [note],
      };
    }
    const lead = leadSeq.get(result.structureId) === page.seq;
    const block = blockByStructure.get(result.structureId);
    if (block) {
      return {
        seq: page.seq,
        kind: "blocked",
        foundBy: result.foundBy,
        structureId: result.structureId,
        lead,
        notes: lead ? [block] : [],
      };
    }
    return {
      seq: page.seq,
      kind: "ready",
      foundBy: result.foundBy,
      structureId: result.structureId,
      lead,
      notes: lead ? (notesByStructure.get(result.structureId) ?? []) : [],
    };
  });

  const counts: DrawingPlanCounts = {
    pages: pages.length,
    reading: rows.filter((row) => row.kind === "reading").length,
    codesRead: pages.filter((page) => page.read && page.code).length,
    needsYou: rows.filter(
      (row) => row.kind === "needsStructure" || row.kind === "blocked",
    ).length,
    drawings: structurePlans.length,
    marksApproved: structurePlans.filter((plan) => plan.marksApproved).length,
    leftOut: rows.filter((row) => row.kind === "leftOut" || row.kind === "blank")
      .length,
  };

  return { rows, structures: structurePlans, counts };
}
