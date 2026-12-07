// Where the boots of a quote's round structures are priced: inside each
// structure's own line, or on lines of their own under the structures (the
// quote's "Boots on their own lines" check box).
//
// A structure line keeps the calculation it came from, and that calculation
// lists its boots. In the structure's line they are part of its price and
// take the Boots discount by their share of it (lib/pricing/line-discount.ts).
// On their own lines the structure's price leaves them out, and one line per
// kind of boot carries the count across every structure, the way castings
// are listed.
//
// Only a boot is charged for: an opening with no boot costs nothing, so a
// rectangular structure has nothing to move.
//
// Pure, so the rules are unit-testable.

import { quoteLineItemTypeLabels } from "@/lib/quotes/constants";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

/** One kind of boot on a structure: which pipe, how many, what each costs. */
export type QuoteStructureBoot = {
  /** The pipe the boot takes, as the catalog names it: `12" HDPE`. */
  label: string;
  /** The boot's model from the catalog, when it has one. */
  model: string | null;
  /** Boots of this kind on one structure. */
  qty: number;
  /** List price of one boot. */
  unitPrice: number;
};

/** The part of a structure's stored calculation this file reads. */
type BootsConfig = {
  boots?: QuoteStructureBoot[];
  bootsOnOwnLines?: boolean;
  bootsPrice?: number;
  totalPrice?: number;
};

/** What a boot line's saved configuration looks like. */
export const STRUCTURE_BOOT_LINE_KIND = "STRUCTURE_BOOT";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Equal boots counted together, in the order they first appear. */
export function collectStructureBoots(
  boots: QuoteStructureBoot[],
): QuoteStructureBoot[] {
  const merged = new Map<string, QuoteStructureBoot>();
  for (const boot of boots) {
    // A boot with no price is not charged for, so it is not listed either.
    if (!(boot.qty > 0) || !Number.isFinite(boot.unitPrice) || boot.unitPrice <= 0) {
      continue;
    }
    const key = bootLineKey(boot);
    const existing = merged.get(key);
    if (existing) {
      existing.qty += boot.qty;
    } else {
      merged.set(key, { ...boot });
    }
  }
  return [...merged.values()];
}

/** The boots as a stored calculation holds them, or undefined for none. */
export function parseStructureBootsJson(
  value: unknown,
): QuoteStructureBoot[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const boots: QuoteStructureBoot[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const { label, model, qty, unitPrice } = entry as Record<string, unknown>;
    if (
      typeof label !== "string" ||
      typeof qty !== "number" ||
      typeof unitPrice !== "number" ||
      !(qty > 0) ||
      !Number.isFinite(unitPrice)
    ) {
      continue;
    }
    boots.push({
      label,
      model: typeof model === "string" && model.trim() ? model : null,
      qty,
      unitPrice,
    });
  }
  return boots;
}

/**
 * The boots a structure's calculation charges for. A line saved before the
 * calculation listed them only knows what they cost together, so its boots
 * count as one set at that price until the line is updated from its sheet.
 */
export function structureBoots(
  config: BootsConfig | null | undefined,
): QuoteStructureBoot[] {
  if (!config) {
    return [];
  }
  if (config.boots) {
    return collectStructureBoots(config.boots);
  }
  return typeof config.bootsPrice === "number" && config.bootsPrice > 0
    ? [{ label: "", model: null, qty: 1, unitPrice: round2(config.bootsPrice) }]
    : [];
}

/** What the boots of one structure cost together, at list price. */
export function structureBootsTotal(
  config: BootsConfig | null | undefined,
): number {
  return round2(
    structureBoots(config).reduce(
      (sum, boot) => sum + boot.qty * boot.unitPrice,
      0,
    ),
  );
}

/** The same for every boot of a kind, so one line can count them all. */
export function bootLineKey(boot: QuoteStructureBoot): string {
  return [
    boot.label.trim().toLowerCase(),
    (boot.model ?? "").trim().toLowerCase(),
    boot.unitPrice.toFixed(2),
  ].join("|");
}

/** `12" HDPE Boot (S106-12)`. */
export function bootLineDescription(boot: QuoteStructureBoot): string {
  const label = boot.label.trim();
  if (!label) {
    return "Boots for one structure";
  }
  const model = boot.model?.trim();
  return model ? `${label} Boot (${model})` : `${label} Boot`;
}

/** A line that lists boots taken out of the structures' prices. */
export function isBootLine(
  line: Pick<EditableQuoteLineItem, "bootKey">,
): boolean {
  return Boolean(line.bootKey);
}

/** What a boot line saves in place of a calculation, so it is known again. */
export function bootLineConfigJson(bootKey: string): Record<string, unknown> {
  return { kind: STRUCTURE_BOOT_LINE_KIND, key: bootKey };
}

/** The key of a saved boot line, or null for any other line. */
export function bootKeyFromConfigJson(value: unknown): string | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const { kind, key } = value as { kind?: unknown; key?: unknown };
  return kind === STRUCTURE_BOOT_LINE_KIND && typeof key === "string" && key
    ? key
    : null;
}

function isRoundStructureLine(line: EditableQuoteLineItem): boolean {
  return line.type === "CONFIGURABLE_STRUCTURE" && line.structureConfig != null;
}

