/**
 * What the Structures page prints in the size column of its two tables: the
 * inside diameter for circular templates, the inside length and width for
 * rectangular ones. A template has one size; should an old one still carry
 * several, they are all listed.
 */

function plainNumber(value: { toString(): string } | number): string {
  return String(Number(value));
}

/** `4'`; several as `4', 5'`; none as an em dash. */
export function templateDiameterLabel(
  diameters: { insideDiameterFeet: { toString(): string } | number }[],
): string {
  if (diameters.length === 0) {
    return "—";
  }
  return diameters
    .map((diameter) => `${plainNumber(diameter.insideDiameterFeet)}'`)
    .join(", ");
}

/** `48" x 36"` (length x width, inches, as typed on the template). */
export function templateRectSizeLabel(
  sizes: { insideLengthInches: number; insideWidthInches: number }[],
): string {
  if (sizes.length === 0) {
    return "—";
  }
  return sizes
    .map((size) => `${size.insideLengthInches}" x ${size.insideWidthInches}"`)
    .join(", ");
}
