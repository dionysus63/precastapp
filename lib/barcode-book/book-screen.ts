import "server-only";

import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import {
  bookEntriesWithProblems,
  bookEntryProblemLabels,
} from "@/lib/barcode-book/book";
import {
  loadBarcodeBookData,
  type BarcodeBookData,
} from "@/lib/barcode-book/book-data";
import { layOutBook, type BookLayout } from "@/lib/barcode-book/book-layout";
import {
  COVER_CHAPTER_KEY,
  COVER_CHAPTER_NAME,
  chapterChangesSincePrint,
  coverChangesSincePrint,
  parsePrintedContent,
  printedChapterContent,
  printedCoverContent,
  type PrintedContent,
} from "@/lib/barcode-book/book-prints";
import { formatSheetDate } from "@/lib/date-only";
import { withDatabaseRetry } from "@/lib/prisma";

/** How many products in no group are named before "and N more". */
const OUTSIDE_BOOK_SHOWN = 15;

/** One line of the Barcode Book screen: the inside cover or a chapter. */
export type BarcodeBookRow = {
  /** "cover" or the product group's id. */
  key: string;
  name: string;
  /** Null for the inside cover. */
  productCount: number | null;
  pageCount: number;
  /** "12-12-2026 by Nick"; null when it was never marked as printed. */
  lastPrinted: string | null;
  /** What changed since then; empty when never printed or nothing changed. */
  changes: string[];
  /** Never printed, or changed since: the pages in the binder are not right. */
  needsPrint: boolean;
};

/** Everything the Barcode Book screen shows. Plain data: it also comes back
 * from the screen's actions, so the screen never has to reload. */
export type BarcodeBookScreen = {
  rows: BarcodeBookRow[];
  /** Printed once, no longer in the book: pages to take out of the binder. */
  removedChapters: { key: string; name: string; lastPrinted: string }[];
  /** Whether anything has ever been marked as printed. */
  everPrinted: boolean;
  productCount: number;
  pageCount: number;
  problems: {
    key: string;
    chapterName: string;
    name: string;
    code: string;
    why: string;
  }[];
  outsideBook: { id: string; name: string; code: string }[];
  outsideBookCount: number;
};

type PrintedRow = {
  chapterKey: string;
  chapterName: string;
  contentJson: unknown;
  printedAt: Date;
  printedByName: string | null;
};

function lastPrintedLabel(row: PrintedRow): string {
  const date = formatSheetDate(row.printedAt);
  return row.printedByName ? `${date} by ${row.printedByName}` : date;
}

/** What each row would keep if it were marked as printed right now. */
function currentContents(
  book: BarcodeBookData,
  layout: BookLayout,
): Map<string, { name: string; content: PrintedContent }> {
  const contents = new Map<string, { name: string; content: PrintedContent }>();
  contents.set(COVER_CHAPTER_KEY, {
    name: COVER_CHAPTER_NAME,
    content: printedCoverContent(layout),
  });
  for (const chapter of book.chapters) {
    const pages = layout.chapters.find(
      (entry) => entry.groupId === chapter.groupId,
    );
    contents.set(chapter.groupId, {
      name: chapter.name,
      content: printedChapterContent(
        chapter,
        pages?.pageCount ?? 1,
        book.hideCodes,
      ),
    });
  }
  return contents;
}

function changesSince(printed: PrintedRow, current: PrintedContent): string[] {
  const before = parsePrintedContent(printed.contentJson);
  if (before?.kind === "cover" && current.kind === "cover") {
    return coverChangesSincePrint(before, current);
  }
  if (before?.kind === "chapter" && current.kind === "chapter") {
    return chapterChangesSincePrint(before, current);
  }
  return ["It was printed by an older version of the app"];
}

