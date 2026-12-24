import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  drawLineItemRow,
  measureRowHeight,
  paginateQuoteLineItems,
  wrapText,
  type QuoteDrawLineItem,
} from "@/lib/quote-pdf-line-items";
import {
  COL_ITEM_NUM_WIDTH,
  MAIN_TABLE_LAYOUT,
  QUOTE_CELL_INSET,
  quoteDescriptionTextWidth,
  STANDARD_TABLE_COLUMNS,
} from "@/lib/quote-pdf-layout";

const CELL_INSET = 4.5;

async function getHelvetica() {
  const doc = await PDFDocument.create();
  return doc.embedFont(StandardFonts.Helvetica);
}

function lineItem(item: string): QuoteDrawLineItem {
  return {
    item,
    qty: "1",
    description: "Short description",
    unitPrice: "$1.00",
    total: "$1.00",
  };
}

describe("quote PDF line item wrapping", () => {
  it("prefers a hyphen when an item number must wrap", async () => {
    const font = await getHelvetica();
    const maxWidth = font.widthOfTextAtSize("ABC-DE", 9);

    expect(wrapText("ABC-DEF", font, 9, maxWidth)).toEqual(["ABC-", "DEF"]);
  });

  it("prefers a space when an item number must wrap", async () => {
    const font = await getHelvetica();
    const maxWidth = font.widthOfTextAtSize("ABC", 9);

    expect(wrapText("ABC DEF", font, 9, maxWidth)).toEqual(["ABC", "DEF"]);
  });

  it("breaks an oversized item number into lines within the column", async () => {
    const font = await getHelvetica();
    const maxWidth = COL_ITEM_NUM_WIDTH - CELL_INSET * 2;
    const lines = wrapText("Ballast Block - Type B", font, 9, maxWidth);

    expect(lines.length).toBeGreaterThan(1);
    expect(
      lines.every((line) => font.widthOfTextAtSize(line, 9) <= maxWidth),
    ).toBe(true);
  });

  it("expands the row height to fit a wrapped item number", async () => {
    const font = await getHelvetica();
    const shortHeight = measureRowHeight(
      lineItem("B-1"),
      font,
      MAIN_TABLE_LAYOUT,
    );
    const wrappedHeight = measureRowHeight(
      lineItem("Ballast Block - Type B"),
      font,
      MAIN_TABLE_LAYOUT,
    );

    expect(wrappedHeight).toBeGreaterThan(shortHeight);
  });
});

/** A page that only writes down what is drawn on it. */
function recordingPage() {
  const texts: Array<{ text: string; x: number; y: number; font: PDFFont }> = [];
  const lines: Array<{ x1: number; x2: number; y: number; thickness: number }> = [];
  const page = {
    drawText(text: string, options: { x: number; y: number; font: PDFFont }) {
      texts.push({ text, x: options.x, y: options.y, font: options.font });
    },
    drawLine(options: {
      start: { x: number; y: number };
      end: { x: number; y: number };
      thickness: number;
    }) {
      lines.push({
        x1: options.start.x,
        x2: options.end.x,
        y: options.start.y,
        thickness: options.thickness,
      });
    },
  } as unknown as PDFPage;
  return { page, texts, lines };
}

