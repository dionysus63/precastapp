import { describe, expect, it } from "vitest";
import {
  computeDrillSheet,
  type DiameterConfig,
  type DrillSheetInput,
  type PipeOpeningSizeEntry,
  type TemplateConfig,
} from "@/lib/drill-sheet";

// A pipe opening cannot run out of the top of the wall. When the usual wall
// (6" steps, brick kept at the minimum) leaves a hole sticking out even with
// the top slab key dropped, the wall takes brick, down to none, to reach the
// first 6" step that clears the hole.

// Nick's "PRESSURE RELIEF" (2026-11-24, 4'Ø Storm): rim 30.00, A 12" HDPE at
// 26.10 in a 22" hole (5" sump), B 8" DI at 27.50 in a 14" hole that drills
// @ +19" (top at 28.43). Without the key there is 3.3234' under the casting:
// a 3'-0" wall leaves 3.88" of brick, 1/8" under the 4" minimum, so the wall
// used to stop at 2'-6" with 10" of brick and the hole 3" above it.
const template: TemplateConfig = {
  wallThicknessInches: 5,
  baseSlabThicknessInches: 8,
  topSlabThicknessInches: 12,
  minimumBrickInches: 4,
  connectionType: "KOR_N_SEAL",
  sumpMode: "DEFAULT",
  sumpFixedInches: null,
  openingToJointMinTopInches: 0,
  openingToJointMinBottomInches: 0,
  wallPricePerFoot: 135,
  basePrice: 530,
};

const diameter: DiameterConfig = {
  insideDiameterFeet: 4,
  maxBaseHeightFeet: 4,
  maxRiserHeightFeet: 4,
  wallThicknessInches: 5,
  // 12" slab less this key = the 0.66' keyless slab on Nick's sheet.
  keyHeightFeet: 0.34,
};

const pipeOpeningSizes: PipeOpeningSizeEntry[] = [
  {
    pipeMaterial: "HDPE",
    pipeSizeInches: 12,
    pipeType: "",
    hasBoot: false,
    holeDiameterInches: 22,
    pipeWallThicknessInches: 1.25,
    bootModel: null,
    pricePerBoot: 0,
  },
  {
    pipeMaterial: "DI",
    pipeSizeInches: 8,
    pipeType: "",
    hasBoot: false,
    holeDiameterInches: 14,
    pipeWallThicknessInches: 0.5,
    bootModel: null,
    pricePerBoot: 0,
  },
];

function sheet(
  overrides: Partial<DrillSheetInput> & {
    minimumBrickInches?: number;
    invertB?: number;
  } = {},
): ReturnType<typeof computeDrillSheet> {
  const { minimumBrickInches, invertB, ...input } = overrides;
  return computeDrillSheet({
    rimElevation: 30,
    castingHeightFeet: 0.3333,
    diameter,
    template:
      minimumBrickInches == null
        ? template
        : { ...template, minimumBrickInches },
    pipeOpeningSizes,
    openings: [
      {
        label: "A",
        pipeMaterial: "HDPE",
        pipeSizeInches: 12,
        invertElevation: 26.1,
        angleDegrees: 0,
      },
      {
        label: "B",
        pipeMaterial: "DI",
        pipeSizeInches: 8,
        invertElevation: invertB ?? 27.5,
        angleDegrees: 180,
      },
    ],
    ...input,
  });
}

