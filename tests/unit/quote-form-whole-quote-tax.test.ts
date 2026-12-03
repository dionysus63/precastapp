import { describe, expect, it } from "vitest";
import {
  calculateQuoteTotals,
  type EditableQuoteLineItem,
} from "@/components/quotes/quote-utils";
import { buildQuoteLineItemsInput } from "@/components/quotes/quote-form/quote-form-utils";

/**
 * The quote form has no per-line tax choice: the quote's one tax rate applies
 * to every billable line, whatever flag a line carries from its product, a
 * service option or an older save.
 */
function line(overrides: Partial<EditableQuoteLineItem>): EditableQuoteLineItem {
  return {
    id: "line-1",
    lineNumber: 1,
    type: "STOCK_PRODUCT",
    typeLabel: "Stock Product",
    item: "R4X8",
    description: "Ring",
    qty: "2",
    unit: "EA",
    unitPrice: "1000",
    discountPercent: "",
    weight: "",
    yards: "",
    taxable: true,
    ...overrides,
  };
}

const lines = [
  line({}),
  line({
    id: "line-2",
    lineNumber: 2,
    type: "SERVICE",
    typeLabel: "Service",
    item: "Delivery",
    description: "Delivery, 2 loads",
    unitPrice: "325",
    taxable: false,
  }),
  line({
    id: "line-3",
    lineNumber: 3,
    type: "NOTE",
    typeLabel: "Note",
    item: "",
    description: "Castings by others.",
    qty: "1",
    unitPrice: "0",
    taxable: false,
  }),
];

describe("the quote form taxes the whole quote at its one rate", () => {
  it("totals every billable line as taxable", () => {
    const totals = calculateQuoteTotals(lines, 8.625);
    expect(totals.subtotal).toBe(2650);
    expect(totals.taxableAmount).toBe(2650);
    // 2650 x 8.625%, not just the 2000 of the line flagged taxable.
    expect(totals.salesTax).toBe(228.56);
    expect(totals.total).toBe(2878.56);
  });

  it("saves every billable line as taxable and leaves layout rows alone", () => {
    const saved = buildQuoteLineItemsInput(lines);
    expect(saved.map((entry) => entry.taxable)).toEqual([true, true, false]);
  });

  it("charges no tax at a zero rate (a tax exempt quote)", () => {
    const totals = calculateQuoteTotals(lines, 0);
    expect(totals.salesTax).toBe(0);
    expect(totals.total).toBe(2650);
  });
});
