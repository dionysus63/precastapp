import type { PDFPage, PDFFont } from "pdf-lib";
import { rgb } from "pdf-lib";
import { toWinAnsiText } from "@/lib/pdf-text";
import {
  wrapMarkedText,
  wrapTextLines,
  type MarkedLine,
} from "@/lib/quote-text-wrap";
import { richTextToMarkedText, richTextToPlainText } from "@/lib/rich-text";
import {
  hasMarks,
  MARK_BOLD,
  MARK_UNDERLINE,
  markRuns,
} from "@/lib/text-marks";
import {
  CONT_TABLE_LAYOUT,
  MAIN_TABLE_LAYOUT,
  QUOTE_CELL_INSET,
  quoteDescriptionTextWidth,
  quoteItemTextWidth,
  ROW_SEPARATOR_COLOR,
  ROW_SEPARATOR_GAP,
  ROW_SEPARATOR_THICKNESS,
  STANDARD_TABLE_COLUMNS,
  TABLE_BORDER_WIDTH,
  TABLE_HEADER_FONT_SIZE,
  TABLE_HEADER_TEXT_Y,
  TABLE_HEADER_TOP_Y,
  TABLE_LEFT_X,
  TABLE_RIGHT_X,
  TEXT_COLOR,
  type QuoteTableColumns,
  type QuoteTableLayout,
} from "@/lib/quote-pdf-layout";

const CELL_INSET = QUOTE_CELL_INSET;

/** Where a column's left-aligned text starts. */
function textX(column: { x: number }): number {
  return column.x + CELL_INSET;
}

const itemTextWidth = quoteItemTextWidth;
const descriptionTextWidth = quoteDescriptionTextWidth;

export type QuoteDrawLineItem = {
  item: string;
  qty: string;
  description: string;
  /** The billed price each: after the discount when the line has one. */
  unitPrice: string;
  total: string;
  /** Price before the discount; printed only on the discount table. */
  listPrice?: string;
  /** "10%"; printed only on the discount table, blank with no discount. */
  discount?: string;
  isCategoryLine?: boolean;
  /** Full-width plain-text row — no item/qty/price columns. */
  isNoteLine?: boolean;
  /** Zero-height marker: pagination starts a new page here. */
  isPageBreak?: boolean;
  /**
   * Already-wrapped description lines, used instead of description — set
   * on the pieces of a row too tall for one page.
   */
  descriptionLines?: QuoteDescriptionLine[];
};

/**
 * One printed line of a description. `marks` (one per character) is there
 * only when part of the line is bold or underlined.
 */
export type QuoteDescriptionLine = MarkedLine;

export type QuoteLineItemPageSlice = {
  items: QuoteDrawLineItem[];
  isLastPage: boolean;
};

export function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  // The quote form wraps its Custom Structure boxes through the same routine
  // (lib/quote-text-wrap.ts), so they break where this does.
  return wrapTextLines(
    text,
    (piece) => font.widthOfTextAtSize(piece, fontSize),
    maxWidth,
  );
}

/** A description may only carry bold or underline if it has such a tag. */
const MARK_TAG = /<(b|strong|u)\b/i;

function measureDescriptionLines(
  description: string,
  font: PDFFont,
  boldFont: PDFFont,
  fontSize: number,
  maxWidth: number,
): QuoteDescriptionLine[] {
  if (MARK_TAG.test(description)) {
    const marked = richTextToMarkedText(description);
    if (hasMarks(marked.marks)) {
      // Bold letters are wider, so they are measured in the bold font.
      const lines = wrapMarkedText(
        marked.text,
        marked.marks,
        {
          regular: (piece) => font.widthOfTextAtSize(piece, fontSize),
          bold: (piece) => boldFont.widthOfTextAtSize(piece, fontSize),
        },
        maxWidth,
      );
      return lines.some((line) => line.text) ? lines : [];
    }
  }

  // After decoding: entities like &#8243; only become ″ here.
  const plainText = toWinAnsiText(richTextToPlainText(description));
  if (!plainText.trim()) {
    return [];
  }

  const paragraphs = plainText.split("\n");
  const lines: QuoteDescriptionLine[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push({ text: "" });
      continue;
    }

    for (const text of wrapText(paragraph, font, fontSize, maxWidth)) {
      lines.push({ text });
    }
  }

  return lines;
}

