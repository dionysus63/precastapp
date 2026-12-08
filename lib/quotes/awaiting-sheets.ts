// Structures a won quote put on the job before their drill sheets exist.
//
// Marking a quote Won gives every structure line a structure on the job. A
// line that came from the job's Quick Build grid has no drill sheet yet, so
// its job structure is only a holder: a number, a quantity and the quote
// line it belongs to. The grid makes the drill sheet afterwards and hands it
// to that holder, so the quote's structure, its quantity and its links stay
// one record.
//
// Until then the holder's number is not "taken" for the grid: the grid's
// structure with that number is the same structure.
//
// Pure, so the rules are unit-testable; the database side is in
// one-off-job.ts and app/quotes/one-off-actions.ts.

import { parseStructureConfigJson } from "@/lib/quotes/structure-workbook";
import { parseRectStructureConfigJson } from "@/lib/quotes/rect-structure-workbook";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";

/** A quote line tied to a job structure, as far as this file reads it. */
export type AwaitingSheetLine = {
  lineType: string;
  statusNote: string | null;
  /** The billed unit price (list less discount). */
  unitPrice: number | null;
  /** The list price when the line has a discount; null when it has none. */
  listPrice: number | null;
  structureConfigJson: unknown;
  quoteId: string;
  quoteNumber: string;
};

/** A job structure, as far as this file reads it. */
export type AwaitingSheetSource = {
  id: string;
  structureNumber: string | null;
  structureTemplateId: string | null;
  /** The structure has a saved calculation, so it is a drill sheet. */
  hasCalc: boolean;
  quoteLines: AwaitingSheetLine[];
};

/** A structure of a won quote that still waits for its drill sheet. */
export type AwaitingSheet = {
  /** The job structure the won quote made; the drill sheet goes on it. */
  jobStructureId: string;
  structureNumber: string;
  quoteId: string;
  quoteNumber: string;
  /** The quote line came from the job's Quick Build grid. */
  fromQuickBuild: boolean;
  /**
   * The structure's list price on the won quote, boots in, before any
   * discount. Null when the account may not see prices or the line has none.
   */
  quotedPrice: number | null;
  /** Set when the quote priced it from a depth and a pipe count. */
  depthFeet: number | null;
};

export function awaitingNumberKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * The list price a structure line was quoted at, with its boots in, so it
 * compares with the grid's Price $ row (list price, boots in). A quote that
 * lists the boots on lines of their own keeps them out of the structure's
 * line, so they are added back here.
 */
export function quotedListPrice(line: AwaitingSheetLine): number | null {
  const base = line.listPrice ?? line.unitPrice;
  if (base == null || !Number.isFinite(base)) {
    return null;
  }
  const circular = parseStructureConfigJson(line.structureConfigJson);
  const bootsApart =
    circular?.bootsOnOwnLines === true ? (circular.bootsPrice ?? 0) : 0;
  return round2(base + bootsApart);
}

function lineDepthFeet(line: AwaitingSheetLine): number | null {
  const circular = parseStructureConfigJson(line.structureConfigJson);
  if (circular) {
    return circular.depthFeet ?? null;
  }
  return parseRectStructureConfigJson(line.structureConfigJson)?.depthFeet ?? null;
}

/**
 * The job structure as a structure waiting for its drill sheet, or null
 * when it is not one: it has a number, no drill sheet, and a configurable
 * structure line of a quote behind it. A custom structure never gets a
 * drill sheet, and a structure with no quote line was typed on the job.
 */
export function awaitingSheet(source: AwaitingSheetSource): AwaitingSheet | null {
  const structureNumber = (source.structureNumber ?? "").trim();
  if (!structureNumber || source.structureTemplateId != null || source.hasCalc) {
    return null;
  }
  const line = source.quoteLines.find(
    (entry) => entry.lineType === "CONFIGURABLE_STRUCTURE",
  );
  if (!line) {
    return null;
  }
  return {
    jobStructureId: source.id,
    structureNumber,
    quoteId: line.quoteId,
    quoteNumber: line.quoteNumber,
    fromQuickBuild: line.statusNote === IN_QUICK_BUILD_NOTE,
    quotedPrice: quotedListPrice(line),
    depthFeet: lineDepthFeet(line),
  };
}

/** Every waiting structure of a job, in the order given. */
export function awaitingSheets(sources: AwaitingSheetSource[]): AwaitingSheet[] {
  return sources.flatMap((source) => {
    const waiting = awaitingSheet(source);
    return waiting ? [waiting] : [];
  });
}

/** The same list without the prices, for an account that may not see them. */
export function withoutQuotedPrices(waiting: AwaitingSheet[]): AwaitingSheet[] {
  return waiting.map((entry) => ({ ...entry, quotedPrice: null }));
}

