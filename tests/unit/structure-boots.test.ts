import { describe, expect, it } from "vitest";

import { emptyDiscountRateTable } from "@/lib/pricing/discount-groups";
import {
  blendStructureDiscount,
  createDiscountRuleLookup,
  netUnitPrice,
  structureBootsShare,
  type QuoteDiscountPricing,
} from "@/lib/pricing/line-discount";
import { quoteLineLoadPrice } from "@/lib/pricing/load-price";
import { SHEET_ON_JOB_NOTE } from "@/lib/quotes/quote-from-sheets";
import {
  applySheetChanges,
  findSheetChanges,
  hasSheetChanges,
} from "@/lib/quotes/quote-sheet-changes";
import {
  applyBootsPlacement,
  bootKeyFromConfigJson,
  bootLineConfigJson,
  bootLineDescription,
  bootLineKey,
  collectStructureBoots,
  placeStructureBoots,
  structureBoots,
  structureBootsTotal,
  type QuoteStructureBoot,
} from "@/lib/quotes/structure-boots";
import {
  formatStructureDescription,
  parseStructureConfigJson,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

const HDPE_12: QuoteStructureBoot = {
  label: '12" HDPE',
  model: "S106-12",
  qty: 2,
  unitPrice: 95,
};
const RCP_15: QuoteStructureBoot = {
  label: '15" RCP',
  model: null,
  qty: 1,
  unitPrice: 140,
};

/** A $2,000.00 manhole with two $95.00 boots: $2,190.00 with them in. */
function config(patch: Partial<QuoteStructureConfig> = {}): QuoteStructureConfig {
  return {
    templateId: "tpl-manhole",
    templateName: "4' MH",
    diameterFeet: 4,
    castingProductId: null,
    rimElevation: 24.5,
    lowInvertElevation: 18.2,
    bootCount: 2,
    detailLevel: "DRILL_SHEET",
    penetrations: [],
    openings: [],
    wallHeightFeet: 4,
    wallPrice: 2000,
    bootsPrice: 190,
    boots: [HDPE_12],
    totalPrice: 2190,
    ...patch,
  };
}

function structureLine(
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
    weight: "",
    yards: "",
    taxable: true,
    statusNote: SHEET_ON_JOB_NOTE,
    structureConfig,
    ...patch,
  };
}

function castingLine(): EditableQuoteLineItem {
  return {
    id: "casting",
    lineNumber: 0,
    type: "STOCK_PRODUCT",
    typeLabel: "Stock Product",
    item: "COVER",
    description: "Manhole frame and cover",
    qty: "2",
    unit: "EA",
    unitPrice: "310.00",
    weight: "",
    yards: "",
    taxable: true,
    productId: "cover",
  };
}

let nextId = 0;
const makeId = () => `new-${(nextId += 1)}`;

/** Templates at 10 delivered / 20 picked up; boots as given. */
function pricing(boots = { deliveredPercent: 0, pickupPercent: 0 }): QuoteDiscountPricing {
  const rates = emptyDiscountRateTable();
  rates.BOOTS = boots;
  return {
    rates,
    productIdsByGroup: {},
    templateRates: { "tpl-manhole": { deliveredPercent: 10, pickupPercent: 20 } },
  };
}