/** A row's description lines: pre-wrapped pieces, else wrapped now. */
function descriptionLinesFor(
  item: QuoteDrawLineItem,
  font: PDFFont,
  boldFont: PDFFont,
  fontSize: number,
  columns: QuoteTableColumns,
): QuoteDescriptionLine[] {
  return (
    item.descriptionLines ??
    measureDescriptionLines(
      item.description,
      font,
      boldFont,
      fontSize,
      descriptionTextWidth(columns),
    )
  );
}

function measureSeparatorHeight(): number {
  return ROW_SEPARATOR_THICKNESS + ROW_SEPARATOR_GAP;
}

/**
 * Splits any row taller than a page into page-sized pieces (rows never break
 * across pages, so a long pasted exclusions note used to run off the bottom
 * and lose its tail). The first piece keeps the item, quantity and prices;
 * the rest carry only description lines. Sized for the totals page, the
 * shorter of the two layouts, so a piece fits wherever it lands.
 */
function splitOversizedRows(
  items: QuoteDrawLineItem[],
  font: PDFFont,
  boldFont: PDFFont,
  columns: QuoteTableColumns,
): QuoteDrawLineItem[] {
  const layout = MAIN_TABLE_LAYOUT;
  const maxLines = Math.max(
    1,
    Math.floor(
      (availableHeight(layout) - layout.rowPadding - measureSeparatorHeight()) /
        layout.lineHeight,
    ),
  );

  return items.flatMap((item) => {
    if (
      item.isPageBreak ||
      measureRowHeight(item, font, layout, columns, boldFont) <=
        availableHeight(layout)
    ) {
      return [item];
    }
    const lines = descriptionLinesFor(
      item,
      font,
      boldFont,
      layout.fontSize,
      columns,
    );
    if (lines.length <= maxLines) {
      return [item];
    }
    const pieces: QuoteDrawLineItem[] = [];
    for (let start = 0; start < lines.length; start += maxLines) {
      const chunk = lines.slice(start, start + maxLines);
      pieces.push(
        start === 0
          ? { ...item, descriptionLines: chunk }
          : {
              item: "",
              qty: "",
              unitPrice: "",
              total: "",
              description: "",
              descriptionLines: chunk,
              isNoteLine: true,
            },
      );
    }
    return pieces;
  });
}

export function measureRowHeight(
  item: QuoteDrawLineItem,
  font: PDFFont,
  layout: QuoteTableLayout,
  columns: QuoteTableColumns = STANDARD_TABLE_COLUMNS,
  /** The font bold stretches of a description are measured in. */
  boldFont: PDFFont = font,
): number {
  if (item.isPageBreak) {
    return 0;
  }
  if (item.isCategoryLine || item.isNoteLine) {
    const descLines = descriptionLinesFor(
      item,
      font,
      boldFont,
      layout.fontSize,
      columns,
    );
    const lineCount = Math.max(1, descLines.length);
    return (
      lineCount * layout.lineHeight +
      layout.rowPadding +
      measureSeparatorHeight()
    );
  }

  const descLines = descriptionLinesFor(
    item,
    font,
    boldFont,
    layout.fontSize,
    columns,
  );
  const itemLines = wrapText(
    item.item,
    font,
    layout.fontSize,
    itemTextWidth(columns),
  );
  const lineCount = Math.max(1, descLines.length, itemLines.length);
  return (
    lineCount * layout.lineHeight +
    layout.rowPadding +
    measureSeparatorHeight()
  );
}

function availableHeight(layout: QuoteTableLayout): number {
  return layout.tableTopY - layout.tableBottomY;
}

function suffixFitsMain(
  items: QuoteDrawLineItem[],
  startIndex: number,
  font: PDFFont,
  boldFont: PDFFont,
  columns: QuoteTableColumns,
): boolean {
  const slice = items.slice(startIndex);
  const height = slice.reduce(
    (sum, item) =>
      sum + measureRowHeight(item, font, MAIN_TABLE_LAYOUT, columns, boldFont),
    0,
  );
  return height <= availableHeight(MAIN_TABLE_LAYOUT);
}

/**
 * Pages fill front-to-back: each continuation page packs full before the
 * next page starts, and whatever remains lands on the totals (main) page.
 * The totals page holds less than a continuation page, so the check is
 * "do ALL remaining rows fit the main layout?" at each page boundary —
 * never pulling rows off an earlier page just to fatten the last one.
 *
 * PAGE_BREAK markers force the page boundary early: every segment before
 * the last paginates onto continuation pages only, so the rows after the
 * break always open a fresh page.
 */
