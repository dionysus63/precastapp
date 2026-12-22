import "server-only";

// Does a saved circular drill sheet still match what its own numbers
// calculate to today?
//
// A saved circular sheet keeps what it calculated to on the day it was saved
// (wall, base and risers, keys, brick, sump, holes): production, weights and
// the sheet's PDF all read those stored rows. Quick Build calculates each row
// again with today's molds, templates and opening sizes, so after one of
// those settings changes, its preview is ahead of the saved sheet, and Save
// passes the sheet over because its grid row was not touched. This check
// names those sheets so the screen can say so and offer to update them.
//
// Rectangular sheets need no check: their PDF is calculated from the saved
// entries every time it is made.

import { circularPayloadFromValues } from "@/components/jobs/bulk-edit/bulk-edit-payloads";
import type { DrillSheetFormValues } from "@/lib/drill-sheet-detail";
import {
  buildOpeningsCreate,
  buildSectionsCreate,
  loadAndComputeDrillSheet,
  parseDrillSheetPayloadData,
  type DrillSheetSharedLoads,
} from "@/lib/drill-sheet-persistence";
import { withDatabaseRetry } from "@/lib/prisma";
import {
  savedSheetDifferences,
  type SavedSheetRows,
} from "@/lib/drill-sheet-saved-differences";

const storedSelect = {
  id: true,
  calc: {
    select: {
      wallHeightFeet: true,
      brickFeet: true,
      sumpFeet: true,
      hasKey: true,
      totalHeightFeet: true,
      castingHeightFeet: true,
      topSlabThicknessFeet: true,
      baseSlabThicknessFeet: true,
      errorMessage: true,
    },
  },
  sections: {
    orderBy: { sortOrder: "asc" },
    select: { role: true, heightFeet: true, hasBottomKey: true, hasTopKey: true },
  },
  openings: {
    orderBy: { openingNumber: "asc" },
    select: {
      connectionType: true,
      holeDiameterInches: true,
      bootModel: true,
      topOfPipeFeet: true,
      bottomOfOpeningFeet: true,
      topOfOpeningFeet: true,
    },
  },
} as const;

function num(value: { toString(): string } | number | null | undefined) {
  return value == null ? null : Number(value);
}

/**
 * For each sheet, what differs between the saved sheet and its calculation
 * today, in plain words ("base and riser heights"). A sheet that matches, or
 * that cannot be calculated just now (its mold was removed), is not in the
 * map.
 */
export async function findSavedSheetsBehind(
  sheets: { structureId: string; values: DrillSheetFormValues }[],
): Promise<Map<string, string[]>> {
  const behind = new Map<string, string[]>();
  if (sheets.length === 0) {
    return behind;
  }
  const stored = await withDatabaseRetry((client) =>
    client.jobStructure.findMany({
      where: { id: { in: sheets.map((sheet) => sheet.structureId) } },
      select: storedSelect,
    }),
  );
  const storedById = new Map(stored.map((row) => [row.id, row]));
  const shared: DrillSheetSharedLoads = new Map();

  for (const sheet of sheets) {
    const row = storedById.get(sheet.structureId);
    if (!row?.calc) {
      continue;
    }
    try {
      // The same road a save takes, so a sheet saved a moment ago matches.
      const payload = parseDrillSheetPayloadData(
        circularPayloadFromValues(sheet.values),
      );
      const { result } = await loadAndComputeDrillSheet(payload, { shared });
      const saved: SavedSheetRows = {
        wallHeightFeet: num(row.calc.wallHeightFeet),
        brickFeet: num(row.calc.brickFeet),
        sumpFeet: num(row.calc.sumpFeet),
        hasKey: row.calc.hasKey,
        totalHeightFeet: num(row.calc.totalHeightFeet),
        castingHeightFeet: num(row.calc.castingHeightFeet),
        topSlabThicknessFeet: num(row.calc.topSlabThicknessFeet),
        baseSlabThicknessFeet: num(row.calc.baseSlabThicknessFeet),
        errorMessage: row.calc.errorMessage,
        sections: row.sections.map((section) => ({
          role: section.role,
          heightFeet: num(section.heightFeet),
          hasBottomKey: section.hasBottomKey,
          hasTopKey: section.hasTopKey,
        })),
        openings: row.openings.map((opening) => ({
          connectionType: opening.connectionType,
          holeDiameterInches: num(opening.holeDiameterInches),
          bootModel: opening.bootModel,
          topOfPipeFeet: num(opening.topOfPipeFeet),
          bottomOfOpeningFeet: num(opening.bottomOfOpeningFeet),
          topOfOpeningFeet: num(opening.topOfOpeningFeet),
        })),
      };
      const now: SavedSheetRows = {
        wallHeightFeet: num(result.wallHeightFeet),
        brickFeet: num(result.brickFeet),
        sumpFeet: num(result.sumpFeet),
        hasKey: result.hasKey,
        totalHeightFeet: num(result.totalHeightFeet),
        castingHeightFeet: num(result.castingHeightFeet),
        topSlabThicknessFeet: num(result.topSlabThicknessFeet),
        baseSlabThicknessFeet: num(result.baseSlabThicknessFeet),
        errorMessage: result.errorMessage ?? null,
        sections: buildSectionsCreate(result).map((section) => ({
          role: section.role,
          heightFeet: num(section.heightFeet),
          hasBottomKey: section.hasBottomKey,
          hasTopKey: section.hasTopKey,
        })),
        openings: buildOpeningsCreate(result).map((opening) => ({
          connectionType: opening.connectionType,
          holeDiameterInches: num(opening.holeDiameterInches),
          bootModel: opening.bootModel ?? null,
          topOfPipeFeet: num(opening.topOfPipeFeet),
          bottomOfOpeningFeet: num(opening.bottomOfOpeningFeet),
          topOfOpeningFeet: num(opening.topOfOpeningFeet),
        })),
      };
      const differences = savedSheetDifferences(saved, now);
      if (differences.length > 0) {
        behind.set(sheet.structureId, differences);
      }
    } catch {
      // Cannot be calculated as it stands: the grid's own status says why.
    }
  }
  return behind;
}
