import "server-only";

import { withDatabaseRetry } from "@/lib/prisma";
import { awaitingSheet } from "@/lib/quotes/awaiting-sheets";
import { loadJobQuickBuild } from "@/lib/quotes/job-quick-build-load";
import {
  awaitingSheetSelect,
  awaitingSheetSource,
} from "@/lib/quotes/one-off-job";
import {
  draftTemplateIds,
  loadOneOffOptions,
} from "@/lib/quotes/one-off-page-data";
import {
  gridStructuresForQuote,
  joinSheetAndGridLines,
  pickGridStructures,
  type GridStructureChoice,
  type GridStructureForQuote,
} from "@/lib/quotes/quote-from-quick-build";
import {
  castingLinesForSheets,
  type LeftOutSheet,
  type QuoteFromSheetsBuild,
  type QuoteFromSheetsResult,
} from "@/lib/quotes/quote-from-sheets";
import {
  loadCastingProductOptions,
  loadQuotedStructureNumbers,
  loadQuoteLinesFromJobSheets,
} from "@/lib/quotes/quote-from-sheets-load";

/**
 * The structures of the job's Quick Build grid that can go on a quote (see
 * gridStructuresForQuote), priced from `priceListId` (the default list when
 * null). Reads only.
 */
export async function loadGridStructuresForQuote(
  jobId: string,
  priceListId: string | null,
): Promise<GridStructureForQuote[]> {
  const saved = await loadJobQuickBuild(jobId);
  if (!saved) {
    return [];
  }
  const marked = [
    ...(saved.state.circular.rows ?? []),
    ...(saved.state.rect.rows ?? []),
  ].some((row) => row.quoteReady);
  if (!marked) {
    return [];
  }
  const [options, jobStructures] = await Promise.all([
    // Templates retired since the structures were typed still price.
    loadOneOffOptions(draftTemplateIds(saved.state), priceListId),
    withDatabaseRetry((client) =>
      client.jobStructure.findMany({
        where: { jobId },
        select: awaitingSheetSelect,
      }),
    ),
  ]);
  return gridStructuresForQuote(
    saved.state,
    { circular: options.circularOptions, rect: options.rectOptions },
    // A structure a won quote put on the job without its drill sheet is
    // still the grid's own structure, so other quotes keep seeing it.
    jobStructures
      .filter((structure) => !awaitingSheet(awaitingSheetSource(structure)))
      .map((structure) => structure.structureNumber ?? ""),
  );
}

/**
 * Those structures as the quote form's Add from Quick Build list shows
 * them. `excludeQuoteId` is the quote being edited, whose own lines do not
 * count as "on another quote".
 */
export async function loadGridStructureChoices(
  jobId: string,
  excludeQuoteId: string | null,
  priceListId: string | null,
): Promise<GridStructureChoice[]> {
  const structures = await loadGridStructuresForQuote(jobId, priceListId);
  if (structures.length === 0) {
    return [];
  }
  const quoted = await loadQuotedStructureNumbers(jobId, excludeQuoteId);
  return structures.map((structure) => ({
    structureNumber: structure.structureNumber,
    shape: structure.shape,
    templateName: structure.templateName,
    wallHeightFeet: structure.wallHeightFeet,
    depthFeet: structure.depthFeet,
    pipeCount: structure.pipeCount,
    unitPrice: structure.unitPrice,
    onQuote: quoted.get(structure.structureNumber.trim().toLowerCase()) ?? null,
  }));
}

/** What of a job's Quick Build goes on a quote. */
export type QuickBuildPick = {
  /** Saved sheets by id; null for every saved sheet, empty for none. */
  sheetIds: string[] | null;
  /**
   * Structures still in the grid by number; "all" for every one marked For
   * Quote, empty for none.
   */
  gridNumbers: string[] | "all";
};

/**
 * The quote lines for what was picked from a job's Quick Build: the saved
 * drill sheets and the structures still in the grid, in number order, then
 * their castings. Priced from `priceListId` (the default list when null).
 * Reads only.
 *
 * Unless `build.includeOnQuote` is set (the pick was made one by one on the
 * quote form), a structure another quote of the job already has is left out
 * and listed.
 */
export async function loadQuoteLinesForQuickBuild(
  jobId: string,
  pick: QuickBuildPick,
  priceListId: string | null,
  build: QuoteFromSheetsBuild = {},
): Promise<QuoteFromSheetsResult> {
  const wantsSheets = pick.sheetIds === null || pick.sheetIds.length > 0;
  const wantsGrid = pick.gridNumbers === "all" || pick.gridNumbers.length > 0;
  const [sheets, gridAll] = await Promise.all([
    wantsSheets
      ? loadQuoteLinesFromJobSheets(jobId, pick.sheetIds, priceListId, build)
      : null,
    wantsGrid ? loadGridStructuresForQuote(jobId, priceListId) : [],
  ]);

  let grid =
    pick.gridNumbers === "all"
      ? gridAll
      : pickGridStructures(gridAll, pick.gridNumbers);
  const leftOut: LeftOutSheet[] = [];
  if (!build.includeOnQuote && grid.length > 0) {
    const quoted = await loadQuotedStructureNumbers(jobId);
    grid = grid.filter((structure) => {
      const quote = quoted.get(structure.structureNumber.trim().toLowerCase());
      if (quote) {
        leftOut.push({ structureNumber: structure.structureNumber, quote });
      }
      return !quote;
    });
  }

  const castingIds = [
    ...new Set(
      grid.flatMap((structure) =>
        structure.castings
          .filter((casting) => !casting.byOthers)
          .map((casting) => casting.castingProductId ?? "")
          .filter(Boolean),
      ),
    ),
  ];
  const castingProducts =
    castingIds.length > 0
      ? (await loadCastingProductOptions(castingIds, priceListId)).options
      : new Map();
  const joined = joinSheetAndGridLines(
    sheets,
    grid.map((structure) => structure.line),
    castingLinesForSheets(
      grid.map((structure) => ({ castings: structure.castings, quantity: 1 })),
      castingProducts,
    ),
  );
  return { ...joined, leftOut: [...joined.leftOut, ...leftOut] };
}
