"use client";

import { useState } from "react";
import {
  defaultPickedSheetIds,
  type SavedSheetChoice,
} from "@/lib/quotes/quote-add-sheets";

const SHAPE_LABELS: Record<SavedSheetChoice["shape"], string> = {
  CIRCULAR: "Round",
  RECTANGULAR: "Rectangular",
};

function wallText(feet: number | null): string {
  return feet != null && Number.isFinite(feet) ? `${feet.toFixed(2)}'` : "";
}

/**
 * Quote form → Add Saved Sheets: the job's saved Quick Build sheets that are
 * not on this quote yet, each with a tick box. The ticked ones go on the
 * quote as structure lines with their castings. A sheet another quote of the
 * job already has is listed too (each bidder's quote can carry the same
 * structures), named with that quote and left for the user to tick.
 */
export function AddSavedSheetsDialog({
  choices,
  jobLabel,
  adding,
  error,
  onAdd,
  onClose,
}: {
  /** Saved sheets not on this quote, in structure number order. */
  choices: SavedSheetChoice[];
  jobLabel: string;
  adding: boolean;
  error: string | null;
  onAdd: (sheetIds: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(defaultPickedSheetIds(choices)),
  );
  const pickedIds = choices
    .filter((choice) => picked.has(choice.id))
    .map((choice) => choice.id);
  const allPicked = choices.length > 0 && pickedIds.length === choices.length;
  const onOtherQuotes = choices.some((choice) => choice.onQuote);

  function toggle(id: string, on: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-saved-sheets-title"
        data-add-saved-sheets
        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="border-b border-slate-100 px-5 py-4">
          <h3
            id="add-saved-sheets-title"
            className="text-sm font-semibold text-slate-900"
          >
            Add Saved Sheets
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Tick the Quick Build sheets{jobLabel ? ` of ${jobLabel}` : ""} to
            put on this quote. Each comes in as a structure line, with its
            casting counted below.
          </p>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {choices.length === 0 ? (
            <p className="text-xs text-slate-600">
              Every saved sheet of this job is already on this quote.
            </p>
          ) : (
            <table className="w-full border-collapse border border-slate-200 text-left text-xs">
              <thead>
                <tr className="bg-slate-100 text-2xs font-semibold uppercase tracking-wide text-slate-600">
                  <th className="w-9 border border-slate-200 px-2 py-1.5">
                    <input
                      type="checkbox"
                      aria-label="Tick every sheet"
                      checked={allPicked}
                      onChange={(event) =>
                        setPicked(
                          event.target.checked
                            ? new Set(choices.map((choice) => choice.id))
                            : new Set(),
                        )
                      }
                    />
                  </th>
                  <th className="border border-slate-200 px-2 py-1.5">Structure</th>
                  <th className="border border-slate-200 px-2 py-1.5">Shape</th>
                  <th className="border border-slate-200 px-2 py-1.5">Template</th>
                  <th className="border border-slate-200 px-2 py-1.5">Wall</th>
                  {onOtherQuotes ? (
                    <th className="border border-slate-200 px-2 py-1.5">
                      On Another Quote
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {choices.map((choice) => {
                  const label = choice.structureNumber || "No number";
                  return (
                    <tr key={choice.id} data-saved-sheet={choice.structureNumber}>
                      <td className="border border-slate-200 px-2 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Add ${label}`}
                          checked={picked.has(choice.id)}
                          onChange={(event) =>
                            toggle(choice.id, event.target.checked)
                          }
                        />
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 font-semibold text-slate-900">
                        {label}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-slate-700">
                        {SHAPE_LABELS[choice.shape]}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-slate-700">
                        {choice.templateName}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-slate-700">
                        {wallText(choice.wallHeightFeet)}
                      </td>
                      {onOtherQuotes ? (
                        <td className="border border-slate-200 px-2 py-1.5 text-slate-700">
                          {choice.onQuote?.quoteNumber ?? ""}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {onOtherQuotes ? (
            <p className="text-2xs text-slate-500">
              A sheet that another quote of this job already has starts
              unticked. Tick it to put the same structure on this quote too.
            </p>
          ) : null}
          {error ? (
            <p className="text-xs font-medium text-red-600">{error}</p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={adding}
            className="rounded-lg btn-plain px-4 py-2 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pickedIds.length === 0 || adding}
            onClick={() => onAdd(pickedIds)}
            className="rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          >
            {adding
              ? "Adding…"
              : pickedIds.length === 0
                ? "Add to Quote"
                : `Add ${pickedIds.length} Structure${pickedIds.length === 1 ? "" : "s"} to Quote`}
          </button>
        </div>
      </div>
    </div>
  );
}