function lineQuantity(line: EditableQuoteLineItem): number {
  const parsed = Number.parseFloat(line.qty);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * One structure line with its boots where the quote wants them. Moving the
 * boots out takes what they cost off the line's price and its calculation's
 * total; moving them back adds it again. A price typed over on the line
 * moves by the same amount, so the quote's total stays what it was. A
 * discount that was not typed goes back to the standard one, which is no
 * longer the same percent. Returns the same line when nothing moves.
 */
export function placeStructureBoots(
  line: EditableQuoteLineItem,
  ownLines: boolean,
): EditableQuoteLineItem {
  const config = line.structureConfig;
  if (!isRoundStructureLine(line) || !config) {
    return line;
  }
  if ((config.bootsOnOwnLines === true) === ownLines) {
    return line;
  }
  const boots = structureBoots(config);
  const bootsTotal = structureBootsTotal(config);
  if (bootsTotal <= 0) {
    return line;
  }
  const delta = ownLines ? -bootsTotal : bootsTotal;
  const { bootsOnOwnLines: _placement, ...rest } = config;
  const structureConfig = {
    ...rest,
    boots,
    ...(typeof config.totalPrice === "number"
      ? { totalPrice: round2(Math.max(0, config.totalPrice + delta)) }
      : {}),
    ...(ownLines ? { bootsOnOwnLines: true } : {}),
  };
  const price = Number.parseFloat(line.unitPrice);
  const next: EditableQuoteLineItem = {
    ...line,
    structureConfig,
    unitPrice: Number.isFinite(price)
      ? Math.max(0, price + delta).toFixed(2)
      : line.unitPrice,
  };
  if (!line.discountTyped && line.discountPercent !== undefined) {
    next.discountPercent = undefined;
  }
  return next;
}

function newBootLine(
  boot: QuoteStructureBoot,
  bootKey: string,
  qty: number,
  makeId: () => string,
): EditableQuoteLineItem {
  return {
    id: makeId(),
    lineNumber: 0,
    type: "MISC",
    typeLabel: quoteLineItemTypeLabels.MISC,
    item: "BOOT",
    description: bootLineDescription(boot),
    qty: String(qty),
    unit: "EA",
    unitPrice: boot.unitPrice.toFixed(2),
    weight: "",
    yards: "",
    taxable: true,
    productId: null,
    bootKey,
  };
}

/**
 * The quote's lines with the boots of its round structures where the check
 * box says: every structure line priced with or without them, and with them
 * out, one line per kind of boot under the quote's last structure line, so
 * they sit between the structures and the castings.
 *
 * A boot line's count always follows the structures: it is what they call
 * for, times each structure's quantity. Its price, discount and wording can
 * be typed over and stay. With the box cleared the boot lines go and the
 * structures take their boots back. Returns the same array when nothing
 * changes, so it is safe to run on every change to the lines.
 */
export function applyBootsPlacement(
  lineItems: EditableQuoteLineItem[],
  ownLines: boolean,
  makeId: () => string,
): EditableQuoteLineItem[] {
  let changed = false;
  const placed = lineItems.map((line) => {
    const next = placeStructureBoots(line, ownLines);
    if (next !== line) {
      changed = true;
    }
    return next;
  });

  const wanted = new Map<string, { boot: QuoteStructureBoot; qty: number }>();
  let lastStructure = -1;
  placed.forEach((line, index) => {
    if (line.type === "CONFIGURABLE_STRUCTURE") {
      lastStructure = index;
    }
    const config = line.structureConfig;
    if (!isRoundStructureLine(line) || config?.bootsOnOwnLines !== true) {
      return;
    }
    const quantity = lineQuantity(line);
    for (const boot of structureBoots(config)) {
      const key = bootLineKey(boot);
      const entry = wanted.get(key);
      if (entry) {
        entry.qty += boot.qty * quantity;
      } else {
        wanted.set(key, { boot, qty: boot.qty * quantity });
      }
    }
  });

  const kept = new Set<string>();
  const next: EditableQuoteLineItem[] = [];
  let insertAt = 0;
  placed.forEach((line, index) => {
    if (line.bootKey) {
      const want = wanted.get(line.bootKey);
      if (!want || kept.has(line.bootKey)) {
        changed = true;
      } else {
        kept.add(line.bootKey);
        if (Number.parseFloat(line.qty) === want.qty) {
          next.push(line);
        } else {
          changed = true;
          next.push({ ...line, qty: String(want.qty) });
        }
      }
    } else {
      next.push(line);
    }
    if (index === lastStructure) {
      insertAt = next.length;
    }
  });

  const additions = [...wanted.entries()]
    .filter(([key]) => !kept.has(key))
    .map(([key, { boot, qty }]) => newBootLine(boot, key, qty, makeId));
  if (additions.length > 0) {
    changed = true;
    // Under the structures, after any boot line already sitting there.
    while (insertAt < next.length && next[insertAt].bootKey) {
      insertAt += 1;
    }
    next.splice(insertAt, 0, ...additions);
  }

  if (!changed) {
    return lineItems;
  }
  return next.map((line, index) =>
    line.lineNumber === index + 1 ? line : { ...line, lineNumber: index + 1 },
  );
}

/**
 * A line fresh from its sheet with its boots placed the way the quote's own
 * line has them, so the two compare like for like.
 */
export function placeBootsLike(
  fresh: EditableQuoteLineItem,
  onQuote: EditableQuoteLineItem,
): EditableQuoteLineItem {
  return placeStructureBoots(
    fresh,
    onQuote.structureConfig?.bootsOnOwnLines === true,
  );
}

/** The boots of a line's calculation as one text, to tell when they changed. */
export function structureBootsSignature(
  config: BootsConfig | null | undefined,
): string {
  return structureBoots(config)
    .map((boot) => `${bootLineKey(boot)}x${boot.qty}`)
    .join(",");
}
