// Saving changed drill sheets from a Quick Build grid: the changed grid rows
// are merged into each sheet as it was loaded (everything the grid does not
// show stays as it was) and written with the bulk actions. Shared by the
// saved sheets editor and the job's one grid.

import {
  bulkUpdateDrillSheets,
  bulkUpdateRectSheets,
  type BulkSheetRowResult,
} from "@/app/jobs/bulk-structure-actions";
import type { RectSheetFormValues } from "@/components/drill-sheets/rect-sheet-form";
import {
  circularPayloadFromValues,
  rectPayloadFromValues,
} from "@/components/jobs/bulk-edit/bulk-edit-payloads";
import { isActionError } from "@/lib/action-result";
import type { DrillSheetFormValues } from "@/lib/drill-sheet-detail";
import type { OneOffEditSheet } from "@/lib/quotes/one-off-edit";
import {
  mergeCircularRow,
  mergeRectRow,
  type OneOffCircularOptions,
  type OneOffRectOptions,
  type OneOffRow,
} from "@/lib/quotes/one-off-drill-sheets";

/** Each drill sheet as it was loaded or last saved, by structure id. */
export type SheetBaseline<Values> = Map<string, OneOffEditSheet<Values>>;

export function toSheetBaseline<Values>(
  sheets: OneOffEditSheet<Values>[],
): SheetBaseline<Values> {
  return new Map(sheets.map((sheet) => [sheet.structureId, sheet]));
}

/** A changed grid row with the sheet it belongs to and the values to save. */
export type MergedSheet<Values> = {
  row: OneOffRow;
  loaded: OneOffEditSheet<Values>;
  values: Values;
};

export type MergedSheets = {
  circular: MergedSheet<DrillSheetFormValues>[];
  rect: MergedSheet<RectSheetFormValues>[];
  /** Rows that cannot be saved as they stand, by row id. */
  errors: Map<string, string>;
};

/**
 * Works the changed rows into their sheets. `circularRows` and `rectRows`
 * are only the changed ones; a row with no sheet behind it is passed over.
 */
export function mergeChangedSheets(input: {
  circularRows: OneOffRow[];
  rectRows: OneOffRow[];
  circularBaseline: SheetBaseline<DrillSheetFormValues>;
  rectBaseline: SheetBaseline<RectSheetFormValues>;
  circularTemplates: OneOffCircularOptions["templates"];
  rectTemplates: OneOffRectOptions["templates"];
  /** Today as the sheets print it (the local date). */
  today: string;
}): MergedSheets {
  const errors = new Map<string, string>();
  const circular = input.circularRows.flatMap((row) => {
    const loaded = input.circularBaseline.get(row.id);
    if (!loaded) {
      return [];
    }
    const merged = mergeCircularRow(
      loaded.values,
      row,
      input.circularTemplates,
      input.today,
    );
    if ("error" in merged) {
      errors.set(row.id, merged.error);
      return [];
    }
    return [{ row, loaded, values: merged.values }];
  });
  const rect = input.rectRows.flatMap((row) => {
    const loaded = input.rectBaseline.get(row.id);
    if (!loaded) {
      return [];
    }
    const merged = mergeRectRow(
      loaded.values,
      row,
      loaded.row,
      input.rectTemplates,
      input.today,
    );
    if ("error" in merged) {
      errors.set(row.id, merged.error);
      return [];
    }
    return [{ row, loaded, values: merged.values }];
  });
  return { circular, rect, errors };
}

export type SavedSheetsOutcome = {
  /** A whole save was refused (nothing of that shape was written). */
  error: string | null;
  /** Rows the save turned down one by one, by row id. */
  failed: Map<string, string>;
  /** The sheets that were saved. */
  saved: {
    circular: MergedSheet<DrillSheetFormValues>[];
    rect: MergedSheet<RectSheetFormValues>[];
  };
  /** The baselines with the saved sheets as their new starting point. */
  circularBaseline: SheetBaseline<DrillSheetFormValues>;
  rectBaseline: SheetBaseline<RectSheetFormValues>;
};

function withSaved<Values>(
  baseline: SheetBaseline<Values>,
  merged: MergedSheet<Values>[],
  results: BulkSheetRowResult[],
): { baseline: SheetBaseline<Values>; saved: MergedSheet<Values>[] } {
  const next = new Map(baseline);
  const saved: MergedSheet<Values>[] = [];
  for (const entry of merged) {
    const result = results.find((r) => r.structureId === entry.row.id);
    if (result?.ok) {
      next.set(entry.row.id, {
        structureId: entry.row.id,
        updatedAt: result.updatedAt ?? entry.loaded.updatedAt,
        values: entry.values,
        row: entry.row,
      });
      saved.push(entry);
    }
  }
  return { baseline: next, saved };
}

/**
 * Writes the merged sheets on the job, circular first. What was saved is in
 * the returned baselines even when a later part was refused, so the next
 * save starts from the sheets as they now are.
 */
export async function saveMergedSheets(
  jobId: string,
  merged: Pick<MergedSheets, "circular" | "rect">,
  baselines: {
    circular: SheetBaseline<DrillSheetFormValues>;
    rect: SheetBaseline<RectSheetFormValues>;
  },
): Promise<SavedSheetsOutcome> {
  const outcome: SavedSheetsOutcome = {
    error: null,
    failed: new Map(),
    saved: { circular: [], rect: [] },
    circularBaseline: baselines.circular,
    rectBaseline: baselines.rect,
  };
  const noteFailed = (results: BulkSheetRowResult[]) => {
    for (const result of results) {
      if (!result.ok) {
        outcome.failed.set(result.structureId, result.error ?? "Could not save.");
      }
    }
  };

  if (merged.circular.length > 0) {
    const response = await bulkUpdateDrillSheets(
      jobId,
      merged.circular.map((entry) => ({
        structureId: entry.row.id,
        expectedUpdatedAt: entry.loaded.updatedAt,
        payload: circularPayloadFromValues(entry.values),
      })),
    );
    if (isActionError(response)) {
      outcome.error = response.error;
      return outcome;
    }
    const kept = withSaved(baselines.circular, merged.circular, response);
    outcome.circularBaseline = kept.baseline;
    outcome.saved.circular = kept.saved;
    noteFailed(response);
  }
  if (merged.rect.length > 0) {
    const response = await bulkUpdateRectSheets(
      jobId,
      merged.rect.map((entry) => ({
        structureId: entry.row.id,
        expectedUpdatedAt: entry.loaded.updatedAt,
        payload: rectPayloadFromValues(entry.values),
      })),
    );
    if (isActionError(response)) {
      outcome.error = response.error;
      return outcome;
    }
    const kept = withSaved(baselines.rect, merged.rect, response);
    outcome.rectBaseline = kept.baseline;
    outcome.saved.rect = kept.saved;
    noteFailed(response);
  }
  return outcome;
}
