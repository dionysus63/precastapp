"use client";

import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { EditableQuoteLineItem } from "@/components/quotes/quote-utils";
import { resolveCustomStructureUnitPrice } from "@/lib/quotes/custom-structure";
import type { CustomStructureCostItem } from "@/lib/quotes/types";
import { markedTextToRichText, richTextToMarkedText } from "@/lib/rich-text";
import { hasMarks, sameMarks, type TextMarks } from "@/lib/text-marks";
import {
  customStructureRowDiscount,
  withCustomStructureDescription,
  withCustomStructureField,
  type CustomStructureRow,
  type CustomStructureRowField,
} from "@/components/quotes/quote-form/quote-form-utils";

/**
 * Draft state for the "Edit Custom Structure" dialog opened from a custom
 * structure line in the table. State stays owned by the quote form; this
 * only groups it.
 */
export function useCustomStructureLineEditor({
  setLineItems,
}: {
  setLineItems: Dispatch<SetStateAction<EditableQuoteLineItem[]>>;
}) {
  const [editingCustomStructureLineId, setEditingCustomStructureLineId] =
    useState<string | null>(null);
  const [editingCustomStructureDraft, setEditingCustomStructureDraft] =
    useState<CustomStructureRow | null>(null);

  function updateEditingCustomStructureDraft(
    field: CustomStructureRowField,
    value: string,
  ) {
    setEditingCustomStructureDraft((current) =>
      current ? withCustomStructureField(current, field, value) : current,
    );
  }

  /** The description as typed in the table, with its bold and underline. */
  function updateEditingCustomStructureDescription(
    description: string,
    marks: TextMarks,
  ) {
    setEditingCustomStructureDraft((current) =>
      current
        ? withCustomStructureDescription(current, description, marks)
        : current,
    );
  }

  function updateEditingCustomStructureCostItems(
    costItems: CustomStructureCostItem[],
  ) {
    setEditingCustomStructureDraft((current) =>
      current ? { ...current, costItems } : current,
    );
  }

  const openEditCustomStructureLine = useCallback(
    (line: EditableQuoteLineItem) => {
      // The popup shows the text as the quote PDF prints it, with the bold
      // and underline the line carries.
      const stored = richTextToMarkedText(line.description);
      setEditingCustomStructureLineId(line.id);
      setEditingCustomStructureDraft({
        id: line.id,
        structureNumber: line.item,
        description: stored.text,
        descriptionMarks: hasMarks(stored.marks) ? stored.marks : undefined,
        qty: line.qty,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent ?? "",
        weight: line.weight,
        yards: line.yards,
        costItems: line.costBreakdown?.map((item) => ({ ...item })) ?? [],
      });
    },
    [],
  );

  function closeEditCustomStructureLine() {
    setEditingCustomStructureLineId(null);
    setEditingCustomStructureDraft(null);
  }

  function handleSaveEditedCustomStructure() {
    if (!editingCustomStructureDraft || !editingCustomStructureLineId) {
      return;
    }

    const draft = editingCustomStructureDraft;
    const resolvedUnitPrice = resolveCustomStructureUnitPrice(
      draft.unitPrice,
      draft.costItems,
    );
    const costBreakdown = draft.costItems.length > 0 ? draft.costItems : null;

    setLineItems((current) =>
      current.map((line) => {
        if (line.id !== editingCustomStructureLineId) {
          return line;
        }
        // A description left as it was keeps its stored form (older lines
        // may carry italics, which only the screen shows).
        const stored = richTextToMarkedText(line.description);
        const descriptionEdited =
          draft.description !== stored.text ||
          !sameMarks(draft.descriptionMarks, stored.marks);
        const discountEdited =
          (draft.discountPercent ?? "").trim() !==
          (line.discountPercent ?? "").trim();
        return {
          ...line,
          item: draft.structureNumber.trim() || line.item,
          description: descriptionEdited
            ? markedTextToRichText(draft.description, draft.descriptionMarks)
            : line.description,
          qty: draft.qty || "1",
          unitPrice: resolvedUnitPrice,
          ...(discountEdited ? customStructureRowDiscount(draft) : {}),
          weight: draft.weight,
          yards: draft.yards,
          costBreakdown,
        };
      }),
    );
    closeEditCustomStructureLine();
  }

  return {
    editingCustomStructureDraft,
    updateEditingCustomStructureDraft,
    updateEditingCustomStructureDescription,
    updateEditingCustomStructureCostItems,
    openEditCustomStructureLine,
    closeEditCustomStructureLine,
    handleSaveEditedCustomStructure,
  };
}
