"use client";

import type { Dispatch, SetStateAction } from "react";
import { CustomStructureQuoteTable } from "@/components/quotes/quote-form/custom-structure-quote-table";
import { formatQuoteCurrency } from "@/components/quotes/quote-utils";
import { normalizeDiscountPercent } from "@/lib/pricing/line-discount";
import type { CustomStructureCostItem } from "@/lib/quotes/types";
import type { TextMarks } from "@/lib/text-marks";
import {
  createDefaultCustomStructureRow,
  customStructureRowPrices,
  type CustomStructureRow,
  type CustomStructureRowField,
} from "@/components/quotes/quote-form/quote-form-utils";

/**
 * Body of the add-line modal for "Custom Structure": the structures are
 * typed into the quote's own item table, as they will print.
 */
export function AddCustomStructurePanel({
  jobId,
  quotePrintsDiscounts,
  customStructureRows,
  setCustomStructureRows,
  onOpenImport,
  customPasteOpen,
  setCustomPasteOpen,
  customPasteText,
  setCustomPasteText,
  customPasteError,
  setCustomPasteError,
  onPaste,
  updateCustomStructureRow,
  updateCustomStructureRowDescription,
  updateCustomStructureRowCostItems,
  duplicateCustomStructureRow,
  onCancel,
  onAdd,
}: {
  jobId: string;
  /** The quote prints its List Price / Disc % / Net Price table. */
  quotePrintsDiscounts: boolean;
  customStructureRows: CustomStructureRow[];
  setCustomStructureRows: Dispatch<SetStateAction<CustomStructureRow[]>>;
  onOpenImport: () => Promise<void>;
  customPasteOpen: boolean;
  setCustomPasteOpen: Dispatch<SetStateAction<boolean>>;
  customPasteText: string;
  setCustomPasteText: (value: string) => void;
  customPasteError: string | null;
  setCustomPasteError: (value: string | null) => void;
  onPaste: () => void;
  updateCustomStructureRow: (
    id: string,
    field: CustomStructureRowField,
    value: string,
  ) => void;
  updateCustomStructureRowDescription: (
    id: string,
    description: string,
    marks: TextMarks,
  ) => void;
  updateCustomStructureRowCostItems: (
    id: string,
    costItems: CustomStructureCostItem[],
  ) => void;
  duplicateCustomStructureRow: (id: string) => void;
  onCancel: () => void;
  onAdd: () => void;
}) {
  // A discount typed here prints the discount table too, so the popup does
  // not flip back to the standard table while its Disc % box is in use.
  const printsDiscounts =
    quotePrintsDiscounts ||
    customStructureRows.some(
      (row) => normalizeDiscountPercent(row.discountPercent) > 0,
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
        <h3 className="mr-auto text-sm font-semibold text-slate-900">
          Add Custom Structure
        </h3>
        {jobId ? (
          <button
            type="button"
            onClick={() => void onOpenImport()}
            className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
          >
            Import from job structures
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setCustomPasteOpen((current) => !current);
            setCustomPasteError(null);
          }}
          className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
        >
          Paste from Excel
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {customPasteOpen ? (
          <div className="rounded-md border border-slate-300 bg-slate-50 p-3">
            <p className="text-2xs font-medium text-slate-700">
              Paste cells from Excel, with the header row. Recognized
              columns: Structure #, Description, Qty, Unit Price, Weight,
              Yards.
            </p>
            <textarea
              rows={5}
              value={customPasteText}
              onChange={(event) => {
                setCustomPasteText(event.target.value);
                setCustomPasteError(null);
              }}
              placeholder={
                "Structure #\tDescription\tQty\tUnit Price\tWeight\tYards\nCS-1\tCustom 8'x12' valve vault\t2\t32500\t28500\t9.2"
              }
              className="mt-2 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-2xs text-slate-900"
            />
            {customPasteError ? (
              <p className="mt-2 text-2xs font-medium text-red-600">
                {customPasteError}
              </p>
            ) : null}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={onPaste}
                disabled={!customPasteText.trim()}
                className="rounded-md btn-main px-2.5 py-1 text-2xs font-semibold disabled:opacity-40"
              >
                Add pasted structures
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomPasteOpen(false);
                  setCustomPasteError(null);
                }}
                className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        <p className="text-3xs font-semibold uppercase tracking-wide text-slate-600">
          As it prints on the quote
        </p>
        <CustomStructureQuoteTable
          rows={customStructureRows}
          printsDiscounts={printsDiscounts}
          onFieldChange={updateCustomStructureRow}
          onDescriptionChange={updateCustomStructureRowDescription}
          onCostItemsChange={updateCustomStructureRowCostItems}
          onDuplicate={duplicateCustomStructureRow}
          onRemove={
            customStructureRows.length > 1
              ? (id) =>
                  setCustomStructureRows((current) =>
                    current.filter((entry) => entry.id !== id),
                  )
              : undefined
          }
        />
        <button
          type="button"
          onClick={() =>
            setCustomStructureRows((current) => [
              ...current,
              createDefaultCustomStructureRow(current),
            ])
          }
          className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
        >
          + Add another structure
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
        <p className="text-xs text-slate-600">
          Combined total:{" "}
          <span className="font-semibold text-slate-900">
            {formatQuoteCurrency(
              customStructureRows.reduce(
                (sum, row) => sum + customStructureRowPrices(row).total,
                0,
              ),
            )}
          </span>
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md btn-plain px-3 py-1.5 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="rounded-md btn-main px-3 py-1.5 text-xs font-semibold"
          >
            Add to Quote
          </button>
        </div>
      </div>
    </>
  );
}
