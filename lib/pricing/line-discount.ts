import { Decimal } from "@/lib/decimal";
import {
  DISCOUNT_GROUP_KEYS,
  NO_DISCOUNT,
  emptyDiscountRateTable,
  priceAfterDiscount,
  type DiscountGroupKey,
  type DiscountRateTable,
  type DiscountRates,
} from "@/lib/pricing/discount-groups";

/**
 * Discounts on a quote line. A line carries a list price and a percentage
 * off; what is billed (and stored as the line's unit price) is the list price
 * less that percentage. The percentage starts as the standard discount of the
 * product's group and can be typed over on any line.
 *
 * Safe to import from both server and client modules.
 */

export const QUOTE_DISCOUNT_BASES = ["DELIVERED", "PICKUP"] as const;
export type QuoteDiscountBasis = (typeof QUOTE_DISCOUNT_BASES)[number];

export const QUOTE_DISCOUNT_BASIS_LABELS: Record<QuoteDiscountBasis, string> = {
  DELIVERED: "Delivered",
  PICKUP: "Picked Up",
};

/** F.O.B. of a quote priced delivered, unless its price list names another. */
export const DELIVERED_FOB = "Jobsite";
/** F.O.B. of a quote priced for pickup. */
export const PICKUP_FOB = "Our Yard";
/** The note line a quote priced for pickup carries. */
export const PICKUP_NOTE_TEXT = "Price is for material picked up";

/**
 * The F.O.B. a quote starts with: "Our Yard" when priced for pickup,
 * otherwise the price list's own wording, or "Jobsite" when it has none.
 */
export function fobForDiscountBasis(
  basis: QuoteDiscountBasis,
  priceListFob?: string | null,
): string {
  return basis === "PICKUP" ? PICKUP_FOB : priceListFob?.trim() || DELIVERED_FOB;
}

/**
 * The F.O.B. after the quote switches between delivered and picked up. A
 * standard wording (or a blank) follows the switch; anything the estimator
 * typed themselves is left alone.
 */
export function fobAfterDiscountBasisChange(
  currentFob: string,
  nextBasis: QuoteDiscountBasis,
  priceListFob?: string | null,
): string {
  const standard = [
    "",
    // What quotes started with before F.O.B. followed the basis.
    "factory",
    DELIVERED_FOB,
    PICKUP_FOB,
    priceListFob ?? "",
  ].map((wording) => wording.trim().toLowerCase());
  return standard.includes(currentFob.trim().toLowerCase())
    ? fobForDiscountBasis(nextBasis, priceListFob)
    : currentFob;
}

export function isQuoteDiscountBasis(value: unknown): value is QuoteDiscountBasis {
  return (
    typeof value === "string" &&
    (QUOTE_DISCOUNT_BASES as readonly string[]).includes(value)
  );
}

/** What the quote form needs to fill in a line's standard discount. */
export type QuoteDiscountPricing = {
  rates: DiscountRateTable;
  /**
   * The products of each group that has a discount. A product listed nowhere
   * gets none, so groups without a discount are left out to keep this small.
   */
  productIdsByGroup: Partial<Record<DiscountGroupKey, string[]>>;
  /**
   * The discounts of each structure template that has one, by template id.
   * A structure belongs to no product group: its template says what it is
   * discounted when delivered and when picked up. Missing = no template has
   * a discount. The boots of a round structure take `rates.BOOTS` instead.
   */
  templateRates?: Record<string, DiscountRates>;
};

/** No standard discounts at all: every line starts at list price. */
export function emptyQuoteDiscountPricing(): QuoteDiscountPricing {
  return {
    rates: emptyDiscountRateTable(),
    productIdsByGroup: {},
    templateRates: {},
  };
}

/** The part of a quote line that decides its standard discount. */
export type DiscountRuleLine = {
  productId?: string | null;
  /** A galley family total: stock precast, split into products on award. */
  galleyFamilyCode?: string | null;
  /** A ring priced by the ring builder: stock precast with no product row. */
  isDrainRing?: boolean;
  /**
   * The template of a structure line (a manhole, a catch basin). The line
   * takes that template's own discounts, whatever else it carries.
   */
  structureTemplateId?: string | null;
  /**
   * How much of a structure line's list price is its boots, from 0 to 1
   * (`structureBootsShare`). That part takes the Boots discount and the rest
   * the template's, so the line's one percentage is the two weighed by what
   * each is worth. Missing or 0 = the structure has no boots, or the quote
   * lists them on lines of their own.
   */
  bootsShare?: number | null;
  /**
   * A line that lists boots taken out of the structures' prices: it takes
   * the Boots discount, whatever else it carries.
   */
  isStructureBoot?: boolean;
};

/**
 * The template of a quote line's structure as its saved configuration names
 * it (`templateId`, round and rectangular alike); null for anything else.
 */
export function structureTemplateIdFromConfig(config: unknown): string | null {
  if (!config || typeof config !== "object") {
    return null;
  }
  const templateId = (config as { templateId?: unknown }).templateId;
  return typeof templateId === "string" && templateId !== "" ? templateId : null;
}

