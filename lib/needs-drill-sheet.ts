import { jobQuickBuildLinks } from "@/lib/quotes/quick-build-links";
import { parseRectStructureConfigJson } from "@/lib/quotes/rect-structure-workbook";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";
import { parseStructureConfigJson } from "@/lib/quotes/structure-workbook";

/**
 * Where "Create drill sheet" should send the user for a placeholder
 * structure, based on its quote line:
 * - the line came from the job's Quick Build grid → that grid, where the
 *   structure still is and its drill sheet is made
 * - rect config → the rect sheet editor pre-seeded from the placeholder
 * - circular config → the quote's circular structure workbook (its quote-page
 *   "Create Drill Sheets" upgrades placeholders in place)
 * - no parseable config (manual structure / deleted quote line) → null; the
 *   caller falls back to the structure page.
 */
export function resolveCreateDrillSheetHref(
  structureId: string,
  quoteId: string | null,
  configJson: unknown,
  quickBuild?: {
    jobId: string | null | undefined;
    statusNote: string | null | undefined;
  },
): string | null {
  if (quickBuild?.jobId && quickBuild.statusNote === IN_QUICK_BUILD_NOTE) {
    return jobQuickBuildLinks(quickBuild.jobId).start;
  }
  if (parseRectStructureConfigJson(configJson)) {
    return `/drill-sheets/rect/new?structureId=${structureId}`;
  }
  if (quoteId && parseStructureConfigJson(configJson)) {
    return `/quotes/${quoteId}/edit/structures`;
  }
  return null;
}
