import { describe, expect, it } from "vitest";

import {
  addOneOffPriceTotals,
  formatOneOffPrice,
  oneOffPriceTotals,
  oneOffRowPrices,
  type OneOffPrices,
} from "@/lib/quotes/one-off-prices";

const prices: OneOffPrices = {
  priceListName: "Standard 2026",
  castingPrices: { cover: 385, grate: 412.5, free: 0 },
};

describe("oneOffRowPrices", () => {
  it("gives the structure's price and its casting's list price", () => {
    expect(
      oneOffRowPrices({ castingProductId: "cover" }, { unitPrice: 1236 }, prices),
    ).toEqual({
      structure: 1236,
      casting: 385,
      castingUnpriced: false,
      castingByOthers: false,
      structureUnpriced: false,
      castingCount: 1,
    });
  });

  it("shows the casting's price before the structure calculates", () => {
    expect(
      oneOffRowPrices({ castingProductId: "grate" }, { unitPrice: null }, prices),
    ).toEqual({
      structure: null,
      casting: 412.5,
      castingUnpriced: false,
      castingByOthers: false,
      structureUnpriced: false,
      castingCount: 1,
    });
    expect(oneOffRowPrices({ castingProductId: "grate" }, undefined, prices).casting).toBe(412.5);
  });

  it("flags a casting the price list does not have, or has at nothing", () => {
    expect(
      oneOffRowPrices({ castingProductId: "unknown" }, { unitPrice: 900 }, prices),
    ).toMatchObject({ casting: null, castingUnpriced: true });
    expect(
      oneOffRowPrices({ castingProductId: "free" }, { unitPrice: 900 }, prices),
    ).toMatchObject({ casting: null, castingUnpriced: true });
  });

  it("gives a casting by others no price and does not call it unpriced", () => {
    expect(
      oneOffRowPrices(
        { castingProductId: "cover", castingByOthers: true },
        { unitPrice: 1236 },
        prices,
      ),
    ).toEqual({
      structure: 1236,
      casting: null,
      castingUnpriced: false,
      castingByOthers: true,
      structureUnpriced: false,
      castingCount: 0,
    });
    // Nothing picked: nothing is "by others".
    expect(
      oneOffRowPrices({ castingProductId: "", castingByOthers: true }, undefined, prices)
        .castingByOthers,
    ).toBe(false);
    expect(
      oneOffPriceTotals(
        [
          { castingProductId: "cover" },
          { castingProductId: "cover", castingByOthers: true },
        ],
        [{ unitPrice: 1000 }, { unitPrice: 1000 }],
        prices,
      ),
    ).toMatchObject({ structures: 2000, castings: 385, total: 2385, unpriced: 0 });
  });

  it("does not flag a row with no casting picked", () => {
    expect(
      oneOffRowPrices({ castingProductId: " " }, { unitPrice: 900 }, prices),
    ).toMatchObject({ casting: null, castingUnpriced: false });
  });

  it("flags a structure that calculates but has no price on the list", () => {
    expect(
      oneOffRowPrices({ castingProductId: "cover" }, { unitPrice: 0 }, prices),
    ).toMatchObject({ structure: null, structureUnpriced: true });
  });
});

