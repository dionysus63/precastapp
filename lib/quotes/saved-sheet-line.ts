// Which quote lines came from a saved Quick Build drill sheet. Kept apart
// from the workbook modules so both they and the quote form can ask.

import type { EditableQuoteLineItem } from "@/lib/quotes/types";

/**
 * The workbook's own note says to create the sheet after award. These
 * structures already have theirs. The note is saved with the quote line and
 * is also what marks the line as one that came from a saved drill sheet.
 */
export const SHEET_ON_JOB_NOTE = "Drill sheet saved on the job.";

/**
 * A structure line that came from a saved Quick Build drill sheet (Create
 * Quote on the job, Quick Build or Add Saved Sheets on the quote). Its
 * structure is edited in Quick Build, not in a workbook.
 */
export function isSavedSheetLine(line: EditableQuoteLineItem): boolean {
  return (
    line.type === "CONFIGURABLE_STRUCTURE" &&
    line.statusNote === SHEET_ON_JOB_NOTE
  );
}

/** Lower-cased structure numbers of the quote's saved-sheet lines. */
export function savedSheetLineNumbers(
  lineItems: EditableQuoteLineItem[],
): string[] {
  const numbers = new Set<string>();
  for (const line of lineItems) {
    const key = line.item.trim().toLowerCase();
    if (key && isSavedSheetLine(line)) {
      numbers.add(key);
    }
  }
  return [...numbers];
}

/** The lines a workbook may show or carry: everything but saved-sheet lines. */
export function withoutSavedSheetLines(
  lineItems: EditableQuoteLineItem[],
): EditableQuoteLineItem[] {
  return lineItems.filter((line) => !isSavedSheetLine(line));
}
