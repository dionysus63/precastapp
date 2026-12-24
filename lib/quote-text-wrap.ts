/**
 * Where the quote PDF ends each line of a wrapped cell.
 *
 * The PDF fill (lib/quote-pdf-line-items.ts) and the quote form's Custom
 * Structure popup both wrap through `wrapNormalizedRanges`, with the same
 * font measurements, so a box in the form breaks its lines exactly where the
 * printed quote does. No pdf-lib import here: this runs in the browser too.
 */
import { hasMarks, MARK_BOLD, type TextMarks } from "@/lib/text-marks";
import { toWinAnsiText } from "@/lib/win-ansi-text";

/** Width of a piece of text, in the units `maxWidth` is given in. */
export type TextMeasure = (text: string) => number;

export type TextRange = { start: number; end: number };

/** What a wrapped cell prints: WinAnsi text, trimmed, single spaces. */
export function normalizeTextForWrap(text: string): string {
  return toWinAnsiText(text).trim().replace(/\s+/g, " ");
}

/**
 * The lines of `normalized` (see normalizeTextForWrap) as ranges into it.
 * A line breaks at its last space, or after its last hyphen, and in the
 * middle of a word only when the word alone is wider than the cell. The
 * space a line breaks at belongs to neither line.
 */
export function wrapNormalizedRanges(
  normalized: string,
  measure: TextMeasure,
  maxWidth: number,
): TextRange[] {
  return wrapRanges(
    normalized,
    (start, end) => measure(normalized.slice(start, end)),
    maxWidth,
  );
}

/** Width of the characters from `start` up to `end` of the text being wrapped. */
type RangeMeasure = (start: number, end: number) => number;

function wrapRanges(
  normalized: string,
  measureRange: RangeMeasure,
  maxWidth: number,
): TextRange[] {
  const ranges: TextRange[] = [];
  let offset = 0;

  while (offset < normalized.length) {
    const remaining = normalized.slice(offset);
    if (measureRange(offset, normalized.length) <= maxWidth) {
      ranges.push({ start: offset, end: normalized.length });
      break;
    }

    let fitEnd = 0;
    for (let end = 1; end <= remaining.length; end += 1) {
      if (measureRange(offset, offset + end) > maxWidth) {
        break;
      }
      fitEnd = end;
    }

    // maxWidth is always a real cell width, but force progress if a single
    // glyph is somehow wider than the available space.
    fitEnd = Math.max(1, fitEnd);

    let naturalLineEnd = 0;
    let naturalNextStart = 0;
    for (let index = 0; index <= fitEnd && index < remaining.length; index += 1) {
      const char = remaining[index];
      if (char === " " && index > 0) {
        // The space itself is not drawn, so it may sit immediately beyond the
        // widest fitting prefix.
        naturalLineEnd = index;
        naturalNextStart = index + 1;
      } else if (char === "-" && index + 1 <= fitEnd) {
        // Keep a hyphen at the end of the preceding line.
        naturalLineEnd = index + 1;
        naturalNextStart = index + 1;
      }
    }

    let lineEnd = naturalLineEnd || fitEnd;
    let nextStart = naturalLineEnd ? naturalNextStart : fitEnd;
    while (lineEnd > 0 && remaining[lineEnd - 1] === " ") {
      lineEnd -= 1;
    }
    while (nextStart < remaining.length && remaining[nextStart] === " ") {
      nextStart += 1;
    }
    ranges.push({ start: offset, end: offset + lineEnd });
    offset += nextStart;
  }

  return ranges;
}

/** The printed lines of one paragraph of text. */
export function wrapTextLines(
  text: string,
  measure: TextMeasure,
  maxWidth: number,
): string[] {
  const normalized = normalizeTextForWrap(text);
  return wrapNormalizedRanges(normalized, measure, maxWidth).map((range) =>
    normalized.slice(range.start, range.end),
  );
}

/** The quote table's two fonts: bold letters are wider. */
export type MarkedTextMeasure = { regular: TextMeasure; bold: TextMeasure };

/**
 * Width of a stretch whose bold parts are measured in the bold font. A
 * stretch with no bold in it is measured in one piece, as plain text is.
 */
