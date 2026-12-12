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
};

export type PrintedChapterContent = {
  kind: "chapter";
  pageCount: number;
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
): PrintedChapterContent {
  return {
    kind: "chapter",
    pageCount,
    sections: chapter.sections.map((section) => ({
      title: section.title,
      entries: section.entries.map((entry) => ({
        productId: entry.productId,
        code: entry.code,
        name: entry.name,
        unit: entry.unit,
        listPrice: entry.listPrice,
        hasBarcode: entry.problem == null,
      })),
    })),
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

function entriesBySection(content: PrintedChapterContent) {
  const byId = new Map<string, { entry: PrintedEntry; section: string | null }>();
  for (const section of content.sections) {
    for (const entry of section.entries) {
      // A product listed twice in one chapter is compared at its first place.
      if (!byId.has(entry.productId)) {
        byId.set(entry.productId, { entry, section: section.title });
      }
    }
  }
  return byId;
}

/**
 * What is different in a chapter since it was printed, one plain sentence
 * per change, the ones that change a barcode first. Empty when the pages in
 * the binder are still right.
 */
export function chapterChangesSincePrint(
  printed: PrintedChapterContent,
  current: PrintedChapterContent,
): string[] {
  const before = entriesBySection(printed);
  const after = entriesBySection(current);
  const codes: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const details: string[] = [];
  let movedSection = false;

  for (const [productId, now] of after) {
    const was = before.get(productId);
    if (!was) {
      added.push(`Added: ${now.entry.name} (${now.entry.code})`);
      continue;
    }
    const name = now.entry.name;
    if (was.entry.code !== now.entry.code) {
      codes.push(
        `Code changed, so the barcode did too: ${name} was ${was.entry.code}, now ${now.entry.code}`,
      );
    } else if (was.entry.hasBarcode !== now.entry.hasBarcode) {
      codes.push(
        now.entry.hasBarcode
          ? `Now has a barcode: ${name} (${now.entry.code})`
          : `No longer has a barcode: ${name} (${now.entry.code})`,
      );
    }
    if (was.entry.name !== now.entry.name) {
      details.push(
        `Description changed: was "${was.entry.name}", now "${now.entry.name}"`,
      );
    }
    if (!sameMoney(was.entry.listPrice, now.entry.listPrice)) {
      details.push(
        `Price changed: ${name} was ${priceLabel(was.entry.listPrice)}, now ${priceLabel(now.entry.listPrice)}`,
      );
    }
    if (was.entry.unit !== now.entry.unit) {
      details.push(
        `Unit changed: ${name} was ${was.entry.unit}, now ${now.entry.unit}`,
      );
    }
    if (was.section !== now.section) {
      movedSection = true;
    }
  }
  for (const [productId, was] of before) {
    if (!after.has(productId)) {
      removed.push(`Removed: ${was.entry.name} (${was.entry.code})`);
    }
  }

  const changes = [...codes, ...added, ...removed, ...details];

  const titles = (content: PrintedChapterContent) =>
    content.sections.map((section) => section.title ?? "");
  const headingsChanged =
    titles(printed).join("\n") !== titles(current).join("\n");
  if (headingsChanged) {
    changes.push("The sub-group headings changed");
  } else if (movedSection) {
    changes.push("Products moved between sub-groups");
  }

  const kept = (ids: Iterable<string>, other: Map<string, unknown>) =>
    [...ids].filter((id) => other.has(id)).join("\n");
  if (
    !headingsChanged &&
    !movedSection &&
    kept(before.keys(), after) !== kept(after.keys(), before)
  ) {
    changes.push("The order of the products changed");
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