export function paginateQuoteLineItems(
  items: QuoteDrawLineItem[],
  font: PDFFont,
  columns: QuoteTableColumns = STANDARD_TABLE_COLUMNS,
  /**
   * The font the rows are drawn with where a description is bold. Pass it
   * whenever the rows are drawn with one: bold letters are wider, so a bold
   * description can take more lines than the same words in `font`.
   */
  boldFont: PDFFont = font,
): QuoteLineItemPageSlice[] {
  // Split at forced breaks (markers consumed; empty segments from leading
  // or doubled breaks produce no blank pages).
  const segments: QuoteDrawLineItem[][] = [[]];
  for (const item of splitOversizedRows(items, font, boldFont, columns)) {
    if (item.isPageBreak) {
      segments.push([]);
    } else {
      segments[segments.length - 1]!.push(item);
    }
  }
  // Empty segments (leading/doubled breaks) produce no blank pages, but an
  // empty LAST segment stays: a trailing break pushes the totals page clear.
  const filled = segments.filter(
    (segment, index) => segment.length > 0 || index === segments.length - 1,
  );
  const lastSegment = filled.pop() ?? [];

  const pages: QuoteLineItemPageSlice[] = [];
  const fillContinuationPage = (
    segment: QuoteDrawLineItem[],
    startIndex: number,
  ): number => {
    const group: QuoteDrawLineItem[] = [];
    let usedHeight = 0;
    let index = startIndex;
    const maxHeight = availableHeight(CONT_TABLE_LAYOUT);
    while (index < segment.length) {
      const rowHeight = measureRowHeight(
        segment[index],
        font,
        CONT_TABLE_LAYOUT,
        columns,
        boldFont,
      );
      if (group.length > 0 && usedHeight + rowHeight > maxHeight) {
        break;
      }
      group.push(segment[index]);
      usedHeight += rowHeight;
      index += 1;
    }
    pages.push({ items: group, isLastPage: false });
    return index;
  };

  // Segments before the last: continuation pages only, so the next segment
  // starts on a new page regardless of remaining space.
  for (const segment of filled) {
    let index = 0;
    while (index < segment.length) {
      index = fillContinuationPage(segment, index);
    }
  }

  // Last segment: original algorithm — remainder lands on the totals page.
  const items2 = lastSegment;
  if (items2.length === 0) {
    pages.push({ items: [], isLastPage: true });
    return pages;
  }

  let index = 0;
  for (;;) {
    if (suffixFitsMain(items2, index, font, boldFont, columns)) {
      pages.push({ items: items2.slice(index), isLastPage: true });
      return pages;
    }

    const nextIndex = fillContinuationPage(items2, index);
    index = nextIndex;

    // A full continuation page can swallow a remainder that was too tall for
    // the main layout; keep at least one row back so the totals page never
    // prints without a single line item above it.
    if (index >= items2.length) {
      const lastGroup = pages[pages.length - 1]!;
      if (lastGroup.items.length > 1) {
        lastGroup.items.pop();
        index -= 1;
      }
      if (index >= items2.length) {
        pages.push({ items: [], isLastPage: true });
        return pages;
      }
    }
  }
}

function drawTextAt(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  fontSize: number,
): void {
  if (!text.trim()) {
    return;
  }
  page.drawText(toWinAnsiText(text), {
    x,
    y,
    size: fontSize,
    font,
    color: rgb(TEXT_COLOR.r, TEXT_COLOR.g, TEXT_COLOR.b),
  });
}

function drawCenteredInColumn(
  page: PDFPage,
  font: PDFFont,
  text: string,
  colX: number,
  colWidth: number,
  y: number,
  fontSize: number,
): void {
  if (!text.trim()) {
    return;
  }
  const textWidth = font.widthOfTextAtSize(toWinAnsiText(text), fontSize);
  const x = colX + Math.max(0, (colWidth - textWidth) / 2);
  drawTextAt(page, font, text, x, y, fontSize);
}

function drawRightAlignedInColumn(
  page: PDFPage,
  font: PDFFont,
  text: string,
  colX: number,
  colWidth: number,
  y: number,
  fontSize: number,
): void {
  if (!text.trim()) {
    return;
  }
  const textWidth = font.widthOfTextAtSize(toWinAnsiText(text), fontSize);
  const x = colX + Math.max(0, colWidth - textWidth - CELL_INSET);
  drawTextAt(page, font, text, x, y, fontSize);
}