function buildScreen(
  book: BarcodeBookData,
  printedRows: PrintedRow[],
): BarcodeBookScreen {
  const layout = layOutBook(book.chapters);
  const contents = currentContents(book, layout);
  const printedByKey = new Map(printedRows.map((row) => [row.chapterKey, row]));

  const rows: BarcodeBookRow[] = [...contents].map(([key, current]) => {
    const printed = printedByKey.get(key);
    const changes = printed ? changesSince(printed, current.content) : [];
    const chapter = layout.chapters.find((entry) => entry.groupId === key);
    return {
      key,
      name: current.name,
      productCount: chapter ? chapter.entryCount : null,
      pageCount: chapter ? chapter.pageCount : 1,
      lastPrinted: printed ? lastPrintedLabel(printed) : null,
      changes,
      needsPrint: !printed || changes.length > 0,
    };
  });

  return {
    rows,
    removedChapters: printedRows
      .filter((row) => !contents.has(row.chapterKey))
      .map((row) => ({
        key: row.chapterKey,
        name: row.chapterName,
        lastPrinted: lastPrintedLabel(row),
      })),
    everPrinted: printedRows.length > 0,
    productCount: book.chapters.reduce(
      (total, chapter) => total + chapter.entryCount,
      0,
    ),
    pageCount: layout.pageCount,
    problems: bookEntriesWithProblems(book.chapters).map(
      ({ chapterName, entry }) => ({
        key: `${chapterName}:${entry.productId}`,
        chapterName,
        name: entry.name,
        code: entry.code,
        why: entry.problem
          ? `The code ${bookEntryProblemLabels[entry.problem]}`
          : "",
      }),
    ),
    outsideBook: book.outsideBook
      .slice(0, OUTSIDE_BOOK_SHOWN)
      .map((product) => ({
        id: product.id,
        name: product.name,
        code: product.productCode,
      })),
    outsideBookCount: book.outsideBook.length,
  };
}

const loadPrintedRows = (client: PrismaClient): Promise<PrintedRow[]> =>
  client.barcodeBookPrintedChapter.findMany({ orderBy: { chapterName: "asc" } });

/** The Barcode Book screen as the app stands now. */
export async function loadBarcodeBookScreen(): Promise<BarcodeBookScreen> {
  const [book, printedRows] = await Promise.all([
    loadBarcodeBookData(),
    withDatabaseRetry(loadPrintedRows),
  ]);
  return buildScreen(book, printedRows);
}

/**
 * Keeps what the ticked rows print right now as their last printing, and
 * answers with the screen after it and how many rows were kept. Keys that
 * are not in the book (a group deleted a moment ago) are passed over.
 */
export async function markBarcodeBookRowsPrinted(
  keys: readonly string[],
  printedByName: string | null,
): Promise<{ screen: BarcodeBookScreen; marked: number }> {
  const book = await loadBarcodeBookData();
  const contents = currentContents(book, layOutBook(book.chapters));
  const wanted = [...new Set(keys)].filter((key) => contents.has(key));
  const printedAt = new Date();

  const printedRows = await withDatabaseRetry(async (client) => {
    for (const key of wanted) {
      const current = contents.get(key);
      if (!current) {
        continue;
      }
      const data = {
        chapterName: current.name,
        contentJson: current.content as unknown as Prisma.InputJsonValue,
        printedAt,
        printedByName,
      };
      await client.barcodeBookPrintedChapter.upsert({
        where: { chapterKey: key },
        create: { chapterKey: key, ...data },
        update: data,
      });
    }
    return loadPrintedRows(client);
  });
  return { screen: buildScreen(book, printedRows), marked: wanted.length };
}

/** Drops the memory of a chapter that is no longer in the book. */
export async function forgetRemovedBarcodeBookChapter(
  key: string,
): Promise<BarcodeBookScreen> {
  const book = await loadBarcodeBookData();
  const stillInBook =
    key === COVER_CHAPTER_KEY ||
    book.chapters.some((chapter) => chapter.groupId === key);
  const printedRows = await withDatabaseRetry(async (client) => {
    if (!stillInBook) {
      await client.barcodeBookPrintedChapter.deleteMany({
        where: { chapterKey: key },
      });
    }
    return loadPrintedRows(client);
  });
  return buildScreen(book, printedRows);
}
