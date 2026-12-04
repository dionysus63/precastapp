import { describe, expect, it } from "vitest";

import { SHEET_ON_JOB_NOTE } from "@/lib/quotes/quote-from-sheets";
import {
  applySheetChanges,
  findSheetChanges,
  hasSheetChanges,
  isSavedSheetLine,
  removedStructureNote,
  removeLineWithCasting,
  renameSavedSheetLines,
  savedSheetLineNumbers,
  sheetChangesNotes,
} from "@/lib/quotes/quote-sheet-changes";
import { withoutSavedSheetLines } from "@/lib/quotes/saved-sheet-line";
import {
  formatRectStructureDescription,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import {
  formatStructureDescription,
  mergeWorkbookLineItems,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

function config(patch: Partial<QuoteStructureConfig> = {}): QuoteStructureConfig {
  return {
    templateId: "tmpl",
    templateName: "SCDPW 4' MH",
    diameterFeet: 4,
    castingProductId: "cover",
    rimElevation: 24.5,
    lowInvertElevation: 18.2,
    bootCount: 2,
    detailLevel: "DRILL_SHEET",
    penetrations: [],
    openings: [],
    wallHeightFeet: 4,
    totalPrice: 1236,
    ...patch,
  };
}

/** A structure line exactly as a saved sheet gives it. */
function sheetLine(
  number: string,
  structureConfig: QuoteStructureConfig,
  patch: Partial<EditableQuoteLineItem> = {},
): EditableQuoteLineItem {
  return {
    id: `line-${number}`,
    lineNumber: 0,
    type: "CONFIGURABLE_STRUCTURE",
    typeLabel: "Configurable Structure",
    item: number,
    description: formatStructureDescription(structureConfig),
    qty: "1",
    unit: "EA",
    unitPrice: (structureConfig.totalPrice ?? 0).toFixed(2),
    weight: "8874",
    yards: "",
    taxable: true,
    statusNote: SHEET_ON_JOB_NOTE,
    structureConfig,
    ...patch,
  };
}

function castingLine(
  productId: string,
  qty: number,
  patch: Partial<EditableQuoteLineItem> = {},
): EditableQuoteLineItem {
  return {
    id: `casting-${productId}`,
    lineNumber: 0,
    type: "STOCK_PRODUCT",
    typeLabel: "Stock Product",
    item: productId.toUpperCase(),
    description: `${productId} casting`,
    qty: String(qty),
    unit: "EA",
    unitPrice: "385",
    weight: "310",
    yards: "",
    taxable: true,
    productId,
    ...patch,
  };
}

function numbered(lines: EditableQuoteLineItem[]): EditableQuoteLineItem[] {
  return lines.map((line, index) => ({ ...line, lineNumber: index + 1 }));
}

const stock: EditableQuoteLineItem = {
  id: "stock",
  lineNumber: 0,
  type: "STOCK_PRODUCT",
  typeLabel: "Stock Product",
  item: "LP-8x4",
  description: "Leaching pool ring",
  qty: "2",
  unit: "EA",
  unitPrice: "410",
  weight: "",
  yards: "",
  taxable: true,
  productId: "ring",
};

describe("isSavedSheetLine", () => {
  it("is a structure line carrying the saved sheet note", () => {
    expect(isSavedSheetLine(sheetLine("MH-1", config()))).toBe(true);
    expect(
      isSavedSheetLine(
        sheetLine("MH-1", config(), {
          statusNote: "Drill sheet ready — create after award.",
        }),
      ),
    ).toBe(false);
    expect(isSavedSheetLine({ ...stock, statusNote: SHEET_ON_JOB_NOTE })).toBe(false);
  });

  it("lists the quote's sheet structure numbers once each, lower-cased", () => {
    expect(
      savedSheetLineNumbers([
        stock,
        sheetLine("MH-1", config()),
        sheetLine(" mh-1 ", config()),
        sheetLine("CB-2", config()),
      ]),
    ).toEqual(["mh-1", "cb-2"]);
  });
});

describe("findSheetChanges", () => {
  it("finds nothing when the quote's lines are what the sheets give", () => {
    const current = numbered([stock, sheetLine("MH-1", config()), castingLine("cover", 1)]);
    const fresh = [sheetLine("MH-1", config(), { id: "other-id" }), castingLine("cover", 1)];
    const changes = findSheetChanges(current, fresh);
    expect(changes).toEqual({ structures: [], castings: [] });
    expect(hasSheetChanges(changes)).toBe(false);
    expect(applySheetChanges(current, fresh)).toEqual(current);
  });

  it("names a changed rim, wall and price", () => {
    const current = numbered([sheetLine("MH-1", config()), castingLine("cover", 1)]);
    const after = config({ rimElevation: 25, wallHeightFeet: 4.5, totalPrice: 1328 });
    const changes = findSheetChanges(current, [sheetLine("mh-1", after)]);
    expect(changes.castings).toEqual([]);
    expect(changes.structures).toEqual([
      {
        lineId: "line-MH-1",
        structureNumber: "MH-1",
        what: ["Rim 24.50' to 25.00'", "Wall 4.00' to 4.50'"],
        oldPrice: 1236,
        sheetPrice: 1328,
        newPrice: 1328,
        priceKept: false,
        descriptionKept: false,
      },
    ]);
  });

  it("says the price list changed when only the price is different", () => {
    const current = numbered([sheetLine("MH-1", config())]);
    const changes = findSheetChanges(current, [
      sheetLine("MH-1", config({ totalPrice: 1300 })),
    ]);
    expect(changes.structures[0]).toMatchObject({
      what: ["Price on the price list"],
      oldPrice: 1236,
      newPrice: 1300,
    });
  });

  it("leaves alone a structure line that did not come from a sheet", () => {
    const workbookLine = sheetLine("MH-1", config(), {
      statusNote: "Drill sheet ready — create after award.",
    });
    const fresh = [sheetLine("MH-1", config({ rimElevation: 30, totalPrice: 2000 }))];
    expect(hasSheetChanges(findSheetChanges([workbookLine], fresh))).toBe(false);
  });

  it("leaves alone a sheet line whose sheet is not in the fresh lines", () => {
    const current = numbered([sheetLine("MH-9", config()), castingLine("cover", 1)]);
    const changes = findSheetChanges(current, []);
    expect(hasSheetChanges(changes)).toBe(false);
  });
});

describe("applySheetChanges", () => {
  it("takes the new description, price, weight and calculation", () => {
    const current = numbered([stock, sheetLine("MH-1", config()), castingLine("cover", 1)]);
    const after = config({ rimElevation: 25, wallHeightFeet: 4.5, totalPrice: 1328 });
    const fresh = [sheetLine("MH-1", after, { id: "fresh", weight: "9300" })];
    const updated = applySheetChanges(current, fresh);

    expect(updated.map((line) => line.id)).toEqual(["stock", "line-MH-1", "casting-cover"]);
    expect(updated[1]).toMatchObject({
      id: "line-MH-1",
      lineNumber: 2,
      description: formatStructureDescription(after),
      unitPrice: "1328.00",
      weight: "9300",
      structureConfig: after,
      statusNote: SHEET_ON_JOB_NOTE,
    });
    // Other lines are the same objects, untouched.
    expect(updated[0]).toBe(current[0]);
    expect(updated[2]).toBe(current[2]);
    // Taking the changes again changes nothing more.
    expect(hasSheetChanges(findSheetChanges(updated, fresh))).toBe(false);
    expect(applySheetChanges(updated, fresh)).toEqual(updated);
  });

  it("keeps a price typed by hand and says so", () => {
    const typed = sheetLine("MH-1", config(), { unitPrice: "1100.00", discountPercent: "5", discountTyped: true });
    const after = config({ rimElevation: 25, wallHeightFeet: 4.5, totalPrice: 1328 });
    const fresh = [sheetLine("MH-1", after)];

    const [change] = findSheetChanges([typed], fresh).structures;
    expect(change).toMatchObject({
      oldPrice: 1100,
      sheetPrice: 1328,
      newPrice: 1100,
      priceKept: true,
    });

    const [updated] = applySheetChanges([typed], fresh);
    expect(updated.unitPrice).toBe("1100.00");
    expect(updated.discountPercent).toBe("5");
    expect(updated.discountTyped).toBe(true);
    expect(updated.description).toBe(formatStructureDescription(after));
    expect(updated.structureConfig).toBe(after);
    // Still typed, but no longer a change to take.
    expect(hasSheetChanges(findSheetChanges([updated], fresh))).toBe(false);
  });

  it("keeps a typed price when only the description changed", () => {
    const typed = sheetLine("MH-1", config(), { unitPrice: "1100.00" });
    const after = config({ rimElevation: 24.6 });
    const [change] = findSheetChanges([typed], [sheetLine("MH-1", after)]).structures;
    expect(change.priceKept).toBe(false);
    expect(change.newPrice).toBe(1100);
    const [updated] = applySheetChanges([typed], [sheetLine("MH-1", after)]);
    expect(updated.unitPrice).toBe("1100.00");
  });

  it("keeps a description typed by hand, and still takes the price", () => {
    const typed = sheetLine("MH-1", config(), { description: "4' manhole, see detail 3" });
    const after = config({ rimElevation: 25, wallHeightFeet: 4.5, totalPrice: 1328 });
    const fresh = [sheetLine("MH-1", after)];
    expect(findSheetChanges([typed], fresh).structures[0]).toMatchObject({
      descriptionKept: true,
      priceKept: false,
      newPrice: 1328,
    });
    const [updated] = applySheetChanges([typed], fresh);
    expect(updated.description).toBe("4' manhole, see detail 3");
    expect(updated.unitPrice).toBe("1328.00");
    expect(hasSheetChanges(findSheetChanges([updated], fresh))).toBe(false);
  });

  it("moves a casting count when a structure's casting changes", () => {
    const current = numbered([
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config()),
      castingLine("cover", 2, { unitPrice: "350", discountPercent: "10" }),
    ]);
    const fresh = [
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config({ castingProductId: "grate" })),
      castingLine("cover", 1),
      castingLine("grate", 1, { id: "fresh-grate", unitPrice: "412.5" }),
    ];
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0]).toMatchObject({
      structureNumber: "MH-2",
      what: ["Casting"],
      oldPrice: 1236,
      newPrice: 1236,
    });
    expect(changes.castings).toEqual([
      { lineId: "casting-cover", productId: "cover", name: "cover casting", oldQty: 2, newQty: 1 },
      { lineId: null, productId: "grate", name: "grate casting", oldQty: 0, newQty: 1 },
    ]);

    const updated = applySheetChanges(current, fresh);
    expect(updated.map((line) => [line.lineNumber, line.item, line.qty])).toEqual([
      [1, "MH-1", "1"],
      [2, "MH-2", "1"],
      [3, "COVER", "1"],
      [4, "GRATE", "1"],
    ]);
    // The casting line already on the quote keeps its typed price.
    expect(updated[2]).toMatchObject({ unitPrice: "350", discountPercent: "10" });
    expect(updated[3]).toMatchObject({ productId: "grate", unitPrice: "412.5" });
    expect(hasSheetChanges(findSheetChanges(updated, fresh))).toBe(false);
  });

  it("applies only the difference, so a count changed by hand keeps its extra", () => {
    // Two structures use the cover, the office added one spare by hand.
    const current = numbered([
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config()),
      castingLine("cover", 3),
    ]);
    const fresh = [
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config({ castingProductId: "grate" })),
      castingLine("cover", 1),
      castingLine("grate", 1),
    ];
    const updated = applySheetChanges(current, fresh);
    expect(updated.find((line) => line.productId === "cover")?.qty).toBe("2");
  });

  it("takes a casting line off the quote when no structure uses it any more", () => {
    const current = numbered([sheetLine("MH-1", config()), castingLine("cover", 1), stock]);
    const fresh = [
      sheetLine("MH-1", config({ castingProductId: "grate" })),
      castingLine("grate", 1),
    ];
    expect(findSheetChanges(current, fresh).castings).toEqual([
      { lineId: "casting-cover", productId: "cover", name: "cover casting", oldQty: 1, newQty: 0 },
      { lineId: null, productId: "grate", name: "grate casting", oldQty: 0, newQty: 1 },
    ]);
    const updated = applySheetChanges(current, fresh);
    expect(updated.map((line) => [line.lineNumber, line.item])).toEqual([
      [1, "MH-1"],
      [2, "LP-8x4"],
      [3, "GRATE"],
    ]);
  });

  it("does not bring back a casting line the office removed", () => {
    // The casting is by others: its line was taken off the quote by hand.
    const current = numbered([sheetLine("MH-1", config()), sheetLine("MH-2", config())]);
    const fresh = [
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config({ rimElevation: 26, totalPrice: 1400 })),
      castingLine("cover", 2),
    ];
    const changes = findSheetChanges(current, fresh);
    expect(changes.castings).toEqual([]);
    expect(applySheetChanges(current, fresh).some((line) => line.productId === "cover")).toBe(false);
  });

  it("counts a structure's quantity on the quote for its casting", () => {
    const current = numbered([
      sheetLine("MH-1", config(), { qty: "3" }),
      castingLine("cover", 3),
    ]);
    const fresh = [
      sheetLine("MH-1", config({ castingProductId: "grate" })),
      castingLine("grate", 1),
    ];
    const updated = applySheetChanges(current, fresh);
    expect(updated.find((line) => line.productId === "cover")).toBeUndefined();
    expect(updated.find((line) => line.productId === "grate")?.qty).toBe("3");
    // The quantity typed on the structure line stays.
    expect(updated[0].qty).toBe("3");
  });

  it("follows a rectangular structure too", () => {
    const rect = (patch: Partial<RectQuoteStructureConfig> = {}): RectQuoteStructureConfig => ({
      shape: "RECTANGULAR",
      templateId: "cb",
      templateName: "Type A CB",
      insideLengthFeet: 4,
      insideWidthFeet: 2,
      castingProductId: "grate",
      rimElevation: 100,
      lowInvertElevation: 95,
      hasTopSlab: true,
      hasBaseSlab: true,
      baseAttached: true,
      detailLevel: "FULL",
      openings: [],
      wallHeightFeet: 4,
      totalPrice: 2100,
      ...patch,
    });
    const rectLine = (structure: RectQuoteStructureConfig): EditableQuoteLineItem => {
      const line = sheetLine("CB-1", config(), {
        description: formatRectStructureDescription(structure),
        unitPrice: (structure.totalPrice ?? 0).toFixed(2),
        rectStructureConfig: structure,
      });
      delete line.structureConfig;
      return line;
    };
    const after = rect({ lowInvertElevation: 94.5, wallHeightFeet: 4.5, totalPrice: 2250 });
    const changes = findSheetChanges([rectLine(rect())], [rectLine(after)]);
    expect(changes.structures[0]).toMatchObject({
      what: ["Low invert 95.00' to 94.50'", "Wall 4.00' to 4.50'"],
      oldPrice: 2100,
      newPrice: 2250,
    });
    const [updated] = applySheetChanges([rectLine(rect())], [rectLine(after)]);
    expect(updated.rectStructureConfig).toBe(after);
    expect(updated.structureConfig).toBeUndefined();
    expect(updated.description).toBe(formatRectStructureDescription(after));
  });
});

