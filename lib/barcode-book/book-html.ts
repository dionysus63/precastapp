/**
 * Draws the walk-in barcode book as HTML for the PDF renderer
 * (`renderPdfBytesFromHtml`: Letter, half-inch margins, so 7.5 x 10 in to
 * draw on). The look follows the mockup Nick approved on 2026-12-12: two
 * columns, the description large and bold above its barcode, the code and
 * price under it, striped barcodes with 13 mil bars.
 *
 * Every size here is fixed, and `book-layout.ts` counts on it: change an
 * entry's or a heading's height in both places.
 */

import {
  CODE128_QUIET_ZONE_MODULES,
  code128ModuleCount,
  code128SvgPath,
  encodeCode128,
} from "@/lib/barcode/code128";
import {
  BOOK_BAR_WIDTH_IN,
  BOOK_MAX_BARCODE_WIDTH_IN,
  bookEntryProblemLabels,
  type BookEntry,
} from "@/lib/barcode-book/book";
import {
  BOOK_COLUMN_HEIGHT,
  BOOK_ENTRY_HEIGHT,
  BOOK_HEADING_HEIGHT,
  type BookColumnItem,
  type BookLayout,
  type BookPage,
} from "@/lib/barcode-book/book-layout";
import { formatSheetDate } from "@/lib/date-only";
import { formatUsd } from "@/lib/format";
import { NEW_WALK_IN_TICKET_SCAN_CODE } from "@/lib/scanner/scan-codes";

export type BarcodeBookHtmlInput = {
  /** The whole book's layout, whatever part of it is printed. */
  layout: BookLayout;
  includeCover: boolean;
  /** Print only these chapters (group ids); null prints them all. */
  onlyGroupIds: ReadonlySet<string> | null;
  companyName: string;
  /** The price list the prices come from, null when there is none. */
  priceListName: string | null;
  printedOn: Date;
};

const BOOK_TITLE = "Walk-In Product Book";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const inches = (hundredths: number) => `${(hundredths / 100).toFixed(2)}in`;

/** The bars for `code`, as wide as its modules at the book's bar width, or
 * narrower when a long code would not fit its column. Empty when the code
 * cannot be a barcode. */
function barcodeSvg(code: string, heightIn: number): string {
  const widths = encodeCode128(code);
  if (!widths) {
    return "";
  }
  const modules = code128ModuleCount(widths);
  const widthIn = Math.min(
    modules * BOOK_BAR_WIDTH_IN,
    BOOK_MAX_BARCODE_WIDTH_IN,
  );
  return `<svg class="bars" viewBox="0 0 ${modules} 1" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${widthIn.toFixed(3)}in;height:${heightIn}in" data-code="${escapeHtml(code)}"><path d="${code128SvgPath(widths)}"/></svg>`;
}

function entryHtml(entry: BookEntry): string {
  const bars =
    entry.problem == null
      ? barcodeSvg(entry.code, 0.42)
      : `<div class="no-bars">No barcode: this code ${escapeHtml(bookEntryProblemLabels[entry.problem])}. Pick it on screen.</div>`;
  const price =
    entry.listPrice != null
      ? `<span class="price">${escapeHtml(formatUsd(entry.listPrice))} / ${escapeHtml(entry.unit)}</span>`
      : "";
  return `<div class="entry"><div class="name">${escapeHtml(entry.name || entry.code)}</div>${bars}<div class="meta"><span class="code">${escapeHtml(entry.code)}</span>${price}</div></div>`;
}

function columnItemHtml(item: BookColumnItem): string {
  if (item.kind === "heading") {
    return `<div class="heading">${escapeHtml(item.title)}${item.continued ? ' <span class="continued">continued</span>' : ""}</div>`;
  }
  return entryHtml(item.entry);
}

function footerHtml(input: BarcodeBookHtmlInput, left: string): string {
  const prices = input.priceListName
    ? `List prices from ${input.priceListName}. `
    : "";
  return `<div class="foot"><span>${escapeHtml(left)}</span><span>${escapeHtml(`${prices}Printed ${formatSheetDate(input.printedOn)}.`)}</span></div>`;
}

function chapterPageHtml(input: BarcodeBookHtmlInput, page: BookPage): string {
  const columns = [0, 1]
    .map(
      (index) =>
        `<div class="col">${(page.columns[index] ?? []).map(columnItemHtml).join("")}</div>`,
    )
    .join("");
  return `<section class="page"><div class="head"><span class="chapter">${escapeHtml(page.chapterName)}</span><span class="book">${escapeHtml(BOOK_TITLE)}</span></div><div class="cols">${columns}</div>${footerHtml(
    input,
    `${page.chapterName}, page ${page.pageInChapter} of ${page.pagesInChapter}`,
  )}</section>`;
}

const HOW_TO_SCAN = [
  "Scan New Walk-In Ticket above.",
  "Scan each product the customer is taking. Scan it again for one more.",
  "For a bigger number, type it on the keyboard right after the scan.",
  "A red message and a low beep mean nothing was added. Scan again, or find the product on screen.",
  "Pick the customer and payment on screen, then Save & Preview.",
];

