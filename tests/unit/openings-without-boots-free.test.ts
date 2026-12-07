import { describe, expect, it } from "vitest";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySetup,
  type OneOffCircularOptions,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  computeRectStructure,
  type RectStructureInput,
} from "@/lib/rect-structure";

// Nick, 2026-12-07: "For all openings without boots, we are not going to
// charge anything." Only a boot is charged for.

/**
 * A 4' manhole at $530.00 plus $135.00 a foot of wall. The 8" PVC takes a
 * $50.00 boot; the 12" RCP has no boot, and its catalog row still carries a
 * price from before the rule.
 */
const circularOptions: OneOffCircularOptions = {
  templates: [
    {
      id: "tpl-storm",
      name: "Storm 4'Ø MH",
      agencyStandard: null,
      wallThicknessInches: 5,
      baseSlabThicknessInches: 8,
      topSlabThicknessInches: 8,
      minimumBrickInches: 4,
      connectionType: "KOR_N_SEAL",
      sumpMode: "DEFAULT",
      sumpFixedInches: null,
      openingToJointMinTopInches: 4,
      openingToJointMinBottomInches: 4,
      wallPricePerFoot: 135,
      basePrice: 530,
      topSlabOpeningInches: null,
      defaultCastingProductId: "cast-frame",
      defaultCastingHeightFeet: 0.5,
      diameters: [{ id: "d4", insideDiameterFeet: 4 }],
    },
  ],
  castings: [{ id: "cast-frame", name: "Frame & Cover", heightFeet: 0.5 }],
  pipeOpeningSizes: [
    {
      pipeMaterial: "PVC SDR35",
      pipeSizeInches: 8,
      pipeType: "",
      hasBoot: true,
      holeDiameterInches: 14,
      pipeWallThicknessInches: 0.25,
      bootModel: "KNS-14",
      pricePerBoot: 50,
    },
    {
      pipeMaterial: "RCP",
      pipeSizeInches: 12,
      pipeType: "",
      hasBoot: false,
      holeDiameterInches: 18,
      pipeWallThicknessInches: 2,
      bootModel: null,
      pricePerBoot: 75,
    },
  ],
  diameterConfigs: [
    {
      label: null,
      insideDiameterFeet: 4,
      wallThicknessInches: 5,
      maxBaseHeightFeet: 4,
      maxRiserHeightFeet: 4,
      keyHeightFeet: 0.33,
    },
  ],
};

function manhole(secondPipe: { pipeType: string; pipeSize: string }) {
  const [row] = buildRowsFromSetup(
    {
      ...createEmptySetup("CIRCULAR"),
      templateId: "tpl-storm",
      diameterFeet: "4",
      castingProductId: "cast-frame",
      pipeType: "PVC SDR35",
      pipeSize: "8",
      quantity: "1",
    },
    2,
  );
  row.rimElevation = "100";
  row.openings[0] = { ...row.openings[0], invert: "92", angle: "" };
  row.openings[1] = { ...row.openings[1], invert: "92.5", angle: "90", ...secondPipe };
  return computeCircularOneOffRow(row, circularOptions);
}

describe("a round structure's openings", () => {
  it("charges for the boot and nothing for the opening with no boot", () => {
    const result = manhole({ pipeType: "RCP", pipeSize: "12" });
    expect(result.ready).toBe(true);
    const sheet = result.circularSheet;
    expect(sheet?.openings.map((opening) => opening.hasBoot)).toEqual([true, false]);
    // One $50.00 boot; the $75.00 on the no-boot row is not charged.
    expect(sheet?.bootsPrice).toBe(50);
    expect(sheet?.totalPrice).toBe((sheet?.wallPrice ?? 0) + 50);
    expect(result.unitPrice).toBe(sheet?.totalPrice);
  });

  it("charges every boot when both pipes take one", () => {
    const result = manhole({ pipeType: "PVC SDR35", pipeSize: "8" });
    expect(result.circularSheet?.bootsPrice).toBe(100);
  });
});

function rectInput(overrides: Partial<RectStructureInput> = {}): RectStructureInput {
  return {
    rimElevation: 164.03,
    castingHeightFeet: 0.75,
    insideLengthFeet: 4,
    insideWidthFeet: 4,
    baseAttached: true,
    template: {
      wallThicknessInches: 8,
      baseSlabThicknessInches: 8,
      topSlabThicknessInches: 0,
      minimumBrickInches: 4,
      sumpMode: "DEFAULT",
      sumpFixedInches: null,
      wallPricePerFoot: 100,
      minPricingHeightFeet: 0,
      topSlabPrice: 0,
      baseSlabPrice: 200,
    },
    openingSizes: [
      {
        pipeMaterial: "RCP",
        pipeSizeInches: 18,
        openingWidthInches: 28,
        openingHeightInches: 28,
        pipeWallThicknessInches: 2.5,
      },
    ],
    openings: [
      {
        label: "A",
        wall: "UP",
        pipeMaterial: "RCP",
        pipeSizeInches: 18,
        invertElevation: 161.62,
        angleDegrees: 0,
        placement: "CENTERED",
        offsetInches: null,
        widthOverrideInches: null,
      },
    ],
    sectionHeightsFeet: [],
    jointKeys: [],
    topSlabOpening: null,
    ...overrides,
  };
}

describe("a rectangular structure's openings", () => {
  it("cost nothing: the price is the walls and the slabs", () => {
    const one = computeRectStructure(rectInput());
    expect(one.errorMessage).toBeNull();
    expect(one.totalPrice).toBe(one.wallPrice + one.baseSlabPrice);
    expect(one).not.toHaveProperty("openingsPrice");

    // A second opening changes nothing about the price.
    const first = rectInput().openings[0];
    const two = computeRectStructure(
      rectInput({
        openings: [first, { ...first, label: "B", wall: "DOWN" }],
      }),
    );
    expect(two.openings).toHaveLength(2);
    expect(two.totalPrice).toBe(one.totalPrice);
  });
});
