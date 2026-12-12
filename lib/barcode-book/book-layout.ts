/**
 * Puts the barcode book's chapters on pages.
 *
 * A page has two columns, filled down the left one first (Nick, 2026-12-12).
 * Every entry is the same height and so is every heading, so where things
 * land is known before anything is drawn. A chapter always starts on a page
 * of its own and numbers its own pages ("Drain Rings, page 1 of 2"), so a
 * chapter that changes or grows can be reprinted without touching the
 * chapters after it.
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
  groupId: string;
  chapterName: string;
  /** 1 for the chapter's first page. */
  pageInChapter: number;
  pagesInChapter: number;
  columns: BookColumnItem[][];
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

/** The whole book: every chapter's pages, in chapter order. */
export function layOutBook(chapters: readonly BookChapter[]): BookLayout {
  const pages: BookPage[] = [];
  const chapterPages: BookChapterPages[] = [];

  for (const chapter of chapters) {
    const columns = layOutChapterColumns(chapter);
    const pagesInChapter = Math.ceil(columns.length / BOOK_COLUMNS_PER_PAGE);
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
