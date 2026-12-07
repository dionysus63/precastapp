"use client";

import {
  STRUCTURE_DESCRIPTION_PARTS,
  STRUCTURE_DESCRIPTION_PART_LABELS,
  type StructureDescriptionPart,
  type StructureDescriptionParts,
} from "@/lib/quotes/structure-description";

/**
 * Under the discounts row of the quote's lines: which parts the descriptions
 * of this quote's structure lines show. Clearing a box rewrites every
 * structure line the app described; a description typed by hand stays.
 */
export function StructureDescriptionBar({
  parts,
  onChange,
}: {
  parts: StructureDescriptionParts;
  onChange: (part: StructureDescriptionPart, shown: boolean) => void;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      data-structure-description-bar
    >
      <span className="text-2xs font-semibold uppercase tracking-wide text-slate-600">
        Structure lines show
      </span>
      {STRUCTURE_DESCRIPTION_PARTS.map((part) => (
        <label
          key={part}
          className="flex items-center gap-1.5 text-xs text-slate-700"
        >
          <input
            type="checkbox"
            checked={parts[part]}
            onChange={(event) => onChange(part, event.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300"
            data-structure-description-part={part}
          />
          {STRUCTURE_DESCRIPTION_PART_LABELS[part]}
        </label>
      ))}
      <span className="text-xs text-slate-500">
        For this quote. A description you typed yourself is left alone.
      </span>
    </div>
  );
}
