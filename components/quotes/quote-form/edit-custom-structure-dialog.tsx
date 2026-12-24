"use client";

import { CustomStructureQuoteTable } from "@/components/quotes/quote-form/custom-structure-quote-table";
import type { CustomStructureCostItem } from "@/lib/quotes/types";
import type { TextMarks } from "@/lib/text-marks";
import type {
  CustomStructureRow,
  CustomStructureRowField,
} from "@/components/quotes/quote-form/quote-form-utils";

/**
 * "Edit Custom Structure" dialog for a custom structure line already on the
 * quote: the same table the structure was added in.
 */
export function EditCustomStructureDialog({
  draft,
  printsDiscounts,
  onFieldChange,
  onDescriptionChange,
  onCostItemsChange,
  onCancel,
  onSave,
}: {
  draft: CustomStructureRow;
  /** The quote prints its List Price / Disc % / Net Price table. */
  printsDiscounts: boolean;
  onFieldChange: (field: CustomStructureRowField, value: string) => void;
  onDescriptionChange: (description: string, marks: TextMarks) => void;
  onCostItemsChange: (costItems: CustomStructureCostItem[]) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-[90vh] w-fit max-w-full flex-col rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Edit Custom Structure
          </h3>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
          <p className="text-3xs font-semibold uppercase tracking-wide text-slate-600">
            As it prints on the quote
          </p>
          <CustomStructureQuoteTable
            rows={[draft]}
            printsDiscounts={printsDiscounts}
            onFieldChange={(_id, field, value) => onFieldChange(field, value)}
            onDescriptionChange={(_id, description, marks) =>
              onDescriptionChange(description, marks)
            }
            onCostItemsChange={(_id, costItems) => onCostItemsChange(costItems)}
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md btn-plain px-3 py-1.5 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            className="rounded-md btn-main px-3 py-1.5 text-xs font-semibold"
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}
