import { castingNameForSheet } from "@/lib/casting-by-others";
import {
  compactExtraCastings,
  type ExtraCasting,
} from "@/lib/structure-castings";
import { Prisma } from "@/app/generated/prisma/client";
import { formatSheetDate, toLocalDayInput } from "@/lib/date-only";
import type { DrillSheetPreviewMeta } from "@/components/drill-sheets/drill-sheet-preview";
import {
  annotateOpeningSections,
  type ComputedOpening,
  type ComputedSection,
  computeBaseTopToOpeningBottomInches,
  type DrillSheetResult,
  findLowInvertOpeningIndex,
  formatPipeDescription,
  getTopOfBottomSlabElevation,
  type PipeConnectionType,
} from "@/lib/drill-sheet";
import { sheetInspection } from "@/lib/sheet-inspection";
import { sheetPinContractNumber } from "@/lib/sheet-pin-contract";
import {
  findMoldSheetSettings,
  type MoldSheetSettings,
  resolveSheetDiameter,
} from "@/lib/mold-sheet-settings";

export const drillSheetDetailInclude = {
  structureTemplate: {
    select: {
      name: true,
      agencyStandard: true,
      // Printed when the sheet has no inspection of its own (lib/sheet-inspection.ts).
      inspection: true,
      shape: true,
      topSlabOpeningInches: true,
      sheetPdf: true,
    },
  },
  calc: true,
  openings: { orderBy: { openingNumber: "asc" } },
  sections: { orderBy: { sortOrder: "asc" } },
  castings: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  // The job's NYSDOT contract number prints on the sheet (lib/sheet-pin-contract.ts).
  job: { select: { nysdotContractNumber: true } },
  quote: { select: { job: { select: { nysdotContractNumber: true } } } },
} satisfies Prisma.JobStructureInclude;

export type DrillSheetWithDetail = Prisma.JobStructureGetPayload<{
  include: typeof drillSheetDetailInclude;
}>;

export type DrillSheetDetail = {
  meta: DrillSheetPreviewMeta;
  result: DrillSheetResult;
};

export type DrillSheetFormOpening = {
  label: string;
  /** Combined material/type description, e.g. "PVC SDR35". */
  pipeMaterial: string;
  pipeSizeInches: string;
  invertElevation: string;
  angle: string;
  connectionType: PipeConnectionType | "";
};

/** A saved sheet's castings after the first one, as the forms carry them. */
function savedExtraCastings(
  castings: { castingProductId: string | null; byOthers: boolean }[],
): ExtraCasting[] {
  return compactExtraCastings(
    castings.slice(1).map((casting) => ({
      castingProductId: casting.castingProductId ?? "",
      byOthers: casting.byOthers === true,
    })),
  );
}

export type DrillSheetFormValues = {
  templateId: string;
  diameterId: string;
  /**
   * The sheet's saved inside diameter when its template no longer offers it
   * (diameterId is then blank, so the user must pick one deliberately).
   */
  unmatchedDiameterFeet?: number | null;
  castingProductId: string;
  /** The contractor supplies the casting. Missing = no. */
  castingByOthers?: boolean;
  /** The sheet's other castings, after the first one. Missing = none. */
  extraCastings?: ExtraCasting[];
  jobId: string;
  manholeNumber: string;
  contractor: string;
  project: string;
  date: string;
  hasSteps: boolean;
  inspection: string;
  approvedBy: string;
  useBase: string;
  useRiser: string;
  brickAdjustment: string;
  rimElevation: string;
  /** Manual wall height change in inches (6" steps); missing = none. */
  wallHeightAdjustInches?: number;
  openings: DrillSheetFormOpening[];
};

function num(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value);
}

function decimalToInput(value: { toString(): string } | null): string {
  const parsed = num(value);
  return parsed === null ? "" : String(parsed);
}

function toDateInputValue(date: Date | null): string {
  return date ? toLocalDayInput(date) : "";
}

