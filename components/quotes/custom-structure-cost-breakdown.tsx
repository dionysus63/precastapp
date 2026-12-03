"use client";

import {
  createDefaultCostItem,
  getCostItemExtendedTotal,
  sumCostBreakdown,
} from "@/lib/quotes/custom-structure";
import type { CustomStructureCostItem } from "@/lib/quotes/types";
import { formatQuoteCurrency, parseQuoteNumber } from "@/components/quotes/quote-utils";

const inputClassName =
  "block w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs text-slate-900";

const headerCellClassName =
  "border-b border-slate-300 bg-slate-50 px-1.5 py-1 text-left text-3xs font-semibold uppercase tracking-wide text-slate-600";

export type CustomStructureCostBreakdownProps = {
  items: CustomStructureCostItem[];
  onChange: (items: CustomStructureCostItem[]) => void;
};

/**
 * The cost lines of a custom structure, as a small grid. They never print:
 * their total is the structure's unit price on the quote.
 */
export function CustomStructureCostBreakdown({
  items,
  onChange,
}: CustomStructureCostBreakdownProps) {
  function updateItem(
    id: string,
    field: keyof Omit<CustomStructureCostItem, "id">,
    value: string,
  ) {
    onChange(
      items.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    );
  }

  return (
    <table
      className="w-auto border border-slate-300 bg-white text-xs text-slate-900"
      data-cost-lines
    >
      <thead>
        <tr>
          <th className={`${headerCellClassName} w-64`}>Item</th>
          <th className={`${headerCellClassName} w-16`}>Qty</th>
          <th className={`${headerCellClassName} w-24`}>Unit Cost</th>
          <th className={`${headerCellClassName} w-24`}>Extended</th>
          <th className={headerCellClassName}>
            <span className="sr-only">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => (
          <tr key={item.id}>
            <td className="px-1.5 py-0.5">
              <input
                type="text"
                value={item.label}
                onChange={(event) =>
                  updateItem(item.id, "label", event.target.value)
                }
                placeholder="Concrete, hatch, labor..."
                aria-label={`Cost line ${index + 1} item`}
                className={inputClassName}
              />
            </td>
            <td className="px-1.5 py-0.5">
              <input
                type="text"
                value={item.qty}
                onChange={(event) =>
                  updateItem(item.id, "qty", event.target.value)
                }
                aria-label={`Cost line ${index + 1} quantity`}
                className={inputClassName}
              />
            </td>
            <td className="px-1.5 py-0.5">
              <input
                type="text"
                value={item.unitCost}
                onChange={(event) =>
                  updateItem(item.id, "unitCost", event.target.value)
                }
                placeholder="0.00"
                aria-label={`Cost line ${index + 1} unit cost`}
                className={inputClassName}
              />
            </td>
            <td className="whitespace-nowrap px-1.5 py-0.5">
              {formatQuoteCurrency(getCostItemExtendedTotal(item))}
            </td>
            <td className="px-1.5 py-0.5">
              <button
                type="button"
                onClick={() =>
                  onChange(items.filter((entry) => entry.id !== item.id))
                }
                className="rounded btn-plain px-1.5 py-0.5 text-2xs font-semibold text-red-700"
              >
                Remove
              </button>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-slate-300 bg-slate-50">
          <td className="px-1.5 py-1">
            <button
              type="button"
              onClick={() => onChange([...items, createDefaultCostItem()])}
              className="rounded btn-plain px-2 py-0.5 text-2xs font-semibold"
            >
              + Cost line
            </button>
          </td>
          <td />
          <td className="px-1.5 py-1 text-3xs font-semibold uppercase tracking-wide text-slate-600">
            Total
          </td>
          <td className="whitespace-nowrap px-1.5 py-1 font-semibold">
            {formatQuoteCurrency(sumCostBreakdown(items))}
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

export function CustomStructureDetailBreakdown({
  items,
}: {
  items: CustomStructureCostItem[];
}) {
  if (!items.length) {
    return null;
  }

  return (
    <details className="mt-2 rounded-lg border border-amber-200 bg-amber-50/40">
      <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold text-amber-900">
        Internal cost breakdown ({items.length} line
        {items.length === 1 ? "" : "s"}) — not shown to customer
      </summary>
      <div className="border-t border-amber-200 px-3 py-2">
        <table className="min-w-full text-left text-2xs">
          <thead>
            <tr className="text-3xs uppercase tracking-wide text-amber-800/80">
              <th className="pb-1 font-semibold">Item</th>
              <th className="pb-1 font-semibold">Qty</th>
              <th className="pb-1 font-semibold">Unit Cost</th>
              <th className="pb-1 font-semibold">Extended</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-amber-100">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="py-1 text-amber-950">{item.label || "—"}</td>
                <td className="py-1 text-amber-950">{item.qty}</td>
                <td className="py-1 text-amber-950">
                  {formatQuoteCurrency(parseQuoteNumber(item.unitCost))}
                </td>
                <td className="py-1 font-medium text-amber-950">
                  {formatQuoteCurrency(getCostItemExtendedTotal(item))}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td
                colSpan={3}
                className="pt-2 text-right text-3xs font-semibold uppercase tracking-wide text-amber-800/80"
              >
                Total
              </td>
              <td className="pt-2 font-semibold text-amber-950">
                {formatQuoteCurrency(sumCostBreakdown(items))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </details>
  );
}
