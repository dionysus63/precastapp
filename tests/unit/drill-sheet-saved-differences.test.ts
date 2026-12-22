import { describe, expect, it } from "vitest";
import {
  savedSheetDifferences,
  type SavedSheetRows,
} from "@/lib/drill-sheet-saved-differences";

function sheet(overrides: Partial<SavedSheetRows> = {}): SavedSheetRows {
  return {
    wallHeightFeet: 8.5,
    brickFeet: 0.6667,
    sumpFeet: 0,
    hasKey: true,
    totalHeightFeet: 11,
    castingHeightFeet: 0.5,
    topSlabThicknessFeet: 1.3333,
    baseSlabThicknessFeet: 0.6667,
    errorMessage: null,
    sections: [
      { role: "BASE", heightFeet: 3.5, hasBottomKey: false, hasTopKey: true },
      { role: "RISER", heightFeet: 4, hasBottomKey: true, hasTopKey: true },
      { role: "RISER", heightFeet: 1, hasBottomKey: true, hasTopKey: true },
    ],
    openings: [
      {
        connectionType: "KOR_N_SEAL",
        holeDiameterInches: 12,
        bootModel: "S106-12T",
        topOfPipeFeet: 92.7,
        bottomOfOpeningFeet: 91.85,
        topOfOpeningFeet: 92.85,
      },
    ],
    ...overrides,
  };
}

describe("savedSheetDifferences", () => {
  it("finds nothing when the saved sheet is what it calculates to today", () => {
    expect(savedSheetDifferences(sheet(), sheet())).toEqual([]);
  });

  it("passes over the rounding of the saved numbers", () => {
    expect(
      savedSheetDifferences(
        sheet(),
        sheet({ brickFeet: 2 / 3, topSlabThicknessFeet: 16 / 12 }),
      ),
    ).toEqual([]);
  });

  it("names the base and risers when a mold now allows a taller riser", () => {
    expect(
      savedSheetDifferences(
        sheet(),
        sheet({
          sections: [
            { role: "BASE", heightFeet: 3.5, hasBottomKey: false, hasTopKey: true },
            { role: "RISER", heightFeet: 5, hasBottomKey: true, hasTopKey: true },
          ],
        }),
      ),
    ).toEqual(["base and riser heights"]);
  });

  it("names the keys when a key comes back at a joint", () => {
    const saved = sheet();
    saved.sections[1] = { ...saved.sections[1], hasTopKey: false };
    saved.sections[2] = { ...saved.sections[2], hasBottomKey: false };
    expect(savedSheetDifferences(saved, sheet())).toEqual(["keys"]);
  });

  it("names the wall, brick and sump", () => {
    expect(
      savedSheetDifferences(
        sheet(),
        sheet({ wallHeightFeet: 9, brickFeet: 0.3333, sumpFeet: 0.5 }),
      ),
    ).toEqual(["wall height", "brick", "sump"]);
  });

  it("names the pipe holes when an opening size changed", () => {
    const now = sheet();
    now.openings[0] = { ...now.openings[0], holeDiameterInches: 14 };
    expect(savedSheetDifferences(sheet(), now)).toEqual(["pipe holes"]);
  });

  it("does not count a number an older sheet never saved", () => {
    const saved = sheet();
    saved.openings[0] = { ...saved.openings[0], topOfPipeFeet: null };
    expect(savedSheetDifferences(saved, sheet())).toEqual([]);
  });

  it("names the error note when the sheet would now print one", () => {
    expect(
      savedSheetDifferences(
        sheet(),
        sheet({ errorMessage: "The pipe is too high for this structure." }),
      ),
    ).toEqual(["the error note"]);
  });
});
