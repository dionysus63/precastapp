import type {
  DrawingPageChange,
  DrawingScanPage,
} from "@/lib/approve-drawing/types";
import { netUnitPrice } from "@/lib/pricing/line-discount";
import type { ScanRotation } from "@/lib/ticket-scan/types";

/**
 * Production → Approve Drawing: what each dropped page is and what Approve
 * would do with it. Pure rules, no database: the service hands in what the
 * database knows about the structures named on the pages.
 */

/** A structure's line on the job's won quote: where its price lives. */
export type DrawingQuoteLine = {
  lineId: string;
  quoteId: string;
  quoteNumber: string;
  /** The line's description in plain words. */
  description: string;
  /** The price billed each, "2150.00". */
  unitPrice: string;
  /** The price before the discount, when the line has one. */
  listPrice: string | null;
  /** Percent off the list price; 0 = none. */
  discountPercent: number;
  /** The revision a change would make: 1 for "R1". */
  nextRevision: number;
  /** Why the quote cannot be revised right now, in plain words; null when it can. */
  revisionBlock: string | null;
};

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
  /** It has a drill sheet in the app, which "Edit sheet" opens. */
  hasAppSheet: boolean;
  /** Its line on the won quote; null when it is on no won quote. */
  quoteLine: DrawingQuoteLine | null;
  /** It is on a delivery ticket already. */
  onTicket: boolean;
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
  /** "Changed" is ticked for its structure (lead rows only). */
  changeTicked: boolean;
  /** What was typed for the structure, as far as it was touched (lead rows only). */
  typed: DrawingPageChange | null;
};

/** What Approve changes on a structure whose row has "Changed" ticked. */
export type DrawingStructureChange = {
  /** The new description; null = it stays. */
  description: string | null;
  /**
   * The new price as typed, "2150.00": the list price when the quote line
   * has a discount, the price itself otherwise. Null = it stays.
   */
  price: string | null;
  /** What the line bills each after the change; null when the price stays. */
  unitPrice: string | null;
  /** The quote line the change goes on, through a new revision; null = no quote. */
  quoteLineId: string | null;
  quoteId: string | null;
};

/** One quote revision Approve would make: every change on that quote goes on it. */
export type DrawingRevisionPlan = {
  quoteId: string;
  quoteNumber: string;
  /** 1 for "R1". */
  nextRevision: number;
  structureIds: string[];
  /** At least one of them gets a new price (not only new words). */
  changesPrice: boolean;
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
  /** What Approve changes on it; null when nothing does. */
  change: DrawingStructureChange | null;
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
  /** Structures with "Changed" ticked, whether or not anything differs yet. */
  changeTicked: number;
  /** Of the drawings, the ones Approve would also change. */
  changed: number;
};

export type DrawingPlan = {
  rows: DrawingPlanRow[];
  structures: DrawingStructurePlan[];
  /** The quote revisions Approve would make, one per quote. */
  revisions: DrawingRevisionPlan[];
  counts: DrawingPlanCounts;
};

export const CHANGE_SAME_NOTE =
  "Changed is ticked, but the description and price are as they were";
export const CHANGE_ON_TICKET_NOTE =
  "Already on a delivery ticket: an invoice that exists keeps its old price";

/** The longest description a row takes. */
export const MAX_CHANGE_DESCRIPTION = 500;

function samePrice(a: string, b: string): boolean {
  return Number(a) === Number(b);
}

/**
 * What a ticked "Changed" would really change on a structure: only what
 * differs from what is on file. A price needs a line on a won quote.
 */
export function resolveStructureChange(
  structure: DrawingStructureFacts,
  typed: DrawingPageChange | null,
): DrawingStructureChange | null {
  if (!typed) {
    return null;
  }
  const line = structure.quoteLine;
  const words = typed.description?.trim() ?? "";
  const description =
    words && words !== (structure.description ?? "").trim() ? words : null;
  let price: string | null = null;
  let unitPrice: string | null = null;
  if (line && typed.price != null) {
    const base = line.listPrice ?? line.unitPrice;
    if (!samePrice(typed.price, base)) {
      price = typed.price;
      unitPrice =
        line.listPrice != null && line.discountPercent > 0
          ? netUnitPrice(Number(typed.price), line.discountPercent).toFixed(2)
          : typed.price;
    }
  }
  if (description == null && price == null) {
    return null;
  }
  return {
    description,
    price,
    unitPrice,
    quoteLineId: line?.lineId ?? null,
    quoteId: line?.quoteId ?? null,
  };
}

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
  const typedByStructure = new Map<string, DrawingPageChange>();
  for (const [structureId, groupPages] of groups) {
    const structure = structures.get(structureId)!;
    // "Changed" is ticked on the structure's first row; a tick left on a
    // later page of it (pages were re-picked) still counts.
    const typed = groupPages.find((page) => page.change)?.change ?? null;
    if (typed) {
      typedByStructure.set(structureId, typed);
    }
    const block = drawingApprovalBlock(structure);
    if (block) {
      blockByStructure.set(structureId, block);
      continue;
    }
    const change = resolveStructureChange(structure, typed);
    // A change on a quoted structure goes on a new revision of its quote.
    if (change?.quoteLineId && structure.quoteLine?.revisionBlock) {
      blockByStructure.set(structureId, structure.quoteLine.revisionBlock);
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
    if (typed && !change) {
      notes.push(CHANGE_SAME_NOTE);
    }
    if (change?.price != null && structure.onTicket) {
      notes.push(CHANGE_ON_TICKET_NOTE);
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
      change,
    });
  }

  const revisions: DrawingRevisionPlan[] = [];
  for (const structurePlan of structurePlans) {
    const line = structures.get(structurePlan.structureId)!.quoteLine;
    if (!structurePlan.change?.quoteLineId || !line) {
      continue;
    }
    let revision = revisions.find((entry) => entry.quoteId === line.quoteId);
    if (!revision) {
      revision = {
        quoteId: line.quoteId,
        quoteNumber: line.quoteNumber,
        nextRevision: line.nextRevision,
        structureIds: [],
        changesPrice: false,
      };
      revisions.push(revision);
    }
    revision.structureIds.push(structurePlan.structureId);
    revision.changesPrice ||= structurePlan.change.price != null;
  }

  const leadSeq = new Map<string, number>();
  for (const [structureId, groupPages] of groups) {
    leadSeq.set(structureId, groupPages[0]!.seq);
  }

  const rows: DrawingPlanRow[] = pages.map((page) => {
    const base = {
      seq: page.seq,
      structureId: null,
      lead: false,
      notes: [],
      changeTicked: false,
      typed: null,
    };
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
    const typed = lead ? (typedByStructure.get(result.structureId) ?? null) : null;
    const block = blockByStructure.get(result.structureId);
    if (block) {
      return {
        seq: page.seq,
        kind: "blocked",
        foundBy: result.foundBy,
        structureId: result.structureId,
        lead,
        notes: lead ? [block] : [],
        changeTicked: typed != null,
        typed,
      };
    }
    return {
      seq: page.seq,
      kind: "ready",
      foundBy: result.foundBy,
      structureId: result.structureId,
      lead,
      notes: lead ? (notesByStructure.get(result.structureId) ?? []) : [],
      changeTicked: typed != null,
      typed,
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
    changeTicked: typedByStructure.size,
    changed: structurePlans.filter((plan) => plan.change != null).length,
  };

  return { rows, structures: structurePlans, revisions, counts };
}
