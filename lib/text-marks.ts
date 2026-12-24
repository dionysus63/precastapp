/**
 * Bold and underline on stretches of plain text: one number per character,
 * with a bit set for each mark the character carries. Kept apart from the
 * text so a box can stay a plain text box (see
 * components/quotes/quote-form/pdf-wrapped-textarea.tsx) and the text can be
 * wrapped, measured and searched as it always was.
 *
 * Stored as rich text (`<b>`, `<u>`): lib/rich-text.ts turns one into the
 * other. No pdf-lib import here: this runs in the browser too.
 */

export const MARK_BOLD = 1;
export const MARK_UNDERLINE = 2;

/** One entry per character of the text it belongs to. */
export type TextMarks = readonly number[];

export type MarkedText = { text: string; marks: number[] };

export function hasMarks(marks: TextMarks | null | undefined): boolean {
  return Boolean(marks?.some((entry) => entry !== 0));
}

/** The marks of `text` as a list of its own length (none where missing). */
export function marksFor(
  text: string,
  marks: TextMarks | null | undefined,
): number[] {
  const out = new Array<number>(text.length).fill(0);
  if (marks) {
    for (let index = 0; index < Math.min(out.length, marks.length); index += 1) {
      out[index] = marks[index] ?? 0;
    }
  }
  return out;
}

export function sameMarks(
  left: TextMarks | null | undefined,
  right: TextMarks | null | undefined,
): boolean {
  const length = Math.max(left?.length ?? 0, right?.length ?? 0);
  for (let index = 0; index < length; index += 1) {
    if ((left?.[index] ?? 0) !== (right?.[index] ?? 0)) {
      return false;
    }
  }
  return true;
}

/** The text cut into stretches that carry the same marks. */
export function markRuns(
  text: string,
  marks: TextMarks | null | undefined,
): Array<{ text: string; marks: number }> {
  const runs: Array<{ text: string; marks: number }> = [];
  let start = 0;
  while (start < text.length) {
    const entry = marks?.[start] ?? 0;
    let end = start + 1;
    while (end < text.length && (marks?.[end] ?? 0) === entry) {
      end += 1;
    }
    runs.push({ text: text.slice(start, end), marks: entry });
    start = end;
  }
  return runs;
}

/**
 * Whether a character counts when asking "is this stretch bold already?".
 * A bold space looks like any space and a line break shows no underline, so
 * neither should keep a click from taking a mark off.
 */
function showsMark(char: string, mark: number): boolean {
  return mark === MARK_BOLD ? !/\s/.test(char) : char !== "\n";
}

/** Whether every character of the stretch that can show the mark has it. */
export function rangeHasMark(
  text: string,
  marks: TextMarks,
  start: number,
  end: number,
  mark: number,
): boolean {
  let counted = 0;
  for (let index = start; index < end; index += 1) {
    if (!showsMark(text[index] ?? "", mark)) {
      continue;
    }
    counted += 1;
    if (((marks[index] ?? 0) & mark) === 0) {
      return false;
    }
  }
  if (counted > 0) {
    return true;
  }
  // Nothing but spaces or line breaks picked: go by what they carry.
  for (let index = start; index < end; index += 1) {
    if (((marks[index] ?? 0) & mark) === 0) {
      return false;
    }
  }
  return end > start;
}

/** The marks every showing character of the stretch carries. */
export function marksOfRange(
  text: string,
  marks: TextMarks,
  start: number,
  end: number,
): number {
  let out = 0;
  for (const mark of [MARK_BOLD, MARK_UNDERLINE]) {
    if (rangeHasMark(text, marks, start, end, mark)) {
      out |= mark;
    }
  }
  return out;
}

/**
 * The mark put on the whole stretch, or taken off it when all of it has the
 * mark already (as the B button of a word processor does).
 */
export function toggleMarkInRange(
  text: string,
  marks: TextMarks,
  start: number,
  end: number,
  mark: number,
): number[] {
  const next = marksFor(text, marks);
  const remove = rangeHasMark(text, marks, start, end, mark);
  for (let index = Math.max(0, start); index < Math.min(end, next.length); index += 1) {
    next[index] = remove ? next[index]! & ~mark : next[index]! | mark;
  }
  return next;
}

/** The marks text typed at `index` takes: those of the character before it. */
export function typingMarksAt(marks: TextMarks, index: number): number {
  return (index > 0 ? marks[index - 1] : marks[0]) ?? 0;
}

/**
 * The marks of text after one edit. An edit replaces one stretch, and the
 * caret ends up behind what was put in, so everything after the caret is
 * what it was (this is what tells "aa" typed into apart when the letters on
 * both sides are the same). What was put in takes `insertMarks`, or else the
 * marks of the first character it replaced, or else of the one before it.
 */
export function marksAfterEdit(
  previousText: string,
  previousMarks: TextMarks,
  nextText: string,
  caret: number | null,
  insertMarks?: number,
): number[] {
  const shortest = Math.min(previousText.length, nextText.length);
  const afterCaret =
    caret === null
      ? shortest
      : Math.max(0, Math.min(shortest, nextText.length - caret));
  let suffix = 0;
  while (
    suffix < afterCaret &&
    previousText[previousText.length - 1 - suffix] ===
      nextText[nextText.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  let prefix = 0;
  while (
    prefix < shortest - suffix &&
    previousText[prefix] === nextText[prefix]
  ) {
    prefix += 1;
  }

  const replaced = previousText.length - suffix - prefix;
  const inserted =
    insertMarks ??
    (replaced > 0
      ? (previousMarks[prefix] ?? 0)
      : typingMarksAt(previousMarks, prefix));

  const next = new Array<number>(nextText.length).fill(inserted);
  for (let index = 0; index < prefix; index += 1) {
    next[index] = previousMarks[index] ?? 0;
  }
  for (let fromEnd = 1; fromEnd <= suffix; fromEnd += 1) {
    next[nextText.length - fromEnd] =
      previousMarks[previousText.length - fromEnd] ?? 0;
  }
  return next;
}
