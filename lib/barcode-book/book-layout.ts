/**
 * Puts the barcode book's chapters on pages.
 *
 * A page has two columns, filled down the left one first (Nick, 2026-12-12).
 * Every entry is the same height and so is every heading, so where things
 * land is known before anything is drawn: the inside cover can list each
 * chapter's page, and a chapter always starts on a page of its own, which
 * lets one chapter be reprinted without the rest.
 *
 * Heights are in hundredths of an inch to keep the sums exact.
 */

import type { BookChapter, BookEntry } from "@/lib/barcode-book/book";

/** Height of a column of products. */
export const BOOK_COLUMN_HEIGHT = 920;
/**
 * Height of one product. The barcode is 0.42 in tall and sits at the same
 * place in every entry, so two barcodes are always 1.03 in apart, more than
 * the 0.7 in gap of test block C that Nick picked.
 */
export const BOOK_ENTRY_HEIGHT = 145;
/** Height of a sub-group heading. */
export const BOOK_HEADING_HEIGHT = 40;
export const BOOK_COLUMNS_PER_PAGE = 2;

export type BookColumnItem =
  | { kind: "heading"; title: string; continued: boolean }
  | { kind: "entry"; entry: BookEntry };

export type BookPage = {
  /** Its number in the whole book; the inside cover is page 1. */
  pageNumber: number;
  groupId: string;
  chapterName: string;
  columns: BookColumnItem[][];
};

export type BookChapterPages = {
  groupId: string;
  name: string;
  entryCount: number;
  firstPage: number;
  lastPage: number;
};

export type BookLayout = {
  /** The chapters' pages; the inside cover is not among them. */
  pages: BookPage[];
  chapters: BookChapterPages[];
  /** Inside cover included. */
  pageCount: number;
};

/** One chapter as columns, each holding what fits in its height. */
export function layOutChapterColumns(chapter: BookChapter): BookColumnItem[][] {
  const columns: BookColumnItem[][] = [];
  let column: BookColumnItem[] = [];
  let used = 0;

  const nextColumn = () => {
    columns.push(column);
    column = [];
    used = 0;
  };
  const addHeading = (title: string, continued: boolean) => {
    column.push({ kind: "heading", title, continued });
    used += BOOK_HEADING_HEIGHT;
  };

  for (const section of chapter.sections) {
    if (section.title != null) {
      // A heading never sits alone at the foot of a column.
      if (
        used > 0 &&
        used + BOOK_HEADING_HEIGHT + BOOK_ENTRY_HEIGHT > BOOK_COLUMN_HEIGHT
      ) {
        nextColumn();
      }
      addHeading(section.title, false);
    }
    for (const entry of section.entries) {
      if (used + BOOK_ENTRY_HEIGHT > BOOK_COLUMN_HEIGHT) {
        nextColumn();
        if (section.title != null) {
          addHeading(section.title, true);
        }
      }
      column.push({ kind: "entry", entry });
      used += BOOK_ENTRY_HEIGHT;
    }
  }
  if (column.length > 0) {
    columns.push(column);
  }
  return columns;
}

/**
 * The whole book: the inside cover as page 1, then every chapter. Printing
 * only some chapters uses this same layout, so a reprinted chapter keeps the
 * page numbers it has in the full book.
 */
export function layOutBook(chapters: readonly BookChapter[]): BookLayout {
  const pages: BookPage[] = [];
  const chapterPages: BookChapterPages[] = [];
  let pageNumber = 1;

  for (const chapter of chapters) {
    const columns = layOutChapterColumns(chapter);
    const firstPage = pageNumber + 1;
    for (
      let index = 0;
      index < columns.length;
      index += BOOK_COLUMNS_PER_PAGE
    ) {
      pageNumber += 1;
      pages.push({
        pageNumber,
        groupId: chapter.groupId,
        chapterName: chapter.name,
        columns: columns.slice(index, index + BOOK_COLUMNS_PER_PAGE),
      });
    }
    chapterPages.push({
      groupId: chapter.groupId,
      name: chapter.name,
      entryCount: chapter.entryCount,
      firstPage,
      lastPage: pageNumber,
    });
  }

  return {
    pages,
    chapters: chapterPages,
    pageCount: pageNumber,
  };
}
