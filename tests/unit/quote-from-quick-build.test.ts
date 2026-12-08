import { describe, expect, it } from "vitest";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySection,
  createEmptySetup,
  type OneOffCircularOptions,
  type OneOffRectOptions,
  type OneOffRow,
  type OneOffSection,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  gridStructureLine,
  gridStructuresForQuote,
  joinSheetAndGridLines,
  pickGridStructures,
} from "@/lib/quotes/quote-from-quick-build";
import { castingLinesForSheets } from "@/lib/quotes/quote-from-sheets";
import {
  applySheetChanges,
  findSheetChanges,
  removedStructureNote,
  removeLineWithCasting,
} from "@/lib/quotes/quote-sheet-changes";
import {
  IN_QUICK_BUILD_NOTE,
  SHEET_ON_JOB_NOTE,
  isDepthEstimateLine,
  isQuickBuildGridLine,
  isQuickBuildLine,
  isSavedSheetLine,
  quickBuildLineNumbers,
  withoutSavedSheetLines,
} from "@/lib/quotes/saved-sheet-line";
import { isCalculatedStructureDescription } from "@/lib/quotes/structure-line-description";
import {
  formatRectStructureDescription,
  parseRectStructureConfigJson,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import {
  formatStructureDescription,
  mergeWorkbookLineItems,
  parseStructureConfigJson,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type {
  EditableQuoteLineItem,
  QuoteFormProductOption,
} from "@/lib/quotes/types";
import { isWorkbookStructureLine } from "@/lib/quotes/workbook-line-quick-build";

const circularOptions: OneOffCircularOptions = {
  templates: [
    {
      id: "tpl-sewer",
      name: "SC Sewer 4'Ø MH",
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
      pipeMaterial: "PVC",
      pipeSizeInches: 8,
      pipeType: "SDR35",
      hasBoot: true,
      holeDiameterInches: 14,
      pipeWallThicknessInches: 0.25,
      bootModel: "A",
      pricePerBoot: 50,
    },
    {
      pipeMaterial: "PVC",
      pipeSizeInches: 12,
      pipeType: "SDR35",
      hasBoot: true,
      holeDiameterInches: 18,
      pipeWallThicknessInches: 0.4,
      bootModel: "B",
      pricePerBoot: 70,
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

const rectOptions: OneOffRectOptions = {
  templates: [
    {
      id: "tpl-cb",
      name: "Type C Inlet",
      agencyStandard: null,
      wallThicknessInches: 6,
      baseSlabThicknessInches: 8,
      topSlabThicknessInches: 8,
      minimumBrickInches: 4,
      sumpMode: "DEFAULT",
      sumpFixedInches: null,
      wallPricePerFoot: 300,
      minPricingHeightFeet: 0,
      topSlabPrice: 200,
      baseSlabPrice: 200,
      defaultCastingProductId: "cast-grate",
      defaultCastingHeightFeet: 0.5,
      presetSizes: [{ id: "s1", insideLengthFeet: 4, insideWidthFeet: 3 }],
    },
  ],
  castings: [{ id: "cast-grate", name: "Grate", heightFeet: 0.5 }],
  openingSizes: [
    {
      pipeMaterial: "RCP",
      pipeSizeInches: 15,
      openingWidthInches: 24,
      openingHeightInches: 24,
      pipeWallThicknessInches: 2.25,
    },
  ],
};

const options = { circular: circularOptions, rect: rectOptions };

/** Four round structures: MH-1 … MH-4, two openings each, nothing typed. */
function circularRows(): OneOffRow[] {
  return buildRowsFromSetup(
    {
      ...createEmptySetup("CIRCULAR"),
      templateId: "tpl-sewer",
      diameterFeet: "4",
      castingProductId: "cast-frame",
      pipeType: "PVC SDR35",
      pipeSize: "8",
      quantity: "4",
      prefix: "MH-",
      startNumber: "1",
    },
    2,
  );
}

/** Rim 8 with both inverts at 0: calculates in full. */
function withRimAndInverts(row: OneOffRow): OneOffRow {
  return {
    ...row,
    rimElevation: "8",
    openings: row.openings.map((cell, index) => ({
      ...cell,
      invert: "0",
      angle: index === 0 ? "0" : "180",
    })),
  };
}

function rectRows(): OneOffRow[] {
  return buildRowsFromSetup(
    {
      ...createEmptySetup("RECTANGULAR"),
      templateId: "tpl-cb",
      castingProductId: "cast-grate",
      pipeType: "RCP",
      pipeSize: "15",
      quantity: "1",
      prefix: "CB-",
      startNumber: "1",
    },
    2,
  );
}

function section(shape: "CIRCULAR" | "RECTANGULAR", rows: OneOffRow[] | null): OneOffSection {
  return { ...createEmptySection(shape), rows, openingCount: 2 };
}

/**
 * A job's Quick Build: MH-1 with rim and inverts and MH-2 by depth, both
 * marked For Quote; MH-3 priced but not marked; MH-4 with nothing typed.
 */
function quickBuild() {
  const [first, second, third, fourth] = circularRows();
  return {
    shapeChoice: "CIRCULAR" as const,
    circular: section("CIRCULAR", [
      { ...withRimAndInverts(first), quoteReady: true },
      { ...second, depthFeet: "6.5", pipeCount: "2", quoteReady: true },
      { ...third, depthFeet: "8", pipeCount: "1" },
      { ...fourth, quoteReady: true },
    ]),
    rect: section("RECTANGULAR", null),
  };
}

const frame: QuoteFormProductOption = {
  id: "cast-frame",
  code: "1040-FC",
  name: "1040 Frame & Cover",
  description: "1040 Frame & Cover",
  category: "Castings",
  subcategory: "",
  unit: "EA",
  unitPrice: 385,
  weightLb: 310,
  yards: 0,
  taxable: true,
};

describe("which grid structures can go on a quote", () => {
  it("takes the ones marked For Quote that still price", () => {
    const structures = gridStructuresForQuote(quickBuild(), options);
    expect(structures.map((entry) => entry.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
    ]);
    const [full, byDepth] = structures;
    expect(full.depthFeet).toBeNull();
    expect(full.pipeCount).toBeNull();
    expect(full.shape).toBe("CIRCULAR");
    expect(full.templateName).toBe("SC Sewer 4'Ø MH");
    expect(byDepth.depthFeet).toBe(6.5);
    expect(byDepth.pipeCount).toBe(2);
    expect(byDepth.unitPrice).toBeGreaterThan(0);
    expect(byDepth.castings).toEqual([
      {
        castingProductId: "cast-frame",
        description: null,
        quantity: 1,
        byOthers: false,
      },
    ]);
  });

  it("leaves out a number used twice in the grid or already on the job", () => {
    const state = quickBuild();
    const rows = state.circular.rows ?? [];
    const twice = {
      ...state,
      circular: section("CIRCULAR", [
        rows[0],
        { ...rows[1], structureNumber: "mh-1" },
      ]),
    };
    expect(gridStructuresForQuote(twice, options)).toEqual([]);
    // MH-1 is already a structure of the job (its drill sheet was made, or
    // a won quote put it there): a quote line with that number is the job's.
    expect(
      gridStructuresForQuote(state, options, [" mh-1 "]).map(
        (entry) => entry.structureNumber,
      ),
    ).toEqual(["MH-2"]);
  });

  it("ignores the grid of a shape that is not in use", () => {
    const [box] = rectRows();
    const marked = { ...box, depthFeet: "6", pipeCount: "1", quoteReady: true };
    const state = { ...quickBuild(), rect: section("RECTANGULAR", [marked]) };
    expect(
      gridStructuresForQuote(state, options).map((entry) => entry.structureNumber),
    ).toEqual(["MH-1", "MH-2"]);
    const both = gridStructuresForQuote(
      { ...state, shapeChoice: "BOTH" },
      options,
    );
    expect(both.map((entry) => entry.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
      "CB-1",
    ]);
    expect(both[2].shape).toBe("RECTANGULAR");
    expect(both[2].line.rectStructureConfig?.depthFeet).toBe(6);
    expect(both[2].line.structureConfig).toBeUndefined();
  });

  it("picks structures by number, in the grid's order", () => {
    const structures = gridStructuresForQuote(quickBuild(), options);
    expect(
      pickGridStructures(structures, ["MH-2 ", "mh-1", "MH-9"]).map(
        (entry) => entry.structureNumber,
      ),
    ).toEqual(["MH-1", "MH-2"]);
    expect(pickGridStructures(structures, [])).toEqual([]);
  });
});

describe("the quote line of a grid structure", () => {
  const [full, byDepth] = gridStructuresForQuote(quickBuild(), options);

  it("is a structure line marked as still in Quick Build", () => {
    for (const { line } of [full, byDepth]) {
      expect(line.type).toBe("CONFIGURABLE_STRUCTURE");
      expect(line.statusNote).toBe(IN_QUICK_BUILD_NOTE);
      expect(line.qty).toBe("1");
      expect(isQuickBuildGridLine(line)).toBe(true);
      expect(isQuickBuildLine(line)).toBe(true);
      expect(isSavedSheetLine(line)).toBe(false);
      // Not a workbook's line: the old workbook pencil stays off it.
      expect(isWorkbookStructureLine(line)).toBe(false);
    }
    expect(full.line.item).toBe("MH-1");
    expect(full.line.unitPrice).toBe(full.unitPrice.toFixed(2));
    expect(full.line.structureConfig?.detailLevel).toBe("DRILL_SHEET");
    expect(full.line.structureConfig?.totalPrice).toBe(full.unitPrice);
    expect(isDepthEstimateLine(full.line)).toBe(false);
    expect(isDepthEstimateLine(byDepth.line)).toBe(true);
    expect(quickBuildLineNumbers([full.line, byDepth.line])).toEqual([
      "mh-1",
      "mh-2",
    ]);
  });

  it("says the depth where a rim and an invert would stand", () => {
    expect(full.line.description).toBe(
      "SC Sewer 4'Ø MH, Rim 8.00, Inv 0.00, 6.5' Wall, (2) 8\" PVC SDR35",
    );
    expect(byDepth.line.description).toMatch(
      /^SC Sewer 4'Ø MH, 6\.50' Deep, \d+\.\d' Wall, \(2\) 8" PVC SDR35$/,
    );
    const config = byDepth.line.structureConfig as QuoteStructureConfig;
    expect(config.depthFeet).toBe(6.5);
    // The check boxes above the quote's lines still speak for the line: the
    // depth goes with "Rim & invert".
    expect(
      formatStructureDescription(config, {
        rimInvert: false,
        wallHeight: false,
        pipes: true,
      }),
    ).toBe("SC Sewer 4'Ø MH, (2) 8\" PVC SDR35");
    expect(
      isCalculatedStructureDescription(byDepth.line.description, config),
    ).toBe(true);
  });

  it("keeps the depth through a save and reload of the quote", () => {
    const config = byDepth.line.structureConfig as QuoteStructureConfig;
    const reloaded = parseStructureConfigJson(JSON.parse(JSON.stringify(config)));
    expect(reloaded?.depthFeet).toBe(6.5);
    expect(formatStructureDescription(reloaded!)).toBe(byDepth.line.description);
    expect(
      parseStructureConfigJson({ ...config, depthFeet: "6.5" })?.depthFeet,
    ).toBeUndefined();

    const [box] = rectRows();
    const rect = gridStructuresForQuote(
      {
        shapeChoice: "RECTANGULAR",
        circular: section("CIRCULAR", null),
        rect: section("RECTANGULAR", [
          { ...box, depthFeet: "6", pipeCount: "2", quoteReady: true },
        ]),
      },
      options,
    )[0];
    const rectConfig = rect.line.rectStructureConfig as RectQuoteStructureConfig;
    expect(rect.line.description).toContain("6.00' Deep");
    expect(rect.line.description).not.toContain("Rim ");
    const rectReloaded = parseRectStructureConfigJson(
      JSON.parse(JSON.stringify(rectConfig)),
    );
    expect(rectReloaded?.depthFeet).toBe(6);
    expect(formatRectStructureDescription(rectReloaded!)).toBe(
      rect.line.description,
    );
  });

  it("has no line for a structure that does not price", () => {
    const [row] = circularRows();
    const result = computeCircularOneOffRow(row, circularOptions);
    expect(gridStructureLine("MH-1", "CIRCULAR", result)).toBeNull();
  });

  it("is left alone by the old workbooks", () => {
    expect(withoutSavedSheetLines([full.line, byDepth.line])).toEqual([]);
    const merged = mergeWorkbookLineItems([full.line, byDepth.line], []);
    expect(merged.map((line) => line.item)).toEqual(["MH-1", "MH-2"]);
  });
});

describe("joining saved sheet lines and grid lines", () => {
  const structures = gridStructuresForQuote(quickBuild(), options);
  const products = new Map([[frame.id, frame]]);
  const gridCastings = castingLinesForSheets(
    structures.map((entry) => ({ castings: entry.castings, quantity: 1 })),
    products,
  );

  function sheetStructure(item: string): EditableQuoteLineItem {
    return {
      ...structures[0].line,
      id: `sheet-${item}`,
      item,
      statusNote: SHEET_ON_JOB_NOTE,
    };
  }

  it("lists every structure in number order, then one line per casting", () => {
    const sheets = {
      lineItems: [
        sheetStructure("MH-10"),
        sheetStructure("MH-1A"),
        { ...gridCastings[0], id: "sheet-casting", qty: "2" },
      ],
      structureCount: 2,
      leftOut: [],
      unpriced: [],
    };
    const joined = joinSheetAndGridLines(
      sheets,
      structures.map((entry) => entry.line),
      gridCastings,
    );
    expect(joined.lineItems.map((line) => line.item)).toEqual([
      "MH-1",
      "MH-1A",
      "MH-2",
      "MH-10",
      "1040-FC",
    ]);
    expect(joined.structureCount).toBe(4);
    // Two from the sheets and one for each grid structure.
    expect(joined.lineItems[4].qty).toBe("4");
    expect(joined.lineItems.map((line) => line.lineNumber)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(joined.unpriced).toEqual([]);
  });

  it("works with grid structures alone and names what has no price", () => {
    const joined = joinSheetAndGridLines(
      null,
      structures.map((entry) => entry.line),
      castingLinesForSheets(
        structures.map((entry) => ({ castings: entry.castings, quantity: 1 })),
        new Map(),
      ),
    );
    expect(joined.structureCount).toBe(2);
    expect(joined.leftOut).toEqual([]);
    expect(joined.lineItems[2]).toMatchObject({
      type: "MISC",
      item: "CASTING",
      qty: "2",
      unitPrice: "0.00",
    });
    expect(joined.unpriced).toEqual(["Casting"]);
  });
});

describe("a quote following a structure still in the grid", () => {
  const products = new Map([[frame.id, frame]]);

  function quoteLines(state = quickBuild()) {
    const structures = gridStructuresForQuote(state, options);
    return joinSheetAndGridLines(
      null,
      structures.map((entry) => entry.line),
      castingLinesForSheets(
        structures.map((entry) => ({ castings: entry.castings, quantity: 1 })),
        products,
      ),
    ).lineItems;
  }

  it("shows nothing while the grid is as the quote took it", () => {
    const current = quoteLines();
    expect(findSheetChanges(current, quoteLines())).toEqual({
      structures: [],
      castings: [],
    });
  });

  it("points out a depth changed in the grid and takes it", () => {
    const current = quoteLines();
    const state = quickBuild();
    const rows = state.circular.rows ?? [];
    const deeper = {
      ...state,
      circular: section("CIRCULAR", [
        rows[0],
        { ...rows[1], depthFeet: "9" },
        ...rows.slice(2),
      ]),
    };
    const fresh = quoteLines(deeper);
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0]).toMatchObject({
      structureNumber: "MH-2",
      what: ["Depth 6.50' to 9.00'", expect.stringMatching(/^Wall /)],
      priceKept: false,
    });
    expect(changes.structures[0].newPrice).toBeGreaterThan(
      changes.structures[0].oldPrice,
    );
    const updated = applySheetChanges(current, fresh);
    const line = updated.find((entry) => entry.item === "MH-2");
    expect(line?.description).toContain("9.00' Deep");
    expect(line?.statusNote).toBe(IN_QUICK_BUILD_NOTE);
    expect(findSheetChanges(updated, fresh).structures).toEqual([]);
  });

  it("says so when the rim and inverts take the depth's place", () => {
    const current = quoteLines();
    const state = quickBuild();
    const rows = state.circular.rows ?? [];
    const finalized = {
      ...state,
      circular: section("CIRCULAR", [
        rows[0],
        { ...withRimAndInverts(rows[1]), quoteReady: true },
        ...rows.slice(2),
      ]),
    };
    const changes = findSheetChanges(current, quoteLines(finalized));
    expect(changes.structures[0].what[0]).toBe(
      "Rim 8.00 and low invert 0.00 in place of 6.50' deep",
    );
  });

  it("takes the drill sheet over once it is made", () => {
    const current = quoteLines();
    // The same structure, now as its saved drill sheet gives it.
    const sheet = { ...current[0], id: "from-sheet", statusNote: SHEET_ON_JOB_NOTE };
    const changes = findSheetChanges(current, [sheet]);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0]).toMatchObject({
      structureNumber: "MH-1",
      what: ["Drill sheet made"],
      priceKept: false,
      descriptionKept: false,
    });
    expect(changes.structures[0].newPrice).toBe(changes.structures[0].oldPrice);
    expect(changes.castings).toEqual([]);
    const updated = applySheetChanges(current, [sheet]);
    expect(updated[0].statusNote).toBe(SHEET_ON_JOB_NOTE);
    expect(updated[0].id).toBe(current[0].id);
    expect(isSavedSheetLine(updated[0])).toBe(true);
    // The line priced by depth has no sheet yet and stays as it is.
    expect(updated[1]).toEqual(current[1]);
    expect(findSheetChanges(updated, [sheet]).structures).toEqual([]);
  });

  it("keeps a price typed by hand on the quote", () => {
    const current = quoteLines().map((line) =>
      line.item === "MH-2" ? { ...line, unitPrice: "2000.00" } : line,
    );
    const state = quickBuild();
    const rows = state.circular.rows ?? [];
    const fresh = quoteLines({
      ...state,
      circular: section("CIRCULAR", [
        rows[0],
        { ...rows[1], depthFeet: "9" },
        ...rows.slice(2),
      ]),
    });
    const [change] = findSheetChanges(current, fresh).structures;
    expect(change.priceKept).toBe(true);
    expect(change.newPrice).toBe(2000);
  });

  it("takes the casting out of the count when the line is removed", () => {
    const current = quoteLines();
    const removed = removeLineWithCasting(current, current[1].id);
    expect(removed.structureNumber).toBe("MH-2");
    expect(removed.inGrid).toBe(true);
    expect(removed.castings).toMatchObject([{ oldQty: 2, newQty: 1 }]);
    expect(
      removedStructureNote("MH-2", removed.castings, removed.inGrid).info,
    ).toBe(
      "Removed MH-2 from this quote. 1040 Frame & Cover went from 2 to 1. It stays in the job's Quick Build.",
    );
  });
});
