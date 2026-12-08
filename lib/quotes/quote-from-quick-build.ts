// Quote lines from structures still in the job's Quick Build grid: the ones
// marked For Quote there, with or without their rim and inverts. A structure
// goes on a quote before its drill sheet exists; the sheet is made in the
// same grid once the job is won.
//
// A line built here is the same kind of line a saved drill sheet gives (same
// price math, same stored calculation), told apart by its note
// (IN_QUICK_BUILD_NOTE). It is tied to its structure by the structure
// number, so a change made in the grid later shows on the quote as an
// update to take, and the drill sheet made later takes the line over.
//
// Pure, so the rules are unit-testable; the database side is in
// quote-from-quick-build-load.ts.

import type { OneOffDraftState } from "@/lib/quotes/one-off-draft";
import {
  computeCircularOneOffRow,
  computeRectOneOffRow,
  findDuplicateStructureNumbers,
  type OneOffCircularOptions,
  type OneOffRectOptions,
  type OneOffRow,
  type OneOffRowResult,
  type OneOffShape,
} from "@/lib/quotes/one-off-drill-sheets";
import { rowIsQuotable } from "@/lib/quotes/job-quick-build";
import { quoteLineItemTypeLabels } from "@/lib/quotes/constants";
import type {
  QuoteFromSheetsResult,
  SheetForQuote,
  SheetQuoteRef,
} from "@/lib/quotes/quote-from-sheets";
import {
  formatRectStructureDescription,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";
import {
  createRowId,
  formatStructureDescription,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";
import { allStructureCastings } from "@/lib/structure-castings";

function numberKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** One structure of the grid that can go on a quote. */
export type GridStructureForQuote = {
  structureNumber: string;
  shape: OneOffShape;
  templateName: string;
  wallHeightFeet: number | null;
  /**
   * Priced from this depth and pipe count (Quote by Depth); both null for a
   * structure with its rim and inverts.
   */
  depthFeet: number | null;
  pipeCount: number | null;
  /** From the price list the options were loaded with. */
  unitPrice: number;
  /** The structure's quote line. */
  line: EditableQuoteLineItem;
  /** Its castings, the way a saved sheet lists them. */
  castings: SheetForQuote["castings"];
};

/** A grid structure as the quote form's Add from Quick Build list shows it. */
export type GridStructureChoice = Omit<
  GridStructureForQuote,
  "line" | "castings"
> & {
  /** Another quote of the job that already has this structure. */
  onQuote: SheetQuoteRef | null;
};

/**
 * The quote line for one priced grid structure, or null when it has no
 * price. Its note marks it as still in the Quick Build grid.
 */
export function gridStructureLine(
  structureNumber: string,
  shape: OneOffShape,
  result: OneOffRowResult,
): EditableQuoteLineItem | null {
  const config = result.config;
  if (!config || result.unitPrice == null || config.errorMessage) {
    return null;
  }
  const base = {
    id: createRowId(),
    lineNumber: 0,
    type: "CONFIGURABLE_STRUCTURE" as const,
    typeLabel: quoteLineItemTypeLabels.CONFIGURABLE_STRUCTURE,
    item: structureNumber.trim() || "Structure",
    qty: "1",
    unit: "EA",
    unitPrice: result.unitPrice.toFixed(2),
    yards: "",
    taxable: true,
    statusNote: IN_QUICK_BUILD_NOTE,
  };
  if (shape === "RECTANGULAR") {
    const rect = config as RectQuoteStructureConfig;
    return {
      ...base,
      description: formatRectStructureDescription(rect),
      weight:
        rect.heaviestPickLbs != null
          ? String(Math.round(rect.heaviestPickLbs))
          : "",
      rectStructureConfig: rect,
    };
  }
  const circular = config as QuoteStructureConfig;
  return {
    ...base,
    description: formatStructureDescription(circular),
    weight:
      circular.totalWeightLb != null ? String(circular.totalWeightLb) : "",
    structureConfig: circular,
  };
}

function rowCastings(row: OneOffRow): SheetForQuote["castings"] {
  return allStructureCastings(
    row.castingProductId,
    row.castingByOthers,
    row.extraCastings,
  ).map((casting) => ({
    castingProductId: casting.castingProductId,
    description: null,
    quantity: 1,
    byOthers: casting.byOthers === true,
  }));
}

/**
 * The structures of a job's Quick Build grid that can go on a quote: marked
 * For Quote, still pricing (rim and inverts, or a depth and a pipe count),
 * with a number no other structure of the grid or the job uses. In grid
 * order, round structures first.
 *
 * `takenNumbers` are the numbers the job's own structures already use. A
 * grid structure with one of those is left out: the job's structure is the
 * one a quote line with that number belongs to.
 */
export function gridStructuresForQuote(
  state: Pick<OneOffDraftState, "shapeChoice" | "circular" | "rect">,
  options: { circular: OneOffCircularOptions; rect: OneOffRectOptions },
  takenNumbers: string[] = [],
): GridStructureForQuote[] {
  const usesCircular =
    state.shapeChoice === "CIRCULAR" || state.shapeChoice === "BOTH";
  const usesRect =
    state.shapeChoice === "RECTANGULAR" || state.shapeChoice === "BOTH";
  const circularRows = usesCircular ? (state.circular.rows ?? []) : [];
  const rectRows = usesRect ? (state.rect.rows ?? []) : [];

  const blocked = new Set(takenNumbers.map(numberKey).filter(Boolean));
  for (const number of findDuplicateStructureNumbers(
    [...circularRows, ...rectRows].map((row) => row.structureNumber),
  )) {
    blocked.add(numberKey(number));
  }

  const structures: GridStructureForQuote[] = [];
  const take = (row: OneOffRow, shape: OneOffShape) => {
    if (!row.quoteReady || blocked.has(numberKey(row.structureNumber))) {
      return;
    }
    const result =
      shape === "RECTANGULAR"
        ? computeRectOneOffRow(row, options.rect)
        : computeCircularOneOffRow(row, options.circular);
    if (!rowIsQuotable(row, result)) {
      return;
    }
    const line = gridStructureLine(row.structureNumber, shape, result);
    if (!line || result.unitPrice == null) {
      return;
    }
    const depth = result.estimate ? (result.config?.depthFeet ?? null) : null;
    const pipes = Number((row.pipeCount ?? "").trim());
    structures.push({
      structureNumber: row.structureNumber.trim(),
      shape,
      templateName: result.config?.templateName ?? "",
      wallHeightFeet: result.wallHeightFeet ?? null,
      depthFeet: depth,
      pipeCount: depth != null && Number.isInteger(pipes) ? pipes : null,
      unitPrice: result.unitPrice,
      line,
      castings: rowCastings(row),
    });
  };
  for (const row of circularRows) {
    take(row, "CIRCULAR");
  }
  for (const row of rectRows) {
    take(row, "RECTANGULAR");
  }
  return structures;
}

/** The grid structures with these numbers, in the grid's order. */
export function pickGridStructures(
  structures: GridStructureForQuote[],
  numbers: string[],
): GridStructureForQuote[] {
  const wanted = new Set(numbers.map(numberKey).filter(Boolean));
  return structures.filter((structure) =>
    wanted.has(numberKey(structure.structureNumber)),
  );
}

function isStructure(line: EditableQuoteLineItem): boolean {
  return line.type === "CONFIGURABLE_STRUCTURE";
}

function castingKey(line: EditableQuoteLineItem): string {
  return line.productId
    ? `product:${line.productId}`
    : `typed:${numberKey(line.item)}|${numberKey(line.description)}`;
}

function isUnpriced(line: EditableQuoteLineItem): boolean {
  const price = Number(line.unitPrice);
  return !Number.isFinite(price) || price <= 0;
}

/**
 * The lines of the job's saved sheets and of its grid structures as one
 * set: every structure in number order (MH-2 before MH-10), then the
 * castings, one line per casting with the counts of both added up. The
 * caller leaves out a grid structure whose number a saved sheet has (its
 * castings are counted with the sheet); the check here only guards that.
 */
export function joinSheetAndGridLines(
  sheets: QuoteFromSheetsResult | null,
  gridStructureLines: EditableQuoteLineItem[],
  gridCastingLines: EditableQuoteLineItem[],
): QuoteFromSheetsResult {
  const sheetLines = sheets?.lineItems ?? [];
  const sheetNumbers = new Set(
    sheetLines.filter(isStructure).map((line) => numberKey(line.item)),
  );
  const collator = new Intl.Collator("en", {
    numeric: true,
    sensitivity: "base",
  });
  const structures = [
    ...sheetLines.filter(isStructure),
    ...gridStructureLines.filter(
      (line) => !sheetNumbers.has(numberKey(line.item)),
    ),
  ].sort((a, b) => collator.compare(a.item, b.item));

  const castings: EditableQuoteLineItem[] = [];
  for (const line of [
    ...sheetLines.filter((entry) => !isStructure(entry)),
    ...gridCastingLines,
  ]) {
    const key = castingKey(line);
    const index = castings.findIndex((entry) => castingKey(entry) === key);
    if (index < 0) {
      castings.push(line);
      continue;
    }
    const known = castings[index];
    castings[index] = {
      ...known,
      qty: String((Number(known.qty) || 0) + (Number(line.qty) || 0)),
    };
  }

  const lineItems = [...structures, ...castings].map((line, index) => ({
    ...line,
    lineNumber: index + 1,
  }));
  return {
    lineItems,
    structureCount: structures.length,
    leftOut: sheets?.leftOut ?? [],
    unpriced: lineItems
      .filter(isUnpriced)
      .map((line) =>
        isStructure(line) ? line.item : line.description || line.item,
      ),
  };
}