describe("the boots a structure's calculation lists", () => {
  it("counts equal boots together and leaves out one with no price", () => {
    expect(
      collectStructureBoots([
        { ...HDPE_12, qty: 1 },
        RCP_15,
        { ...HDPE_12, qty: 1 },
        { label: '8" PVC', model: null, qty: 1, unitPrice: 0 },
      ]),
    ).toEqual([HDPE_12, RCP_15]);
  });

  it("reads a line saved before boots were listed as one set at its boots price", () => {
    const old = config({ boots: undefined });
    expect(structureBoots(old)).toEqual([
      { label: "", model: null, qty: 1, unitPrice: 190 },
    ]);
    expect(structureBootsTotal(old)).toBe(190);
    expect(structureBoots(config({ boots: undefined, bootsPrice: 0 }))).toEqual([]);
  });

  it("names a boot by its pipe and model", () => {
    expect(bootLineDescription(HDPE_12)).toBe('12" HDPE Boot (S106-12)');
    expect(bootLineDescription(RCP_15)).toBe('15" RCP Boot');
    expect(bootLineKey(HDPE_12)).not.toBe(bootLineKey({ ...HDPE_12, unitPrice: 99 }));
  });

  it("survives the trip through the saved quote line", () => {
    const stored = JSON.parse(
      JSON.stringify({ ...config(), bootsOnOwnLines: true, totalPrice: 2000 }),
    );
    expect(parseStructureConfigJson(stored)).toMatchObject({
      boots: [HDPE_12],
      bootsOnOwnLines: true,
      totalPrice: 2000,
    });
    expect(parseStructureConfigJson(JSON.parse(JSON.stringify(config())))).not.toHaveProperty(
      "bootsOnOwnLines",
    );
    const key = bootLineKey(HDPE_12);
    expect(bootKeyFromConfigJson(bootLineConfigJson(key))).toBe(key);
    expect(bootKeyFromConfigJson(config())).toBeNull();
    expect(bootKeyFromConfigJson(null)).toBeNull();
  });
});

describe("boots in the structure's line", () => {
  it("weighs the two discounts by what each part is worth", () => {
    // $2,000.00 at 10% and $190.00 of boots at 0% on a $2,190.00 line.
    expect(structureBootsShare(config(), 2190)).toBeCloseTo(190 / 2190, 10);
    expect(blendStructureDiscount(10, 0, 190 / 2190)).toBe(9.13);
    expect(netUnitPrice(2190, 9.13)).toBe(1990.05);
  });

  it("is the template's discount when the two are the same or there are no boots", () => {
    expect(blendStructureDiscount(10, 10, 0.4)).toBe(10);
    expect(blendStructureDiscount(10, 0, 0)).toBe(10);
    expect(blendStructureDiscount(10, 0, null)).toBe(10);
    expect(structureBootsShare(config({ bootsPrice: 0, boots: [] }), 2000)).toBe(0);
    expect(structureBootsShare(null, 2000)).toBe(0);
  });

  it("takes the share of the price on the line, typed over or not", () => {
    expect(structureBootsShare(config(), 3800)).toBeCloseTo(0.05, 10);
    // No price on the line: the calculation's own total.
    expect(structureBootsShare(config(), null)).toBeCloseTo(190 / 2190, 10);
    expect(structureBootsShare(config(), 100)).toBe(1);
  });

  it("gives the line one standard discount, delivered and picked up", () => {
    const standard = createDiscountRuleLookup(pricing({ deliveredPercent: 0, pickupPercent: 5 }));
    const line = { structureTemplateId: "tpl-manhole", bootsShare: 190 / 2190 };
    expect(standard(line, "DELIVERED")).toBe(9.13);
    // 20 on the structure, 5 on the boots.
    expect(standard(line, "PICKUP")).toBe(18.7);
    // A rectangular structure, or a manhole with no boots.
    expect(standard({ structureTemplateId: "tpl-manhole" }, "DELIVERED")).toBe(10);
  });

  it("discounts the boots of a structure whose template has no discount", () => {
    const standard = createDiscountRuleLookup(pricing({ deliveredPercent: 10, pickupPercent: 10 }));
    expect(standard({ structureTemplateId: "tpl-plain", bootsShare: 0.5 }, "DELIVERED")).toBe(5);
  });

  it("bills a picked up load of a delivered quote at the pickup mix", () => {
    const standard = createDiscountRuleLookup(pricing());
    const price = quoteLineLoadPrice(
      {
        structureTemplateId: "tpl-manhole",
        bootsShare: 190 / 2190,
        unitPrice: 1990.05,
        listPrice: 2190,
        discountPercent: 9.13,
        discountTyped: false,
      },
      "DELIVERED",
      "PICKUP",
      standard,
    );
    // 20% on $2,000.00 and nothing on $190.00 is 18.26% of $2,190.00.
    expect(price.discountPercent).toBe(18.26);
    expect(price.unitPrice).toBe(1790.11);
  });
});