function drawRowSeparator(page: PDFPage, y: number): void {
  page.drawLine({
    start: { x: TABLE_LEFT_X, y },
    end: { x: TABLE_RIGHT_X, y },
    thickness: ROW_SEPARATOR_THICKNESS,
    color: rgb(
      ROW_SEPARATOR_COLOR.r,
      ROW_SEPARATOR_COLOR.g,
      ROW_SEPARATOR_COLOR.b,
    ),
  });
}

function drawTextUnderline(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
): void {
  page.drawLine({
    start: { x, y: y - 1.5 },
    end: { x: x + width, y: y - 1.5 },
    thickness: 0.75,
    color: rgb(TEXT_COLOR.r, TEXT_COLOR.g, TEXT_COLOR.b),
  });
}

/**
 * How far a piece of text moves the pen. pdf-lib draws the letters one
 * after the other with no kerning, so this is the sum of their own widths
 * (widthOfTextAtSize takes kerning off, which would let the next piece of a
 * line overlap this one by a hair).
 */
function advanceWidth(font: PDFFont, text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) {
    width += font.widthOfTextAtSize(char, fontSize);
  }
  return width;
}

/** One description line, its bold and underlined stretches included. */
function drawDescriptionLine(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  line: QuoteDescriptionLine,
  x: number,
  y: number,
  fontSize: number,
): void {
  if (!line.marks) {
    drawTextAt(page, font, line.text, x, y, fontSize);
    return;
  }

  let cursorX = x;
  for (const run of markRuns(line.text, line.marks)) {
    const runFont = run.marks & MARK_BOLD ? boldFont : font;
    const width = advanceWidth(runFont, run.text, fontSize);
    drawTextAt(page, runFont, run.text, cursorX, y, fontSize);
    if (run.marks & MARK_UNDERLINE) {
      drawTextUnderline(page, cursorX, y, width);
    }
    cursorX += width;
  }
}

export function drawLineItemRow(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  item: QuoteDrawLineItem,
  topY: number,
  layout: QuoteTableLayout,
  columns: QuoteTableColumns = STANDARD_TABLE_COLUMNS,
): number {
  const descX = textX(columns.description);
  if (item.isPageBreak) {
    // Zero-height marker — pagination already ended the page before it.
    return topY;
  }

  if (item.isCategoryLine || item.isNoteLine) {
    // Full-width text rows: categories emphasize their first line
    // (bold + underline); notes print as plain text.
    const emphasizeTitle = Boolean(item.isCategoryLine);
    const descLines = descriptionLinesFor(
      item,
      font,
      boldFont,
      layout.fontSize,
      columns,
    );
    const lineCount = Math.max(1, descLines.length);
    const textHeight = lineCount * layout.lineHeight;
    const rowHeight = textHeight + layout.rowPadding + measureSeparatorHeight();
    const firstLineY = topY - layout.lineHeight;

    if (descLines.length === 0) {
      const separatorY = topY - textHeight - layout.rowPadding;
      drawRowSeparator(page, separatorY);
      return topY - rowHeight;
    }

    for (let index = 0; index < descLines.length; index += 1) {
      const line = descLines[index]!;
      const lineText = line.text;
      const lineY = firstLineY - index * layout.lineHeight;
      const isTitleLine = emphasizeTitle && index === 0;

      if (!isTitleLine) {
        drawDescriptionLine(
          page,
          font,
          boldFont,
          line,
          descX,
          lineY,
          layout.fontSize,
        );
        continue;
      }

      // A category's first line is bold and underlined as a whole.
      drawTextAt(page, boldFont, lineText, descX, lineY, layout.fontSize);
      if (lineText.trim()) {
        const textWidth = boldFont.widthOfTextAtSize(lineText, layout.fontSize);
        drawTextUnderline(page, descX, lineY, textWidth);
      }
    }

    const separatorY = topY - textHeight - layout.rowPadding;
    drawRowSeparator(page, separatorY);
    return topY - rowHeight;
  }

  const descLines = descriptionLinesFor(
    item,
    font,
    boldFont,
    layout.fontSize,
    columns,
  );
  const itemLines = wrapText(
    item.item,
    font,
    layout.fontSize,
    itemTextWidth(columns),
  );
  const lineCount = Math.max(1, descLines.length, itemLines.length);
  const textHeight = lineCount * layout.lineHeight;
  const rowHeight = textHeight + layout.rowPadding + measureSeparatorHeight();
  const firstLineY = topY - layout.lineHeight;

  for (let index = 0; index < itemLines.length; index += 1) {
    drawTextAt(
      page,
      font,
      itemLines[index]!,
      textX(columns.item),
      firstLineY - index * layout.lineHeight,
      layout.fontSize,
    );
  }
  drawCenteredInColumn(
    page,
    font,
    item.qty,
    columns.qty.x,
    columns.qty.width,
    firstLineY,
    layout.fontSize,
  );
  if (columns.listPrice) {
    // A line with no discount shows its one price in both price columns.
    drawRightAlignedInColumn(
      page,
      font,
      item.listPrice || item.unitPrice,
      columns.listPrice.x,
      columns.listPrice.width,
      firstLineY,
      layout.fontSize,
    );
  }
  if (columns.discount) {
    drawCenteredInColumn(
      page,
      font,
      item.discount ?? "",
      columns.discount.x,
      columns.discount.width,
      firstLineY,
      layout.fontSize,
    );
  }
  drawRightAlignedInColumn(
    page,
    font,
    item.unitPrice,
    columns.unitPrice.x,
    columns.unitPrice.width,
    firstLineY,
    layout.fontSize,
  );
  drawRightAlignedInColumn(
    page,
    font,
    item.total,
    columns.total.x,
    columns.total.width,
    firstLineY,
    layout.fontSize,
  );

  if (descLines.length === 0) {
    const separatorY = topY - textHeight - layout.rowPadding;
    drawRowSeparator(page, separatorY);
    return topY - rowHeight;
  }

  for (let index = 0; index < descLines.length; index += 1) {
    drawDescriptionLine(
      page,
      font,
      boldFont,
      descLines[index]!,
      descX,
      firstLineY - index * layout.lineHeight,
      layout.fontSize,
    );
  }

  const separatorY = topY - textHeight - layout.rowPadding;
  drawRowSeparator(page, separatorY);
  return topY - rowHeight;
}