function markedRangeMeasure(
  normalized: string,
  marks: TextMarks,
  measure: MarkedTextMeasure,
): RangeMeasure {
  const isBold = (index: number) => ((marks[index] ?? 0) & MARK_BOLD) !== 0;
  return (start, end) => {
    let width = 0;
    let runStart = start;
    while (runStart < end) {
      const bold = isBold(runStart);
      let runEnd = runStart + 1;
      while (runEnd < end && isBold(runEnd) === bold) {
        runEnd += 1;
      }
      width += (bold ? measure.bold : measure.regular)(
        normalized.slice(runStart, runEnd),
      );
      runStart = runEnd;
    }
    return width;
  };
}

/** A printed line; `marks` (one per character) only when it carries any. */
export type MarkedLine = { text: string; marks?: number[] };

/**
 * The printed lines of text that carries bold or underline (`marks`, one
 * per character of `text`): one wrap per paragraph, an empty line for an
 * empty paragraph. Text with no marks wraps exactly as wrapTextLines wraps
 * each of its paragraphs.
 */
export function wrapMarkedText(
  text: string,
  marks: TextMarks,
  measure: MarkedTextMeasure,
  maxWidth: number,
): MarkedLine[] {
  const lines: MarkedLine[] = [];
  let offset = 0;
  for (const paragraph of text.split("\n")) {
    const source = normalizeWithSource(paragraph);
    const printedMarks = source.rawStart.map(
      (rawIndex) => marks[offset + rawIndex] ?? 0,
    );
    offset += paragraph.length + 1;
    if (!source.text) {
      lines.push({ text: "" });
      continue;
    }
    const ranges = wrapRanges(
      source.text,
      markedRangeMeasure(source.text, printedMarks, measure),
      maxWidth,
    );
    for (const range of ranges) {
      const lineMarks = printedMarks.slice(range.start, range.end);
      lines.push(
        hasMarks(lineMarks)
          ? { text: source.text.slice(range.start, range.end), marks: lineMarks }
          : { text: source.text.slice(range.start, range.end) },
      );
    }
  }
  return lines;
}

/**
 * One paragraph as it prints, with every printed character traced back to
 * the typed characters it came from (a run of spaces prints as one, "⅝"
 * prints as "5/8", an emoji as "?").
 */
function normalizeWithSource(raw: string): {
  text: string;
  rawStart: number[];
  rawEnd: number[];
} {
  let text = "";
  const rawStart: number[] = [];
  const rawEnd: number[] = [];
  let pendingSpace: TextRange | null = null;
  let index = 0;

  for (const char of raw) {
    const start = index;
    index += char.length;
    if (/\s/.test(char)) {
      if (pendingSpace) {
        pendingSpace.end = index;
      } else {
        pendingSpace = { start, end: index };
      }
      continue;
    }
    const printed = toWinAnsiText(char);
    if (!printed) {
      continue;
    }
    if (pendingSpace && text) {
      text += " ";
      rawStart.push(pendingSpace.start);
      rawEnd.push(pendingSpace.end);
    }
    pendingSpace = null;
    for (const piece of printed) {
      text += piece;
      rawStart.push(start);
      rawEnd.push(index);
    }
  }

  return { text, rawStart, rawEnd };
}

/**
 * Typed text laid out the way the PDF wraps it, for a box that does no
 * wrapping of its own (`white-space: pre`).
 *
 * `display` is the typed text with a line break put in wherever the PDF
 * starts a new line. `soft[i]` is set for those breaks only: the typed
 * character the break stands in for (the space the line broke at), or "" when
 * the break was added between two characters (after a hyphen, or inside a
 * word too long for the cell). Line breaks the user typed have no entry.
 */
export type WrappedTextLayout = {
  display: string;
  soft: Array<string | undefined>;
  lineCount: number;
};