describe("boots on their own lines", () => {
  it("puts the boot lines under the last structure, above the castings", () => {
    const lines = [
      structureLine("MH-1", config()),
      structureLine("MH-2", config({ boots: undefined, bootsPrice: 0 })),
      castingLine(),
    ];
    const next = applyBootsPlacement(lines, true, makeId);
    expect(next.map((line) => line.item)).toEqual(["MH-1", "MH-2", "BOOT", "COVER"]);
  });

  it("takes the boots out of the structure's price and lists them under it", () => {
    const lines = [structureLine("MH-1", config()), castingLine()];
    const next = applyBootsPlacement(lines, true, makeId);

    expect(next.map((line) => line.item)).toEqual(["MH-1", "BOOT", "COVER"]);
    expect(next.map((line) => line.lineNumber)).toEqual([1, 2, 3]);
    expect(next[0].unitPrice).toBe("2000.00");
    expect(next[0].structureConfig).toMatchObject({
      bootsOnOwnLines: true,
      totalPrice: 2000,
      bootsPrice: 190,
      boots: [HDPE_12],
    });
    expect(next[1]).toMatchObject({
      type: "MISC",
      description: '12" HDPE Boot (S106-12)',
      qty: "2",
      unit: "EA",
      unitPrice: "95.00",
      bootKey: bootLineKey(HDPE_12),
    });
    // The quote adds up to what it did.
    expect(2000 + 2 * 95).toBe(2190);
  });

  it("counts a kind of boot across every structure and its quantity", () => {
    const lines = [
      structureLine("MH-1", config()),
      structureLine("MH-2", config({ boots: [HDPE_12, RCP_15], bootsPrice: 330, totalPrice: 2330 }), {
        qty: "3",
      }),
      castingLine(),
    ];
    const next = applyBootsPlacement(lines, true, makeId);
    expect(next.map((line) => [line.item, line.description.split(" Boot")[0], line.qty])).toEqual([
      ["MH-1", next[0].description, "1"],
      ["MH-2", next[1].description, "3"],
      ["BOOT", '12" HDPE', "8"],
      ["BOOT", '15" RCP', "3"],
      ["COVER", "Manhole frame and cover", "2"],
    ]);
    expect(next[1].unitPrice).toBe("2000.00");
  });

  it("changes nothing once the lines are as the box says", () => {
    const placed = applyBootsPlacement([structureLine("MH-1", config())], true, makeId);
    expect(applyBootsPlacement(placed, true, makeId)).toBe(placed);
    const inside = [structureLine("MH-1", config()), castingLine()];
    expect(applyBootsPlacement(inside, false, makeId)).toBe(inside);
  });

  it("puts everything back when the box is cleared", () => {
    const lines = [structureLine("MH-1", config()), castingLine()];
    const back = applyBootsPlacement(applyBootsPlacement(lines, true, makeId), false, makeId);
    expect(back.map((line) => line.item)).toEqual(["MH-1", "COVER"]);
    expect(back[0].unitPrice).toBe("2190.00");
    expect(back[0].structureConfig).toMatchObject({ totalPrice: 2190, bootsPrice: 190 });
    expect(back[0].structureConfig).not.toHaveProperty("bootsOnOwnLines");
  });

  it("moves a typed price by what the boots cost", () => {
    const typed = structureLine("MH-1", config(), { unitPrice: "2500.00" });
    const out = placeStructureBoots(typed, true);
    expect(out.unitPrice).toBe("2310.00");
    expect(placeStructureBoots(out, false).unitPrice).toBe("2500.00");
  });

  it("lets the standard discount follow, and keeps a typed one", () => {
    const saved = structureLine("MH-1", config(), { discountPercent: "9.13", discountTyped: false });
    expect(placeStructureBoots(saved, true).discountPercent).toBeUndefined();
    const typed = structureLine("MH-1", config(), { discountPercent: "15", discountTyped: true });
    expect(placeStructureBoots(typed, true).discountPercent).toBe("15");
  });

  it("keeps what was typed on a boot line and its count on the structures", () => {
    const placed = applyBootsPlacement([structureLine("MH-1", config())], true, makeId);
    const edited = placed.map((line) =>
      line.bootKey
        ? { ...line, unitPrice: "80.00", description: "Kor-N-Seal boot", qty: "5" }
        : line,
    );
    const next = applyBootsPlacement(edited, true, makeId);
    expect(next[1]).toMatchObject({
      unitPrice: "80.00",
      description: "Kor-N-Seal boot",
      qty: "2",
    });
  });

  it("follows the structures: more of them, one removed, a boot line deleted", () => {
    const placed = applyBootsPlacement([structureLine("MH-1", config())], true, makeId);
    const three = applyBootsPlacement(
      placed.map((line) => (line.item === "MH-1" ? { ...line, qty: "3" } : line)),
      true,
      makeId,
    );
    expect(three[1].qty).toBe("6");
    // The structure is taken off the quote: its boots go with it.
    expect(
      applyBootsPlacement(
        three.filter((line) => line.item !== "MH-1"),
        true,
        makeId,
      ),
    ).toEqual([]);
    // A boot line deleted by hand comes back: the boots are still owed.
    const again = applyBootsPlacement(
      three.filter((line) => !line.bootKey),
      true,
      makeId,
    );
    expect(again.map((line) => line.item)).toEqual(["MH-1", "BOOT"]);
  });

  it("leaves a structure with no boots, and a rectangular one, alone", () => {
    const none = structureLine("MH-9", config({ boots: [], bootsPrice: 0, totalPrice: 2000 }));
    const rect: EditableQuoteLineItem = {
      ...structureLine("CB-1", config()),
      structureConfig: null,
    };
    const lines = [none, rect];
    expect(applyBootsPlacement(lines, true, makeId)).toBe(lines);
  });

  it("takes the Boots discount on its own line and the template's on the structure", () => {
    const standard = createDiscountRuleLookup(pricing({ deliveredPercent: 0, pickupPercent: 5 }));
    const [structure, boots] = applyBootsPlacement(
      [structureLine("MH-1", config())],
      true,
      makeId,
    );
    expect(
      standard(
        {
          structureTemplateId: structure.structureConfig?.templateId,
          bootsShare: structureBootsShare(structure.structureConfig, 2000),
        },
        "DELIVERED",
      ),
    ).toBe(10);
    expect(standard({ isStructureBoot: Boolean(boots.bootKey) }, "DELIVERED")).toBe(0);
    expect(standard({ isStructureBoot: true }, "PICKUP")).toBe(5);
  });
});

