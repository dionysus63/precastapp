// A quote keeps a copy of each Quick Build structure it lists. When the
// structure is changed later (a rim, an invert, the casting; in the Quick
// Build grid or on its saved drill sheet), or its drill sheet is made, the
// copy on the quote is out of date. This works out what is different and
// what the quote's lines become when the changes are taken.
//
// Nothing here changes a quote by itself: the quote form shows the list and
// its Update Quote button applies it. A price, description or casting count
// typed by hand on the quote is kept.
//
// Pure, so the rules are unit-testable. The fresh lines come from
// quote-from-sheets.ts and quote-from-quick-build.ts through
// loadQuoteLinesForSheets.

import { joinNames } from "@/lib/quotes/quote-from-sheets";
import {
  formatRectStructureDescription,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import {
  formatStructureDescription,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import {
  isQuickBuildGridLine,
  isQuickBuildLine,
  isSavedSheetLine,
  savedSheetLineNumbers,
} from "@/lib/quotes/saved-sheet-line";
import { depthText } from "@/lib/quotes/structure-description";
import {
  placeBootsLike,
  structureBootsSignature,
} from "@/lib/quotes/structure-boots";
import { isCalculatedStructureDescription } from "@/lib/quotes/structure-line-description";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";
import {
  allStructureCastings,
  suppliedCastingIds,
  type ExtraCasting,
} from "@/lib/structure-castings";

function numberKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function toNumber(value: string | number | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function sameMoney(first: number, second: number): boolean {
  return Math.abs(first - second) < 0.005;
}

export { isSavedSheetLine, savedSheetLineNumbers };

type AnyConfig = QuoteStructureConfig | RectQuoteStructureConfig;

function lineConfig(line: EditableQuoteLineItem): AnyConfig | null {
  return line.rectStructureConfig ?? line.structureConfig ?? null;
}

function isRectConfig(config: AnyConfig): config is RectQuoteStructureConfig {
  return (config as RectQuoteStructureConfig).shape === "RECTANGULAR";
}

/** Every casting of a structure line, the first one first. */
function configCastings(config: AnyConfig | null): ExtraCasting[] {
  return config
    ? allStructureCastings(
        config.castingProductId,
        config.castingByOthers,
        config.extraCastings,
      )
    : [];
}

/** What the line said and cost when it was last taken from its sheet. */
function lineAsCalculated(line: EditableQuoteLineItem): {
  price: number;
  description: string;
  /**
   * The castings the quote sells for this structure, one entry each (a
   * grease trap with two of the same lists it twice); empty when none.
   */
  castingProductIds: string[];
  /** The castings and who supplies them, to tell when any of it changed. */
  castingRaw: string;
} {
  const config = lineConfig(line);
  if (!config) {
    return {
      price: toNumber(line.unitPrice),
      description: line.description,
      castingProductIds: [],
      castingRaw: "",
    };
  }
  const castings = configCastings(config);
  return {
    price: config.totalPrice ?? toNumber(line.unitPrice),
    description: isRectConfig(config)
      ? formatRectStructureDescription(config)
      : formatStructureDescription(config),
    // A casting the contractor supplies is not on the quote, so it is not
    // in the counts either.
    castingProductIds: suppliedCastingIds(castings),
    castingRaw: castings
      .map(
        (casting) =>
          `${casting.castingProductId}|${casting.byOthers ? "others" : ""}`,
      )
      .join(","),
  };
}

function feet(value: number | null | undefined): string {
  return value == null ? "none" : `${value.toFixed(2)}'`;
}

function pipeCount(config: AnyConfig): number {
  if (isRectConfig(config)) {
    const drawn = config.openings.filter(
      (opening) => opening.pipeSizeInches != null,
    ).length;
    // A structure priced without its openings keeps its pipes as a list.
    return drawn > 0
      ? drawn
      : (config.penetrations ?? []).reduce((sum, pipe) => sum + pipe.qty, 0);
  }
  if (config.openings?.length) {
    return config.openings.length;
  }
  const listed = (config.penetrations ?? []).reduce(
    (sum, pipe) => sum + pipe.qty,
    0,
  );
  return listed > 0 ? listed : (config.bootCount ?? 0);
}

/** The differences worth naming, in the order the office reads a sheet. */
function describeDifferences(
  before: AnyConfig | null,
  after: AnyConfig | null,
): string[] {
  if (!before || !after) {
    return [];
  }
  const what: string[] = [];
  if ((before.templateName ?? "") !== (after.templateName ?? "")) {
    what.push(`Template ${before.templateName ?? "none"} to ${after.templateName ?? "none"}`);
  }
  if (isRectConfig(before) && isRectConfig(after)) {
    if (
      before.insideLengthFeet !== after.insideLengthFeet ||
      before.insideWidthFeet !== after.insideWidthFeet
    ) {
      what.push("Inside size");
    }
  }
  if (before.depthFeet != null || after.depthFeet != null) {
    // Priced from a depth on one side or both: the rim and low invert kept
    // with such a structure only stand in for its depth.
    if (before.depthFeet != null && after.depthFeet != null) {
      if (feet(before.depthFeet) !== feet(after.depthFeet)) {
        what.push(`Depth ${feet(before.depthFeet)} to ${feet(after.depthFeet)}`);
      }
    } else if (before.depthFeet != null) {
      what.push(
        `Rim ${after.rimElevation.toFixed(2)} and low invert ${after.lowInvertElevation.toFixed(2)} in place of ${depthText(before.depthFeet).toLowerCase()}`,
      );
    } else if (after.depthFeet != null) {
      what.push(
        `${depthText(after.depthFeet)} in place of rim and inverts`.replace(
          " Deep ",
          " deep ",
        ),
      );
    }
  } else {
    if (feet(before.rimElevation) !== feet(after.rimElevation)) {
      what.push(`Rim ${feet(before.rimElevation)} to ${feet(after.rimElevation)}`);
    }
    if (feet(before.lowInvertElevation) !== feet(after.lowInvertElevation)) {
      what.push(
        `Low invert ${feet(before.lowInvertElevation)} to ${feet(after.lowInvertElevation)}`,
      );
    }
  }
  if (feet(before.wallHeightFeet) !== feet(after.wallHeightFeet)) {
    what.push(`Wall ${feet(before.wallHeightFeet)} to ${feet(after.wallHeightFeet)}`);
  }
  if (pipeCount(before) !== pipeCount(after)) {
    what.push(`Pipes ${pipeCount(before)} to ${pipeCount(after)}`);
  }
  return what;
}

export type SheetStructureChange = {
  lineId: string;
  structureNumber: string;
  /** What is different on the sheet, such as "Rim 24.50' to 25.00'". */
  what: string[];
  /** The line's price on the quote now. */
  oldPrice: number;
  /** What the sheet works out to now. */
  sheetPrice: number;
  /** The price the line has after Update Quote. */
  newPrice: number;
  /** The price was typed by hand on the quote, so it stays. */
  priceKept: boolean;
  /** The description was typed by hand on the quote, so it stays. */
  descriptionKept: boolean;
};

export type SheetCastingChange = {
  /** The casting line on the quote, or null when a line is added. */
  lineId: string | null;
  productId: string;
  name: string;
  oldQty: number;
  /** 0 takes the casting line off the quote. */
  newQty: number;
  /** A line is added and the price list has no price for the casting. */
  unpriced?: boolean;
};

export type SheetChanges = {
  structures: SheetStructureChange[];
  castings: SheetCastingChange[];
};

export function hasSheetChanges(changes: SheetChanges): boolean {
  return changes.structures.length > 0 || changes.castings.length > 0;
}

type Plan = { changes: SheetChanges; lineItems: EditableQuoteLineItem[] };

function planSheetChanges(
  current: EditableQuoteLineItem[],
  fresh: EditableQuoteLineItem[],
): Plan {
  const freshByNumber = new Map<string, EditableQuoteLineItem>();
  for (const line of fresh) {
    const key = numberKey(line.item);
    if (key && line.type === "CONFIGURABLE_STRUCTURE" && !freshByNumber.has(key)) {
      freshByNumber.set(key, line);
    }
  }

  const structures: SheetStructureChange[] = [];
  // Castings the quote's sheet structures called for before and call for
  // now, by product. Only the difference is applied to a casting line, so a
  // count changed by hand on the quote keeps its difference.
  const castingBefore = new Map<string, number>();
  const castingAfter = new Map<string, number>();
  const bump = (map: Map<string, number>, id: string, by: number) => {
    if (id) {
      map.set(id, (map.get(id) ?? 0) + by);
    }
  };

  let lineItems = current.map((line) => {
    const freshLine = isQuickBuildLine(line)
      ? freshByNumber.get(numberKey(line.item))
      : undefined;
    if (!freshLine) {
      return line;
    }
    // A sheet always works its price out with the boots in. When the quote
    // lists this structure's boots on lines of their own, the fresh line is
    // read the same way, so only a real change shows.
    const sheetLine = placeBootsLike(freshLine, line);
    const before = lineAsCalculated(line);
    const after = lineAsCalculated(sheetLine);
    const sheetPrice = toNumber(sheetLine.unitPrice);
    const quantity = Math.max(1, Math.round(toNumber(line.qty)) || 1);
    for (const id of before.castingProductIds) {
      bump(castingBefore, id, quantity);
    }
    for (const id of after.castingProductIds) {
      bump(castingAfter, id, quantity);
    }

    // Both sides are read the same way (from the stored calculation), so a
    // line that has taken its sheet's calculation never shows as changed.
    const priceChanged = !sameMoney(before.price, after.price);
    const descriptionChanged =
      before.description.trim() !== after.description.trim();
    const castingChanged = before.castingRaw !== after.castingRaw;
    // Boots on their own lines are counted from the structure's stored
    // calculation, so other boots are a change even when the structure's
    // own price and wording stay as they are.
    const bootsChanged =
      line.structureConfig?.bootsOnOwnLines === true &&
      structureBootsSignature(line.structureConfig) !==
        structureBootsSignature(sheetLine.structureConfig);
    // The structure's drill sheet was made (or is gone again) since the
    // line was taken: the line follows the sheet from here on.
    const sourceChanged =
      isSavedSheetLine(line) !== isSavedSheetLine(sheetLine) &&
      isQuickBuildLine(sheetLine);
    if (
      !priceChanged &&
      !descriptionChanged &&
      !castingChanged &&
      !bootsChanged &&
      !sourceChanged
    ) {
      return line;
    }

    // Typed by hand on the quote: no longer what the sheet gave the line.
    const oldPrice = toNumber(line.unitPrice);
    const priceTyped = !sameMoney(oldPrice, before.price);
    // The line may show fewer parts than the full wording (the quote's
    // check boxes), or still read the way the app wrote it before
    // 2026-12-07; neither is typed.
    const ownConfig = lineConfig(line);
    const descriptionTyped = ownConfig
      ? !isCalculatedStructureDescription(line.description, ownConfig, {
          legacy: true,
        })
      : line.description.trim() !== before.description.trim();
    const priceKept = priceChanged && priceTyped;
    const descriptionKept = descriptionChanged && descriptionTyped;
    const what = describeDifferences(lineConfig(line), lineConfig(sheetLine));
    if (sourceChanged) {
      what.unshift(
        isSavedSheetLine(sheetLine)
          ? "Drill sheet made"
          : "Drill sheet no longer saved",
      );
    }
    if (castingChanged) {
      const castingsBefore = configCastings(lineConfig(line));
      const castingsAfter = configCastings(lineConfig(sheetLine));
      if (castingsBefore.length <= 1 && castingsAfter.length <= 1) {
        const wasByOthers = castingsBefore[0]?.byOthers === true;
        const isByOthers = castingsAfter[0]?.byOthers === true;
        what.push(
          wasByOthers === isByOthers
            ? "Casting"
            : isByOthers
              ? "Casting now by others"
              : "Casting now supplied by us",
        );
      } else {
        what.push(
          castingsBefore.length === castingsAfter.length
            ? "Castings"
            : `Castings ${castingsBefore.length} to ${castingsAfter.length}`,
        );
      }
    }
    if (bootsChanged && !what.some((entry) => entry.startsWith("Pipes "))) {
      what.push("Boots");
    }
    if (what.length === 0) {
      what.push(priceChanged ? "Price on the price list" : "Details");
    }
    structures.push({
      lineId: line.id,
      structureNumber: line.item.trim(),
      what,
      oldPrice,
      sheetPrice,
      newPrice: priceTyped ? oldPrice : sheetPrice,
      priceKept,
      descriptionKept,
    });
    const updated: EditableQuoteLineItem = {
      ...line,
      description: descriptionTyped ? line.description : sheetLine.description,
      unitPrice: priceTyped ? line.unitPrice : sheetLine.unitPrice,
      weight: sheetLine.weight,
      ...(sourceChanged ? { statusNote: sheetLine.statusNote } : {}),
    };
    // The stored calculation always follows the sheet, also under a typed
    // price, so the next comparison starts from here.
    delete updated.structureConfig;
    delete updated.rectStructureConfig;
    if (sheetLine.rectStructureConfig) {
      updated.rectStructureConfig = sheetLine.rectStructureConfig;
    } else if (sheetLine.structureConfig) {
      updated.structureConfig = sheetLine.structureConfig;
    }
    return updated;
  });

  const castings: SheetCastingChange[] = [];
  const productIds = new Set([...castingBefore.keys(), ...castingAfter.keys()]);
  const additions: EditableQuoteLineItem[] = [];
  const removals = new Set<string>();
  for (const productId of productIds) {
    const difference =
      (castingAfter.get(productId) ?? 0) - (castingBefore.get(productId) ?? 0);
    if (difference === 0) {
      continue;
    }
    const onQuote = lineItems.find(
      (line) => line.type === "STOCK_PRODUCT" && line.productId === productId,
    );
    const template = fresh.find(
      (line) => line.type === "STOCK_PRODUCT" && line.productId === productId,
    );
    if (onQuote) {
      const oldQty = toNumber(onQuote.qty);
      const newQty = Math.max(0, oldQty + difference);
      castings.push({
        lineId: onQuote.id,
        productId,
        name: onQuote.description || onQuote.item || "Casting",
        oldQty,
        newQty,
      });
      if (newQty === 0) {
        removals.add(onQuote.id);
      } else {
        lineItems = lineItems.map((line) =>
          line.id === onQuote.id ? { ...line, qty: String(newQty) } : line,
        );
      }
    } else if (difference > 0 && template) {
      // A casting the quote does not list yet comes in at the list price,
      // for the structures that now use it.
      castings.push({
        lineId: null,
        productId,
        name: template.description || template.item || "Casting",
        oldQty: 0,
        newQty: difference,
        ...(toNumber(template.unitPrice) === 0 ? { unpriced: true } : {}),
      });
      additions.push({ ...template, qty: String(difference) });
    }
    // A casting line taken off the quote by hand stays off.
  }

  if (removals.size > 0 || additions.length > 0) {
    lineItems = [
      ...lineItems.filter((line) => !removals.has(line.id)),
      ...additions,
    ];
  }
  lineItems = lineItems.map((line, index) =>
    line.lineNumber === index + 1 ? line : { ...line, lineNumber: index + 1 },
  );

  return { changes: { structures, castings }, lineItems };
}

/**
 * What changed on the drill sheets since the quote's lines were taken from
 * them. `fresh` holds the lines the quote's sheets give now: one structure
 * line per sheet and their casting lines.
 */
export function findSheetChanges(
  current: EditableQuoteLineItem[],
  fresh: EditableQuoteLineItem[],
): SheetChanges {
  return planSheetChanges(current, fresh).changes;
}

/**
 * The quote's lines with the sheet changes taken: descriptions, prices and
 * weights of the changed structures, and the casting counts. Typed prices
 * and descriptions stay. Taking the changes twice changes nothing more.
 */
export function applySheetChanges(
  current: EditableQuoteLineItem[],
  fresh: EditableQuoteLineItem[],
): EditableQuoteLineItem[] {
  return planSheetChanges(current, fresh).lineItems;
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** The notes shown above the quote form after the changes were taken. */
export function sheetChangesNotes(
  changes: SheetChanges,
  jobNumber: string,
): { info: string; warnings: string[] } {
  const job = jobNumber.trim() ? ` on ${jobNumber.trim()}` : "";
  const numbers = changes.structures.map((change) => change.structureNumber);
  const castings =
    changes.castings.length > 0
      ? numbers.length > 0
        ? ", with the casting counts,"
        : "the casting counts"
      : "";
  const info = hasSheetChanges(changes)
    ? `Updated ${numbers.length > 0 ? joinNames(numbers) : ""}${castings} from Quick Build${job}. Nothing is saved on this quote until you save it.`
    : "Nothing to update: the quote's lines already match Quick Build.";
  const warnings: string[] = [];
  for (const change of changes.structures) {
    if (change.priceKept) {
      warnings.push(
        `${change.structureNumber} keeps the price typed on this quote, ${money.format(change.oldPrice)}. Quick Build now gives ${money.format(change.sheetPrice)}.`,
      );
    }
    if (change.descriptionKept) {
      warnings.push(
        `${change.structureNumber} keeps the description typed on this quote.`,
      );
    }
  }
  const unpriced = changes.castings
    .filter((change) => change.unpriced)
    .map((change) => change.name);
  if (unpriced.length > 0) {
    warnings.push(
      `No price was found for ${joinNames(unpriced)}. ${unpriced.length === 1 ? "That line is" : "Those lines are"} at $0.00: type the price in.`,
    );
  }
  return { info, warnings };
}

/**
 * Drill sheets were given new structure numbers in Quick Build: their lines
 * on the quote take the new numbers, so they stay tied to their sheets.
 */
export function renameSavedSheetLines(
  lineItems: EditableQuoteLineItem[],
  renames: { from: string; to: string }[],
): EditableQuoteLineItem[] {
  const next = new Map<string, string>();
  for (const rename of renames) {
    const from = numberKey(rename.from);
    const to = rename.to.trim();
    if (from && to && from !== numberKey(to)) {
      next.set(from, to);
    }
  }
  if (next.size === 0) {
    return lineItems;
  }
  return lineItems.map((line) => {
    const to = isQuickBuildLine(line) ? next.get(numberKey(line.item)) : undefined;
    return to ? { ...line, item: to } : line;
  });
}

/**
 * Takes a line off the quote. When it is a Quick Build structure, its
 * castings come out of the counts with it (and a casting line goes at
 * zero), so the castings below still match the structures above. A casting
 * supplied by others was never counted.
 */
export function removeLineWithCasting(
  lineItems: EditableQuoteLineItem[],
  lineId: string,
): {
  lineItems: EditableQuoteLineItem[];
  /** The structure taken off, when it was a Quick Build structure. */
  structureNumber: string | null;
  /** It is still in the Quick Build grid: it has no drill sheet. */
  inGrid: boolean;
  /** The casting lines that moved, one entry per casting product. */
  castings: SheetCastingChange[];
} {
  const removed = lineItems.find((line) => line.id === lineId);
  if (!removed) {
    return { lineItems, structureNumber: null, inGrid: false, castings: [] };
  }
  let next = lineItems.filter((line) => line.id !== lineId);
  const castings: SheetCastingChange[] = [];
  const fromSheet = isQuickBuildLine(removed);
  const quantity = Math.max(1, Math.round(toNumber(removed.qty)) || 1);
  // How many of each casting the structure carried (two of the same count
  // twice).
  const perProduct = new Map<string, number>();
  for (const id of fromSheet ? lineAsCalculated(removed).castingProductIds : []) {
    perProduct.set(id, (perProduct.get(id) ?? 0) + quantity);
  }
  for (const [productId, count] of perProduct) {
    const castingLine = next.find(
      (line) => line.type === "STOCK_PRODUCT" && line.productId === productId,
    );
    if (!castingLine) {
      continue;
    }
    const oldQty = toNumber(castingLine.qty);
    const newQty = Math.max(0, oldQty - count);
    castings.push({
      lineId: castingLine.id,
      productId,
      name: castingLine.description || castingLine.item || "Casting",
      oldQty,
      newQty,
    });
    next =
      newQty === 0
        ? next.filter((line) => line.id !== castingLine.id)
        : next.map((line) =>
            line.id === castingLine.id ? { ...line, qty: String(newQty) } : line,
          );
  }
  return {
    lineItems: next.map((line, index) =>
      line.lineNumber === index + 1 ? line : { ...line, lineNumber: index + 1 },
    ),
    structureNumber: fromSheet ? removed.item.trim() : null,
    inGrid: isQuickBuildGridLine(removed),
    castings,
  };
}

/** The note shown after a Quick Build structure was taken off the quote. */
export function removedStructureNote(
  structureNumber: string,
  castings: SheetCastingChange[],
  inGrid = false,
): { info: string; warnings: string[] } {
  const what = castings.map((casting) =>
    casting.newQty === 0
      ? `${casting.name} came off with it`
      : `${casting.name} went from ${casting.oldQty} to ${casting.newQty}`,
  );
  return {
    info: `Removed ${structureNumber || "the structure"} from this quote. ${what.join(". ")}. ${inGrid ? "It stays in the job's Quick Build" : "Its drill sheet stays on the job"}.`,
    warnings: [],
  };
}
