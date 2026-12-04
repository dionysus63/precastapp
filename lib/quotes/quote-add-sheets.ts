// Adding a job's saved Quick Build sheets to a quote that is open on the
// quote form: which sheets can still be added, and how their lines (one per
// structure, then the castings) join the lines the quote already has.
//
// Pure, so the rules are unit-testable. The lines themselves are built by
// quote-from-sheets.ts; the database side is in quote-from-sheets-load.ts.

import { joinNames, type SheetQuoteRef } from "@/lib/quotes/quote-from-sheets";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

/** One saved drill sheet as the Add Saved Sheets list shows it. */
export type SavedSheetChoice = {
  id: string;
  structureNumber: string;
  shape: "CIRCULAR" | "RECTANGULAR";
  templateName: string;
  wallHeightFeet: number | null;
  /** Another quote of the job that already has this structure. */
  onQuote: SheetQuoteRef | null;
};

const STRUCTURE_TYPES = new Set<EditableQuoteLineItem["type"]>([
  "CONFIGURABLE_STRUCTURE",
  "CUSTOM_STRUCTURE",
]);

function numberKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * The structure numbers the quote's lines already use, lower-cased. A
 * structure line and a saved sheet with the same number are one structure:
 * marking the quote Won ties them together by that number.
 */
export function quoteStructureNumbers(
  lineItems: EditableQuoteLineItem[],
): Set<string> {
  const numbers = new Set<string>();
  for (const line of lineItems) {
    const key = numberKey(line.item);
    if (key && STRUCTURE_TYPES.has(line.type)) {
      numbers.add(key);
    }
  }
  return numbers;
}

/** The saved sheets whose structure is not on the quote yet. */
export function sheetsNotOnQuote(
  choices: SavedSheetChoice[],
  lineItems: EditableQuoteLineItem[],
): SavedSheetChoice[] {
  const onQuote = quoteStructureNumbers(lineItems);
  return choices.filter((choice) => {
    const key = numberKey(choice.structureNumber);
    return !key || !onQuote.has(key);
  });
}

/**
 * The sheets ticked when the list opens: every sheet no other quote has.
 * One that another quote already carries is listed too, but left for the
 * user to tick.
 */
export function defaultPickedSheetIds(choices: SavedSheetChoice[]): string[] {
  return choices.filter((choice) => !choice.onQuote).map((choice) => choice.id);
}

function isStructureLine(line: EditableQuoteLineItem): boolean {
  return line.type === "CONFIGURABLE_STRUCTURE";
}

function quantityOf(line: EditableQuoteLineItem): number {
  const parsed = Number(line.qty);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** The line of the quote an incoming casting line adds its count to. */
function matchingCastingIndex(
  lines: EditableQuoteLineItem[],
  casting: EditableQuoteLineItem,
): number {
  if (casting.productId) {
    return lines.findIndex(
      (line) =>
        line.type === "STOCK_PRODUCT" && line.productId === casting.productId,
    );
  }
  // A casting whose product is gone is a typed line: same words, same line.
  const description = numberKey(casting.description);
  return lines.findIndex(
    (line) =>
      line.type === casting.type &&
      !line.productId &&
      numberKey(line.item) === numberKey(casting.item) &&
      numberKey(line.description) === description,
  );
}

export type MergeSheetLinesResult = {
  lineItems: EditableQuoteLineItem[];
  /** Structure lines put on the quote. */
  structuresAdded: string[];
  /** Incoming structures the quote already had, so they were not repeated. */
  structuresSkipped: string[];
  /** Lines this put on the quote at $0.00 for want of a price. */
  unpriced: string[];
};

function isUnpriced(line: EditableQuoteLineItem): boolean {
  const price = Number(line.unitPrice);
  return !Number.isFinite(price) || price <= 0;
}

/**
 * Puts the lines of newly added sheets on a quote. The structures go right
 * after the structures the quote already has (at the end when it has none).
 * A casting the quote already lists gets its count raised on that line, so
 * its price and discount stay as typed; a new casting becomes a line at the
 * end.
 */
export function mergeSheetLinesIntoQuote(
  current: EditableQuoteLineItem[],
  incoming: EditableQuoteLineItem[],
): MergeSheetLinesResult {
  const existingNumbers = quoteStructureNumbers(current);
  const structuresAdded: string[] = [];
  const structuresSkipped: string[] = [];
  const newStructures: EditableQuoteLineItem[] = [];
  const castings: EditableQuoteLineItem[] = [];
  for (const line of incoming) {
    if (!isStructureLine(line)) {
      castings.push(line);
      continue;
    }
    const key = numberKey(line.item);
    if (key && existingNumbers.has(key)) {
      structuresSkipped.push(line.item);
      continue;
    }
    existingNumbers.add(key);
    structuresAdded.push(line.item);
    newStructures.push(line);
  }

  let lastStructure = -1;
  current.forEach((line, index) => {
    if (isStructureLine(line)) {
      lastStructure = index;
    }
  });
  const merged =
    lastStructure >= 0
      ? [
          ...current.slice(0, lastStructure + 1),
          ...newStructures,
          ...current.slice(lastStructure + 1),
        ]
      : [...current, ...newStructures];

  // Nothing new was added: the castings of skipped structures are already
  // counted on the quote.
  const newCastings: EditableQuoteLineItem[] = [];
  if (newStructures.length > 0) {
    for (const casting of castings) {
      const index = matchingCastingIndex(merged, casting);
      if (index >= 0) {
        const line = merged[index];
        merged[index] = {
          ...line,
          qty: String(quantityOf(line) + quantityOf(casting)),
        };
      } else {
        merged.push(casting);
        newCastings.push(casting);
      }
    }
  }

  return {
    lineItems: merged.map((line, index) => ({
      ...line,
      lineNumber: index + 1,
    })),
    structuresAdded,
    structuresSkipped,
    unpriced: [
      ...newStructures.filter(isUnpriced).map((line) => line.item),
      ...newCastings
        .filter(isUnpriced)
        .map((line) => line.description || line.item),
    ],
  };
}

/** The notes shown above the quote form after sheets were added to it. */
export function addedSheetsNotes(
  merge: Omit<MergeSheetLinesResult, "lineItems">,
  jobNumber: string,
): { info: string; warnings: string[] } {
  const count = merge.structuresAdded.length;
  const job = jobNumber.trim() ? ` on ${jobNumber.trim()}` : "";
  const info =
    count > 0
      ? `Added ${joinNames(merge.structuresAdded)} from Quick Build${job}, with ${count === 1 ? "its casting" : "their castings"} below. Nothing is saved on this quote until you save it.`
      : "Nothing was added: those structures are already on this quote.";
  const warnings: string[] = [];
  if (merge.unpriced.length > 0) {
    warnings.push(
      `No price was found for ${joinNames(merge.unpriced)}. ${merge.unpriced.length === 1 ? "That line is" : "Those lines are"} at $0.00: type the price in.`,
    );
  }
  if (count > 0 && merge.structuresSkipped.length > 0) {
    warnings.push(
      `Already on this quote, so not added again: ${joinNames(merge.structuresSkipped)}.`,
    );
  }
  return { info, warnings };
}