export function drawQuoteLineItemsOnPage(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  slice: QuoteLineItemPageSlice,
  columns: QuoteTableColumns = STANDARD_TABLE_COLUMNS,
): void {
  const layout = slice.isLastPage ? MAIN_TABLE_LAYOUT : CONT_TABLE_LAYOUT;
  let cursorY = layout.tableTopY;

  for (const item of slice.items) {
    cursorY = drawLineItemRow(
      page,
      font,
      boldFont,
      item,
      cursorY,
      layout,
      columns,
    );
  }
}

/**
 * The column lines and column names of the quote's item table. The quote
 * templates print only the frame and the gray band, so one pair of templates
 * serves both the standard table and the discount table. (The invoice
 * templates still print their own.)
 */
/** How a template draws its table: the invoice's lines are thinner. */
export type QuoteTableColumnStyle = {
  lineWidth: number;
  /** Baseline of the column names inside the header band. */
  headerTextY: number;
};

const QUOTE_TABLE_COLUMN_STYLE: QuoteTableColumnStyle = {
  lineWidth: TABLE_BORDER_WIDTH,
  headerTextY: TABLE_HEADER_TEXT_Y,
};

export function drawQuoteTableColumns(
  page: PDFPage,
  boldFont: PDFFont,
  columns: QuoteTableColumns,
  isLastPage: boolean,
  style: QuoteTableColumnStyle = QUOTE_TABLE_COLUMN_STYLE,
): void {
  const layout = isLastPage ? MAIN_TABLE_LAYOUT : CONT_TABLE_LAYOUT;
  const black = rgb(TEXT_COLOR.r, TEXT_COLOR.g, TEXT_COLOR.b);
  const headed: Array<[string, { x: number; width: number } | undefined]> = [
    ["Item #", columns.item],
    ["Qty", columns.qty],
    ["Description", columns.description],
    ["List Price", columns.listPrice],
    ["Disc %", columns.discount],
    [columns.listPrice ? "Net Price" : "Unit Price", columns.unitPrice],
    ["Total", columns.total],
  ];

  for (const [label, column] of headed) {
    if (!column) {
      continue;
    }
    if (column.x > TABLE_LEFT_X) {
      page.drawLine({
        start: { x: column.x, y: TABLE_HEADER_TOP_Y },
        end: { x: column.x, y: layout.tableBottomY },
        thickness: style.lineWidth,
        color: black,
      });
    }
    drawCenteredInColumn(
      page,
      boldFont,
      label,
      column.x,
      column.width,
      style.headerTextY,
      TABLE_HEADER_FONT_SIZE,
    );
  }
}
