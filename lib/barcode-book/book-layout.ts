/**
 * Puts the barcode book's chapters on pages.
 *
 * A page has two columns, filled down the left one first (Nick, 2026-12-12).
 * Every entry is the same height, so where things land is known before
 * anything is drawn. A chapter always starts on a page of its own and
 * numbers its own pages ("Drain Rings, page 1 of 2"), so a chapter that
 * changes or grows can be reprinted without touching the chapters after it.
 * Inside a chapter a product ticked "New page" on the Arrange tab starts the
 * next page, whatever room the page before it had left.
 *
 * Heights are in hundredths of an inch to keep the sums exact.
 */

import type { BookChapter, BookEntry } from "@/lib/barcode-book/book";

/**
 * Height of a column of products. The page prints with quarter-inch top and
 * bottom margins (`BOOK_PDF_MARGINS` in `book-html.ts`; Nick, 2026-12-14,
 * asked for smaller ones to spread the barcodes out), which leaves 10.5 in:
 * 0.4 in of chapter heading, this column, 0.3 in of footer and 0.1 in spare.
 */
export const BOOK_COLUMN_HEIGHT = 970;
/**
 * Height of one product: seven fit a column (Nick, 2026-12-14; it was 145,
 * six a column, on a 9.2 in column). The barcode is 0.42 in tall and sits at
 * the same place in every entry, so two barcodes are always 0.96 in apart,
 * more than the 0.7 in gap of test block C that Nick picked. The description
 * gets two lines above the barcode at this height, not three
 * (`book-html.ts`).
 */
export const BOOK_ENTRY_HEIGHT = 138;
export const BOOK_COLUMNS_PER_PAGE = 2;

export type BookPage = {
  groupId: string;
  chapterName: string;
  /** 1 for the chapter's first page. */
  pageInChapter: number;
  pagesInChapter: number;
  /** Left column, then right; the right one can be empty. */
  columns: BookEntry[][];
};

export type BookChapterPages = {
  groupId: string;
  name: string;
  entryCount: number;
  pageCount: number;
};

export type BookLayout = {
  /** The chapters' pages; the inside cover is not among them. */
  pages: BookPage[];
  chapters: BookChapterPages[];
  /** Inside cover included. */
  pageCount: number;
};

/**
 * One chapter's entries as columns, each holding what fits in its height.
 * An entry with `newPage` goes to the top of the next page's left column,
 * which can leave the right column of the page before it empty. Generic so
 * the Arrange tab can lay out its rows the same way the PDF does.
 */
export function layOutColumns<T extends { newPage: boolean }>(
  entries: readonly T[],
): T[][] {
  const columns: T[][] = [];
  let column: T[] = [];
  let used = 0;

  const nextColumn = () => {
    columns.push(column);
    column = [];
    used = 0;
  };

  entries.forEach((entry, index) => {
    if (entry.newPage && index > 0) {
      if (column.length > 0) {
        nextColumn();
      }
      if (columns.length % BOOK_COLUMNS_PER_PAGE !== 0) {
        columns.push([]);
      }
    } else if (used + BOOK_ENTRY_HEIGHT > BOOK_COLUMN_HEIGHT) {
      nextColumn();
    }
    column.push(entry);
    used += BOOK_ENTRY_HEIGHT;
  });
  if (column.length > 0) {
    columns.push(column);
  }
  return columns;
}

/** How many pages that many columns take. */
export const pagesForColumns = (columnCount: number) =>
  Math.max(1, Math.ceil(columnCount / BOOK_COLUMNS_PER_PAGE));

/** One chapter as columns. */
export function layOutChapterColumns(chapter: BookChapter): BookEntry[][] {
  return layOutColumns(chapter.entries);
}

/** The whole book: every chapter's pages, in chapter order. */
export function layOutBook(chapters: readonly BookChapter[]): BookLayout {
  const pages: BookPage[] = [];
  const chapterPages: BookChapterPages[] = [];

  for (const chapter of chapters) {
    const columns = layOutChapterColumns(chapter);
    const pagesInChapter = pagesForColumns(columns.length);
    for (let page = 0; page < pagesInChapter; page += 1) {
      pages.push({
        groupId: chapter.groupId,
        chapterName: chapter.name,
        pageInChapter: page + 1,
        pagesInChapter,
        columns: columns.slice(
          page * BOOK_COLUMNS_PER_PAGE,
          (page + 1) * BOOK_COLUMNS_PER_PAGE,
        ),
      });
    }
    chapterPages.push({
      groupId: chapter.groupId,
      name: chapter.name,
      entryCount: chapter.entryCount,
      pageCount: pagesInChapter,
    });
  }

  return {
    pages,
    chapters: chapterPages,
    pageCount: pages.length + 1,
  };
}
