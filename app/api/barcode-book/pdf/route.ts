import { NextResponse } from "next/server";
import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { loadBarcodeBookData } from "@/lib/barcode-book/book-data";
import {
  BOOK_PDF_MARGINS,
  buildBarcodeBookHtml,
} from "@/lib/barcode-book/book-html";
import { layOutBook } from "@/lib/barcode-book/book-layout";
import { formatSheetDate } from "@/lib/date-only";
import { contentDisposition, fileRouteErrorResponse } from "@/lib/http-responses";
import { renderPdfBytesFromHtml } from "@/lib/quote-pdf";

/**
 * The walk-in barcode book as a PDF, built on the spot from the product
 * groups. With no query it is the whole book. The Barcode Book screen's form
 * sends `pick=1` with a `group` for every ticked chapter and `cover=1` when
 * the inside cover is ticked.
 */
export async function GET(request: Request) {
  try {
    await requirePermission(AppPermission.DELIVERY_VIEW);
    const query = new URL(request.url).searchParams;
    const picked = query.get("pick") === "1";
    const groupIds = new Set(query.getAll("group"));
    const includeCover = picked ? query.get("cover") === "1" : true;

    const book = await loadBarcodeBookData();
    const chapters = picked
      ? book.chapters.filter((chapter) => groupIds.has(chapter.groupId))
      : book.chapters;
    if (chapters.length === 0 && !includeCover) {
      return new NextResponse(
        book.chapters.length === 0
          ? "No product group has products yet, so the book is empty. Add products to a group on Settings, Product Groups."
          : "Nothing was ticked. Go back and tick the inside cover or at least one chapter.",
        { status: 400 },
      );
    }

    const printedOn = new Date();
    const html = buildBarcodeBookHtml({
      layout: layOutBook(book.chapters),
      includeCover,
      onlyGroupIds: picked ? groupIds : null,
      companyName: book.companyName,
      priceListName: book.priceListName,
      hideCodes: book.hideCodes,
      printedOn,
    });
    const pdfBytes = await renderPdfBytesFromHtml(html, BOOK_PDF_MARGINS);

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(
          "inline",
          `walk-in-barcode-book-${formatSheetDate(printedOn)}.pdf`,
        ),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return fileRouteErrorResponse(error, "Barcode book PDF");
  }
}