describe("sheetChangesNotes", () => {
  it("names the structures taken and what was kept", () => {
    const before = config();
    const after = config({ rimElevation: 25, wallHeightFeet: 4.5, totalPrice: 1328 });
    const current = numbered([
      sheetLine("MH-1", before),
      sheetLine("MH-2", before, { unitPrice: "1500.00" }),
      castingLine("cover", 2),
    ]);
    const fresh = [sheetLine("MH-1", after), sheetLine("MH-2", after)];
    const notes = sheetChangesNotes(findSheetChanges(current, fresh), "26-118");
    expect(notes.info).toBe(
      "Updated MH-1 and MH-2 from the drill sheets on 26-118. Nothing is saved on this quote until you save it.",
    );
    expect(notes.warnings).toEqual([
      "MH-2 keeps the price typed on this quote, $1,500.00. Its drill sheet now gives $1,328.00.",
    ]);
  });

  it("mentions the casting counts when they move", () => {
    const current = numbered([
      sheetLine("MH-1", config()),
      castingLine("cover", 1),
    ]);
    const fresh = [
      sheetLine("MH-1", config({ castingProductId: "grate" })),
      castingLine("grate", 1),
    ];
    expect(sheetChangesNotes(findSheetChanges(current, fresh), "")).toEqual({
      info: "Updated MH-1, with the casting counts, from the drill sheets. Nothing is saved on this quote until you save it.",
      warnings: [],
    });
  });

  it("says so when a casting comes in with no price", () => {
    const current = numbered([
      sheetLine("MH-1", config()),
      castingLine("cover", 1),
    ]);
    const fresh = [
      sheetLine("MH-1", config({ castingProductId: "grate" })),
      castingLine("grate", 1, { unitPrice: "0.00" }),
    ];
    expect(sheetChangesNotes(findSheetChanges(current, fresh), "").warnings).toEqual([
      "No price was found for grate casting. That line is at $0.00: type the price in.",
    ]);
  });
});

