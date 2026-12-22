// What differs between a saved circular drill sheet and the same sheet
// calculated today, in the words the Quick Build screen shows. Pure, so it
// can be tested without a database; lib/drill-sheet-saved-check.ts feeds it.

export type SavedSheetRows = {
  wallHeightFeet: number | null;
  brickFeet: number | null;
  sumpFeet: number | null;
  hasKey: boolean;
  totalHeightFeet: number | null;
  castingHeightFeet: number | null;
  topSlabThicknessFeet: number | null;
  baseSlabThicknessFeet: number | null;
  errorMessage: string | null;
  sections: {
    role: string;
    heightFeet: number | null;
    hasBottomKey: boolean;
    hasTopKey: boolean;
  }[];
  openings: {
    connectionType: string | null;
    holeDiameterInches: number | null;
    bootModel: string | null;
    topOfPipeFeet: number | null;
    bottomOfOpeningFeet: number | null;
    topOfOpeningFeet: number | null;
  }[];
};

/** Half of the last digit the sheet prints (hundredths of a foot or inch). */
const TOLERANCE = 0.005;

function sameNumber(saved: number | null, now: number | null): boolean {
  if (saved == null || now == null) {
    return saved == null && now == null;
  }
  return Math.abs(saved - now) < TOLERANCE;
}

/**
 * A number a sheet saved by an older version may not have. Nothing saved is
 * no difference: the sheet prints the same without it.
 */
function sameWhenSaved(saved: number | null, now: number | null): boolean {
  return saved == null || sameNumber(saved, now);
}

function sameText(saved: string | null, now: string | null): boolean {
  return (saved ?? "").trim() === (now ?? "").trim();
}

/**
 * The parts of the sheet that would change if it were saved again today,
 * most telling first. Empty when the saved sheet is up to date.
 */
export function savedSheetDifferences(
  saved: SavedSheetRows,
  now: SavedSheetRows,
): string[] {
  const differences: string[] = [];
  if (!sameNumber(saved.wallHeightFeet, now.wallHeightFeet)) {
    differences.push("wall height");
  }
  if (
    saved.sections.length !== now.sections.length ||
    saved.sections.some((section, index) => {
      const other = now.sections[index];
      return (
        section.role !== other.role ||
        !sameNumber(section.heightFeet, other.heightFeet)
      );
    })
  ) {
    differences.push("base and riser heights");
  }
  if (
    saved.hasKey !== now.hasKey ||
    (saved.sections.length === now.sections.length &&
      saved.sections.some((section, index) => {
        const other = now.sections[index];
        return (
          section.hasBottomKey !== other.hasBottomKey ||
          section.hasTopKey !== other.hasTopKey
        );
      }))
  ) {
    differences.push("keys");
  }
  if (!sameNumber(saved.brickFeet, now.brickFeet)) {
    differences.push("brick");
  }
  if (!sameNumber(saved.sumpFeet, now.sumpFeet)) {
    differences.push("sump");
  }
  if (
    saved.openings.length !== now.openings.length ||
    saved.openings.some((opening, index) => {
      const other = now.openings[index];
      return (
        !sameText(opening.connectionType, other.connectionType) ||
        !sameText(opening.bootModel, other.bootModel) ||
        !sameNumber(opening.holeDiameterInches, other.holeDiameterInches) ||
        !sameWhenSaved(opening.topOfPipeFeet, other.topOfPipeFeet) ||
        !sameWhenSaved(opening.bottomOfOpeningFeet, other.bottomOfOpeningFeet) ||
        !sameWhenSaved(opening.topOfOpeningFeet, other.topOfOpeningFeet)
      );
    })
  ) {
    differences.push("pipe holes");
  }
  if (
    !sameNumber(saved.castingHeightFeet, now.castingHeightFeet) ||
    !sameNumber(saved.topSlabThicknessFeet, now.topSlabThicknessFeet) ||
    !sameNumber(saved.baseSlabThicknessFeet, now.baseSlabThicknessFeet) ||
    (differences.length === 0 &&
      !sameNumber(saved.totalHeightFeet, now.totalHeightFeet))
  ) {
    differences.push("slab and casting heights");
  }
  if (!sameText(saved.errorMessage, now.errorMessage)) {
    differences.push("the error note");
  }
  return differences;
}