function coverPageHtml(input: BarcodeBookHtmlInput): string {
  const { layout } = input;
  const steps = HOW_TO_SCAN.map(
    (step, index) =>
      `<div class="step"><span class="step-number">${index + 1}</span><span>${escapeHtml(step)}</span></div>`,
  ).join("");
  // In the order they sit in the binder. No page numbers: every chapter
  // numbers its own pages, so this page only changes when a chapter is
  // added, renamed, moved or taken away.
  const chapters = layout.chapters
    .map(
      (chapter, index) =>
        `<div class="toc-row"><span class="toc-number">${index + 1}</span><span class="toc-name">${escapeHtml(chapter.name)}</span></div>`,
    )
    .join("");
  return `<section class="page cover"><div class="cover-body">
<div class="cover-title">${escapeHtml(BOOK_TITLE)}</div>
<div class="cover-company">${escapeHtml(input.companyName)}</div>
<div class="new-ticket">${barcodeSvg(NEW_WALK_IN_TICKET_SCAN_CODE, 0.6)}<div class="new-ticket-title">New Walk-In Ticket</div><div class="new-ticket-note">Scan this first. It opens a blank walk-in ticket from any screen of the app.</div></div>
<h2>How to scan</h2>${steps}
<h2>Chapters</h2><div class="toc">${chapters}</div>
</div>${footerHtml(input, "Inside cover")}</section>`;
}

const quietZoneIn = (CODE128_QUIET_ZONE_MODULES * BOOK_BAR_WIDTH_IN).toFixed(2);

const STYLES = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; color: #000; }
.page { height: 9.9in; display: flex; flex-direction: column; overflow: hidden; break-after: page; }
.page:last-child { break-after: auto; }
.head { height: 0.4in; display: flex; align-items: baseline; justify-content: space-between; border-bottom: 1.5pt solid #000; }
.chapter { font-size: 18pt; font-weight: bold; }
.book { font-size: 10pt; color: #444; }
.cols { height: ${inches(BOOK_COLUMN_HEIGHT)}; display: flex; }
.col { width: 3.75in; height: ${inches(BOOK_COLUMN_HEIGHT)}; overflow: hidden; }
.col:first-child { padding-right: 0.2in; }
.col + .col { padding-left: 0.2in; border-left: 0.5pt solid #bbb; }
.heading { height: ${inches(BOOK_HEADING_HEIGHT)}; display: flex; align-items: flex-end; gap: 6pt; padding: 0 0 2pt ${quietZoneIn}in; font-size: 12pt; font-weight: bold; border-bottom: 0.75pt solid #000; white-space: nowrap; overflow: hidden; }
.continued { font-size: 9pt; font-weight: normal; color: #444; }
.entry { height: ${inches(BOOK_ENTRY_HEIGHT)}; padding: 0 0 0.12in 0.15in; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; }
.name { font-size: 13pt; font-weight: bold; line-height: 1.15; margin-bottom: 4pt; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.bars { display: block; flex: none; }
.no-bars { height: 0.42in; flex: none; display: flex; align-items: center; padding: 0 6pt; border: 0.75pt dashed #666; font-size: 9pt; font-style: italic; }
.meta { height: 0.2in; flex: none; display: flex; align-items: flex-end; gap: 0.25in; font-size: 10pt; white-space: nowrap; }
.price { font-weight: bold; }
.foot { height: 0.3in; display: flex; align-items: flex-end; justify-content: space-between; font-size: 9pt; color: #333; }
.cover-body { height: 9.6in; overflow: hidden; }
.cover-title { font-size: 28pt; font-weight: bold; }
.cover-company { font-size: 12pt; color: #333; margin-top: 2pt; }
.new-ticket { margin-top: 0.35in; padding: 0.3in 0.3in 0.25in; border: 1.5pt solid #000; }
.new-ticket-title { font-size: 20pt; font-weight: bold; margin-top: 8pt; }
.new-ticket-note { font-size: 11pt; margin-top: 2pt; }
h2 { font-size: 14pt; margin: 0.3in 0 6pt; padding-bottom: 2pt; border-bottom: 0.75pt solid #000; }
.step { display: flex; gap: 8pt; font-size: 11.5pt; line-height: 1.3; margin: 4pt 0; }
.step-number { flex: none; width: 14pt; font-weight: bold; }
.toc { column-count: 2; column-gap: 0.5in; font-size: 11.5pt; }
.toc-row { display: flex; align-items: baseline; gap: 8pt; margin: 3pt 0; break-inside: avoid; }
.toc-number { flex: none; width: 16pt; font-weight: bold; }
`;

export function buildBarcodeBookHtml(input: BarcodeBookHtmlInput): string {
  const { onlyGroupIds } = input;
  const pages = [
    ...(input.includeCover ? [coverPageHtml(input)] : []),
    ...input.layout.pages
      .filter((page) => onlyGroupIds == null || onlyGroupIds.has(page.groupId))
      .map((page) => chapterPageHtml(input, page)),
  ].join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(BOOK_TITLE)}</title><style>${STYLES}</style></head><body>${pages}</body></html>`;
}