describe("renameSavedSheetLines", () => {
  it("gives a sheet line its sheet's new number, and no other line", () => {
    const workbookLine = sheetLine("MH-1", config(), {
      id: "workbook",
      statusNote: "Drill sheet ready — create after award.",
    });
    const lines = [sheetLine("mh-1", config()), workbookLine, stock];
    const renamed = renameSavedSheetLines(lines, [
      { from: "MH-1", to: "MH-1A" },
      { from: "MH-9", to: "MH-9" },
    ]);
    expect(renamed.map((line) => line.item)).toEqual(["MH-1A", "MH-1", "LP-8x4"]);
    expect(renameSavedSheetLines(lines, [{ from: "MH-1", to: "mh-1" }])).toBe(lines);
  });
});

describe("the structure workbooks and saved sheet lines", () => {
  const workbookConfig = config({ detailLevel: "QUOTE" });
  const workbookLine = sheetLine("CB-1", workbookConfig, {
    id: "workbook",
    statusNote: "Cut sheet required after award.",
  });

  it("are not handed the saved sheet lines", () => {
    expect(
      withoutSavedSheetLines([stock, sheetLine("MH-1", config()), workbookLine]),
    ).toEqual([stock, workbookLine]);
  });

  it("leave the saved sheet lines on the quote when a workbook is applied", () => {
    const existing = numbered([sheetLine("MH-1", config()), stock, workbookLine]);
    const fromWorkbook = [
      { ...workbookLine, unitPrice: "900.00" },
      // A workbook must never return one, and it is dropped if it does.
      sheetLine("MH-1", config({ totalPrice: 1 }), { id: "stale" }),
    ];
    const merged = mergeWorkbookLineItems(existing, fromWorkbook);
    expect(merged.map((line) => [line.lineNumber, line.item, line.unitPrice])).toEqual([
      [1, "MH-1", "1236.00"],
      [2, "LP-8x4", "410"],
      [3, "CB-1", "900.00"],
    ]);
    expect(isSavedSheetLine(merged[0])).toBe(true);
  });
});

