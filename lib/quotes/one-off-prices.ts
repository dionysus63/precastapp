// Prices shown in the Quick Build grids: each structure's price, its
// casting's list price, and the totals under the grid. Pure, so the rules
// are unit-testable; the database side is in one-off-prices-load.ts.
//
// The structure price is the one the row's calculation already works out
// (the same number a quote line for the structure gets). The casting price
// is its list price, before any discount the quote applies.

import {
  allStructureCastings,
  suppliedCastingIds,
} from "@/lib/structure-castings";
import type {
  OneOffRow,
  OneOffRowResult,
} from "@/lib/quotes/one-off-drill-sheets";

/**
 * What an account that may see quote prices gets with the Quick Build grids.
 * Accounts without it get null and the grid shows no prices.
 */
export type OneOffPrices = {
  /** The price list the prices are read from. */
  priceListName: string;
  /** List price by casting product id. A casting not listed has no price. */
  castingPrices: Record<string, number>;
};

/** What a structure was priced at on the quote that was won. */
export type QuotedPrice = {
  /** List price, boots in, before any discount. */
  amount: number;
  quoteNumber: string;
};

export type OneOffRowPrices = {
  /** Null until the row calculates. */
  structure: number | null;
  /**
   * The structure's castings that we supply, added up. Null when no casting
   * is picked or none of them has a price.
   */
  casting: number | null;
  /** A casting we supply has no price on the price list. */
  castingUnpriced: boolean;
  /** The contractor supplies every casting, so there is no price here. */
  castingByOthers: boolean;
  /** How many castings the price covers (the ones we supply). */
  castingCount: number;
  /** The row calculates but the price list gives the structure no price. */
  structureUnpriced: boolean;
};

function priced(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** One structure's prices as the grid shows them. */
export function oneOffRowPrices(
  row: Pick<
    OneOffRow,
    "castingProductId" | "castingByOthers" | "extraCastings"
  >,
  result: Pick<OneOffRowResult, "unitPrice"> | undefined,
  prices: OneOffPrices,
): OneOffRowPrices {
  const calculated = result?.unitPrice != null;
  const structure = priced(result?.unitPrice) ? result.unitPrice : null;
  const castings = allStructureCastings(
    row.castingProductId,
    row.castingByOthers,
    row.extraCastings,
  );
  const ours = suppliedCastingIds(castings);
  const listed = ours.map((id) => prices.castingPrices[id]);
  const pricedOnes = listed.filter(priced);
  const casting =
    pricedOnes.length > 0
      ? Math.round(pricedOnes.reduce((sum, price) => sum + price, 0) * 100) /
        100
      : null;
  return {
    structure,
    casting,
    castingByOthers: castings.length > 0 && ours.length === 0,
    castingUnpriced: pricedOnes.length < ours.length,
    castingCount: ours.length,
    structureUnpriced: calculated && structure == null,
  };
}

export type OneOffPriceTotals = {
  structures: number;
  castings: number;
  total: number;
  /** Structures in the total: the rows that calculate. */
  counted: number;
  /** Rows not in the total yet because they do not calculate. */
  waiting: number;
  /** Counted rows whose structure or casting has no price on the list. */
  unpriced: number;
};

/**
 * The totals under a grid. Only rows that calculate count, each with its
 * casting, so the total never mixes in half-typed structures.
 */
export function oneOffPriceTotals(
  rows: Pick<
    OneOffRow,
    "castingProductId" | "castingByOthers" | "extraCastings"
  >[],
  results: (Pick<OneOffRowResult, "unitPrice"> | undefined)[],
  prices: OneOffPrices,
): OneOffPriceTotals {
  const totals: OneOffPriceTotals = {
    structures: 0,
    castings: 0,
    total: 0,
    counted: 0,
    waiting: 0,
    unpriced: 0,
  };
  rows.forEach((row, index) => {
    const result = results[index];
    if (result?.unitPrice == null) {
      totals.waiting += 1;
      return;
    }
    const rowPrices = oneOffRowPrices(row, result, prices);
    totals.counted += 1;
    totals.structures += rowPrices.structure ?? 0;
    totals.castings += rowPrices.casting ?? 0;
    if (rowPrices.structureUnpriced || rowPrices.castingUnpriced) {
      totals.unpriced += 1;
    }
  });
  // Cents, so a long column of prices does not drift.
  totals.structures = Math.round(totals.structures * 100) / 100;
  totals.castings = Math.round(totals.castings * 100) / 100;
  totals.total = Math.round((totals.structures + totals.castings) * 100) / 100;
  return totals;
}

/** Adds the totals of the two grids when both are on the page. */
export function addOneOffPriceTotals(
  first: OneOffPriceTotals,
  second: OneOffPriceTotals,
): OneOffPriceTotals {
  const structures = Math.round((first.structures + second.structures) * 100) / 100;
  const castings = Math.round((first.castings + second.castings) * 100) / 100;
  return {
    structures,
    castings,
    total: Math.round((structures + castings) * 100) / 100,
    counted: first.counted + second.counted,
    waiting: first.waiting + second.waiting,
    unpriced: first.unpriced + second.unpriced,
  };
}

const moneyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** "$1,236.00" */
export function formatOneOffPrice(value: number): string {
  return moneyFormat.format(value);
}
