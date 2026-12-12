/**
 * What goes in the walk-in barcode book: one chapter per product group, the
 * group's own products first, then each sub-group under its own heading, all
 * in the order set on Settings → Product Groups. Everything in a group is in
 * the book (Nick, 2026-12-12); a product in two groups is printed in both.
 *
 * Pure: no database, no HTML. `book-data.ts` loads what this needs,
 * `book-layout.ts` puts the chapters on pages, `book-html.ts` draws them.
 */

import { code128ModuleCount, encodeCode128 } from "@/lib/barcode/code128";
import type { ProductGroupSnapshot } from "@/lib/product-groups/group-editing";
import { scanCommandFor } from "@/lib/scanner/scan-codes";
import { SCAN_MIN_LENGTH } from "@/lib/scanner/scan-detector";

/** Width of the thinnest bar the scanner test was happy with (13 mil). */
export const BOOK_BAR_WIDTH_IN = 0.013;
/** Thinner than this a long code is not worth printing: it may not scan. */
export const BOOK_MIN_BAR_WIDTH_IN = 0.0075;
/** Room a column leaves for the bars, quiet zones taken off. */
export const BOOK_MAX_BARCODE_WIDTH_IN = 3.25;

export type BookProductInput = {
  id: string;
  productCode: string;
  name: string;
  unit: string;
  /** List price on the default price list, null when it has none. */
  listPrice: number | null;
};

/** Why an entry prints without a barcode. */
export type BookEntryProblem =
  /** A character a barcode cannot hold (Ø, an accent, a tab). */
  | "characters"
  /** Shorter than the app takes as a scan. */
  | "too-short"
  /** So long its bars would be too thin to scan. */
  | "too-long"
  /** The same text as a command barcode, which always wins. */
  | "reserved";

export type BookEntry = {
  productId: string;
  /** What the barcode holds and the scanner types: the trimmed code. */
  code: string;
  name: string;
  unit: string;
  listPrice: number | null;
  problem: BookEntryProblem | null;
};

export type BookSection = {
  /** The sub-group's name; null for products put straight in the group. */
  title: string | null;
  entries: BookEntry[];
};

export type BookChapter = {
  groupId: string;
  name: string;
  sections: BookSection[];
  entryCount: number;
};

export const bookEntryProblemLabels: Record<BookEntryProblem, string> = {
  characters: "has a character a barcode cannot hold",
  "too-short": `is shorter than ${SCAN_MIN_LENGTH} characters`,
  "too-long": "is too long for a barcode that scans",
  reserved: "is the same as the New Walk-In Ticket barcode",
};

export function bookEntryProblem(code: string): BookEntryProblem | null {
  if (scanCommandFor(code)) {
    return "reserved";
  }
  const widths = encodeCode128(code);
  if (!widths) {
    return "characters";
  }
  if (code.length < SCAN_MIN_LENGTH) {
    return "too-short";
  }
  if (
    code128ModuleCount(widths) * BOOK_MIN_BAR_WIDTH_IN >
    BOOK_MAX_BARCODE_WIDTH_IN
  ) {
    return "too-long";
  }
  return null;
}

function toEntry(product: BookProductInput): BookEntry {
  const code = product.productCode.trim();
  return {
    productId: product.id,
    code,
    name: product.name.trim(),
    unit: product.unit.trim() || "EA",
    listPrice: product.listPrice,
    problem: bookEntryProblem(code),
  };
}

/**
 * The chapters, in the order the groups are saved in. `groups` comes from
 * `loadProductGroupSnapshots` (saved order, products in group order);
 * `products` are the ones that can go on a ticket (active). A group's
 * product that is not among them is left out, and so is a chapter that ends
 * up with no products.
 */
export function buildBookChapters(
  groups: readonly ProductGroupSnapshot[],
  products: readonly BookProductInput[],
): BookChapter[] {
  const productById = new Map(products.map((product) => [product.id, product]));
  const sectionFor = (
    group: ProductGroupSnapshot,
    title: string | null,
  ): BookSection => ({
    title,
    entries: group.productIds.flatMap((productId) => {
      const product = productById.get(productId);
      return product ? [toEntry(product)] : [];
    }),
  });

  const chapters: BookChapter[] = [];
  for (const group of groups) {
    if (group.parentId != null) {
      continue;
    }
    const sections = [
      sectionFor(group, null),
      ...groups
        .filter((child) => child.parentId === group.id)
        .map((child) => sectionFor(child, child.name.trim())),
    ].filter((section) => section.entries.length > 0);
    const entryCount = sections.reduce(
      (total, section) => total + section.entries.length,
      0,
    );
    if (entryCount > 0) {
      chapters.push({
        groupId: group.id,
        name: group.name.trim(),
        sections,
        entryCount,
      });
    }
  }
  return chapters;
}

/** Products that can go on a ticket but are in no group, so not in the book. */
export function productsOutsideBook<T extends { id: string }>(
  groups: readonly ProductGroupSnapshot[],
  products: readonly T[],
): T[] {
  const inSomeGroup = new Set(groups.flatMap((group) => group.productIds));
  return products.filter((product) => !inSomeGroup.has(product.id));
}

/** Every entry of the chapters that prints without a barcode. */
export function bookEntriesWithProblems(
  chapters: readonly BookChapter[],
): { chapterName: string; entry: BookEntry }[] {
  return chapters.flatMap((chapter) =>
    chapter.sections.flatMap((section) =>
      section.entries
        .filter((entry) => entry.problem != null)
        .map((entry) => ({ chapterName: chapter.name, entry })),
    ),
  );
}
