import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { buildQrModulePath } from "@/lib/delivery-ticket-pdf-scan-code";
import type { SheetScanCodePrint } from "@/lib/drill-sheet-scan-code";
import { PDF_SAVE_OPTIONS } from "@/lib/pdf-save-options";

/**
 * Draws the scan code on drill sheet pages (lib/drill-sheet-scan-code.ts says
 * what the code holds).
 *
 * 36 pt (half an inch) square, against the delivery ticket's 50 pt. The
 * ticket's test found a 36 pt symbol too small, but that was a longer text at
 * level Q. This text is short enough for level H, which recovers about 30% of
 * the symbol, and simulated scans read it through a pen stroke.
 *
 * Manhole (round) sheets are letter portrait with "Approved By" at the top
 * right, so the code goes in the bottom right corner. Catch basin (rect)
 * sheets are letter landscape with "Customer Approval" at the bottom right,
 * so the code goes in the bottom left corner. A Sheet PDF can move it with a
 * form field named `scan_code`: the code is centred in that box.
 */
export const SHEET_SCAN_CODE_SIZE = 36;

/** Level H: the strongest, for signatures and stamps that stray onto it. */
const ERROR_CORRECTION_LEVEL = "H" as const;
/**
 * White painted under the symbol and this many modules around it, so a line
 * of the drawing under the spot cannot spoil the read. Kept narrow: a wider
 * patch would reach the sheet's border.
 */
const BACKING_MODULES = 2;

// Manhole sheet: tucked into the corner, 5 pt inside the border. The bottom
// slab's elevation prints just left of here and ends at x = 547 when it has
// three digits before the point ("101.08"), so the symbol starts at x = 552
// and its top (y = 61) sits about level with the foot of that number.
const ROUND_RIGHT_MARGIN = 24;
const ROUND_BOTTOM_MARGIN = 25;
// Catch basin sheet: left of the invert table (which starts at x = 87),
// inside the border at x = 29 and y = 27.
const RECT_LEFT_MARGIN = 40;
const RECT_BOTTOM_MARGIN = 37;

const LABEL_FONT_SIZE = 6.5;
const LABEL_GAP = 4;

export type SheetScanCodeShape = "round" | "rect";

/** A marker field's box on its page (the `scan_code` field of a Sheet PDF). */
export type SheetScanCodeMarker = {
  x: number;
  y: number;
  width: number;
  height: number;
  page: PDFPage;
};

/** Bottom-left corner of the symbol on a page with no marker of its own. */
export function defaultSheetScanCodeSpot(
  page: PDFPage,
  shape: SheetScanCodeShape,
): { x: number; y: number } {
  if (shape === "rect") {
    return { x: RECT_LEFT_MARGIN, y: RECT_BOTTOM_MARGIN };
  }
  return {
    x: page.getWidth() - ROUND_RIGHT_MARGIN - SHEET_SCAN_CODE_SIZE,
    y: ROUND_BOTTOM_MARGIN,
  };
}

function drawCodeAt(
  page: PDFPage,
  font: PDFFont,
  code: SheetScanCodePrint,
  spot: { x: number; y: number },
): void {
  const { path, size } = buildQrModulePath(code.text, ERROR_CORRECTION_LEVEL);
  const scale = SHEET_SCAN_CODE_SIZE / size;
  const quiet = BACKING_MODULES * scale;

  // Field values are baked in after this, so the patch never hides one.
  page.drawRectangle({
    x: spot.x - quiet,
    y: spot.y - quiet,
    width: SHEET_SCAN_CODE_SIZE + quiet * 2,
    height: SHEET_SCAN_CODE_SIZE + quiet * 2,
    color: rgb(1, 1, 1),
    borderWidth: 0,
  });

  // drawSvgPath starts at the path's top-left corner and runs y downward.
  page.drawSvgPath(path, {
    x: spot.x,
    y: spot.y + SHEET_SCAN_CODE_SIZE,
    scale,
    color: rgb(0, 0, 0),
    borderWidth: 0,
  });

  // The same code in letters, for reading it off the paper by eye.
  const labelWidth = font.widthOfTextAtSize(code.label, LABEL_FONT_SIZE);
  page.drawText(code.label, {
    x: spot.x + (SHEET_SCAN_CODE_SIZE - labelWidth) / 2,
    y: spot.y + SHEET_SCAN_CODE_SIZE + LABEL_GAP,
    size: LABEL_FONT_SIZE,
    font,
    color: rgb(0, 0, 0),
  });
}

/**
 * Draws the code on every page of the sheet, so each page of a returned scan
 * finds its structure. The page that carries the `scan_code` marker gets the
 * code centred in the marker's box; the others get the shape's usual corner.
 */
export async function drawSheetScanCode(
  doc: PDFDocument,
  code: SheetScanCodePrint,
  shape: SheetScanCodeShape,
  marker: SheetScanCodeMarker | null = null,
): Promise<void> {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const page of doc.getPages()) {
    const spot =
      marker && marker.page === page
        ? {
            x: marker.x + (marker.width - SHEET_SCAN_CODE_SIZE) / 2,
            y: marker.y + (marker.height - SHEET_SCAN_CODE_SIZE) / 2,
          }
        : defaultSheetScanCodeSpot(page, shape);
    drawCodeAt(page, font, code, spot);
  }
}

/**
 * Adds the code to a finished PDF (the generated manhole layout, which is
 * not filled on a Sheet PDF and so has no marker to read).
 */
export async function stampSheetScanCode(
  bytes: Uint8Array,
  code: SheetScanCodePrint,
  shape: SheetScanCodeShape,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  await drawSheetScanCode(doc, code, shape);
  return doc.save(PDF_SAVE_OPTIONS);
}
