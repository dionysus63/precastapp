import { describe, expect, it } from "vitest";
import { emptyDiscountRateTable } from "@/lib/pricing/discount-groups";
import {
  createDiscountRuleLookup,
  emptyQuoteDiscountPricing,
  structureTemplateIdFromConfig,
  type QuoteDiscountPricing,
} from "@/lib/pricing/line-discount";
import { quoteLineLoadPrice, type LoadPriceLine } from "@/lib/pricing/load-price";

/**
 * Stock precast 10 / 20 as the company has it, a manhole template at 5
 * delivered and 15 picked up, and a catch basin template discounted only
 * when picked up.
 */
function pricing(): QuoteDiscountPricing {
  const rates = emptyDiscountRateTable();
  rates.STOCK_PRECAST = { deliveredPercent: 10, pickupPercent: 20 };
  return {
    rates,
    productIdsByGroup: { STOCK_PRECAST: ["ring-4x8"] },
    templateRates: {
      "tpl-manhole": { deliveredPercent: 5, pickupPercent: 15 },
      "tpl-catch-basin": { deliveredPercent: 0, pickupPercent: 10 },
    },
  };
}

const standard = createDiscountRuleLookup(pricing());

/** A manhole quoted delivered: $2,000 list, the template's 5% off. */
function manholeLine(overrides: Partial<LoadPriceLine> = {}): LoadPriceLine {
  return {
    productId: null,
    structureTemplateId: "tpl-manhole",
    unitPrice: 1900,
    listPrice: 2000,
    discountPercent: 5,
    discountTyped: false,
    ...overrides,
  };
}

describe("the standard discount of a structure line", () => {
  it("is the template's discount for the way the quote is priced", () => {
    expect(standard({ structureTemplateId: "tpl-manhole" }, "DELIVERED")).toBe(5);
    expect(standard({ structureTemplateId: "tpl-manhole" }, "PICKUP")).toBe(15);
    expect(standard({ structureTemplateId: "tpl-catch-basin" }, "DELIVERED")).toBe(0);
    expect(standard({ structureTemplateId: "tpl-catch-basin" }, "PICKUP")).toBe(10);
  });

  it("is nothing for a template with no discount", () => {
    expect(standard({ structureTemplateId: "tpl-other" }, "DELIVERED")).toBe(0);
    expect(standard({ structureTemplateId: "tpl-other" }, "PICKUP")).toBe(0);
  });

  it("never falls back on a product group", () => {
    // A structure line that also names a stock precast product still takes
    // its template's discount, and none when the template has none.
    expect(
      standard({ structureTemplateId: "tpl-manhole", productId: "ring-4x8" }, "DELIVERED"),
    ).toBe(5);
    expect(
      standard({ structureTemplateId: "tpl-other", productId: "ring-4x8" }, "PICKUP"),
    ).toBe(0);
  });

  it("leaves product lines on their group's discount", () => {
    expect(standard({ productId: "ring-4x8" }, "DELIVERED")).toBe(10);
    expect(standard({ productId: "ring-4x8", structureTemplateId: null }, "PICKUP")).toBe(20);
  });

  it("is nothing when no template discounts were loaded", () => {
    const none = createDiscountRuleLookup(emptyQuoteDiscountPricing());
    expect(none({ structureTemplateId: "tpl-manhole" }, "PICKUP")).toBe(0);
    const { templateRates: _omitted, ...withoutTemplates } = pricing();
    const older = createDiscountRuleLookup(withoutTemplates);
    expect(older({ structureTemplateId: "tpl-manhole" }, "PICKUP")).toBe(0);
  });

  it("does not take a name every object has for a template", () => {
    expect(standard({ structureTemplateId: "toString" }, "DELIVERED")).toBe(0);
    expect(standard({ structureTemplateId: "constructor" }, "PICKUP")).toBe(0);
  });
});

