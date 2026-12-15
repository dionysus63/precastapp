/**
 * What goes in the walk-in barcode book: one chapter per product group,
 * holding the group's products and those of its sub-groups as one run with
 * no sub-group headings (Nick, 2026-12-14). Everything in a group is in the
 * book (Nick, 2026-12-12); a product in two groups is printed in both.
 *
 * A chapter starts in the order set on Settings → Product Groups (the
 * group's own products, then each sub-group's). Once it is arranged on
 * Walk-Ins → Barcode Book → Arrange it keeps an order of its own
 * (`bookSortOrder`), and any product can be told to start a new page
 * (`bookPageBreak`).
 *
 * Pure: no database, no HTML. `book-data.ts` loads what this needs,
 * `book-layout.ts` puts the chapters on pages, `book-html.ts` draws them.
 */

import { code128ModuleCount, encodeCode128 } from "@/lib/barcode/code128";
import { scanCommandFor } from "@/lib/scanner/scan-codes";
import { SCAN_MIN_LENGTH } from "@/lib/scanner/scan-detector";

/** Width of the thinnest bar the scanner test was happy with (13 mil). */
export const BOOK_BAR_WIDTH_IN = 0.013;
/** Thinner than this a long code is not worth printing: it may not scan. */
export const BOOK_MIN_BAR_WIDTH_IN = 0.0075;
/** Room a column leaves for the bars, quiet zones taken off. */
export const BOOK_MAX_BARCODE_WIDTH_IN = 3.25;

/** A product's place in a group, with what the book keeps about it. */
export type BookMemberInput = {
  /** The ProductGroupMember's id: one product in one group. */
  id: string;
  productId: string;
  /** Place in the chapter once arranged; null follows the group order. */
  bookSortOrder: number | null;
  bookPageBreak: boolean;
};

/** A group or sub-group, its products in the order set on the group. */
export type BookGroupInput = {
  id: string;
  name: string;
  /** Null for a group, the group's id for a sub-group (one level only). */
  parentId: string | null;
  members: BookMemberInput[];
};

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
  /** The ProductGroupMember this entry prints: its key on the Arrange tab. */
  memberId: string;
  productId: string;
  /** What the barcode holds and the scanner types: the trimmed code. */
  code: string;
  name: string;
  unit: string;
  listPrice: number | null;
  problem: BookEntryProblem | null;
  /** Starts a new page (it has no effect on a chapter's first product). */
  newPage: boolean;
};

export type BookChapter = {
  groupId: string;
  name: string;
  /** In the order they print. */
  entries: BookEntry[];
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

function toEntry(member: BookMemberInput, product: BookProductInput): BookEntry {
  const code = product.productCode.trim();
  return {
    memberId: member.id,
    productId: product.id,
    code,
    name: product.name.trim(),
    unit: product.unit.trim() || "EA",
    listPrice: product.listPrice,
    problem: bookEntryProblem(code),
    newPage: member.bookPageBreak,
  };
}

/**
 * A chapter's products in the order the book prints them: the order set on
 * the Arrange tab, and after those, in group order (the group's own, then
 * each sub-group's), the ones that have no place there yet.
 */
export function chapterMembersInBookOrder(
  groups: readonly BookGroupInput[],
  groupId: string,
): BookMemberInput[] {
  const inGroupOrder = groups
    .filter((group) => group.id === groupId)
    .concat(groups.filter((group) => group.parentId === groupId))
    .flatMap((group) => group.members);
  const place = (member: BookMemberInput) =>
    member.bookSortOrder ?? Number.MAX_SAFE_INTEGER;
  // Array.prototype.sort is stable, so ties keep the group order.
  return [...inGroupOrder].sort((a, b) => place(a) - place(b));
}

/**
 * The chapters, in the order the groups are saved in. `groups` come in saved
 * order with their products in group order; `products` are the ones that can
 * go on a ticket (active). A group's product that is not among them is left
 * out, and so is a chapter that ends up with no products.
 */
export function buildBookChapters(
  groups: readonly BookGroupInput[],
  products: readonly BookProductInput[],
): BookChapter[] {
  const productById = new Map(products.map((product) => [product.id, product]));
  const chapters: BookChapter[] = [];
  for (const group of groups) {
    if (group.parentId != null) {
      continue;
    }
    const entries = chapterMembersInBookOrder(groups, group.id).flatMap(
      (member) => {
        const product = productById.get(member.productId);
        return product ? [toEntry(member, product)] : [];
      },
    );
    if (entries.length > 0) {
      chapters.push({
        groupId: group.id,
        name: group.name.trim(),
        entries,
        entryCount: entries.length,
      });
    }
  }
  return chapters;
}

/** Products that can go on a ticket but are in no group, so not in the book. */
export function productsOutsideBook<T extends { id: string }>(
  groups: readonly BookGroupInput[],
  products: readonly T[],
): T[] {
  const inSomeGroup = new Set(
    groups.flatMap((group) => group.members.map((member) => member.productId)),
  );
  return products.filter((product) => !inSomeGroup.has(product.id));
}

/** Every entry of the chapters that prints without a barcode. */
export function bookEntriesWithProblems(
  chapters: readonly BookChapter[],
): { chapterName: string; entry: BookEntry }[] {
  return chapters.flatMap((chapter) =>
    chapter.entries
      .filter((entry) => entry.problem != null)
      .map((entry) => ({ chapterName: chapter.name, entry })),
  );
}
