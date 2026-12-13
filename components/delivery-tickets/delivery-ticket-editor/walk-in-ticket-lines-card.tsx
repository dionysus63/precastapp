"use client";

import { useEffect, useRef } from "react";
import { SectionCard } from "@/components/dashboard/section-card";
import { formatUsd } from "@/lib/format";
import {
  tableBodyClassName,
  tableCellClassName,
  tableClassName,
  tableHeaderCellWrapClassName,
} from "@/lib/table-styles";
import { DASHBOARD_HEADER_HEIGHT } from "./editor-styles";
import {
  formatWeight,
  parseEditorWeight,
  productPriceFor,
} from "./editor-utils";
import type { EditorLine, ProductOption } from "./types";

/** What the barcode scanner did last (lib/scanner), for the strip above the
 * lines. `nonce` changes with every scan, the same barcode twice included. */
export type WalkInLastScan =
  | {
      kind: "added";
      /** The product code as the product list spells it. */
      code: string;
      lineKey: string;
      /** The scan put the line on the ticket; false when it added one more. */
      wasNew: boolean;
      nonce: number;
    }
  | { kind: "unknown"; code: string; nonce: number };

type WalkInTicketLinesCardProps = {
  stickyRegionHeight: number;
  lines: EditorLine[];
  products: ProductOption[];
  showLineWeights: boolean;
  onToggleLineWeights: () => void;
  updateLine: (key: string, field: keyof EditorLine, value: string) => void;
  removeLine: (key: string) => void;
  markDirty: () => void;
  walkInSubtotal: number;
  walkInMoney: { salesTax: number; total: number };
  walkInMissingPriceCount: number;
  defaultTaxRatePercent: number;
  totalWeight: number;
  lastScan: WalkInLastScan | null;
  onUndoScan: () => void;
};

/** A column only as wide as what is in it. */
const fittedHeaderClassName = `${tableHeaderCellWrapClassName} w-px`;

/** A number box you can see is a box: white, edged, no browser arrows. The
 * edge color, size and text come from the call site. */
const boxedNumberClassName =
  "rounded-md border bg-white text-slate-900 shadow-sm outline-none placeholder:font-normal placeholder:text-slate-400 selection:bg-amber-200 selection:text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

const stepButtonClassName =
  "h-8 w-7 shrink-0 rounded-md border border-slate-300 bg-white text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50";

/** Walk-in "On this ticket" panel (sticky on xl), a grid: quantity, the
 * description with its code, the price each in a box (with the list price,
 * or a note when it was changed by hand), the amount, and the totals closing
 * the grid under Amount. Per-line weights sit under the description. */
