import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import {
  DISCOUNT_TABLE_COLUMNS,
  FONT_SIZE,
  quoteDescriptionTextWidth,
  quoteItemTextWidth,
  STANDARD_TABLE_COLUMNS,
} from "@/lib/quote-pdf-layout";
import { wrapText } from "@/lib/quote-pdf-line-items";
import {
  loadQuoteTextMeasure,
  loadQuoteTextMeasures,
} from "@/lib/quote-text-measure";
import {
  carrySoftBreaks,
  displayIndexToTyped,
  layoutWrappedText,
  normalizeTextForWrap,
  typedIndexToDisplay,
  typedTextFromDisplay,
  wrapMarkedText,
  type MarkedTextMeasure,
  type TextMeasure,
} from "@/lib/quote-text-wrap";
import { MARK_BOLD, MARK_UNDERLINE, markRuns } from "@/lib/text-marks";
import { toWinAnsiText } from "@/lib/win-ansi-text";

let font: PDFFont;
let boldFont: PDFFont;
let measure: TextMeasure;
let measures: MarkedTextMeasure;

beforeAll(async () => {
  const doc = await PDFDocument.create();
  font = await doc.embedFont(StandardFonts.Helvetica);
  boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  measure = await loadQuoteTextMeasure();
  measures = await loadQuoteTextMeasures();
});

/**
 * The quote PDF's wrap as it was before it moved to lib/quote-text-wrap.ts,
 * kept here so the move can never change where a printed quote breaks.
 */
function wrapTextBeforeTheMove(text: string, maxWidth: number): string[] {
  const normalized = toWinAnsiText(text).trim().replace(/\s+/g, " ");
  if (!normalized) {
    return [];
  }
  const lines: string[] = [];
  let remaining = normalized;
  while (remaining) {
    if (font.widthOfTextAtSize(remaining, FONT_SIZE) <= maxWidth) {
      lines.push(remaining);
      break;
    }
    let fitEnd = 0;
    for (let end = 1; end <= remaining.length; end += 1) {
      if (font.widthOfTextAtSize(remaining.slice(0, end), FONT_SIZE) > maxWidth) {
        break;
      }
      fitEnd = end;
    }
    fitEnd = Math.max(1, fitEnd);
    let naturalLineEnd = 0;
    let naturalNextStart = 0;
    for (let index = 0; index <= fitEnd && index < remaining.length; index += 1) {
      const char = remaining[index];
      if (char === " " && index > 0) {
        naturalLineEnd = index;
        naturalNextStart = index + 1;
      } else if (char === "-" && index + 1 <= fitEnd) {
        naturalLineEnd = index + 1;
        naturalNextStart = index + 1;
      }
    }
    const lineEnd = naturalLineEnd || fitEnd;
    const nextStart = naturalLineEnd ? naturalNextStart : fitEnd;
    lines.push(remaining.slice(0, lineEnd).trimEnd());
    remaining = remaining.slice(nextStart).trimStart();
  }
  return lines;
}