export function buildDrillSheetFormValues(
  sheet: DrillSheetWithDetail,
  diameters: { id: string; insideDiameterFeet: number }[],
): DrillSheetFormValues {
  const calc = sheet.calc;

  const insideDiameter = calc ? num(calc.insideDiameterFeet) : null;
  const matchedDiameter =
    insideDiameter != null
      ? diameters.find(
          (diameter) =>
            Math.abs(diameter.insideDiameterFeet - insideDiameter) < 1e-6,
        )
      : undefined;

  return {
    templateId: sheet.structureTemplateId ?? "",
    // Never fall back to another size: that silently recomputed and repriced
    // a 6' manhole as a 4' one on the next save. A sheet with no saved size
    // yet still defaults to the template's first diameter.
    diameterId:
      matchedDiameter?.id ??
      (insideDiameter == null ? (diameters[0]?.id ?? "") : ""),
    unmatchedDiameterFeet:
      insideDiameter != null && !matchedDiameter ? insideDiameter : null,
    castingProductId: sheet.castings[0]?.castingProductId ?? "",
    castingByOthers: sheet.castings[0]?.byOthers === true,
    extraCastings: savedExtraCastings(sheet.castings),
    jobId: sheet.jobId ?? "",
    manholeNumber: sheet.structureNumber ?? "",
    contractor: calc?.contractorName ?? "",
    project: calc?.projectName ?? "",
    date: toDateInputValue(calc?.sheetDate ?? null),
    hasSteps: calc?.hasSteps ?? false,
    inspection: calc?.inspection ?? "",
    approvedBy: calc?.approvedBy ?? "",
    useBase: calc?.useBase ?? "",
    useRiser: calc?.useRiser ?? "",
    brickAdjustment: calc?.brickAdjustment ?? "",
    rimElevation: decimalToInput(calc?.rimElevation ?? null),
    wallHeightAdjustInches: calc?.wallHeightAdjustInches ?? 0,
    openings: sheet.openings.map((opening) => ({
      label: opening.label ?? "",
      // Legacy rows split material/type; show them combined.
      pipeMaterial: formatPipeDescription(
        opening.pipeMaterial,
        opening.pipeType,
      ),
      pipeSizeInches: decimalToInput(opening.pipeSizeInches),
      invertElevation: decimalToInput(opening.invertElevation),
      angle: decimalToInput(opening.angle),
      connectionType: (opening.connectionType ?? "") as PipeConnectionType | "",
    })),
  };
}

/**
 * `molds` is the live mold registry (loadMoldSheetSettings). A saved sheet
 * follows its mold's drill sheet settings as they are now: a mold switched to
 * "no key" or to printing its outside diameter updates the sheets already
 * made on it, without re-saving each one.
 */