export function WalkInTicketLinesCard({
  stickyRegionHeight,
  lines,
  products,
  showLineWeights,
  onToggleLineWeights,
  updateLine,
  removeLine,
  markDirty,
  walkInSubtotal,
  walkInMoney,
  walkInMissingPriceCount,
  defaultTaxRatePercent,
  totalWeight,
  lastScan,
  onUndoScan,
}: WalkInTicketLinesCardProps) {
  // The line the last scan added to, while it is still on the ticket.
  const scannedLine =
    lastScan?.kind === "added"
      ? (lines.find((line) => line.key === lastScan.lineKey) ?? null)
      : null;
  const scannedLineKey = scannedLine?.key ?? null;
  const scanNonce = lastScan?.nonce ?? null;

  // After a scan the cursor sits in that line's quantity with the number
  // selected: typing a number replaces it, and the next scan needs no click.
  const quantityInputsRef = useRef(new Map<string, HTMLInputElement>());
  useEffect(() => {
    if (scanNonce == null || !scannedLineKey) {
      return;
    }
    const input = quantityInputsRef.current.get(scannedLineKey);
    if (!input) {
      return;
    }
    input.focus({ preventScroll: true });
    input.select();
    input.scrollIntoView({ block: "nearest" });
  }, [scanNonce, scannedLineKey]);

  return (
    <div
      className="xl:sticky xl:self-start"
      style={{
        top: `${DASHBOARD_HEADER_HEIGHT + stickyRegionHeight + 8}px`,
      }}
    >
      <SectionCard
        title="On this ticket"
        action={
          lines.length > 0 ? (
            <button
              type="button"
              onClick={onToggleLineWeights}
              className="shrink-0 rounded-md btn-plain px-2 py-1 text-2xs font-medium"
            >
              {showLineWeights
                ? "Hide individual weights"
                : "Show individual weights"}
            </button>
          ) : null
        }
      >
        <div aria-live="polite" className="mb-2">
          {lastScan?.kind === "unknown" ? (
            <div className="rounded-lg border-2 border-red-400 bg-red-50 px-3 py-2">
              <div className="text-3xs font-semibold uppercase tracking-wide text-red-800">
                Last scan
              </div>
              <div className="break-words text-lg font-bold leading-tight text-red-900">
                Not in the product list: {lastScan.code}
              </div>
              <div className="text-sm text-red-800">Nothing was added.</div>
            </div>
          ) : lastScan?.kind === "added" && scannedLine ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-emerald-400 bg-emerald-50 px-3 py-2">
              <div className="min-w-0">
                <div className="text-3xs font-semibold uppercase tracking-wide text-emerald-800">
                  Last scan
                </div>
                <div className="break-words text-lg font-bold leading-tight text-emerald-900">
                  {lastScan.wasNew ? "Added" : "One more"}{" "}
                  {scannedLine.description || scannedLine.itemCode}
                </div>
                <div className="text-sm text-emerald-800">
                  {scannedLine.description ? `${scannedLine.itemCode}, ` : ""}
                  now {Number(scannedLine.quantity) || 0} on the ticket
                </div>
              </div>
              <button
                type="button"
                onClick={onUndoScan}
                className="shrink-0 rounded-lg btn-plain px-3 py-2 text-xs font-semibold"
              >
                Undo last scan
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-3xs font-semibold uppercase tracking-wide text-slate-500">
                Scanner
              </div>
              <div className="text-base font-bold leading-tight text-slate-700">
                Ready to scan
              </div>
            </div>
          )}
        </div>
        {lines.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nothing here yet. Scan a product in the book, or tap one on the
            left.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className={`${tableClassName} w-full`}>
                <thead>
                  <tr>
                    <th scope="col" className={fittedHeaderClassName}>
                      Qty
                    </th>
                    <th scope="col" className={tableHeaderCellWrapClassName}>
                      Description
                    </th>
                    <th scope="col" className={fittedHeaderClassName}>
                      Price each
                    </th>
                    <th scope="col" className={fittedHeaderClassName}>
                      Amount
                    </th>
                    <th scope="col" className={fittedHeaderClassName}>
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={tableBodyClassName}>
                  {lines.map((line) => {
                    const qty = Number(line.quantity) || 0;
                    const price = Number(line.unitPrice ?? "");
                    const priceMissing =
                      !line.unitPrice?.trim() ||
                      !Number.isFinite(price) ||
                      price < 0;
                    const weightEach = parseEditorWeight(line.weightEach) ?? 0;
                    // Hand-entered price (differs from the active list's
                    // pickup price): said in words so list switches don't
                    // hide it.
                    const catalogProduct = line.productId
                      ? products.find((entry) => entry.id === line.productId)
                      : undefined;
                    const catalogPrice = catalogProduct
                      ? productPriceFor(catalogProduct, true)
                      : null;
                    const isCustomPrice =
                      !priceMissing &&
                      catalogPrice != null &&
                      Math.abs(price - catalogPrice) >= 0.005;
                    // The list price the pickup price came down from.
                    const listPrice = catalogProduct?.unitPrice ?? null;
                    const showsListPrice =
                      !priceMissing &&
                      !isCustomPrice &&
                      listPrice != null &&
                      Math.abs(price - listPrice) >= 0.005;
                    const isScannedLine = line.key === scannedLineKey;
                    return (
                      <tr
                        key={line.key}
                        className={`align-top ${
                          isScannedLine
                            ? "bg-emerald-50 outline outline-2 -outline-offset-2 outline-emerald-400"
                            : ""
                        }`}
                      >
                        <td className={`${tableCellClassName} w-px`}>
                          <div className="flex items-center gap-1 whitespace-nowrap">
                            <button
                              type="button"
                              aria-label={`Decrease ${line.itemCode} quantity`}
                              onClick={() => {
                                const next = Math.max(
                                  0,
                                  (Number(line.quantity) || 0) - 1,
                                );
                                updateLine(
                                  line.key,
                                  "quantity",
                                  String(next),
                                );
                                markDirty();
                              }}
                              className={stepButtonClassName}
                            >
                              −
                            </button>
                            <input
                              ref={(element) => {
                                if (element) {
                                  quantityInputsRef.current.set(
                                    line.key,
                                    element,
                                  );
                                } else {
                                  quantityInputsRef.current.delete(line.key);
                                }
                              }}
                              aria-label={`${line.itemCode} quantity`}
                              type="number"
                              min="0"
                              step="any"
                              value={line.quantity}
                              onChange={(event) =>
                                updateLine(
                                  line.key,
                                  "quantity",
                                  event.target.value,
                                )
                              }
                              // Large and boxed; a selected number (after a
                              // scan) stays dark on a pale highlight instead
                              // of white on blue.
                              className={`h-8 w-14 ${boxedNumberClassName} border-slate-400 text-center text-base font-bold`}
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${line.itemCode} quantity`}
                              onClick={() => {
                                updateLine(
                                  line.key,
                                  "quantity",
                                  String((Number(line.quantity) || 0) + 1),
                                );
                                markDirty();
                              }}
                              className={stepButtonClassName}
                            >
                              +
                            </button>
                          </div>
                          {isScannedLine ? (
                            <div className="mt-1 text-2xs font-semibold text-sky-700">
                              type a number to change it
                            </div>
                          ) : null}
                        </td>
                        {/* The description leads: it is what the dispatcher
                            reads in the book, the code is for looking it up. */}
                        <th
                          scope="row"
                          className={`${tableCellClassName} min-w-[9rem] text-left font-normal`}
                        >
                          <div className="text-sm font-semibold text-slate-900">
                            {line.description || line.itemCode}
                          </div>
                          {line.description ? (
                            <div className="text-slate-600">{line.itemCode}</div>
                          ) : null}
                          {showLineWeights ? (
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-slate-600">
                              <span>Weight each</span>
                              <input
                                aria-label={`${line.itemCode} weight each`}
                                type="number"
                                min="0"
                                step="any"
                                value={line.weightEach}
                                onChange={(event) =>
                                  updateLine(
                                    line.key,
                                    "weightEach",
                                    event.target.value,
                                  )
                                }
                                className={`h-7 w-16 ${boxedNumberClassName} border-slate-300 px-1.5 text-xs`}
                              />
                              <span>lb</span>
                              {qty > 0 && weightEach > 0 ? (
                                <span className="whitespace-nowrap">
                                  = {formatWeight(qty * weightEach)}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </th>
                        <td className={`${tableCellClassName} w-px`}>
                          <div className="flex items-center gap-1 whitespace-nowrap">
                            <span className="text-sm text-slate-600">$</span>
                            <input
                              aria-label={`${line.itemCode} price each`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unitPrice ?? ""}
                              placeholder="0.00"
                              onChange={(event) =>
                                updateLine(
                                  line.key,
                                  "unitPrice",
                                  event.target.value,
                                )
                              }
                              onBlur={() => {
                                const parsed = Number(line.unitPrice ?? "");
                                if (
                                  line.unitPrice?.trim() &&
                                  Number.isFinite(parsed) &&
                                  parsed >= 0
                                ) {
                                  updateLine(
                                    line.key,
                                    "unitPrice",
                                    parsed.toFixed(2),
                                  );
                                }
                              }}
                              className={`h-8 w-24 ${boxedNumberClassName} px-2 text-sm font-semibold ${
                                priceMissing
                                  ? "border-amber-500 bg-amber-50"
                                  : isCustomPrice
                                    ? "border-amber-500"
                                    : "border-slate-400"
                              }`}
                            />
                          </div>
                          {priceMissing ? (
                            <div className="mt-1 text-2xs font-semibold text-amber-800">
                              Type a price.
                            </div>
                          ) : isCustomPrice && catalogPrice != null ? (
                            <div className="mt-1 text-2xs font-semibold text-amber-800">
                              Changed by hand. Pickup price is{" "}
                              {formatUsd(catalogPrice)}.
                            </div>
                          ) : showsListPrice && listPrice != null ? (
                            <div className="mt-1 text-2xs text-slate-600">
                              list {formatUsd(listPrice)}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className={`${tableCellClassName} w-px whitespace-nowrap !pt-3 text-sm font-bold text-slate-900`}
                        >
                          {!priceMissing && qty > 0
                            ? formatUsd(qty * price)
                            : "—"}
                        </td>
                        <td className={`${tableCellClassName} w-px !pt-2.5`}>
                          <button
                            type="button"
                            aria-label={`Remove ${line.itemCode}`}
                            title={`Remove ${line.description || line.itemCode}`}
                            onClick={() => removeLine(line.key)}
                            className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-4 w-4"
                              aria-hidden="true"
                            >
                              <path d="M3 6h18" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              <path d="M10 11v6" />
                              <path d="M14 11v6" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {/* The totals close the grid, each under Amount. */}
                <tfoot className="bg-slate-50">
                  <tr>
                    <td colSpan={2} className={tableCellClassName} />
                    <th
                      scope="row"
                      className={`${tableCellClassName} whitespace-nowrap text-left font-normal text-slate-600`}
                    >
                      Subtotal
                    </th>
                    <td
                      className={`${tableCellClassName} whitespace-nowrap font-semibold text-slate-900`}
                    >
                      {formatUsd(walkInSubtotal)}
                    </td>
                    <td className={tableCellClassName} />
                  </tr>
                  <tr>
                    <td colSpan={2} className={tableCellClassName} />
                    <th
                      scope="row"
                      className={`${tableCellClassName} whitespace-nowrap text-left font-normal text-slate-600`}
                    >
                      Tax {defaultTaxRatePercent.toFixed(3).replace(/\.?0+$/, "")}%
                    </th>
                    <td
                      className={`${tableCellClassName} whitespace-nowrap font-semibold text-slate-900`}
                    >
                      {formatUsd(walkInMoney.salesTax)}
                    </td>
                    <td className={tableCellClassName} />
                  </tr>
                  <tr>
                    <td colSpan={2} className={`${tableCellClassName} border-b-0`} />
                    <th
                      scope="row"
                      className={`${tableCellClassName} whitespace-nowrap border-b-0 text-left text-sm font-bold text-slate-900`}
                    >
                      Total
                    </th>
                    <td
                      className={`${tableCellClassName} whitespace-nowrap border-b-0 text-sm font-bold text-slate-900`}
                    >
                      {formatUsd(walkInMoney.total)}
                    </td>
                    <td className={`${tableCellClassName} border-b-0`} />
                  </tr>
                </tfoot>
              </table>
            </div>
            {walkInMissingPriceCount > 0 ? (
              <p className="text-xs font-semibold text-amber-800">
                {walkInMissingPriceCount} line
                {walkInMissingPriceCount === 1 ? " has" : "s have"} no price
                and {walkInMissingPriceCount === 1 ? "is" : "are"} left out of
                the subtotal.
              </p>
            ) : null}
            {totalWeight > 0 ? (
              <p className="text-xs text-slate-600">
                Total weight {formatWeight(totalWeight)}
              </p>
            ) : null}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
