/**
 * What a scanned barcode means.
 *
 * A product's barcode holds its product code (Nick, 2026-12-12). A few
 * barcodes in the book are commands instead, such as the one on the inside
 * cover that opens a new walk-in ticket. A command always wins over a
 * product with the same code.
 */

/** The text of the "New Walk-In Ticket" barcode on the book's inside cover. */
export const NEW_WALK_IN_TICKET_SCAN_CODE = "NEW-WALK-IN-TICKET";

/** Where that barcode takes the app: the same page as Walk-Ins > New Walk-In. */
export const NEW_WALK_IN_TICKET_HREF =
  "/delivery-tickets/new?type=walkin&from=walk-ins";

export type ScanCommand = "new-walk-in-ticket";

/**
 * A scanner is a keyboard, so Caps Lock on the PC flips the case of every
 * letter it types. Codes are therefore compared without regard to case.
 */
export function normalizeScanCode(code: string): string {
  return code.trim().toUpperCase();
}

export function scanCommandFor(code: string): ScanCommand | null {
  return normalizeScanCode(code) === NEW_WALK_IN_TICKET_SCAN_CODE
    ? "new-walk-in-ticket"
    : null;
}

/**
 * The product a scanned code names, or null. A code that matches letter for
 * letter wins; failing that, the one product whose code is the same apart
 * from capitals.
 */
export function findProductByScanCode<T extends { productCode: string }>(
  products: readonly T[],
  scannedCode: string,
): T | null {
  const typed = scannedCode.trim();
  if (!typed) {
    return null;
  }
  const exact = products.find((product) => product.productCode.trim() === typed);
  if (exact) {
    return exact;
  }
  const wanted = normalizeScanCode(typed);
  return (
    products.find(
      (product) => normalizeScanCode(product.productCode) === wanted,
    ) ?? null
  );
}