async function getFonts() {
  const doc = await PDFDocument.create();
  return {
    font: await doc.embedFont(StandardFonts.Helvetica),
    boldFont: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

function structure(description: string): QuoteDrawLineItem {
  return { item: "CS-1", qty: "1", description, unitPrice: "$1.00", total: "$1.00" };
}

/** Sum of the letters' own widths: how far pdf-lib's pen moves. */
function penAdvance(font: PDFFont, text: string): number {
  return [...text].reduce((sum, char) => sum + font.widthOfTextAtSize(char, 9), 0);
}

describe("bold and underline in a description", () => {
  const descX = STANDARD_TABLE_COLUMNS.description.x + QUOTE_CELL_INSET;

  it("draws a plain description as one piece per line, as before", async () => {
    const { font, boldFont } = await getFonts();
    const { page, texts, lines } = recordingPage();
    drawLineItemRow(page, font, boldFont, structure("Valve vault, 8&quot; walls"), 500, MAIN_TABLE_LAYOUT);
    const drawn = texts.filter((entry) => entry.x === descX);
    expect(drawn.map((entry) => entry.text)).toEqual(['Valve vault, 8" walls']);
    expect(drawn[0]!.font).toBe(font);
    // Only the row's separator line: nothing is underlined.
    expect(lines).toHaveLength(1);
  });

  it("draws bold stretches in the bold font, each where the last one ended", async () => {
    const { font, boldFont } = await getFonts();
    const { page, texts } = recordingPage();
    drawLineItemRow(
      page,
      font,
      boldFont,
      structure("Vault <b>H-20 rated</b> with hatch"),
      500,
      MAIN_TABLE_LAYOUT,
    );
    const firstLineY = 500 - MAIN_TABLE_LAYOUT.lineHeight;
    const drawn = texts.filter((entry) => entry.x >= descX && entry.y === firstLineY && entry.text !== "$1.00" && entry.text !== "1");
    expect(drawn.map((entry) => entry.text)).toEqual(["Vault ", "H-20 rated", " with hatch"]);
    expect(drawn.map((entry) => entry.font === boldFont)).toEqual([false, true, false]);
    expect(drawn[0]!.x).toBe(descX);
    expect(drawn[1]!.x).toBeCloseTo(descX + penAdvance(font, "Vault "), 6);
    expect(drawn[2]!.x).toBeCloseTo(
      descX + penAdvance(font, "Vault ") + penAdvance(boldFont, "H-20 rated"),
      6,
    );
  });

  it("draws a line under an underlined stretch, spaces included", async () => {
    const { font, boldFont } = await getFonts();
    const { page, lines } = recordingPage();
    drawLineItemRow(
      page,
      font,
      boldFont,
      structure("Vault <u>by others</u>, <b><u>not</u></b> included"),
      500,
      MAIN_TABLE_LAYOUT,
    );
    const firstLineY = 500 - MAIN_TABLE_LAYOUT.lineHeight;
    const underlines = lines.filter((line) => line.y === firstLineY - 1.5);
    expect(underlines).toHaveLength(2);
    const firstStart = descX + penAdvance(font, "Vault ");
    expect(underlines[0]!.x1).toBeCloseTo(firstStart, 6);
    expect(underlines[0]!.x2).toBeCloseTo(firstStart + penAdvance(font, "by others"), 6);
    const secondStart = firstStart + penAdvance(font, "by others, ");
    expect(underlines[1]!.x1).toBeCloseTo(secondStart, 6);
    expect(underlines[1]!.x2).toBeCloseTo(secondStart + penAdvance(boldFont, "not"), 6);
  });

  it("gives a bold description the lines its wider letters need", async () => {
    const { font, boldFont } = await getFonts();
    const maxWidth = quoteDescriptionTextWidth(STANDARD_TABLE_COLUMNS);
    // Fits one line in the regular font, not in the bold one.
    let words = "Valve vault";
    while (boldFont.widthOfTextAtSize(`${words} x`, 9) <= maxWidth) {
      words += " x";
    }
    words += " x";
    expect(font.widthOfTextAtSize(words, 9)).toBeLessThanOrEqual(maxWidth);

    const plain = measureRowHeight(structure(words), font, MAIN_TABLE_LAYOUT, STANDARD_TABLE_COLUMNS, boldFont);
    const bold = measureRowHeight(structure(`<b>${words}</b>`), font, MAIN_TABLE_LAYOUT, STANDARD_TABLE_COLUMNS, boldFont);
    expect(bold).toBe(plain + MAIN_TABLE_LAYOUT.lineHeight);

    // The row is drawn on as many lines as it was measured for.
    const { page, texts } = recordingPage();
    const bottom = drawLineItemRow(page, font, boldFont, structure(`<b>${words}</b>`), 500, MAIN_TABLE_LAYOUT);
    expect(500 - bottom).toBe(bold);
    const descX2 = STANDARD_TABLE_COLUMNS.description.x + QUOTE_CELL_INSET;
    expect(texts.filter((entry) => entry.x === descX2 && entry.font === boldFont)).toHaveLength(2);
  });

  it("keeps the marks on the pieces of a row too tall for one page", async () => {
    const { font, boldFont } = await getFonts();
    const longNote = Array.from(
      { length: 120 },
      (_, index) => `<b>Exclusion ${index + 1}:</b> no dewatering.`,
    ).join("<br>");
    const pages = paginateQuoteLineItems(
      [{ item: "", qty: "", description: longNote, unitPrice: "", total: "", isNoteLine: true }],
      font,
      STANDARD_TABLE_COLUMNS,
      boldFont,
    );
    const drawn = pages.flatMap((page) => page.items).flatMap((item) => item.descriptionLines ?? []);
    expect(drawn).toHaveLength(120);
    expect(drawn.every((line) => line.marks?.[0] === 1 && line.marks.at(-1) === 0)).toBe(true);
  });
});
