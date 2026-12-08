"use client";

import type { SheetChanges } from "@/lib/quotes/quote-sheet-changes";

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const headClassName =
  "border-b border-r border-amber-300 bg-amber-100 px-2 py-1 text-left text-2xs font-semibold uppercase tracking-wide text-amber-900 last:border-r-0";
const cellClassName =
  "border-b border-r border-amber-200 px-2 py-1 text-left align-top text-xs text-slate-900 last:border-r-0";

/**
 * This quote's Quick Build structures were changed in the job's Quick Build
 * (in its grid or on a saved drill sheet) after the quote's lines were made
 * from them. Lists what is different and offers to take it; the quote's
 * lines change only on Update Quote.
 */
export function SheetChangesNotice({
  changes,
  jobNumber,
  onUpdate,
  onDismiss,
}: {
  changes: SheetChanges;
  jobNumber: string;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  const { structures, castings } = changes;
  const count = structures.length;
  return (
    <div
      data-sheet-changes
      className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-950">
            {count > 0
              ? `${count} structure${count === 1 ? "" : "s"} on this quote ${count === 1 ? "is" : "are"} different from Quick Build on ${jobNumber || "the job"}`
              : `The castings on this quote are different from Quick Build on ${jobNumber || "the job"}`}
          </p>
          <p className="mt-0.5 text-xs text-amber-900">
            The quote still shows these lines as they were made. Update Quote
            takes what is listed below. Nothing is saved until you save the
            quote.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onUpdate}
            data-sheet-changes-update
            className="rounded-lg btn-main px-3 py-1.5 text-xs font-semibold"
          >
            Update Quote
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg btn-plain px-3 py-1.5 text-xs font-semibold"
          >
            Not Now
          </button>
        </div>
      </div>

      {structures.length > 0 ? (
        <div className="mt-3 max-w-full overflow-x-auto">
          <table className="border-collapse border border-amber-300 bg-white">
            <thead>
              <tr>
                <th className={headClassName}>Structure</th>
                <th className={headClassName}>What Changed</th>
                <th className={headClassName}>Old Price</th>
                <th className={headClassName}>New Price</th>
                <th className={headClassName}>Kept From This Quote</th>
              </tr>
            </thead>
            <tbody>
              {structures.map((change) => {
                const kept = [
                  change.priceKept
                    ? `Price typed by hand. Quick Build now gives ${money.format(change.sheetPrice)}.`
                    : "",
                  change.descriptionKept ? "Description typed by hand." : "",
                ].filter(Boolean);
                return (
                  <tr key={change.lineId} data-sheet-change={change.structureNumber}>
                    <td className={`${cellClassName} font-semibold`}>
                      {change.structureNumber}
                    </td>
                    <td className={cellClassName}>{change.what.join(", ")}</td>
                    <td className={`${cellClassName} tabular-nums`}>
                      {money.format(change.oldPrice)}
                    </td>
                    <td
                      className={`${cellClassName} tabular-nums ${
                        change.newPrice !== change.oldPrice ? "font-semibold" : ""
                      }`}
                    >
                      {money.format(change.newPrice)}
                    </td>
                    <td className={cellClassName}>{kept.join(" ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {castings.length > 0 ? (
        <div className="mt-3 max-w-full overflow-x-auto">
          <table className="border-collapse border border-amber-300 bg-white">
            <thead>
              <tr>
                <th className={headClassName}>Casting</th>
                <th className={headClassName}>Count On Quote</th>
                <th className={headClassName}>New Count</th>
              </tr>
            </thead>
            <tbody>
              {castings.map((change) => (
                <tr key={change.productId} data-sheet-casting-change={change.productId}>
                  <td className={`${cellClassName} font-semibold`}>{change.name}</td>
                  <td className={`${cellClassName} tabular-nums`}>
                    {change.lineId ? change.oldQty : "Not on the quote"}
                  </td>
                  <td className={`${cellClassName} tabular-nums font-semibold`}>
                    {change.newQty > 0
                      ? change.lineId
                        ? change.newQty
                        : `${change.newQty}, as a new line`
                      : "Line removed"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