describe("the template a saved structure line names", () => {
  it("reads the template id of a round or rectangular configuration", () => {
    expect(structureTemplateIdFromConfig({ templateId: "tpl-manhole", wallHeightFeet: 6 })).toBe(
      "tpl-manhole",
    );
  });

  it("is nothing for a line without a structure", () => {
    expect(structureTemplateIdFromConfig(null)).toBeNull();
    expect(structureTemplateIdFromConfig(undefined)).toBeNull();
    expect(structureTemplateIdFromConfig("tpl-manhole")).toBeNull();
    expect(structureTemplateIdFromConfig({})).toBeNull();
    expect(structureTemplateIdFromConfig({ templateId: "" })).toBeNull();
    expect(structureTemplateIdFromConfig({ templateId: 12 })).toBeNull();
  });
});

describe("what a structure bills at on a load", () => {
  it("bills as quoted when it leaves the way it was quoted", () => {
    expect(quoteLineLoadPrice(manholeLine(), "DELIVERED", "DELIVERED", standard)).toEqual({
      unitPrice: 1900,
      listPrice: 2000,
      discountPercent: 5,
      repriced: false,
    });
  });

  it("takes the template's picked up discount when a delivered quote is picked up", () => {
    expect(quoteLineLoadPrice(manholeLine(), "DELIVERED", "PICKUP", standard)).toEqual({
      unitPrice: 1700,
      listPrice: 2000,
      discountPercent: 15,
      repriced: true,
    });
  });

  it("takes the template's delivered discount when a pickup quote is delivered", () => {
    const line = manholeLine({ unitPrice: 1700, discountPercent: 15 });
    expect(quoteLineLoadPrice(line, "PICKUP", "DELIVERED", standard)).toEqual({
      unitPrice: 1900,
      listPrice: 2000,
      discountPercent: 5,
      repriced: true,
    });
  });

  it("keeps a discount typed on the quote on every load", () => {
    const awarded = manholeLine({ unitPrice: 1600, discountPercent: 20, discountTyped: true });
    expect(quoteLineLoadPrice(awarded, "DELIVERED", "PICKUP", standard)).toEqual({
      unitPrice: 1600,
      listPrice: 2000,
      discountPercent: 20,
      repriced: false,
    });
  });

  it("leaves a structure quoted before its template had discounts at the quoted price", () => {
    // No list price on the line although the template discounts a delivered
    // quote: it was priced before the discounts existed.
    const old = manholeLine({ unitPrice: 2000, listPrice: null, discountPercent: null });
    expect(quoteLineLoadPrice(old, "DELIVERED", "PICKUP", standard)).toEqual({
      unitPrice: 2000,
      listPrice: null,
      discountPercent: null,
      repriced: false,
    });
  });

  it("discounts a pickup load of a template that is only discounted picked up", () => {
    const catchBasin: LoadPriceLine = {
      productId: null,
      structureTemplateId: "tpl-catch-basin",
      unitPrice: 1500,
      listPrice: null,
      discountPercent: null,
      discountTyped: false,
    };
    expect(quoteLineLoadPrice(catchBasin, "DELIVERED", "PICKUP", standard)).toEqual({
      unitPrice: 1350,
      listPrice: 1500,
      discountPercent: 10,
      repriced: true,
    });
    expect(quoteLineLoadPrice(catchBasin, "DELIVERED", "DELIVERED", standard)).toEqual({
      unitPrice: 1500,
      listPrice: null,
      discountPercent: null,
      repriced: false,
    });
  });

  it("bills a structure of a template without discounts as quoted either way", () => {
    const plain = manholeLine({
      structureTemplateId: "tpl-other",
      unitPrice: 2000,
      listPrice: null,
      discountPercent: null,
    });
    expect(quoteLineLoadPrice(plain, "DELIVERED", "PICKUP", standard).unitPrice).toBe(2000);
    expect(quoteLineLoadPrice(plain, "PICKUP", "DELIVERED", standard).repriced).toBe(false);
  });
});
