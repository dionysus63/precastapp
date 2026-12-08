// Adding structures from a job's Quick Build to a quote that is open on the
// quote form: which saved sheets and marked grid structures can still be
// added, and how their lines (one per structure, then the castings) join the
// lines the quote already has.
//
// Pure, so the rules are unit-testable. The lines themselves are built by
// quote-from-sheets.ts; the database side is in quote-from-sheets-load.ts.

import type { GridStructureChoice } from "@/lib/quotes/quote-from-quick-build";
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

/**
 * One row of the quote form's Add from Quick Build list: a saved drill
 * sheet, or a structure still in the Quick Build grid marked For Quote.
 */
export type QuickBuildChoice = {
  /** Unique in the list: "sheet:" and the sheet's id, or "grid:" and the number. */
  key: string;
  kind: "sheet" | "grid";
  /** The saved sheet's id; null for a grid structure. */
  sheetId: string | null;
  structureNumber: string;
  shape: "CIRCULAR" | "RECTANGULAR";
  templateName: string;
  wallHeightFeet: number | null;
  /** A grid structure priced from a depth and a pipe count; null otherwise. */
  depthFeet: number | null;
  pipeCount: number | null;
  /** A grid structure's price from the quote's price list; null for a sheet. */
  unitPrice: number | null;
  /** Another quote of the job that already has this structure. */
  onQuote: SheetQuoteRef | null;
};

/**
 * What the job's Quick Build still offers this quote, in structure number
 * order (MH-2 before MH-10): the saved sheets and the marked grid structures
 * whose number is not on the quote's lines. A number a saved sheet has is
 * that sheet's, so a grid structure with the same number is not listed.
 */
export function quickBuildChoicesNotOnQuote(
  sheets: SavedSheetChoice[],
  grid: GridStructureChoice[],
  lineItems: EditableQuoteLineItem[],
): QuickBuildChoice[] {
  const onQuote = quoteStructureNumbers(lineItems);
  const sheetNumbers = new Set(
    sheets.map((sheet) => numberKey(sheet.structureNumber)).filter(Boolean),
  );
  const choices: QuickBuildChoice[] = [
    ...sheetsNotOnQuote(sheets, lineItems).map((sheet) => ({
      key: `sheet:${sheet.id}`,
      kind: "sheet" as const,
      sheetId: sheet.id,
      structureNumber: sheet.structureNumber,
      shape: sheet.shape,
      templateName: sheet.templateName,
      wallHeightFeet: sheet.wallHeightFeet,
      depthFeet: null,
      pipeCount: null,
      unitPrice: null,
      onQuote: sheet.onQuote,
    })),
    ...grid
      .filter((structure) => {
        const key = numberKey(structure.structureNumber);
        return key !== "" && !onQuote.has(key) && !sheetNumbers.has(key);
      })
      .map((structure) => ({
        key: `grid:${numberKey(structure.structureNumber)}`,
        kind: "grid" as const,
        sheetId: null,
        structureNumber: structure.structureNumber,
        shape: structure.shape,
        templateName: structure.templateName,
        wallHeightFeet: structure.wallHeightFeet,
        depthFeet: structure.depthFeet,
        pipeCount: structure.pipeCount,
        unitPrice: structure.unitPrice,
        onQuote: structure.onQuote,
      })),
  ];
  const collator = new Intl.Collator("en", {
    numeric: true,
    sensitivity: "base",
  });
  return choices.sort((a, b) =>
    collator.compare(a.structureNumber, b.structureNumber),
  );
}

/**
 * The rows ticked when the list opens: everything no other quote has. One
 * that another quote already carries is listed too, but left for the user
 * to tick.
 */
export function defaultPickedChoiceKeys(choices: QuickBuildChoice[]): string[] {
  return choices.filter((choice) => !choice.onQuote).map((choice) => choice.key);
}

/** The ticked rows as the server is asked for them. */
export function splitPickedChoices(
  choices: QuickBuildChoice[],
  pickedKeys: Iterable<string>,
): { sheetIds: string[]; gridNumbers: string[] } {
  const picked = new Set(pickedKeys);
  const sheetIds: string[] = [];
  const gridNumbers: string[] = [];
  for (const choice of choices) {
    if (!picked.has(choice.key)) {
      continue;
    }
    if (choice.sheetId) {
      sheetIds.push(choice.sheetId);
    } else {
      gridNumbers.push(choice.structureNumber);
    }
  }
  return { sheetIds, gridNumbers };
}

/**
 * How much of a structure is known, as the list says it: a saved drill
 * sheet, rim and inverts typed in the grid, or only a depth and pipe count.
 */