describe("wall raised into the brick for a pipe opening", () => {
  it("takes the 3'-0\" wall and lets the brick go under the minimum", () => {
    const result = sheet();
    expect(result.openings[1].baseTopToOpeningBottomInches).toBe(19);
    expect(result.hasKey).toBe(false);
    expect(result.wallHeightFeet).toBe(3);
    expect(result.brickFeet).toBeCloseTo(0.3234, 4);
    expect(result.sections.map((s) => s.heightFeet)).toEqual([3]);
    expect(result.errorMessage).toBeNull();
    expect(result.warnings).toEqual([
      'Wall raised to 3.00\' so the highest pipe opening stays inside the wall. Brick (3.88") is below the 4" minimum.',
    ]);
  });

  it("lets the brick go all the way to none", () => {
    // Rim 0.32' lower: 3.0034' under the casting, a 3'-0" wall and no brick.
    const result = sheet({ rimElevation: 29.68 });
    expect(result.wallHeightFeet).toBe(3);
    expect(result.brickFeet).toBeLessThan(0.01);
    expect(result.errorMessage).toBeNull();
    expect(result.warnings.join(" ")).toMatch(/Wall raised to 3\.00'/);
  });

  it("still fails, and says by how much, when no brick is left to take", () => {
    // Rim 29.50: 2.8234' under the casting even without the key. No wall
    // holds the hole, so the sheet shows the tallest one that fits (2'-6",
    // the brick under the minimum) and says how far off it is.
    const result = sheet({ rimElevation: 29.5 });
    expect(result.wallHeightFeet).toBe(2.5);
    expect(result.brickFeet).toBeCloseTo(0.3234, 4);
    expect(result.errorMessage).toBe(
      "Will not work under this rim. The highest pipe opening tops out at 28.43', 3\" above the top of the wall (28.18'). It takes a 3.00' wall and the tallest that fits is 2.50' with 3.88\" of brick. Raise the rim 0.18' or lower the pipe.",
    );
    // The error says where the brick went; no second note about it.
    expect(result.warnings).toEqual([]);
    // The rim it names is the first one that works.
    expect(sheet({ rimElevation: 29.68 }).errorMessage).toBeNull();
    expect(sheet({ rimElevation: 29.67 }).errorMessage).not.toBeNull();
  });

  it("says so when there is no brick at all", () => {
    // Rim 29.1766: 2.5' under the casting, so the tallest wall is 2'-6"
    // with no brick over it.
    const result = sheet({ rimElevation: 29.1766 });
    expect(result.wallHeightFeet).toBe(2.5);
    expect(result.brickFeet).toBeLessThan(0.01);
    expect(result.errorMessage).toMatch(
      /3" above the top of the wall \(28\.18'\)\. It takes a 3\.00' wall and the tallest that fits is 2\.50' with no brick\. Raise the rim 0\.50' or lower the pipe\.$/,
    );
  });

  it("leaves a wall that already clears the hole as it was", () => {
    // A 3" minimum: the usual wall is already 3'-0".
    const result = sheet({ minimumBrickInches: 3 });
    expect(result.wallHeightFeet).toBe(3);
    expect(result.brickFeet).toBeCloseTo(0.3234, 4);
    expect(result.warnings).toEqual([]);
    expect(result.errorMessage).toBeNull();
  });

  it("counts a change made by hand from the raised wall", () => {
    const lowered = sheet({ wallHeightAdjustInches: -6 });
    expect(lowered.wallHeightFeet).toBe(2.5);
    expect(lowered.errorMessage).toMatch(
      /too close to the top of the wall \(28\.18'\)/,
    );
    expect(lowered.errorMessage).not.toMatch(/It takes a/);
  });
});

describe("wall raised by hand that only fits without the key", () => {
  it("drops the key instead of calling the wall too tall", () => {
    // B at 27.00 drills @ +13" (top 27.93) and clears the keyed 2'-6" wall.
    const auto = sheet({ invertB: 27 });
    expect(auto.hasKey).toBe(true);
    expect(auto.wallHeightFeet).toBe(2.5);
    expect(auto.errorMessage).toBeNull();

    // +6" is 0.2" too tall with the 12" keyed slab, and fits the 0.66' one.
    const raised = sheet({ invertB: 27, wallHeightAdjustInches: 6 });
    expect(raised.hasKey).toBe(false);
    expect(raised.wallHeightFeet).toBe(3);
    expect(raised.brickFeet).toBeCloseTo(0.3234, 4);
    expect(raised.errorMessage).toBeNull();
    expect(raised.warnings).toEqual([]);
  });

  it("does the same on the structure whose hole needs the taller wall", () => {
    const raised = sheet({ wallHeightAdjustInches: 6 });
    expect(raised.hasKey).toBe(false);
    expect(raised.wallHeightFeet).toBe(3);
    expect(raised.errorMessage).toBeNull();
  });

  it("still errors when the wall is too tall without the key too", () => {
    const tooTall = sheet({ invertB: 27, wallHeightAdjustInches: 12 });
    expect(tooTall.errorMessage).toMatch(
      /Wall raised 12" by hand is .* too tall/,
    );
  });
});

// Nick's S-3 (2026-12-07, SCDPW 8'Ø grease trap, keyless mold, 5' sump): rim
// 33.85, A 6" at 30.25 and B 8" at 31.50, both in 12" holes. B's hole tops
// out at 32.33', 7" above the 6'-6" wall the sheet shows with 9" of brick.
// The old message ended "more than fits under this rim even with no brick",
// which read as if the sheet had no brick.
//
// His second try the same morning: A at 30.75, B at 31.25. A 6'-6" wall (6"
// less brick) holds B's hole with 2" of wall over it, 1" under the template's
// 3". The 7'-0" wall with the full 3" does not fit, and the sheet used to fall
// back to 6'-0" with the hole 4" out of the wall. It now takes the 6'-6" wall
// and warns about the 2".
describe("hole the brick cannot hold", () => {
  const boot = (pipeSizeInches: number): PipeOpeningSizeEntry => ({
    pipeMaterial: "DR-18",
    pipeSizeInches,
    pipeType: "",
    hasBoot: true,
    holeDiameterInches: 12,
    pipeWallThicknessInches: 0.5,
    bootModel: "S106-12T",
    pricePerBoot: 0,
  });

  function greaseTrap(overrides: Partial<DrillSheetInput> = {}) {
    return computeDrillSheet({
      rimElevation: 33.85,
      castingHeightFeet: 0.67,
      diameter: {
        insideDiameterFeet: 7.33,
        maxBaseHeightFeet: 8,
        maxRiserHeightFeet: 8,
        wallThicknessInches: 4,
        keyHeightFeet: 0,
        hasKey: false,
      },
      template: {
        ...template,
        wallThicknessInches: 4,
        topSlabThicknessInches: 8,
        sumpMode: "FIXED",
        sumpFixedInches: 60,
        openingToJointMinTopInches: 3,
      },
      pipeOpeningSizes: [boot(6), boot(8)],
      openings: [
        {
          label: "A",
          pipeMaterial: "DR-18",
          pipeSizeInches: 6,
          invertElevation: 30.25,
          angleDegrees: 0,
        },
        {
          label: "B",
          pipeMaterial: "DR-18",
          pipeSizeInches: 8,
          invertElevation: 31.5,
          angleDegrees: 180,
        },
      ],
      ...overrides,
    });
  }

  it("names the brick on the sheet and how far short it falls", () => {
    // The sheet shows the tallest wall that fits, 7'-0", not the usual
    // 6'-6" with its 9" of brick (since 2026-12-15).
    const result = greaseTrap();
    expect(result.wallHeightFeet).toBe(7);
    expect(result.brickFeet).toBeCloseTo(0.2633, 4);
    expect(result.errorMessage).toBe(
      "Will not work under this rim. The highest pipe opening tops out at 32.33', 1\" above the top of the wall (32.25'). It takes a 7.50' wall and the tallest that fits is 7.00' with 3.16\" of brick. Raise the rim 0.24' or lower the pipe.",
    );
  });

  it("is Ready at the rim the message names", () => {
    const result = greaseTrap({ rimElevation: 34.09 });
    expect(result.wallHeightFeet).toBe(7.5);
    expect(result.errorMessage).toBeNull();
  });

  describe("held with less wall over it than the template asks for", () => {
    const secondTry = (overrides: Partial<DrillSheetInput> = {}) =>
      greaseTrap({
        openings: [
          {
            label: "A",
            pipeMaterial: "DR-18",
            pipeSizeInches: 6,
            invertElevation: 30.75,
            angleDegrees: 0,
          },
          {
            label: "B",
            pipeMaterial: "DR-18",
            pipeSizeInches: 8,
            invertElevation: 31.25,
            angleDegrees: 180,
          },
        ],
        ...overrides,
      });

    it("takes the tallest wall that fits and warns about the clearance", () => {
      const result = secondTry();
      expect(result.openings[1].baseTopToOpeningBottomInches).toBe(64);
      expect(result.wallHeightFeet).toBe(6.5);
      expect(result.brickFeet).toBeCloseTo(0.2633, 4);
      expect(result.errorMessage).toBeNull();
      expect(result.sections.map((s) => s.heightFeet)).toEqual([6.5]);
      expect(result.warnings).toEqual([
        'Wall raised to 6.50\' so the highest pipe opening stays inside the wall. Brick (3.16") is below the 4" minimum.',
        'Only 2" of wall is over the highest pipe opening. The template asks for 3", and a taller wall does not fit under this rim.',
      ]);
    });

    it("keeps the full clearance whenever the wall that gives it fits", () => {
      // Rim 34.09: the 7'-0" wall fits, 8" over the hole, nothing to warn of
      // but the brick.
      const result = secondTry({ rimElevation: 34.09 });
      expect(result.wallHeightFeet).toBe(7);
      expect(result.errorMessage).toBeNull();
      expect(result.warnings.join(" ")).not.toMatch(/Only .* of wall is over/);
    });

    it("counts a change made by hand from that wall", () => {
      // Down 6": back to 6'-0", the hole 4" out of the wall.
      const lowered = secondTry({ wallHeightAdjustInches: -6 });
      expect(lowered.wallHeightFeet).toBe(6);
      expect(lowered.errorMessage).toMatch(
        /too close to the top of the wall \(31\.75'\)/,
      );
      // Up 6": 7'-0" does not fit under this rim.
      const raised = secondTry({ wallHeightAdjustInches: 6 });
      expect(raised.errorMessage).toMatch(/Wall raised 6" by hand is .* too tall/);
    });

    it("leaves a joint between sections at the template's clearance", () => {
      // 4' molds: 6'-6" is a base and a riser. Only the top of the wall may
      // run under the 3"; the solver still finds a split for the joint.
      const result = secondTry({
        diameter: {
          insideDiameterFeet: 7.33,
          maxBaseHeightFeet: 4,
          maxRiserHeightFeet: 4,
          wallThicknessInches: 4,
          keyHeightFeet: 0,
          hasKey: false,
        },
      });
      expect(result.wallHeightFeet).toBe(6.5);
      expect(result.errorMessage).toBeNull();
      expect(result.sections.length).toBe(2);
    });
  });
});

describe("a pipe no wall under the rim can hold", () => {
  // Nick's CB-1 (2026-12-15, 4'Ø Storm Manhole - 24" Sump): rim 418.50, one
  // 24" PVC at 415.50 in a 34" hole that drills @ +19" (top at 417.92). The
  // casting and the keyless slab leave 4.0067' for the wall: the sheet used
  // to show the usual 3'-6" wall with 6" of brick as if it were fine.
  function cb1(overrides: Partial<DrillSheetInput> = {}) {
    return computeDrillSheet({
      rimElevation: 418.5,
      castingHeightFeet: 0.3333,
      diameter,
      template: { ...template, sumpMode: "FIXED", sumpFixedInches: 24 },
      pipeOpeningSizes: [
        {
          pipeMaterial: "PVC",
          pipeSizeInches: 24,
          pipeType: "",
          hasBoot: false,
          holeDiameterInches: 34,
          pipeWallThicknessInches: 0.9,
          bootModel: null,
          pricePerBoot: 0,
        },
      ],
      openings: [
        {
          label: "A",
          pipeMaterial: "PVC",
          pipeSizeInches: 24,
          invertElevation: 415.5,
          angleDegrees: 0,
        },
      ],
      ...overrides,
    });
  }

  it("shows the tallest wall, with no brick, and the error", () => {
    const result = cb1();
    expect(result.openings[0].baseTopToOpeningBottomInches).toBe(19);
    expect(result.hasKey).toBe(false);
    expect(result.wallHeightFeet).toBe(4);
    expect(result.brickFeet).toBeLessThan(0.01);
    expect(result.sections.map((s) => s.heightFeet)).toEqual([4]);
    expect(result.errorMessage).toBe(
      "Will not work under this rim. The highest pipe opening tops out at 417.92', 5\" above the top of the wall (417.50'). It takes a 4.50' wall and the tallest that fits is 4.00' with no brick. Raise the rim 0.50' or lower the pipe.",
    );
    expect(result.warnings).toEqual([]);
  });

  it("works once the rim is raised by what the error asks for", () => {
    const result = cb1({ rimElevation: 419 });
    expect(result.wallHeightFeet).toBe(4.5);
    expect(result.errorMessage).toBeNull();
  });

  it("counts a change made by hand from the wall it shows", () => {
    const lowered = cb1({ wallHeightAdjustInches: -6 });
    expect(lowered.wallHeightFeet).toBe(3.5);
    expect(lowered.errorMessage).toMatch(
      /11" above the top of the wall \(417\.00'\)/,
    );
    const raised = cb1({ wallHeightAdjustInches: 6 });
    expect(raised.errorMessage).toMatch(/Wall raised 6" by hand is .* too tall/);
  });
});
