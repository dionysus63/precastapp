"use client";

import {
  MAX_STRUCTURE_CASTINGS,
  type ExtraCasting,
} from "@/lib/structure-castings";

type ExtraCastingsFieldProps = {
  castings: { id: string; name: string; heightFeet: number | null }[];
  value: ExtraCasting[];
  onChange: (next: ExtraCasting[]) => void;
  selectClassName: string;
};

/**
 * A sheet's castings after the first one (a grease trap takes two). They
 * are counted, priced and printed; only the first casting sets the wall
 * height, so these sit under it with their own "by others" tick.
 */
export function ExtraCastingsField({
  castings,
  value,
  onChange,
  selectClassName,
}: ExtraCastingsFieldProps) {
  const canAdd = value.length < MAX_STRUCTURE_CASTINGS - 1;
  const patch = (index: number, next: Partial<ExtraCasting>) =>
    onChange(
      value.map((extra, extraIndex) =>
        extraIndex === index ? { ...extra, ...next } : extra,
      ),
    );

  return (
    <div className="mt-2 space-y-2" data-extra-castings>
      {value.map((extra, index) => {
        const known = castings.some(
          (casting) => casting.id === extra.castingProductId,
        );
        return (
          <div key={index}>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`extra-casting-${index}`}
                className="block text-xs font-medium text-slate-700"
              >
                Casting {index + 2}
              </label>
              <button
                type="button"
                onClick={() =>
                  onChange(value.filter((_, extraIndex) => extraIndex !== index))
                }
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                Remove
              </button>
            </div>
            <select
              id={`extra-casting-${index}`}
              value={extra.castingProductId}
              onChange={(event) =>
                patch(index, { castingProductId: event.target.value })
              }
              className={selectClassName}
            >
              <option value="">— Select —</option>
              {known || !extra.castingProductId ? null : (
                <option value={extra.castingProductId}>
                  (no longer offered)
                </option>
              )}
              {castings.map((casting) => (
                <option key={casting.id} value={casting.id}>
                  {casting.name}
                  {casting.heightFeet != null ? ` (${casting.heightFeet}')` : ""}
                </option>
              ))}
            </select>
            {extra.castingProductId ? (
              <label className="mt-1 flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={extra.byOthers}
                  onChange={(event) =>
                    patch(index, { byOthers: event.target.checked })
                  }
                />
                Casting by others (not on the quote)
              </label>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        data-add-extra-casting
        disabled={!canAdd}
        onClick={() =>
          onChange([...value, { castingProductId: "", byOthers: false }])
        }
        title="For a structure that takes more than one casting, like a grease trap. The first casting sets the wall height."
        className="rounded border border-dashed border-slate-300 px-2 py-1 text-xs font-semibold text-slate-600 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-40"
      >
        + Add Casting
      </button>
    </div>
  );
}