export function quickBuildChoiceBasis(choice: QuickBuildChoice): string {
  if (choice.kind === "sheet") {
    return "Drill sheet saved";
  }
  if (choice.depthFeet == null) {
    return "Rim and inverts";
  }
  const pipes =
    choice.pipeCount != null
      ? `, ${choice.pipeCount} pipe${choice.pipeCount === 1 ? "" : "s"}`
      : "";
  return `${choice.depthFeet.toFixed(2)}' deep${pipes}`;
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

// ---------------------------------------------------------------------------
// An old workbook structure line redone in Quick Build
// ---------------------------------------------------------------------------

export type ReplaceWorkbookLineResult = {
  lineItems: EditableQuoteLineItem[];
  /** The line was still on the quote and the new lines took its place. */
  replaced: boolean;
  /** Structure lines put on the quote. */
  structures: string[];
  /** Castings put on the quote as new lines, with their counts. */
  castingsAdded: { name: string; qty: number }[];
  /**
   * Castings the quote already listed. Their counts were left alone: a
   * workbook never added castings, so they were counted by hand.
   */
  castingsKept: { name: string; qty: number }[];
  /** New lines at $0.00 for want of a price. */
  unpriced: string[];
  /** The old line's price each, and what one structure costs now. */
  oldPrice: number | null;
  newPrice: number | null;
};

function priceOf(line: EditableQuoteLineItem | undefined): number | null {
  if (!line) {
    return null;
  }
  const price = Number(line.unitPrice);
  return Number.isFinite(price) ? price : null;
}

/**
 * Puts the lines of freshly saved sheets where an old workbook structure
 * line was. The structures take the old line's place, in order. A casting
 * the quote does not list yet becomes a line at the end; one it lists keeps
 * its count, because that count was typed by hand to cover the old line.
 * A discount typed on the old line carries over to the new structure lines.
 *
 * When the old line is gone (a second save of the same Quick Build), the
 * sheets are added like any others.
 */
export function replaceWorkbookLineWithSheets(
  current: EditableQuoteLineItem[],
  lineId: string,
  incoming: EditableQuoteLineItem[],
): ReplaceWorkbookLineResult {
  const index = current.findIndex((line) => line.id === lineId);
  if (index < 0) {
    const merge = mergeSheetLinesIntoQuote(current, incoming);
    return {
      lineItems: merge.lineItems,
      replaced: false,
      structures: merge.structuresAdded,
      castingsAdded: [],
      castingsKept: [],
      unpriced: merge.unpriced,
      oldPrice: null,
      newPrice: null,
    };
  }

  const old = current[index];
  const rest = current.filter((line) => line.id !== lineId);
  const taken = quoteStructureNumbers(rest);
  const structures: EditableQuoteLineItem[] = [];
  for (const line of incoming) {
    if (!isStructureLine(line)) {
      continue;
    }
    const key = numberKey(line.item);
    if (key && taken.has(key)) {
      continue;
    }
    taken.add(key);
    structures.push(
      old.discountTyped && old.discountPercent != null
        ? {
            ...line,
            discountPercent: old.discountPercent,
            discountTyped: true,
          }
        : line,
    );
  }

  const merged = [
    ...rest.slice(0, index),
    ...structures,
    ...rest.slice(index),
  ];
  const castingsAdded: { name: string; qty: number }[] = [];
  const castingsKept: { name: string; qty: number }[] = [];
  const newCastings: EditableQuoteLineItem[] = [];
  if (structures.length > 0) {
    for (const casting of incoming) {
      if (isStructureLine(casting)) {
        continue;
      }
      const at = matchingCastingIndex(merged, casting);
      const name = casting.description || casting.item;
      if (at >= 0) {
        castingsKept.push({ name, qty: quantityOf(merged[at]) });
      } else {
        merged.push(casting);
        newCastings.push(casting);
        castingsAdded.push({ name, qty: quantityOf(casting) });
      }
    }
  }

  return {
    lineItems: merged.map((line, position) => ({
      ...line,
      lineNumber: position + 1,
    })),
    replaced: true,
    structures: structures.map((line) => line.item),
    castingsAdded,
    castingsKept,
    unpriced: [
      ...structures.filter(isUnpriced).map((line) => line.item),
      ...newCastings
        .filter(isUnpriced)
        .map((line) => line.description || line.item),
    ],
    oldPrice: priceOf(old),
    newPrice: priceOf(structures[0]),
  };
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** The notes shown above the quote form after an old line was redone. */
export function replacedWorkbookLineNotes(
  result: Omit<ReplaceWorkbookLineResult, "lineItems">,
  oldNumber: string,
  jobNumber: string,
): { info: string; warnings: string[] } {
  const job = jobNumber.trim() ? ` on ${jobNumber.trim()}` : "";
  const count = result.structures.length;
  if (count === 0) {
    return {
      info: "Nothing was changed: those structures are already on this quote.",
      warnings: [],
    };
  }
  const names = joinNames(result.structures);
  const sheets =
    count === 1 ? "Its drill sheet is saved" : "Their drill sheets are saved";
  const lead = result.replaced
    ? `${names} now ${count === 1 ? "comes" : "come"} from Quick Build${oldNumber.trim() && count > 1 ? `, in place of the ${oldNumber.trim()} line` : ""}.`
    : `Added ${names} from Quick Build.`;
  const added =
    result.castingsAdded.length > 0
      ? ` Added below: ${joinNames(
          result.castingsAdded.map((casting) => `${casting.qty} ${casting.name}`),
        )}.`
      : "";
  const info = `${lead} ${sheets}${job}.${added} Nothing is saved on this quote until you save it.`;

  const warnings: string[] = [];
  if (result.castingsKept.length > 0) {
    warnings.push(
      `${joinNames(
        result.castingsKept.map(
          (casting) => `${casting.name} is already on this quote with a count of ${casting.qty}`,
        ),
      )}. ${result.castingsKept.length === 1 ? "That count was" : "Those counts were"} left as typed: raise ${result.castingsKept.length === 1 ? "it" : "them"} if ${count === 1 ? "this structure's casting is" : "these structures' castings are"} not counted yet.`,
    );
  }
  if (
    result.replaced &&
    result.oldPrice != null &&
    result.newPrice != null &&
    Math.abs(result.oldPrice - result.newPrice) >= 0.005
  ) {
    warnings.push(
      `${oldNumber.trim() || "The old line"} was ${money.format(result.oldPrice)} each on this quote. Quick Build gives ${money.format(result.newPrice)}. Type the old price on the line if it should stay.`,
    );
  }
  if (result.unpriced.length > 0) {
    warnings.push(
      `No price was found for ${joinNames(result.unpriced)}. ${result.unpriced.length === 1 ? "That line is" : "Those lines are"} at $0.00: type the price in.`,
    );
  }
  return { info, warnings };
}