describe("a casting supplied by others", () => {
  it("is named on the structure's line", () => {
    expect(formatStructureDescription(config({ castingByOthers: true }))).toBe(
      `${formatStructureDescription(config())} — Casting by others`,
    );
  });

  it("comes out of the count when a sheet's casting turns to by others", () => {
    const current = numbered([
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config()),
      castingLine("cover", 2),
    ]);
    const fresh = [
      sheetLine("MH-1", config()),
      sheetLine("MH-2", config({ castingByOthers: true })),
      castingLine("cover", 1),
    ];
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0]).toMatchObject({
      structureNumber: "MH-2",
      what: ["Casting now by others"],
    });
    expect(
      changes.castings.map((change) => [change.productId, change.oldQty, change.newQty]),
    ).toEqual([["cover", 2, 1]]);

    const updated = applySheetChanges(current, fresh);
    expect(updated[1].description).toContain("Casting by others");
    expect(updated[2].qty).toBe("1");
    expect(hasSheetChanges(findSheetChanges(updated, fresh))).toBe(false);
  });

  it("goes back in the count when we supply it again", () => {
    const current = numbered([
      sheetLine("MH-1", config({ castingByOthers: true })),
    ]);
    const fresh = [sheetLine("MH-1", config()), castingLine("cover", 1)];
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures[0].what).toEqual(["Casting now supplied by us"]);
    const updated = applySheetChanges(current, fresh);
    expect(updated.map((line) => [line.item, line.qty])).toEqual([
      ["MH-1", "1"],
      ["COVER", "1"],
    ]);
  });
});

