"use client";

import type { ReactNode } from "react";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  QuoteLineItemsTable,
  type QuoteLineItemsTableProps,
} from "@/components/quotes/quote-line-items-table";
import type { PipeQuoteProductType } from "@/lib/pipe-quote-utils";
import type { AddLineModalType } from "@/components/quotes/quote-form/quote-form-utils";

type AddButton = {
  label: string;
  /** What the button adds, shown when the mouse rests on it. */
  hint: string;
  onClick: () => void;
};

/**
 * One row of add buttons under a short heading. The headings share a column,
 * so the buttons of every row start at the same place.
 */
function AddButtonRow({
  heading,
  buttons,
}: {
  heading: string;
  buttons: AddButton[];
}) {
  return (
    <>
      <span className="pt-1.5 text-2xs font-semibold uppercase tracking-wide text-slate-600">
        {heading}
      </span>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label={`Add ${heading.toLowerCase()}`}
      >
        {buttons.map((button) => (
          <button
            key={button.label}
            type="button"
            onClick={button.onClick}
            title={button.hint}
            className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
          >
            + {button.label}
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * "Quote Line Items" card: the add buttons in three rows (what is sold off
 * the price list, what is built for the job, and the rows that only shape
 * the printed quote), the discount bar and the table.
 */
export function QuoteLineItemsSection({
  onOpenAddModal,
  onOpenRingBuilder,
  onOpenPipeModal,
  onOpenQuickBuild,
  savedSheetCount,
  onOpenSavedSheets,
  onOpenStructureWorkbook,
  onOpenRectStructureWorkbook,
  onAddCategoryLine,
  onAddNoteLine,
  onAddPageBreakLine,
  discountBar,
  lineItems,
  onUpdateLine,
  onRemoveLine,
  onMoveLine,
  onMoveLineTo,
  onEditCustomStructure,
}: {
  onOpenAddModal: (type: AddLineModalType) => void;
  onOpenRingBuilder: () => void;
  onOpenPipeModal: (type: PipeQuoteProductType) => void;
  /** Opens the job's Quick Build on top of the form. */
  onOpenQuickBuild: () => void;
  /** Saved Quick Build sheets of the job that are not on this quote yet. */
  savedSheetCount: number;
  onOpenSavedSheets: () => void;
  onOpenStructureWorkbook: () => void;
  onOpenRectStructureWorkbook: () => void;
  onAddCategoryLine: () => void;
  onAddNoteLine: () => void;
  onAddPageBreakLine: () => void;
  /** Delivered or picked up, and whether the quote prints the discount. */
  discountBar?: ReactNode;
} & QuoteLineItemsTableProps) {
  const products: AddButton[] = [
    {
      label: "Stock Product",
      hint: "Pick products from the price list. Stock products pull from inventory.",
      onClick: () => onOpenAddModal("STOCK_PRODUCT"),
    },
    {
      label: "Rings",
      hint: "Build leaching pools from rings, domes and slabs.",
      onClick: onOpenRingBuilder,
    },
    {
      label: "ADS Pipe",
      hint: "Add ADS pipe by size and length.",
      onClick: () => onOpenPipeModal("ADS_PIPE"),
    },
    {
      label: "RCP Pipe",
      hint: "Add precast concrete pipe by size and length.",
      onClick: () => onOpenPipeModal("PRECAST_PIPE"),
    },
    {
      label: "Service / Misc Item",
      hint: "A service or other charge. Services do not affect inventory.",
      onClick: () => onOpenAddModal("SERVICE"),
    },
  ];
  const structures: AddButton[] = [
    {
      label: "Quick Build",
      hint: "Build structures in the job's Quick Build grid beside the live drill sheet. Their drill sheets are saved on the job and they come back here as lines, with their castings.",
      onClick: onOpenQuickBuild,
    },
    // Only when the job has saved sheets this quote does not carry yet.
    ...(savedSheetCount > 0
      ? [
          {
            label: `Add Saved Sheets (${savedSheetCount})`,
            hint: "Pick from the Quick Build sheets already saved on this job. The ones you tick come in as structure lines, with their castings.",
            onClick: onOpenSavedSheets,
          },
        ]
      : []),
    {
      label: "Circular Workbook",
      hint: "Enter round structures in the circular structure workbook and bring them back as lines.",
      onClick: onOpenStructureWorkbook,
    },
    {
      label: "Rectangular Workbook",
      hint: "Enter rectangular structures in the rectangular structure workbook and bring them back as lines.",
      onClick: onOpenRectStructureWorkbook,
    },
    {
      label: "Custom Structure",
      hint: "A one-off structure with its own details, cut sheets and submittals.",
      onClick: () => onOpenAddModal("CUSTOM_STRUCTURE"),
    },
  ];
  const layout: AddButton[] = [
    {
      label: "Category",
      hint: "A heading row on the printed quote.",
      onClick: onAddCategoryLine,
    },
    {
      label: "Note",
      hint: "A text-only row on the printed quote, with no quantity or price.",
      onClick: onAddNoteLine,
    },
    {
      label: "Page Break",
      hint: "Everything after this line starts on a new page of the printed quote.",
      onClick: onAddPageBreakLine,
    },
  ];

  return (
    <SectionCard
      title="Quote Line Items"
    >
      <div className="space-y-4">
        <div
          className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5"
          data-quote-add-buttons
        >
          <AddButtonRow heading="Products" buttons={products} />
          <AddButtonRow heading="Structures" buttons={structures} />
          <AddButtonRow heading="Layout" buttons={layout} />
        </div>

        {discountBar}

        <QuoteLineItemsTable
          lineItems={lineItems}
          onUpdateLine={onUpdateLine}
          onRemoveLine={onRemoveLine}
          onMoveLine={onMoveLine}
          onMoveLineTo={onMoveLineTo}
          onEditCustomStructure={onEditCustomStructure}
        />
      </div>
    </SectionCard>
  );
}