/** A grid structure, as far as the note reads it. */
export type AwaitingGridRow = {
  structureNumber: string;
  /** Has its full rim and inverts: a drill sheet can be made. */
  ready: boolean;
};

/** Where the waiting structures of a job stand against its grid. */
export type AwaitingSheetsStatus = {
  quoteNumbers: string[];
  /** In the grid with the full rim and inverts. */
  ready: string[];
  /** In the grid, still without the full rim and inverts. */
  needNumbers: string[];
  /** Quoted from the grid but no longer in it. */
  notInGrid: string[];
};

/**
 * Sorts the job's waiting structures by where they stand in the grid. Null
 * when the grid has nothing to do with any of them: a structure that never
 * came from Quick Build and is not in the grid is finished elsewhere.
 */
export function awaitingSheetsStatus(
  waiting: AwaitingSheet[],
  gridRows: AwaitingGridRow[],
): AwaitingSheetsStatus | null {
  const byNumber = new Map<string, AwaitingGridRow[]>();
  for (const row of gridRows) {
    const key = awaitingNumberKey(row.structureNumber);
    if (key) {
      byNumber.set(key, [...(byNumber.get(key) ?? []), row]);
    }
  }
  const status: AwaitingSheetsStatus = {
    quoteNumbers: [],
    ready: [],
    needNumbers: [],
    notInGrid: [],
  };
  const seen = new Set<string>();
  for (const entry of waiting) {
    const key = awaitingNumberKey(entry.structureNumber);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const rows = byNumber.get(key);
    if (!rows) {
      if (!entry.fromQuickBuild) {
        continue;
      }
      status.notInGrid.push(entry.structureNumber);
    } else if (rows.length === 1 && rows[0].ready) {
      status.ready.push(entry.structureNumber);
    } else {
      status.needNumbers.push(entry.structureNumber);
    }
    if (!status.quoteNumbers.includes(entry.quoteNumber)) {
      status.quoteNumbers.push(entry.quoteNumber);
    }
  }
  const total =
    status.ready.length + status.needNumbers.length + status.notInGrid.length;
  return total > 0 ? status : null;
}

function joinWords(words: string[]): string {
  if (words.length <= 1) {
    return words.join("");
  }
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The note above the grid, one sentence per entry. */
export function awaitingSheetsSentences(status: AwaitingSheetsStatus): string[] {
  const { quoteNumbers, ready, needNumbers, notInGrid } = status;
  const total = ready.length + needNumbers.length + notInGrid.length;
  const sentences = [
    `${quoteNumbers.length === 1 ? "Quote" : "Quotes"} ${joinWords(quoteNumbers)} ${quoteNumbers.length === 1 ? "was" : "were"} won. ${total} of ${quoteNumbers.length === 1 ? "its" : "their"} structures ${total === 1 ? "has" : "have"} no drill sheet yet.`,
  ];
  if (needNumbers.length > 0) {
    sentences.push(
      `${joinWords(needNumbers)} still ${needNumbers.length === 1 ? "needs its" : "need their"} rim and inverts. Type the rim, inverts and angles in ${needNumbers.length === 1 ? "its column" : "their columns"}.`,
    );
  }
  if (ready.length > 0) {
    sentences.push(
      `${joinWords(ready)} ${ready.length === 1 ? "has" : "have"} the full rim and inverts. Create Drill Sheets makes ${ready.length === 1 ? "its drill sheet" : "their drill sheets"} for the won quote.`,
    );
  }
  if (notInGrid.length > 0) {
    sentences.push(
      `${joinWords(notInGrid)} ${notInGrid.length === 1 ? "is" : "are"} on the won quote but no longer in this grid. Add ${notInGrid.length === 1 ? "a structure with that number" : "structures with those numbers"} to make ${notInGrid.length === 1 ? "its drill sheet" : "their drill sheets"}.`,
    );
  }
  return sentences;
}

/** How today's price stands against the quoted one, for the Quoted $ row. */
export function quotedPriceDifference(
  quoted: number,
  today: number | null | undefined,
): { amount: number; direction: "more" | "less" } | null {
  if (today == null || !Number.isFinite(today)) {
    return null;
  }
  const difference = round2(today - quoted);
  if (difference === 0) {
    return null;
  }
  return {
    amount: Math.abs(difference),
    direction: difference > 0 ? "more" : "less",
  };
}

/**
 * The difference as the narrow Quoted $ cell shows it: "276 more". Whole
 * dollars, so it fits the column; cents only when that is all there is.
 */
export function quotedDifferenceText(difference: {
  amount: number;
  direction: "more" | "less";
}): string {
  const dollars = Math.round(difference.amount);
  const amount =
    dollars >= 1
      ? dollars.toLocaleString("en-US")
      : difference.amount.toFixed(2);
  return `${amount} ${difference.direction}`;
}
