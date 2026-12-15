"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import {
  BookArrangeRefused,
  bookWithChapterArranged,
  loadBarcodeBookArrange,
  moveBarcodeBookChapter,
  resetBarcodeBookChapterOrder,
  saveBarcodeBookChapterArrangement,
  setBarcodeBookHideCodes,
  type BarcodeBookArrange,
  type BarcodeBookArrangeRowInput,
} from "@/lib/barcode-book/book-arrange";
import { loadBarcodeBookData } from "@/lib/barcode-book/book-data";
import {
  BOOK_PDF_MARGINS,
  buildBarcodeBookHtml,
} from "@/lib/barcode-book/book-html";
import { layOutBook } from "@/lib/barcode-book/book-layout";
import {
  forgetRemovedBarcodeBookChapter,
  markBarcodeBookRowsPrinted,
  type BarcodeBookScreen,
} from "@/lib/barcode-book/book-screen";
import { renderPdfBytesFromHtml } from "@/lib/quote-pdf";
import {
  isNextRedirectError,
  returnActionError,
  translatePrismaError,
} from "@/lib/server/action-errors";

/**
 * The Print tab's two actions answer with the whole screen as it stands
 * afterwards, so the screen shows the result without a reload (in-place refreshes fail on the
 * office LAN: lib/reload-after-action.ts; an action's answer always arrives).
 * Anyone who can open Walk-Ins can print the book and mark it as printed.
 */

/** Mark as Printed: the ticked rows now match the pages in the binder. */
export async function markBarcodeBookPrinted(
  keys: string[],
): Promise<{ screen: BarcodeBookScreen; marked: number } | { error: string }> {
  return returnActionError(async () => {
    const user = await requirePermission(AppPermission.DELIVERY_VIEW);
    if (!Array.isArray(keys) || keys.some((key) => typeof key !== "string")) {
      throw new Error("Tick the inside cover or at least one chapter first.");
    }
    const result = await markBarcodeBookRowsPrinted(
      keys,
      user.displayName.trim() || null,
    );
    if (result.marked === 0) {
      throw new Error("Tick the inside cover or at least one chapter first.");
    }
    return result;
  });
}

/** The pages of a chapter that left the book are out of the binder. */
export async function forgetRemovedBarcodeBookChapterAction(
  key: string,
): Promise<{ screen: BarcodeBookScreen } | { error: string }> {
  return returnActionError(async () => {
    await requirePermission(AppPermission.DELIVERY_VIEW);
    return { screen: await forgetRemovedBarcodeBookChapter(String(key)) };
  });
}

// ------------------------------------------------------------------ Arrange

const BOOK_PAGE_PATH = "/walk-ins/barcode-book";
const GROUPS_PAGE_PATH = "/settings/product-groups";

/** A refused change: why, and the book as it stands when it could be read. */
export type BarcodeBookArrangeRefused = {
  error: string;
  arrange?: BarcodeBookArrange;
};

function cleanArrangeRows(rows: unknown): BarcodeBookArrangeRowInput[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.flatMap((row) =>
    row && typeof row === "object" && typeof row.memberId === "string"
      ? [{ memberId: row.memberId, newPage: row.newPage === true }]
      : [],
  );
}

/**
 * Runs one change of the Arrange tab and answers with the book as it then
 * stands. Arranging changes what everyone's next printing looks like, and
 * moving a chapter moves its group, so it takes the same permission as
 * Settings → Product Groups.
 */
async function changeArrangement(
  run: () => Promise<void>,
): Promise<{ arrange: BarcodeBookArrange } | BarcodeBookArrangeRefused> {
  await requirePermission(AppPermission.SETTINGS_MANAGE);
  try {
    await run();
    revalidatePath(BOOK_PAGE_PATH);
    revalidatePath(GROUPS_PAGE_PATH);
    return { arrange: await loadBarcodeBookArrange() };
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    const message =
      error instanceof BookArrangeRefused
        ? error.message
        : translatePrismaError(error).message;
    try {
      return { error: message, arrange: await loadBarcodeBookArrange() };
    } catch {
      return { error: message };
    }
  }
}

/** The order of a chapter's products and their "New page" ticks. */
export async function saveBarcodeBookChapterAction(
  groupId: string,
  rows: BarcodeBookArrangeRowInput[],
): Promise<{ arrange: BarcodeBookArrange } | BarcodeBookArrangeRefused> {
  return changeArrangement(() =>
    saveBarcodeBookChapterArrangement(String(groupId), cleanArrangeRows(rows)),
  );
}

/** Back to the order set on Settings → Product Groups. */
export async function resetBarcodeBookChapterOrderAction(
  groupId: string,
): Promise<{ arrange: BarcodeBookArrange } | BarcodeBookArrangeRefused> {
  return changeArrangement(() => resetBarcodeBookChapterOrder(String(groupId)));
}

/** One place up or down in the binder. */
export async function moveBarcodeBookChapterAction(
  groupId: string,
  direction: "up" | "down",
): Promise<{ arrange: BarcodeBookArrange } | BarcodeBookArrangeRefused> {
  return changeArrangement(() =>
    moveBarcodeBookChapter(String(groupId), direction === "up" ? "up" : "down"),
  );
}

/** The "Hide product codes" tick, for the whole book. */
export async function setBarcodeBookHideCodesAction(
  hide: boolean,
): Promise<{ arrange: BarcodeBookArrange } | BarcodeBookArrangeRefused> {
  return changeArrangement(() => setBarcodeBookHideCodes(hide === true));
}

/**
 * One chapter as a PDF with the rows arranged as given, for the Arrange
 * tab's preview. Nothing is saved: the preview shows the order and the
 * "Hide product codes" tick on screen even while their save is still on
 * its way.
 */
export async function renderBarcodeBookChapterPreviewAction(
  groupId: string,
  rows: BarcodeBookArrangeRowInput[],
  hideCodes: boolean,
): Promise<{ pdfBase64: string } | { error: string }> {
  return returnActionError(async () => {
    await requirePermission(AppPermission.DELIVERY_VIEW);
    const book = bookWithChapterArranged(
      await loadBarcodeBookData(),
      String(groupId),
      cleanArrangeRows(rows),
    );
    if (!book.chapters.some((chapter) => chapter.groupId === groupId)) {
      throw new Error("That chapter is no longer in the book.");
    }
    const html = buildBarcodeBookHtml({
      layout: layOutBook(book.chapters),
      includeCover: false,
      onlyGroupIds: new Set([String(groupId)]),
      companyName: book.companyName,
      priceListName: book.priceListName,
      hideCodes: hideCodes === true,
      printedOn: new Date(),
    });
    const pdfBytes = await renderPdfBytesFromHtml(html, BOOK_PDF_MARGINS);
    return { pdfBase64: Buffer.from(pdfBytes).toString("base64") };
  });
}