describe("a structure with more than one casting", () => {
  it("adds up the castings we supply", () => {
    expect(
      oneOffRowPrices(
        {
          castingProductId: "cover",
          extraCastings: [
            { castingProductId: "cover", byOthers: false },
            { castingProductId: "grate", byOthers: true },
          ],
        },
        { unitPrice: 2480 },
        prices,
      ),
    ).toEqual({
      structure: 2480,
      casting: 770,
      castingUnpriced: false,
      castingByOthers: false,
      castingCount: 2,
      structureUnpriced: false,
    });
  });

  it("says Others only when the contractor supplies every one", () => {
    expect(
      oneOffRowPrices(
        {
          castingProductId: "cover",
          castingByOthers: true,
          extraCastings: [{ castingProductId: "grate", byOthers: true }],
        },
        { unitPrice: 2480 },
        prices,
      ),
    ).toMatchObject({ casting: null, castingByOthers: true, castingUnpriced: false });
    expect(
      oneOffRowPrices(
        {
          castingProductId: "cover",
          castingByOthers: true,
          extraCastings: [{ castingProductId: "grate", byOthers: false }],
        },
        { unitPrice: 2480 },
        prices,
      ),
    ).toMatchObject({ casting: 412.5, castingByOthers: false, castingCount: 1 });
  });

  it("flags a second casting with no price and still adds the priced one", () => {
    expect(
      oneOffRowPrices(
        {
          castingProductId: "cover",
          extraCastings: [{ castingProductId: "unknown", byOthers: false }],
        },
        { unitPrice: 2480 },
        prices,
      ),
    ).toMatchObject({ casting: 385, castingUnpriced: true, castingCount: 2 });
  });

  it("counts both castings in the totals under the grid", () => {
    const totals = oneOffPriceTotals(
      [
        { castingProductId: "cover" },
        {
          castingProductId: "cover",
          extraCastings: [{ castingProductId: "cover", byOthers: false }],
        },
      ],
      [{ unitPrice: 1000 }, { unitPrice: 2000 }],
      prices,
    );
    expect(totals).toMatchObject({ structures: 3000, castings: 1155, total: 4155 });
  });
});

describe("oneOffPriceTotals", () => {
  it("adds up the rows that calculate, each with its casting", () => {
    const totals = oneOffPriceTotals(
      [
        { castingProductId: "cover" },
        { castingProductId: "cover" },
        { castingProductId: "grate" },
      ],
      [{ unitPrice: 1236 }, { unitPrice: 1144 }, { unitPrice: 1236.1 }],
      prices,
    );
    expect(totals).toEqual({
      structures: 3616.1,
      castings: 1182.5,
      total: 4798.6,
      counted: 3,
      waiting: 0,
      unpriced: 0,
    });
  });

  it("leaves out a row that does not calculate yet, casting included", () => {
    const totals = oneOffPriceTotals(
      [{ castingProductId: "cover" }, { castingProductId: "grate" }],
      [{ unitPrice: 1000 }, { unitPrice: null }],
      prices,
    );
    expect(totals).toMatchObject({
      structures: 1000,
      castings: 385,
      total: 1385,
      counted: 1,
      waiting: 1,
    });
  });

  it("counts a row with a missing price at nothing and says how many", () => {
    const totals = oneOffPriceTotals(
      [{ castingProductId: "unknown" }, { castingProductId: "cover" }],
      [{ unitPrice: 800 }, { unitPrice: 0 }],
      prices,
    );
    expect(totals).toMatchObject({
      structures: 800,
      castings: 385,
      total: 1185,
      counted: 2,
      unpriced: 2,
    });
  });

  it("is all zero for an empty grid", () => {
    expect(oneOffPriceTotals([], [], prices)).toEqual({
      structures: 0,
      castings: 0,
      total: 0,
      counted: 0,
      waiting: 0,
      unpriced: 0,
    });
  });

  it("keeps cents exact over many rows", () => {
    const rows = Array.from({ length: 30 }, () => ({ castingProductId: "" }));
    const results = rows.map(() => ({ unitPrice: 0.1 }));
    expect(oneOffPriceTotals(rows, results, prices).total).toBe(3);
  });
});

describe("addOneOffPriceTotals", () => {
  it("adds the circular and rectangular grids together", () => {
    const circular = oneOffPriceTotals(
      [{ castingProductId: "cover" }],
      [{ unitPrice: 1236 }],
      prices,
    );
    const rect = oneOffPriceTotals(
      [{ castingProductId: "grate" }, { castingProductId: "grate" }],
      [{ unitPrice: 2100.25 }, { unitPrice: null }],
      prices,
    );
    expect(addOneOffPriceTotals(circular, rect)).toEqual({
      structures: 3336.25,
      castings: 797.5,
      total: 4133.75,
      counted: 2,
      waiting: 1,
      unpriced: 0,
    });
  });
});

describe("formatOneOffPrice", () => {
  it("prints dollars and cents", () => {
    expect(formatOneOffPrice(1236)).toBe("$1,236.00");
    expect(formatOneOffPrice(0)).toBe("$0.00");
    expect(formatOneOffPrice(12345.5)).toBe("$12,345.50");
  });
});
