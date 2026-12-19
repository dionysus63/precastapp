import { describe, expect, it } from "vitest";
import { billedWallHeightFeet } from "@/lib/drill-sheet";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySetup,
  type OneOffCircularOptions,
} from "@/lib/quotes/one-off-drill-sheets";
import { parseTemplateData } from "@/lib/structure-template-payload";

// Nick, 2026-12-19: "The minimum billed height is shown for rectangular
// structures but not circular structures. Can you add that please?" A round
// template's short structures are billed as the minimum feet of wall, the
// way a rectangular template's are.

describe("the feet of wall a round structure is billed for", () => {
  it("is the wall height when there is no minimum", () => {
    expect(billedWallHeightFeet(2.5, 0)).toEqual({
      billedHeightFeet: 2.5,
      minPricingApplied: false,
    });
    expect(billedWallHeightFeet(2.5, null)).toEqual({
      billedHeightFeet: 2.5,
      minPricingApplied: false,
    });
    expect(billedWallHeightFeet(2.5, undefined).billedHeightFeet).toBe(2.5);
  });

  it("is the minimum when the wall is shorter", () => {
    expect(billedWallHeightFeet(2.5, 4)).toEqual({
      billedHeightFeet: 4,
      minPricingApplied: true,
    });
  });

  it("is the wall height once the wall reaches the minimum", () => {
    expect(billedWallHeightFeet(4, 4)).toEqual({
      billedHeightFeet: 4,
      minPricingApplied: false,
    });
    expect(billedWallHeightFeet(6.5, 4)).toEqual({
      billedHeightFeet: 6.5,
      minPricingApplied: false,
    });
  });

  it("does not say the minimum applied before a wall is worked out", () => {
    // Same as a rectangular structure: the minimum is billed, the note waits.
    expect(billedWallHeightFeet(0, 4)).toEqual({
      billedHeightFeet: 4,
      minPricingApplied: false,
    });
  });
});

/** A 4' manhole at $530.00 plus $135.00 a foot of wall. */
function options(minPricingHeightFeet: number | undefined): OneOffCircularOptions {
  return {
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
        ...(minPricingHeightFeet === undefined ? {} : { minPricingHeightFeet }),
        topSlabOpeningInches: null,
        defaultCastingProductId: "cast-frame",
        defaultCastingHeightFeet: 0.5,
        diameters: [{ id: "d4", insideDiameterFeet: 4 }],
      },
    ],
    castings: [{ id: "cast-frame", name: "Frame & Cover", heightFeet: 0.5 }],
    pipeOpeningSizes: [
      {
        pipeMaterial: "RCP",
        pipeSizeInches: 12,
        pipeType: "",
        hasBoot: false,
        holeDiameterInches: 18,
        pipeWallThicknessInches: 2,
        bootModel: null,
        pricePerBoot: null,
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
}

function manhole(minPricingHeightFeet: number | undefined) {
  const [row] = buildRowsFromSetup(
    {
      ...createEmptySetup("CIRCULAR"),
      templateId: "tpl-storm",
      diameterFeet: "4",
      castingProductId: "cast-frame",
      pipeType: "RCP",
      pipeSize: "12",
      quantity: "1",
    },
    1,
  );
  row.rimElevation = "100";
  row.openings[0] = { ...row.openings[0], invert: "96", angle: "" };
  return computeCircularOneOffRow(row, options(minPricingHeightFeet));
}

describe("a Quick Build manhole on a template with a minimum billed height", () => {
  const plain = manhole(undefined);
  const wallFeet = plain.circularSheet?.wallHeightFeet ?? 0;

  it("is priced by its wall when the template has no minimum", () => {
    expect(plain.ready).toBe(true);
    expect(wallFeet).toBeGreaterThan(0);
    expect(plain.circularSheet?.wallPrice).toBeCloseTo(530 + wallFeet * 135, 2);
    expect(plain.circularSheet?.minPricingApplied).toBeUndefined();
    expect(manhole(0).unitPrice).toBe(plain.unitPrice);
  });

  it("is billed the minimum when its wall is shorter", () => {
    const minimum = wallFeet + 2;
    const short = manhole(minimum);
    // The structure itself is the same; only what is billed changes.
    expect(short.circularSheet?.wallHeightFeet).toBe(wallFeet);
    expect(short.circularSheet?.minPricingApplied).toBe(true);
    expect(short.circularSheet?.wallPrice).toBeCloseTo(530 + minimum * 135, 2);
    expect(short.unitPrice).toBeCloseTo(530 + minimum * 135, 2);
  });

  it("is priced by its wall once it reaches the minimum", () => {
    const tall = manhole(wallFeet);
    expect(tall.circularSheet?.minPricingApplied).toBeUndefined();
    expect(tall.unitPrice).toBe(plain.unitPrice);
  });
});

describe("saving a template's minimum billed height", () => {
  const BASE = {
    name: "Test Round",
    shape: "CIRCULAR",
    wallThicknessInches: "5",
    baseSlabThicknessInches: "8",
    topSlabThicknessInches: "8",
    minimumBrickInches: "4",
    connectionType: "KOR_N_SEAL",
    sumpMode: "DEFAULT",
    openingToJointMinTopInches: "4",
    openingToJointMinBottomInches: "4",
    diameters: [{ insideDiameterFeet: "4" }],
  };

  it("keeps it on a round template", () => {
    expect(
      parseTemplateData({ ...BASE, rectMinPricingHeightFeet: "4" }).rectMinPricingHeightFeet,
    ).toBe(4);
  });

  it("is none when the box is blank", () => {
    expect(parseTemplateData(BASE).rectMinPricingHeightFeet).toBeNull();
    expect(
      parseTemplateData({ ...BASE, rectMinPricingHeightFeet: "" }).rectMinPricingHeightFeet,
    ).toBeNull();
  });
});