describe("a drill sheet changed after its boots were put on their own lines", () => {
  const onQuote = () =>
    applyBootsPlacement([structureLine("MH-1", config())], true, makeId);

  it("shows nothing to update when the sheet is as it was", () => {
    // The sheet always comes with its boots in the price.
    const fresh = [structureLine("MH-1", config())];
    expect(hasSheetChanges(findSheetChanges(onQuote(), fresh))).toBe(false);
  });

  it("takes a new wall price without putting the boots back in", () => {
    const fresh = [structureLine("MH-1", config({ wallPrice: 2100, totalPrice: 2290 }))];
    const current = onQuote();
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toMatchObject([{ oldPrice: 2000, sheetPrice: 2100, newPrice: 2100 }]);
    const next = applyBootsPlacement(applySheetChanges(current, fresh), true, makeId);
    expect(next[0].unitPrice).toBe("2100.00");
    expect(next[0].structureConfig).toMatchObject({ bootsOnOwnLines: true, totalPrice: 2100 });
    expect(next[1].qty).toBe("2");
  });

  it("counts the boots again when the sheet gets another pipe", () => {
    const fresh = [
      structureLine(
        "MH-1",
        config({ boots: [HDPE_12, RCP_15], bootsPrice: 330, totalPrice: 2330 }),
      ),
    ];
    const current = onQuote();
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0].what).toContain("Boots");
    const next = applyBootsPlacement(applySheetChanges(current, fresh), true, makeId);
    expect(next.map((line) => [line.item, line.qty, line.unitPrice])).toEqual([
      ["MH-1", "1", "2000.00"],
      ["BOOT", "2", "95.00"],
      ["BOOT", "1", "140.00"],
    ]);
  });
});