/** Repeatable pseudo-random numbers, so a failure can be run again. */
function randomSource(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const WORDS = [
  "Custom", "8'", "x", "12'", "Valve", "Vault", "8\"", "walls,", "6'-6\"",
  "inside", "height", "H-20", "aluminum", "hatch", "(2)", "openings", "for",
  "12\"", "DI", "pipe", "CB-4x4-BASE", "w/", "knockouts", "⅝\"", "rebar",
  "Supercalifragilisticexpialidocious-and-then-some-more-letters-here",
  "≤", "5'", "a", "I", "-", "MH-48", "galvanized", "frame", "&", "grate",
];

function randomText(random: () => number): string {
  const count = 1 + Math.floor(random() * 30);
  let text = "";
  for (let index = 0; index < count; index += 1) {
    const gap = random();
    text += gap < 0.08 ? "\n" : gap < 0.16 ? "  " : gap < 0.2 ? "\n\n" : " ";
    text += WORDS[Math.floor(random() * WORDS.length)];
  }
  return random() < 0.3 ? `${text} ` : text;
}

const WIDTHS = [
  quoteDescriptionTextWidth(STANDARD_TABLE_COLUMNS),
  quoteDescriptionTextWidth(DISCOUNT_TABLE_COLUMNS),
  quoteItemTextWidth(STANDARD_TABLE_COLUMNS),
];

/** The lines the PDF prints for typed text: one wrap per typed paragraph. */
function pdfLines(typed: string, maxWidth: number): string[] {
  return typed
    .split("\n")
    .flatMap((paragraph) =>
      paragraph.trim() ? wrapText(paragraph, font, FONT_SIZE, maxWidth) : [""],
    );
}

describe("the browser's font measure", () => {
  it("gives the widths the PDF fill wraps by", () => {
    for (const text of [
      "Custom 8' x 12' Valve Vault",
      "AVATAR To. WAVE, yes",
      "4' x 4' aluminum hatch, H-20",
      "",
      "•€™ “quoted” – dash",
    ]) {
      expect(measure(text)).toBe(font.widthOfTextAtSize(text, FONT_SIZE));
      expect(measures.regular(text)).toBe(measure(text));
      expect(measures.bold(text)).toBe(
        boldFont.widthOfTextAtSize(text, FONT_SIZE),
      );
    }
  });
});

describe("the shared wrap routine", () => {
  it("wraps exactly as the quote PDF did before the routine moved", () => {
    const random = randomSource(20261203);
    for (let round = 0; round < 400; round += 1) {
      const text = randomText(random).replace(/\n/g, " ");
      for (const maxWidth of WIDTHS) {
        expect(wrapText(text, font, FONT_SIZE, maxWidth)).toEqual(
          wrapTextBeforeTheMove(text, maxWidth),
        );
      }
    }
  });
});

describe("layoutWrappedText", () => {
  it("leaves text that fits alone", () => {
    const layout = layoutWrappedText("Short line\nsecond line", measure, 255.5);
    expect(layout.display).toBe("Short line\nsecond line");
    expect(layout.soft.filter((entry) => entry !== undefined)).toEqual([]);
    expect(layout.lineCount).toBe(2);
  });

  it("turns the space a line breaks at into the line break", () => {
    const typed = "Custom 8' x 12' Valve Vault with a 4' x 4' aluminum hatch, H-20 loading";
    const maxWidth = quoteDescriptionTextWidth(STANDARD_TABLE_COLUMNS);
    const layout = layoutWrappedText(typed, measure, maxWidth);
    expect(layout.display.split("\n")).toEqual(pdfLines(typed, maxWidth));
    expect(layout.display.length).toBe(typed.length);
    expect(layout.lineCount).toBe(2);
  });

  it("adds a break after a hyphen and inside a word too long for the cell", () => {
    const maxWidth = quoteItemTextWidth(STANDARD_TABLE_COLUMNS);
    const hyphen = layoutWrappedText("CB-4x4-BASE", measure, maxWidth);
    expect(hyphen.display).toBe("CB-4x4-\nBASE");
    expect(hyphen.soft[7]).toBe("");

    const long = layoutWrappedText("ABCDEFGHIJKLMNOP", measure, maxWidth);
    expect(long.display.split("\n")).toEqual(
      wrapText("ABCDEFGHIJKLMNOP", font, FONT_SIZE, maxWidth),
    );
  });

  it("breaks where the PDF breaks, and gives the typed text back", () => {
    const random = randomSource(53);
    for (let round = 0; round < 400; round += 1) {
      const typed = randomText(random);
      for (const maxWidth of WIDTHS) {
        const layout = layoutWrappedText(typed, measure, maxWidth);
        expect(typedTextFromDisplay(layout.display, layout.soft)).toBe(typed);
        // What shows on each line is what the PDF prints on it.
        expect(
          layout.display.split("\n").map((line) => normalizeTextForWrap(line)),
        ).toEqual(pdfLines(typed, maxWidth));
      }
    }
  });

  it("does not wrap until the font measure has loaded", () => {
    const typed = "word ".repeat(40);
    expect(layoutWrappedText(typed, null, 100).display).toBe(typed);
  });
});

describe("editing a wrapped display", () => {
  const maxWidth = quoteItemTextWidth(STANDARD_TABLE_COLUMNS);

  it("keeps the PDF's breaks apart from line breaks the user types", () => {
    const before = layoutWrappedText("Ballast Block Type B", measure, maxWidth);
    expect(before.display).toBe("Ballast\nBlock Type\nB");
    // Enter pressed at the very end.
    const after = `${before.display}\n`;
    const soft = carrySoftBreaks(before.display, before.soft, after);
    expect(typedTextFromDisplay(after, soft)).toBe("Ballast Block Type B\n");
  });

  it("joins two words when the break between them is deleted", () => {
    const before = layoutWrappedText("Ballast Block", measure, maxWidth);
    expect(before.display).toBe("Ballast\nBlock");
    const after = "BallastBlock";
    const soft = carrySoftBreaks(before.display, before.soft, after);
    expect(typedTextFromDisplay(after, soft)).toBe("BallastBlock");
  });

  it("treats pasted line breaks as typed ones", () => {
    const before = layoutWrappedText("Ballast Block", measure, maxWidth);
    const after = "Ballast\nBlock\nline one\nline two";
    const soft = carrySoftBreaks(before.display, before.soft, after);
    expect(typedTextFromDisplay(after, soft)).toBe(
      "Ballast Block\nline one\nline two",
    );
  });

  it("maps the caret across breaks that were added between characters", () => {
    const layout = layoutWrappedText("CB-4x4-BASE", measure, maxWidth);
    // Display "CB-4x4-\nBASE": the caret after "B" of BASE is typed index 8.
    expect(displayIndexToTyped(layout.soft, 9)).toBe(8);
    expect(typedIndexToDisplay(layout.display, layout.soft, 8)).toBe(9);
    // At the break itself the caret starts the new line.
    expect(typedIndexToDisplay(layout.display, layout.soft, 7)).toBe(8);
    expect(typedIndexToDisplay(layout.display, layout.soft, 11)).toBe(12);
  });
});

/** Marks for random stretches of `text`: none, bold, underline or both. */
function randomMarks(text: string, random: () => number): number[] {
  const marks: number[] = [];
  while (marks.length < text.length) {
    const mark = Math.floor(random() * 4);
    const length = 1 + Math.floor(random() * 25);
    for (let index = 0; index < length && marks.length < text.length; index += 1) {
      marks.push(mark);
    }
  }
  return marks;
}

/** Width of a printed line whose bold stretches are in the bold font. */
function markedLineWidth(text: string, marks: number[] | undefined): number {
  let width = 0;
  let start = 0;
  while (start < text.length) {
    const bold = ((marks?.[start] ?? 0) & MARK_BOLD) !== 0;
    let end = start + 1;
    while (end < text.length && (((marks?.[end] ?? 0) & MARK_BOLD) !== 0) === bold) {
      end += 1;
    }
    width += (bold ? boldFont : font).widthOfTextAtSize(
      text.slice(start, end),
      FONT_SIZE,
    );
    start = end;
  }
  return width;
}

describe("wrapMarkedText", () => {
  it("wraps text with no marks exactly as the PDF wraps plain text", () => {
    const random = randomSource(91);
    for (let round = 0; round < 300; round += 1) {
      const typed = randomText(random);
      for (const maxWidth of WIDTHS) {
        const lines = wrapMarkedText(
          typed,
          new Array(typed.length).fill(0),
          measures,
          maxWidth,
        );
        expect(lines.map((line) => line.text)).toEqual(pdfLines(typed, maxWidth));
        expect(lines.every((line) => line.marks === undefined)).toBe(true);
      }
    }
  });

  it("does not let underline move a line end", () => {
    const random = randomSource(92);
    for (let round = 0; round < 100; round += 1) {
      const typed = randomText(random);
      const maxWidth = WIDTHS[round % WIDTHS.length]!;
      const lines = wrapMarkedText(
        typed,
        new Array(typed.length).fill(MARK_UNDERLINE),
        measures,
        maxWidth,
      );
      expect(lines.map((line) => line.text)).toEqual(pdfLines(typed, maxWidth));
    }
  });

  it("wraps text that is bold all through by the bold font", () => {
    const maxWidth = quoteDescriptionTextWidth(STANDARD_TABLE_COLUMNS);
    // One line in the regular font, too wide for one in the bold font.
    let typed = "Custom 8' x 12' Valve Vault";
    while (measures.bold(`${typed} x`) <= maxWidth) {
      typed += " x";
    }
    typed += " x";
    expect(pdfLines(typed, maxWidth)).toHaveLength(1);
    const lines = wrapMarkedText(
      typed,
      new Array(typed.length).fill(MARK_BOLD),
      measures,
      maxWidth,
    );
    expect(lines.map((line) => line.text)).toEqual(
      wrapText(typed, boldFont, FONT_SIZE, maxWidth),
    );
    // Bold letters are wider: the bold text needs a line more.
    expect(lines).toHaveLength(2);
  });

  it("keeps every line inside the cell, bold stretches in the bold font", () => {
    const random = randomSource(93);
    for (let round = 0; round < 300; round += 1) {
      const typed = randomText(random);
      const marks = randomMarks(typed, random);
      for (const maxWidth of WIDTHS) {
        const lines = wrapMarkedText(typed, marks, measures, maxWidth);
        for (const line of lines) {
          // One character wider than the cell still gets a line of its own.
          if (line.text.length > 1) {
            expect(markedLineWidth(line.text, line.marks)).toBeLessThanOrEqual(
              maxWidth,
            );
          }
          expect(line.marks?.length ?? line.text.length).toBe(line.text.length);
        }
        // Nothing is lost or reordered: the lines hold the printed words.
        expect(lines.map((line) => line.text).join(" ").replace(/\s+/g, "")).toBe(
          typed
            .split("\n")
            .map((paragraph) => normalizeTextForWrap(paragraph))
            .join(" ")
            .replace(/\s+/g, ""),
        );
      }
    }
  });

  it("carries each character's marks onto its printed line", () => {
    const typed = "plain  BOLD ⅝\" under\n\nlast";
    const marks = new Array(typed.length).fill(0);
    for (let index = typed.indexOf("BOLD"); index < typed.indexOf("BOLD") + 4; index += 1) {
      marks[index] = MARK_BOLD;
    }
    for (let index = typed.indexOf("⅝"); index < typed.indexOf("\n"); index += 1) {
      marks[index] = MARK_UNDERLINE;
    }
    const lines = wrapMarkedText(typed, marks, measures, 500);
    expect(lines.map((line) => line.text)).toEqual(['plain BOLD 5/8" under', "", "last"]);
    expect(markRuns(lines[0]!.text, lines[0]!.marks)).toEqual([
      { text: "plain ", marks: 0 },
      { text: "BOLD", marks: MARK_BOLD },
      { text: " ", marks: 0 },
      // "⅝" prints as three characters, all underlined.
      { text: '5/8" under', marks: MARK_UNDERLINE },
    ]);
    expect(lines[2]!.marks).toBeUndefined();
  });
});

describe("layoutWrappedText with bold stretches", () => {
  it("breaks where the PDF breaks the marked text", () => {
    const random = randomSource(94);
    for (let round = 0; round < 300; round += 1) {
      const typed = randomText(random);
      const marks = randomMarks(typed, random);
      for (const maxWidth of WIDTHS) {
        const layout = layoutWrappedText(typed, measure, maxWidth, {
          marks,
          boldMeasure: measures.bold,
        });
        expect(typedTextFromDisplay(layout.display, layout.soft)).toBe(typed);
        expect(
          layout.display.split("\n").map((line) => normalizeTextForWrap(line)),
        ).toEqual(
          wrapMarkedText(typed, marks, measures, maxWidth).map((line) => line.text),
        );
      }
    }
  });
});
