/**
 * What the barcode book looked like when it was last printed, and what has
 * changed since.
 *
 * When Mark as Printed is pressed on Walk-Ins → Barcode Book, the app keeps,
 * for every ticked chapter, exactly what that chapter printed. The screen
 * then compares it with the chapter as it would print now and says in plain
 * words what is different, so only the chapters that changed get reprinted.
 * A chapter numbers its own pages, so one chapter changing never touches
 * another.
 *
 * Pure: the stored shape (it goes in a JSON column) and the comparison.
 */

import type { BookChapter } from "@/lib/barcode-book/book";
import type { BookLayout } from "@/lib/barcode-book/book-layout";
import { formatUsd } from "@/lib/format";

/** `chapterKey` of the inside cover; every other key is a product group's id. */
export const COVER_CHAPTER_KEY = "cover";
export const COVER_CHAPTER_NAME = "Inside cover";

export type PrintedEntry = {
  productId: string;
  code: string;
  name: string;
  unit: string;
  listPrice: number | null;
  hasBarcode: boolean;
  /** Ticked "New page" on the Arrange tab. Absent in older printings. */
  newPage?: boolean;
};

export type PrintedChapterContent = {
  kind: "chapter";
  pageCount: number;
  /**
   * Printed without the product codes ("Hide product codes" on the Arrange
   * tab). Absent when the codes were printed, and in older printings.
   */
  hideCodes?: boolean;
  /**
   * The products in print order. Since sub-group headings left the book
   * (2026-12-14) a chapter is kept as one section with no title; a printing
   * from before that holds one section per sub-group, each with its title.
   */
  sections: { title: string | null; entries: PrintedEntry[] }[];
};

export type PrintedCoverContent = {
  kind: "cover";
  /** The chapter names, in binder order. */
  chapters: string[];
};

export type PrintedContent = PrintedChapterContent | PrintedCoverContent;

export function printedChapterContent(
  chapter: BookChapter,
  pageCount: number,
  hideCodes = false,
): PrintedChapterContent {
  return {
    kind: "chapter",
    pageCount,
    ...(hideCodes ? { hideCodes: true } : {}),
    sections: [
      {
        title: null,
        entries: chapter.entries.map((entry, index) => ({
          productId: entry.productId,
          code: entry.code,
          name: entry.name,
          unit: entry.unit,
          listPrice: entry.listPrice,
          hasBarcode: entry.problem == null,
          // A chapter's first product starts its first page anyway.
          ...(entry.newPage && index > 0 ? { newPage: true } : {}),
        })),
      },
    ],
  };
}

export function printedCoverContent(layout: BookLayout): PrintedCoverContent {
  return {
    kind: "cover",
    chapters: layout.chapters.map((chapter) => chapter.name),
  };
}

/** A stored row's JSON, or null when it is not one this version wrote. */
export function parsePrintedContent(value: unknown): PrintedContent | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const content = value as Partial<PrintedContent>;
  if (content.kind === "cover" && Array.isArray(content.chapters)) {
    return content as PrintedCoverContent;
  }
  if (content.kind === "chapter" && Array.isArray(content.sections)) {
    return content as PrintedChapterContent;
  }
  return null;
}

const priceLabel = (price: number | null) =>
  price == null ? "no price" : formatUsd(price);

const sameMoney = (a: number | null, b: number | null) =>
  a == null || b == null ? a === b : Math.abs(a - b) < 0.005;

function entriesById(content: PrintedChapterContent) {
  const byId = new Map<string, PrintedEntry>();
  for (const section of content.sections) {
    for (const entry of section.entries) {
      // A product listed twice in one chapter is compared at its first place.
      if (!byId.has(entry.productId)) {
        byId.set(entry.productId, entry);
      }
    }
  }
  return byId;
}

/** The products ticked "New page", in print order. */
const pageBreaksOf = (content: PrintedChapterContent) =>
  content.sections
    .flatMap((section) => section.entries)
    .filter((entry) => entry.newPage)
    .map((entry) => entry.productId)
    .join("\n");

/**
 * What is different in a chapter since it was printed, one plain sentence
 * per change, the ones that change a barcode first. Empty when the pages in
 * the binder are still right.
 */
export function chapterChangesSincePrint(
  printed: PrintedChapterContent,
  current: PrintedChapterContent,
): string[] {
  const before = entriesById(printed);
  const after = entriesById(current);
  const codes: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const details: string[] = [];

  for (const [productId, now] of after) {
    const was = before.get(productId);
    if (!was) {
      added.push(`Added: ${now.name} (${now.code})`);
      continue;
    }
    const name = now.name;
    if (was.code !== now.code) {
      codes.push(
        `Code changed, so the barcode did too: ${name} was ${was.code}, now ${now.code}`,
      );
    } else if (was.hasBarcode !== now.hasBarcode) {
      codes.push(
        now.hasBarcode
          ? `Now has a barcode: ${name} (${now.code})`
          : `No longer has a barcode: ${name} (${now.code})`,
      );
    }
    if (was.name !== now.name) {
      details.push(
        `Description changed: was "${was.name}", now "${now.name}"`,
      );
    }
    if (!sameMoney(was.listPrice, now.listPrice)) {
      details.push(
        `Price changed: ${name} was ${priceLabel(was.listPrice)}, now ${priceLabel(now.listPrice)}`,
      );
    }
    if (was.unit !== now.unit) {
      details.push(`Unit changed: ${name} was ${was.unit}, now ${now.unit}`);
    }
  }
  for (const [productId, was] of before) {
    if (!after.has(productId)) {
      removed.push(`Removed: ${was.name} (${was.code})`);
    }
  }

  const changes = [...codes, ...added, ...removed, ...details];

  // Printed before sub-group headings left the book, with one on its pages.
  if (printed.sections.some((section) => section.title != null)) {
    changes.push("Sub-group headings are no longer printed");
  }

  const kept = (ids: Iterable<string>, other: Map<string, unknown>) =>
    [...ids].filter((id) => other.has(id)).join("\n");
  if (kept(before.keys(), after) !== kept(after.keys(), before)) {
    changes.push("The order of the products changed");
  }

  if (pageBreaksOf(printed) !== pageBreaksOf(current)) {
    changes.push("The page breaks changed");
  }

  if ((printed.hideCodes === true) !== (current.hideCodes === true)) {
    changes.push(
      current.hideCodes
        ? "Product codes are no longer printed"
        : "Product codes are printed again",
    );
  }

  if (changes.length > 0 && printed.pageCount !== current.pageCount) {
    const pages = (count: number) => `${count} page${count === 1 ? "" : "s"}`;
    changes.push(
      `The chapter is now ${pages(current.pageCount)}, it was ${pages(printed.pageCount)}`,
    );
  }
  return changes;
}

/** What is different on the inside cover: only its list of chapters can be. */
export function coverChangesSincePrint(
  printed: PrintedCoverContent,
  current: PrintedCoverContent,
): string[] {
  const changes: string[] = [];
  const before = new Set(printed.chapters);
  const after = new Set(current.chapters);
  for (const name of current.chapters) {
    if (!before.has(name)) {
      changes.push(`Chapter added: ${name}`);
    }
  }
  for (const name of printed.chapters) {
    if (!after.has(name)) {
      changes.push(`Chapter removed: ${name}`);
    }
  }
  const keptBefore = printed.chapters.filter((name) => after.has(name));
  const keptAfter = current.chapters.filter((name) => before.has(name));
  if (keptBefore.join("\n") !== keptAfter.join("\n")) {
    changes.push("The order of the chapters changed");
  }
  return changes;
}