export function layoutWrappedText(
  typed: string,
  measure: TextMeasure | null,
  maxWidth: number,
  /** Bold stretches of `typed` (one mark per character) and their font. */
  marked?: { marks: TextMarks; boldMeasure: TextMeasure } | null,
): WrappedTextLayout {
  let display = "";
  const soft: Array<string | undefined> = [];
  const paragraphs = typed.split("\n");
  let paragraphStart = 0;

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const offset = paragraphStart;
    paragraphStart += paragraph.length + 1;
    if (paragraphIndex > 0) {
      display += "\n";
    }
    if (!measure) {
      display += paragraph;
      return;
    }
    const source = normalizeWithSource(paragraph);
    const printedMarks = marked
      ? source.rawStart.map((rawIndex) => marked.marks[offset + rawIndex] ?? 0)
      : null;
    const ranges =
      marked && printedMarks && hasMarks(printedMarks)
        ? wrapRanges(
            source.text,
            markedRangeMeasure(source.text, printedMarks, {
              regular: measure,
              bold: marked.boldMeasure,
            }),
            maxWidth,
          )
        : wrapNormalizedRanges(source.text, measure, maxWidth);
    if (ranges.length <= 1) {
      display += paragraph;
      return;
    }

    // Everything up to the end of the first line stays as typed.
    let rawCursor = source.rawEnd[ranges[0]!.end - 1]!;
    display += paragraph.slice(0, rawCursor);
    for (const range of ranges.slice(1)) {
      // A typed character that prints as several ("⅝" as "5/8") is never
      // split: it stays on the line it started on.
      const lineStart = Math.max(source.rawStart[range.start]!, rawCursor);
      const lineEnd = Math.max(source.rawEnd[range.end - 1]!, lineStart);
      if (lineStart > rawCursor) {
        // The spaces the line broke at: the last one becomes the break.
        display += paragraph.slice(rawCursor, lineStart - 1);
        soft[display.length] = paragraph[lineStart - 1];
      } else {
        soft[display.length] = "";
      }
      display += "\n";
      display += paragraph.slice(lineStart, lineEnd);
      rawCursor = lineEnd;
    }
    display += paragraph.slice(rawCursor);
  });

  let lineCount = 1;
  for (const char of display) {
    if (char === "\n") {
      lineCount += 1;
    }
  }
  return { display, soft, lineCount };
}

/** The typed text behind a wrapped display. */
export function typedTextFromDisplay(
  display: string,
  soft: Array<string | undefined>,
): string {
  let typed = "";
  for (let index = 0; index < display.length; index += 1) {
    const standsFor = soft[index];
    typed += standsFor === undefined ? display[index] : standsFor;
  }
  return typed;
}

/**
 * The soft breaks of a display after the user edited it. One edit replaces
 * one stretch of text, so the breaks before and after that stretch are still
 * the PDF's, and any line break inside it is one the user typed or pasted.
 */
export function carrySoftBreaks(
  previousDisplay: string,
  previousSoft: Array<string | undefined>,
  nextDisplay: string,
): Array<string | undefined> {
  const shortest = Math.min(previousDisplay.length, nextDisplay.length);
  let prefix = 0;
  while (prefix < shortest && previousDisplay[prefix] === nextDisplay[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    previousDisplay[previousDisplay.length - 1 - suffix] ===
      nextDisplay[nextDisplay.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const soft: Array<string | undefined> = [];
  for (let index = 0; index < prefix; index += 1) {
    if (previousSoft[index] !== undefined) {
      soft[index] = previousSoft[index];
    }
  }
  for (let fromEnd = 1; fromEnd <= suffix; fromEnd += 1) {
    const standsFor = previousSoft[previousDisplay.length - fromEnd];
    if (standsFor !== undefined) {
      soft[nextDisplay.length - fromEnd] = standsFor;
    }
  }
  return soft;
}

/** A caret position in the display as a position in the typed text. */
export function displayIndexToTyped(
  soft: Array<string | undefined>,
  displayIndex: number,
): number {
  let typedIndex = displayIndex;
  for (let index = 0; index < displayIndex; index += 1) {
    if (soft[index] === "") {
      typedIndex -= 1;
    }
  }
  return typedIndex;
}

/**
 * A caret position in the typed text as a position in the display. At a
 * break that was added between two characters the caret goes to the start of
 * the new line.
 */
export function typedIndexToDisplay(
  display: string,
  soft: Array<string | undefined>,
  typedIndex: number,
): number {
  let typedSeen = 0;
  for (let index = 0; index < display.length; index += 1) {
    if (soft[index] === "") {
      continue;
    }
    if (typedSeen >= typedIndex) {
      return index;
    }
    typedSeen += 1;
  }
  return display.length;
}