describe("removeLineWithCasting", () => {
  const lines = numbered([
    stock,
    sheetLine("MH-1", config()),
    sheetLine("MH-2", config()),
    sheetLine("MH-3", config({ castingProductId: "grate" })),
    sheetLine("MH-4", config({ castingByOthers: true })),
    castingLine("cover", 2),
    castingLine("grate", 1),
  ]);

  it("lowers the casting count with the structure", () => {
    const result = removeLineWithCasting(lines, "line-MH-2");
    expect(result.lineItems.map((line) => [line.lineNumber, line.item, line.qty])).toEqual([
      [1, "LP-8x4", "2"],
      [2, "MH-1", "1"],
      [3, "MH-3", "1"],
      [4, "MH-4", "1"],
      [5, "COVER", "1"],
      [6, "GRATE", "1"],
    ]);
    expect(result.structureNumber).toBe("MH-2");
    expect(removedStructureNote("MH-2", result.castings).info).toBe(
      "Removed MH-2 from this quote. cover casting went from 2 to 1. Its drill sheet stays on the job.",
    );
  });

  it("takes the casting line off when it was the last structure using it", () => {
    const result = removeLineWithCasting(lines, "line-MH-3");
    expect(result.lineItems.map((line) => line.item)).toEqual([
      "LP-8x4",
      "MH-1",
      "MH-2",
      "MH-4",
      "COVER",
    ]);
    expect(removedStructureNote("MH-3", result.castings).info).toContain(
      "grate casting came off with it",
    );
  });

  it("leaves the counts alone for a casting by others, and for any other line", () => {
    const byOthers = removeLineWithCasting(lines, "line-MH-4");
    expect(byOthers.castings).toEqual([]);
    expect(byOthers.lineItems.find((line) => line.item === "COVER")?.qty).toBe("2");

    const stockRemoved = removeLineWithCasting(lines, "stock");
    expect(stockRemoved.castings).toEqual([]);
    expect(stockRemoved.structureNumber).toBeNull();
    expect(stockRemoved.lineItems).toHaveLength(lines.length - 1);

    // A workbook structure never put a casting on the quote.
    const workbook = numbered([
      sheetLine("CB-1", config(), { statusNote: "Cut sheet required after award." }),
      castingLine("cover", 1),
    ]);
    expect(removeLineWithCasting(workbook, "line-CB-1").lineItems[0].qty).toBe("1");
    expect(removeLineWithCasting(lines, "nope").lineItems).toBe(lines);
  });
});

