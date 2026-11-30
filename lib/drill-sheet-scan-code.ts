/**
 * The scan code printed on every saved drill sheet, so a signed set of
 * sheets that comes back as one PDF can be split and matched to its
 * structures (Production -> Approve Drawing).
 *
 * Text form: `LD/<structure>/<made>`, e.g. `LD/K7M3Q9X2/00B4Z`.
 *
 * - `<structure>` is the last eight characters of the structure's database
 *   id, capitalised. Ids are cuids, whose last eight characters are random,
 *   so the tail finds one structure. A sheet printed from the dev copy does
 *   not match anything on the server, and the other way round.
 * - `<made>` is when the PDF was made: minutes since the start of 2026 in
 *   base 36. It lets a returned copy be told apart from a sheet that was
 *   changed in the app after the copy went out.
 *
 * Kept to digits, capitals and "/" (the QR alphanumeric set) and to 17
 * characters, so the symbol stays at 25 x 25 dots even at the strongest
 * error correction. That is what lets it print at half an inch.
 *
 * Constants and pure helpers only (no pdf-lib, no Prisma), so client screens
 * can import them.
 */

export const SHEET_SCAN_CODE_MARKER = "LD";

/**
 * Optional form field a Sheet PDF can carry to say where its scan code goes:
 * the code is centred in the field's box. Without it the code prints in the
 * sheet's usual corner (lib/drill-sheet-pdf-scan-code.ts).
 */
export const SCAN_CODE_MARKER_FIELD = "scan_code";

export const SHEET_SCAN_TAIL_LENGTH = 8;
const STAMP_LENGTH = 5;
const STAMP_EPOCH_MS = Date.UTC(2026, 0, 1);
const MS_PER_MINUTE = 60_000;
const MAX_STAMP = 36 ** STAMP_LENGTH - 1;

export type SheetScanCode = {
  /** Last eight characters of the structure id, capitalised. */
  structureTail: string;
  /** When the PDF was made, to the minute. */
  madeAt: Date;
};

/** What a drill sheet page prints: the code's text and the letters shown with it. */
export type SheetScanCodePrint = {
  text: string;
  label: string;
};

/**
 * The part of a structure id the code carries, or null for an id that cannot
 * be read back from it (anything but lowercase letters and digits, which the
 * capitalised code could not tell apart, or one that is too short).
 */
export function sheetScanTail(structureId: string | null | undefined): string | null {
  const id = structureId?.trim() ?? "";
  if (id.length < SHEET_SCAN_TAIL_LENGTH || !/^[a-z0-9]+$/.test(id)) {
    return null;
  }
  return id.slice(-SHEET_SCAN_TAIL_LENGTH).toUpperCase();
}

/**
 * The ending to look a structure up by (`id` ends with this), for a tail read
 * from a scan.
 */
export function sheetScanTailToIdEnding(structureTail: string): string {
  return structureTail.toLowerCase();
}

function encodeStamp(madeAt: Date): string {
  const minutes = Math.floor((madeAt.getTime() - STAMP_EPOCH_MS) / MS_PER_MINUTE);
  const clamped = Math.min(MAX_STAMP, Math.max(0, minutes));
  return clamped.toString(36).toUpperCase().padStart(STAMP_LENGTH, "0");
}

function decodeStamp(stamp: string): Date {
  return new Date(STAMP_EPOCH_MS + parseInt(stamp, 36) * MS_PER_MINUTE);
}

export function buildSheetScanCode(code: SheetScanCode): string {
  return [
    SHEET_SCAN_CODE_MARKER,
    code.structureTail,
    encodeStamp(code.madeAt),
  ].join("/");
}

/**
 * Reads a scanned code back. Returns null for anything that is not a drill
 * sheet code (a delivery ticket's code, another barcode, a damaged read).
 */
export function parseSheetScanCode(text: string): SheetScanCode | null {
  const parts = text.trim().split("/");
  if (parts.length !== 3 || parts[0] !== SHEET_SCAN_CODE_MARKER) {
    return null;
  }
  const [, structureTail, stamp] = parts as [string, string, string];
  if (
    !new RegExp(`^[A-Z0-9]{${SHEET_SCAN_TAIL_LENGTH}}$`).test(structureTail) ||
    !new RegExp(`^[A-Z0-9]{${STAMP_LENGTH}}$`).test(stamp)
  ) {
    return null;
  }
  return { structureTail, madeAt: decodeStamp(stamp) };
}

/**
 * What a saved sheet's pages print, or null when the sheet gets no code: a
 * preview of rows that are not created yet has no structure, and an id the
 * code cannot carry is left out rather than printed wrong.
 */
export function sheetScanCodePrint(
  structureId: string | null | undefined,
  madeAt: Date = new Date(),
): SheetScanCodePrint | null {
  const structureTail = sheetScanTail(structureId);
  if (!structureTail) {
    return null;
  }
  return {
    text: buildSheetScanCode({ structureTail, madeAt }),
    label: structureTail,
  };
}
