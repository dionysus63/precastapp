// Which quote lines came from the job's Quick Build: from a saved drill
// sheet, or from a structure still in the Quick Build grid that was marked
// For Quote. Kept apart from the workbook modules so both they and the quote
// form can ask.

import type { EditableQuoteLineItem } from "@/lib/quotes/types";

/**
 * The workbook's own note says to create the sheet after award. These
 * structures already have theirs. The note is saved with the quote line and
 * is also what marks the line as one that came from a saved drill sheet.
 */
export const SHEET_ON_JOB_NOTE = "Drill sheet saved on the job.";

/**
 * The note of a structure line that came from the job's Quick Build grid
 * before its drill sheet was made (it was marked For Quote there). Saved
 * with the quote line, and what marks the line as one of those.
 */
export const IN_QUICK_BUILD_NOTE = "In Quick Build, drill sheet not made yet.";

/**
 * A structure line that came from a saved Quick Build drill sheet (Create
 * Quote on the job, or Add from Quick Build on the quote). Its structure is
 * edited in Quick Build, not in a workbook.
 */
export function isSavedSheetLine(line: EditableQuoteLineItem): boolean {
  return (
    line.type === "CONFIGURABLE_STRUCTURE" &&
    line.statusNote === SHEET_ON_JOB_NOTE
  );
}

/**
 * A structure line that came from the job's Quick Build grid: the structure
 * was marked For Quote there and has no drill sheet yet.
 */
export function isQuickBuildGridLine(line: EditableQuoteLineItem): boolean {
  return (
    line.type === "CONFIGURABLE_STRUCTURE" &&
    line.statusNote === IN_QUICK_BUILD_NOTE
  );
}

/**
 * A structure line that follows the job's Quick Build, with or without its
 * drill sheet. Neither kind is a workbook's to manage.
 */
export function isQuickBuildLine(line: EditableQuoteLineItem): boolean {
  return isSavedSheetLine(line) || isQuickBuildGridLine(line);
}

/**
 * A Quick Build line priced from a depth and a pipe count (Quote by Depth):
 * the rim and inverts are not known yet.
 */
export function isDepthEstimateLine(line: EditableQuoteLineItem): boolean {
  return (
    isQuickBuildGridLine(line) &&
    (line.rectStructureConfig ?? line.structureConfig)?.depthFeet != null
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

/** Lower-cased structure numbers of every line that follows Quick Build. */
export function quickBuildLineNumbers(
  lineItems: EditableQuoteLineItem[],
): string[] {
  const numbers = new Set<string>();
  for (const line of lineItems) {
    const key = line.item.trim().toLowerCase();
    if (key && isQuickBuildLine(line)) {
      numbers.add(key);
    }
  }
  return [...numbers];
}

/** The lines a workbook may show or carry: everything but Quick Build lines. */
export function withoutSavedSheetLines(
  lineItems: EditableQuoteLineItem[],
): EditableQuoteLineItem[] {
  return lineItems.filter((line) => !isQuickBuildLine(line));
}