describe("a structure with more than one casting", () => {
  const twoCovers = config({
    templateName: "8' Grease Trap",
    extraCastings: [{ castingProductId: "cover", byOthers: false }],
  });

  it("says how many castings the contractor supplies", () => {
    const plain = formatStructureDescription(twoCovers);
    expect(plain).not.toContain("by others");
    expect(
      formatStructureDescription({
        ...twoCovers,
        extraCastings: [{ castingProductId: "cover", byOthers: true }],
      }),
    ).toBe(`${plain} — 1 of 2 castings by others`);
    expect(
      formatStructureDescription({
        ...twoCovers,
        castingByOthers: true,
        extraCastings: [{ castingProductId: "cover", byOthers: true }],
      }),
    ).toBe(`${plain} — Castings by others`);
  });

  it("counts every casting we supply when a second one is added on the sheet", () => {
    const current = numbered([
      sheetLine("MH-1", config()),
      sheetLine("GT-1", config({ templateName: "8' Grease Trap" })),
      castingLine("cover", 2),
    ]);
    const fresh = [
      sheetLine("MH-1", config()),
      sheetLine("GT-1", twoCovers),
      castingLine("cover", 3),
    ];
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures.map((change) => [change.structureNumber, change.what])).toEqual([
      ["GT-1", ["Castings 1 to 2"]],
    ]);
    expect(
      changes.castings.map((change) => [change.productId, change.oldQty, change.newQty]),
    ).toEqual([["cover", 2, 3]]);

    const updated = applySheetChanges(current, fresh);
    expect(updated[2].qty).toBe("3");
    expect(hasSheetChanges(findSheetChanges(updated, fresh))).toBe(false);
  });

  it("moves the counts when the second casting changes to another one or to by others", () => {
    const current = numbered([sheetLine("GT-1", twoCovers), castingLine("cover", 2)]);
    const toGrate = [
      sheetLine(
        "GT-1",
        config({
          templateName: "8' Grease Trap",
          extraCastings: [{ castingProductId: "grate", byOthers: false }],
        }),
      ),
      castingLine("cover", 1),
      castingLine("grate", 1),
    ];
    const changes = findSheetChanges(current, toGrate);
    expect(changes.structures[0].what).toEqual(["Castings"]);
    expect(
      applySheetChanges(current, toGrate).map((line) => [line.item, line.qty]),
    ).toEqual([
      ["GT-1", "1"],
      ["COVER", "1"],
      ["GRATE", "1"],
    ]);

    const toOthers = [
      sheetLine(
        "GT-1",
        config({
          templateName: "8' Grease Trap",
          extraCastings: [{ castingProductId: "cover", byOthers: true }],
        }),
      ),
      castingLine("cover", 1),
    ];
    const updated = applySheetChanges(current, toOthers);
    expect(updated[0].description).toContain("1 of 2 castings by others");
    expect(updated[1].qty).toBe("1");
  });

  it("takes both castings out of the count when the structure is removed", () => {
    const lines = numbered([
      sheetLine("MH-1", config()),
      sheetLine("GT-1", twoCovers),
      sheetLine(
        "GT-2",
        config({
          extraCastings: [
            { castingProductId: "grate", byOthers: false },
            { castingProductId: "hatch", byOthers: true },
          ],
        }),
      ),
      castingLine("cover", 4),
      castingLine("grate", 1),
    ]);
    const same = removeLineWithCasting(lines, "line-GT-1");
    expect(same.lineItems.map((line) => [line.item, line.qty])).toEqual([
      ["MH-1", "1"],
      ["GT-2", "1"],
      ["COVER", "2"],
      ["GRATE", "1"],
    ]);
    expect(removedStructureNote("GT-1", same.castings).info).toBe(
      "Removed GT-1 from this quote. cover casting went from 4 to 2. Its drill sheet stays on the job.",
    );

    const mixed = removeLineWithCasting(lines, "line-GT-2");
    expect(mixed.lineItems.map((line) => [line.item, line.qty])).toEqual([
      ["MH-1", "1"],
      ["GT-1", "1"],
      ["COVER", "3"],
    ]);
    expect(removedStructureNote("GT-2", mixed.castings).info).toBe(
      "Removed GT-2 from this quote. cover casting went from 4 to 3. grate casting came off with it. Its drill sheet stays on the job.",
    );
  });
});
