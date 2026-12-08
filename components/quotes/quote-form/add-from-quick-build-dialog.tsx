"use client";

import Link from "next/link";
import { useState } from "react";
import {
  defaultPickedChoiceKeys,
  quickBuildChoiceBasis,
  splitPickedChoices,
  type QuickBuildChoice,
} from "@/lib/quotes/quote-add-sheets";

const SHAPE_LABELS: Record<QuickBuildChoice["shape"], string> = {
  CIRCULAR: "Round",
  RECTANGULAR: "Rectangular",
};

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function wallText(feet: number | null): string {
  return feet != null && Number.isFinite(feet) ? `${feet.toFixed(2)}'` : "";
}

const headClassName = "border border-slate-200 px-2 py-1.5";
const cellClassName = "border border-slate-200 px-2 py-1.5 text-slate-700";

/**
 * Quote form → Add from Quick Build: what the job's Quick Build offers this
 * quote and the quote does not carry yet, each with a tick box. That is the
 * job's saved drill sheets, and the structures still in the Quick Build grid
 * that were marked For Quote there (with their rim and inverts, or only a
 * depth and a pipe count). The ticked ones go on the quote as structure
 * lines with their castings. One that another quote of the job already has
 * is listed too (each bidder's quote can carry the same structures), named
 * with that quote and left for the user to tick.
 */
export function AddFromQuickBuildDialog({
  choices,
  jobLabel,
  quickBuildHref,
  adding,
  error,
  onAdd,
  onClose,
}: {
  /** Not on this quote yet, in structure number order. */
  choices: QuickBuildChoice[];
  jobLabel: string;
  /** The job's Quick Build tab, where structures are marked For Quote. */
  quickBuildHref: string | null;
  adding: boolean;
  error: string | null;
  onAdd: (picked: { sheetIds: string[]; gridNumbers: string[] }) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(defaultPickedChoiceKeys(choices)),
  );
  const pickedCount = choices.filter((choice) => picked.has(choice.key)).length;
  const allPicked = choices.length > 0 && pickedCount === choices.length;
  const onOtherQuotes = choices.some((choice) => choice.onQuote);
  const anyPrice = choices.some((choice) => choice.unitPrice != null);
  const anyEstimate = choices.some((choice) => choice.depthFeet != null);

  function toggle(key: string, on: boolean) {
    setPicked((current) => {
      const next = new Set(current);
      if (on) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-from-quick-build-title"
        data-add-from-quick-build
        className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        <div className="border-b border-slate-100 px-5 py-4">
          <h3
            id="add-from-quick-build-title"
            className="text-sm font-semibold text-slate-900"
          >
            Add from Quick Build
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Tick the structures{jobLabel ? ` of ${jobLabel}` : ""} to put on
            this quote: the ones marked For Quote in its Quick Build, and its
            saved drill sheets. Each comes in as a structure line, with its
            casting counted below.
          </p>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {choices.length === 0 ? (
            <div className="space-y-2 text-xs text-slate-600" data-add-from-quick-build-empty>
              <p>
                Nothing in this job&apos;s Quick Build is waiting for this
                quote. A structure shows here once it is marked with Ready
                for Quote in the job&apos;s Quick Build, or once its drill
                sheet is saved.
              </p>
              {quickBuildHref ? (
                <p>
                  <Link
                    href={quickBuildHref}
                    target="_blank"
                    className="font-semibold text-slate-900 underline"
                  >
                    Open the job&apos;s Quick Build
                  </Link>{" "}
                  (in a new window, so this quote stays open).
                </p>
              ) : null}
            </div>
          ) : (
            <table className="w-full border-collapse border border-slate-200 text-left text-xs">
              <thead>
                <tr className="bg-slate-100 text-2xs font-semibold uppercase tracking-wide text-slate-600">
                  <th className={`w-9 ${headClassName}`}>
                    <input
                      type="checkbox"
                      aria-label="Tick every structure"
                      checked={allPicked}
                      onChange={(event) =>
                        setPicked(
                          event.target.checked
                            ? new Set(choices.map((choice) => choice.key))
                            : new Set(),
                        )
                      }
                    />
                  </th>
                  <th className={headClassName}>Structure</th>
                  <th className={headClassName}>Shape</th>
                  <th className={headClassName}>Template</th>
                  <th className={headClassName}>Priced From</th>
                  <th className={headClassName}>Wall</th>
                  {anyPrice ? <th className={headClassName}>Price</th> : null}
                  {onOtherQuotes ? (
                    <th className={headClassName}>On Another Quote</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {choices.map((choice) => {
                  const label = choice.structureNumber || "No number";
                  const estimate = choice.depthFeet != null;
                  return (
                    <tr
                      key={choice.key}
                      data-quick-build-choice={choice.structureNumber}
                      data-quick-build-choice-kind={choice.kind}
                      className={estimate ? "bg-sky-50" : undefined}
                    >
                      <td className={cellClassName}>
                        <input
                          type="checkbox"
                          aria-label={`Add ${label}`}
                          checked={picked.has(choice.key)}
                          onChange={(event) =>
                            toggle(choice.key, event.target.checked)
                          }
                        />
                      </td>
                      <td className={`${cellClassName} font-semibold text-slate-900`}>
                        {label}
                      </td>
                      <td className={cellClassName}>{SHAPE_LABELS[choice.shape]}</td>
                      <td className={cellClassName}>{choice.templateName}</td>
                      <td className={cellClassName}>
                        {quickBuildChoiceBasis(choice)}
                      </td>
                      <td className={cellClassName}>
                        {wallText(choice.wallHeightFeet)}
                      </td>
                      {anyPrice ? (
                        <td className={`${cellClassName} tabular-nums`}>
                          {choice.unitPrice != null
                            ? money.format(choice.unitPrice)
                            : ""}
                        </td>
                      ) : null}
                      {onOtherQuotes ? (
                        <td className={cellClassName}>
                          {choice.onQuote?.quoteNumber ?? ""}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {anyEstimate ? (
            <p className="text-2xs text-slate-500">
              A structure priced from a depth has no rim or inverts yet. Its
              line says the depth, and its drill sheet is made in Quick Build
              after the job is won.
            </p>
          ) : null}
          {onOtherQuotes ? (
            <p className="text-2xs text-slate-500">
              A structure that another quote of this job already has starts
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
            {choices.length === 0 ? "Close" : "Cancel"}
          </button>
          {choices.length > 0 ? (
            <button
              type="button"
              disabled={pickedCount === 0 || adding}
              onClick={() => onAdd(splitPickedChoices(choices, picked))}
              data-add-from-quick-build-add
              className="rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
            >
              {adding
                ? "Adding…"
                : pickedCount === 0
                  ? "Add to Quote"
                  : `Add ${pickedCount} to Quote`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
