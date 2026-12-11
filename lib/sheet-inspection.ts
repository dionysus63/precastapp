// What a drill sheet prints in its INSPECTION box. A pure helper (no Prisma,
// no pdf-lib) so client screens can use it.
//
// A structure template can carry the inspection of its sheets
// (StructureTemplate.inspection, typed on the template page). It is read when
// a sheet's PDF is made, so typing it once fills every drill sheet of that
// template, old and new. A sheet with an inspection of its own
// (JobStructureCalc.inspection, typed on the sheet or in bulk edit) keeps it.

/**
 * Form field a Sheet PDF carries for the inspection. Every round drawing has
 * it; a rectangular drawing may, and is filled when it does.
 */
export const INSPECTION_FIELD = "inspection";

/**
 * The inspection a sheet prints: its own, else its template's. Blank when
 * neither has one, which leaves the box empty to fill in by hand.
 */
export function sheetInspection(
  own: string | null | undefined,
  templateInspection: string | null | undefined,
): string {
  return own?.trim() || templateInspection?.trim() || "";
}

/**
 * Greyed text for an empty Inspection box on a sheet screen: what the sheet
 * prints while the box stays empty. Undefined when the template has none.
 */
export function inspectionPlaceholder(
  templateInspection: string | null | undefined,
): string | undefined {
  return templateInspection?.trim() || undefined;
}