/**
 * How much of a structure line's list price is its boots, from 0 to 1, as
 * the line's saved configuration tells it (`bootsPrice`, which only a round
 * structure carries). `listPrice` is the line's own list price each, which
 * the estimator may have typed over; without one the configuration's own
 * total stands in.
 */
export function structureBootsShare(
  config: unknown,
  listPrice?: number | null,
): number {
  if (!config || typeof config !== "object") {
    return 0;
  }
  const { bootsPrice, totalPrice, bootsOnOwnLines } = config as {
    bootsPrice?: unknown;
    totalPrice?: unknown;
    bootsOnOwnLines?: unknown;
  };
  // On lines of their own the boots are not in this line's price at all.
  if (bootsOnOwnLines === true) {
    return 0;
  }
  if (typeof bootsPrice !== "number" || !Number.isFinite(bootsPrice) || bootsPrice <= 0) {
    return 0;
  }
  const whole =
    typeof listPrice === "number" && Number.isFinite(listPrice) && listPrice > 0
      ? listPrice
      : typeof totalPrice === "number" && Number.isFinite(totalPrice) && totalPrice > 0
        ? totalPrice
        : 0;
  if (whole <= 0) {
    return 0;
  }
  return Math.min(1, bootsPrice / whole);
}

/**
 * One percentage for a structure whose boots are discounted apart from the
 * rest of it: each percentage counts for its share of the list price, to two
 * decimals. A $2,000.00 manhole at 10% with $190.00 of boots at 0% is 9.13%
 * off its $2,190.00.
 */
export function blendStructureDiscount(
  structurePercent: number,
  bootsPercent: number,
  bootsShare: number | null | undefined,
): number {
  const share =
    typeof bootsShare === "number" && Number.isFinite(bootsShare)
      ? Math.min(1, Math.max(0, bootsShare))
      : 0;
  if (share === 0 || structurePercent === bootsPercent) {
    return structurePercent;
  }
  return new Decimal(structurePercent)
    .add(new Decimal(bootsPercent).sub(structurePercent).mul(share))
    .toDecimalPlaces(2)
    .toNumber();
}

export type DiscountRuleLookup = (
  line: DiscountRuleLine,
  basis: QuoteDiscountBasis,
) => number;

/**
 * The standard discount for a line, in percent. A structure takes the
 * discounts of its template, with the Boots discount on the part of its
 * price that is boots; a line of boots listed on their own takes the Boots
 * discount; a product, a galley family or a ring those of its group. Anything else (services, typed-in lines, custom structures)
 * gets none; a discount on those is typed on the line.
 */
export function createDiscountRuleLookup(
  pricing: QuoteDiscountPricing,
): DiscountRuleLookup {
  const groupByProductId = new Map<string, DiscountGroupKey>();
  for (const group of DISCOUNT_GROUP_KEYS) {
    for (const productId of pricing.productIdsByGroup[group] ?? []) {
      groupByProductId.set(productId, group);
    }
  }
  const templateRates = pricing.templateRates ?? {};
  return (line, basis) => {
    if (line.isStructureBoot) {
      const boots = pricing.rates.BOOTS ?? NO_DISCOUNT;
      return basis === "PICKUP" ? boots.pickupPercent : boots.deliveredPercent;
    }
    if (line.structureTemplateId) {
      const rates = Object.hasOwn(templateRates, line.structureTemplateId)
        ? templateRates[line.structureTemplateId]
        : undefined;
      const structurePercent = !rates
        ? 0
        : basis === "PICKUP"
          ? rates.pickupPercent
          : rates.deliveredPercent;
      const boots = pricing.rates.BOOTS ?? NO_DISCOUNT;
      return blendStructureDiscount(
        structurePercent,
        basis === "PICKUP" ? boots.pickupPercent : boots.deliveredPercent,
        line.bootsShare,
      );
    }
    const group = line.productId
      ? groupByProductId.get(line.productId)
      : line.galleyFamilyCode || line.isDrainRing
        ? "STOCK_PRECAST"
        : undefined;
    if (!group) {
      return 0;
    }
    const rates = pricing.rates[group];
    return basis === "PICKUP" ? rates.pickupPercent : rates.deliveredPercent;
  };
}

/**
 * A discount percentage as a clean number: blank, junk and negatives are no
 * discount, anything over 100 is 100, and at most two decimals are kept.
 */
export function normalizeDiscountPercent(
  value: number | string | null | undefined,
): number {
  if (value == null || value === "") {
    return 0;
  }
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseFloat(value.replace(/%/g, "").trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return new Decimal(Math.min(parsed, 100)).toDecimalPlaces(2).toNumber();
}

/** List price less the discount, to the cent: the price the line bills at. */
export function netUnitPrice(
  listPrice: number,
  discountPercent: number | string | null | undefined,
): number {
  const percent = normalizeDiscountPercent(discountPercent);
  if (percent === 0 || !Number.isFinite(listPrice)) {
    return listPrice;
  }
  return priceAfterDiscount(listPrice, percent).toNumber();
}

/** "10%", "12.5%"; blank for no discount. */
export function formatDiscountPercentLabel(
  discountPercent: number | string | null | undefined,
): string {
  const percent = normalizeDiscountPercent(discountPercent);
  return percent > 0 ? `${percent}%` : "";
}