export function buildDrillSheetDetail(
  sheet: DrillSheetWithDetail,
  molds: readonly MoldSheetSettings[],
): DrillSheetDetail | null {
  const calc = sheet.calc;
  if (!calc) {
    return null;
  }
  const insideDiameterFeet = num(calc.insideDiameterFeet);
  const mold = findMoldSheetSettings(molds, insideDiameterFeet);
  const keylessMold = mold != null && !mold.hasKey;

  const lowInvert = num(calc.lowestInvertFeet);
  const sumpFeet = num(calc.sumpFeet) ?? 0;
  const topOfBottomSlabFeet = getTopOfBottomSlabElevation(lowInvert, sumpFeet);

  // Saved rows carry no outlet flag, so re-pick it the way the calculator
  // does: one opening only, even when two inverts tie at the lowest.
  const lowInvertIndex = findLowInvertOpeningIndex(
    sheet.openings.map((opening) => ({
      invertElevation: num(opening.invertElevation),
      angleDegrees: num(opening.angle),
    })),
  );

  let openings: ComputedOpening[] = sheet.openings.map((opening, index) => {
    const invert = num(opening.invertElevation);
    const bottomOfOpeningFeet = num(opening.bottomOfOpeningFeet);
    return {
      label: opening.label ?? "",
      pipeMaterial: opening.pipeMaterial,
      pipeSizeInches: num(opening.pipeSizeInches),
      pipeType: opening.pipeType,
      invertElevation: invert,
      angleDegrees: num(opening.angle),
      connectionType: opening.connectionType,
      holeDiameterInches: num(opening.holeDiameterInches),
      bootModel: opening.bootModel,
      pricePerBoot: num(opening.pricePerBoot),
      hasBoot: opening.connectionType === "KOR_N_SEAL",
      pipeWallThicknessInches: null,
      isLowInvert: index === lowInvertIndex,
      topOfPipeFeet: num(opening.topOfPipeFeet),
      bottomOfOpeningFeet,
      topOfOpeningFeet: num(opening.topOfOpeningFeet),
      baseTopToOpeningBottomInches: computeBaseTopToOpeningBottomInches(
        bottomOfOpeningFeet,
        topOfBottomSlabFeet,
      ),
      containingSectionRole: null,
      sectionBottomToOpeningBottomInches: null,
    };
  });

  const sections: ComputedSection[] = sheet.sections.map((section) => ({
    role: section.role as "BASE" | "RISER",
    heightFeet: Number(section.heightFeet),
    label: section.label,
    hasBottomKey: keylessMold ? false : section.hasBottomKey,
    hasTopKey: keylessMold ? false : section.hasTopKey,
  }));

  openings = annotateOpeningSections(openings, sections, topOfBottomSlabFeet);

  const invertToTop =
    num(calc.rimElevation) != null && lowInvert != null
      ? Number(calc.rimElevation) - lowInvert
      : null;

  const result: DrillSheetResult = {
    rimElevation: num(calc.rimElevation),
    lowInvertElevation: lowInvert,
    invertToTopFeet: invertToTop,
    castingHeightFeet: num(calc.castingHeightFeet) ?? 0,
    topSlabThicknessFeet: num(calc.topSlabThicknessFeet) ?? 0,
    sumpFeet: num(calc.sumpFeet) ?? 0,
    rawAvailableFeet: null,
    wallHeightFeet: num(calc.wallHeightFeet) ?? 0,
    brickFeet: num(calc.brickFeet) ?? 0,
    wallHeightAdjustInches: calc.wallHeightAdjustInches,
    hasKey: keylessMold ? false : calc.hasKey,
    keyHeightFeet: keylessMold ? 0 : 4 / 12,
    moldHasKey: !keylessMold,
    totalHeightFeet: num(calc.totalHeightFeet),
    baseSlabThicknessFeet: num(calc.baseSlabThicknessFeet),
    sections,
    openings,
    // Saved sheets show the persisted total; per-piece weights are a
    // live-calc detail (they rebuild when the sheet is edited).
    sectionWeightsLb: null,
    topSlabWeightLb: null,
    totalWeightLb: sheet.weight != null ? Number(sheet.weight) : null,
    wallPrice: num(calc.wallPrice) ?? 0,
    bootsPrice: num(calc.bootsPrice) ?? 0,
    totalPrice: num(calc.totalPrice) ?? 0,
    errorMessage: calc.errorMessage,
    warnings: calc.errorMessage ? [calc.errorMessage] : [],
  };

  const meta: DrillSheetPreviewMeta = {
    templateName: sheet.structureTemplate?.name ?? "",
    manholeNumber: sheet.structureNumber ?? "",
    contractor: calc.contractorName ?? "",
    project: calc.projectName ?? "",
    date: calc.sheetDate ? formatSheetDate(calc.sheetDate) : "",
    castingName: castingNameForSheet(
      sheet.castings[0]?.castingDescription,
      sheet.castings[0]?.byOthers,
      sheet.castings.slice(1).map((casting) => ({
        name: casting.castingDescription,
        byOthers: casting.byOthers,
      })),
    ),
    insideDiameterFeet,
    sheetDiameter: resolveSheetDiameter(insideDiameterFeet, mold),
    hasSteps: calc.hasSteps,
    inspection: sheetInspection(
      calc.inspection,
      sheet.structureTemplate?.inspection,
    ),
    approvedBy: calc.approvedBy ?? "",
    useBase: calc.useBase ?? "",
    useRiser: calc.useRiser ?? "",
    brickAdjustment: calc.brickAdjustment ?? "",
    topSlabOpeningInches: sheet.structureTemplate?.topSlabOpeningInches ?? null,
    pinContractNumber: sheetPinContractNumber(sheet),
  };

  return { meta, result };
}
