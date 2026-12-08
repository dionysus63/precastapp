"use client";

import type { ReactNode } from "react";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  QuoteLineItemsTable,
  type QuoteLineItemsTableProps,
} from "@/components/quotes/quote-line-items-table";
import type { PipeQuoteProductType } from "@/lib/pipe-quote-utils";
import type { AddLineModalType } from "@/components/quotes/quote-form/quote-form-utils";
import { isDepthEstimateLine } from "@/lib/quotes/saved-sheet-line";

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
            key={button.label.replace(/ \(\d+\)$/, "")}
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
  quickBuildCount,
  onOpenQuickBuildPicker,
  onAddCategoryLine,
  onAddNoteLine,
  onAddPageBreakLine,
  discountBar,
  descriptionPartsBar,
  lineItems,
  onUpdateLine,
  onRemoveLine,
  onMoveLine,
  onMoveLineTo,
  onEditStructureLine,
}: {
  onOpenAddModal: (type: AddLineModalType) => void;
  onOpenRingBuilder: () => void;
  onOpenPipeModal: (type: PipeQuoteProductType) => void;
  /**
   * What the job's Quick Build offers that is not on this quote yet: its
   * saved drill sheets and the structures marked For Quote in its grid.
   */
  quickBuildCount: number;
  onOpenQuickBuildPicker: () => void;
  onAddCategoryLine: () => void;
  onAddNoteLine: () => void;
  onAddPageBreakLine: () => void;
  /** Delivered or picked up, and whether the quote prints the discount. */
  discountBar?: ReactNode;
  /** Which parts the structure line descriptions show. */
  descriptionPartsBar?: ReactNode;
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
      // Always there, also at (0): it says where structures come from.
      label: `Add from Quick Build (${quickBuildCount})`,
      hint: "Pick from this job's Quick Build: the structures marked For Quote there, and its saved drill sheets. The ones you tick come in as structure lines, with their castings. Structures are built on the job's Quick Build tab.",
      onClick: onOpenQuickBuildPicker,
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

  const structureCount = lineItems.filter(
    (line) =>
      line.type === "CONFIGURABLE_STRUCTURE" || line.type === "CUSTOM_STRUCTURE",
  ).length;
  const estimateCount = lineItems.filter(isDepthEstimateLine).length;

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

        {descriptionPartsBar}

        <QuoteLineItemsTable
          lineItems={lineItems}
          onUpdateLine={onUpdateLine}
          onRemoveLine={onRemoveLine}
          onMoveLine={onMoveLine}
          onMoveLineTo={onMoveLineTo}
          onEditStructureLine={onEditStructureLine}
        />

        {estimateCount > 0 ? (
          <p data-estimate-count className="text-2xs text-sky-900">
            {estimateCount} of {structureCount} structure
            {structureCount === 1 ? " is an estimate" : "s are estimates"},
            priced from a depth and a pipe count. The Estimate tag shows only
            on this screen, not on the customer&apos;s PDF.
          </p>
        ) : null}
      </div>
    </SectionCard>
  );
}
