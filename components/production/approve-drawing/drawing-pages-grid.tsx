"use client";

import { useRef, useState } from "react";
import {
  ResultPill,
  ScanCardHead,
  cellButtonClassName,
  cellLinkClassName,
  scanCardClassName,
  type ScanResultTone,
} from "@/components/invoices/scan-in/scan-ui";
import type {
  ApproveDrawingJobOption,
  ApproveDrawingRow,
  ApproveDrawingStructureOption,
} from "@/lib/approve-drawing/view-types";
import { parsePriceInput } from "@/lib/pricing/price-input";
import {
  tableBodyClassName,
  tableCellClassName,
  tableClassName,
  tableFlushWrapperClassName,
  tableHeaderCellClassName,
} from "@/lib/table-styles";

export type DrawingGridActions = {
  setStructure: (row: ApproveDrawingRow, structureId: string) => void;
  sameAsAbove: (row: ApproveDrawingRow) => void;
  /** Takes a pick back off: the page goes by its code again. */
  clearPick: (row: ApproveDrawingRow) => void;
  setLeftOut: (row: ApproveDrawingRow, leftOut: boolean) => void;
  /**
   * "Changed" on a structure's row, with the description and price typed for
   * it. Nothing changes on the structure until Approve.
   */
  setChange: (
    row: ApproveDrawingRow,
    change: { changed: boolean; description?: string | null; price?: string | null },
  ) => void;
};

/** What the structure lists need: the jobs, and each job's structures. */
export type DrawingPickLists = {
  jobs: ApproveDrawingJobOption[];
  /** Structures by job id; a job not in here yet is fetched when picked. */
  structuresByJob: Record<string, ApproveDrawingStructureOption[]>;
  /** The job a row with no structure starts on. */
  startJobId: string | null;
  /** Fetches a job's structures (the screen keeps them). */
  needJob: (jobId: string) => void;
  /** Remembers the job last picked, so the next row starts on it. */
  onJobPicked: (jobId: string) => void;
};

const SAME_AS_ABOVE = "__above";
const USE_CODE = "__code";

const inputClassName =
  "rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900 focus:border-sky-500 focus:outline-none read-only:bg-slate-50 read-only:text-slate-600";

/** "2,150.00" from "2150.00". */
function priceText(value: string): string {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? amount.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : value;
}

/** "10" or "12.5" */
function percentText(value: number): string {
  return String(Number(value.toFixed(2)));
}

const selectClassName =
  "w-full min-w-[6rem] max-w-[11rem] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

function foundBy(row: ApproveDrawingRow): { label: string; tone: ScanResultTone } {
  if (row.kind === "reading") {
    return { label: "Reading…", tone: "info" };
  }
  if (row.kind === "blank") {
    return { label: "Blank back", tone: "muted" };
  }
  if (row.kind === "leftOut") {
    return { label: row.hasCode ? "Code" : "No code", tone: "muted" };
  }
  switch (row.foundBy) {
    case "code":
      return row.structureId
        ? { label: "Code", tone: "ok" }
        : { label: "Code", tone: "warn" };
    case "picked":
      return { label: "Picked", tone: row.structureId ? "info" : "warn" };
    case "above":
      return { label: "Page above", tone: row.structureId ? "info" : "warn" };
    default:
      return { label: "No code", tone: "warn" };
  }
}

export function drawingRowId(seq: number): string {
  return `drawing-row-${seq}`;
}

/**
 * "Pages": one row per dropped page, in the order they were dropped. Click a
 * row to see its page beside the grid.
 */
export function DrawingPagesGrid({
  rows,
  selectedSeq,
  onSelect,
  canApprove,
  canChangeQuotes,
  busy,
  lists,
  actions,
}: {
  rows: ApproveDrawingRow[];
  selectedSeq: number | null;
  onSelect: (seq: number) => void;
  canApprove: boolean;
  /** May change a quoted structure's description and price. */
  canChangeQuotes: boolean;
  /** A change is being saved: buttons wait. */
  busy: boolean;
  lists: DrawingPickLists;
  actions: DrawingGridActions;
}) {
  function moveSelection(delta: number) {
    const at = rows.findIndex((row) => row.seq === selectedSeq);
    const next = rows[Math.min(rows.length - 1, Math.max(0, at + delta))];
    if (next) {
      onSelect(next.seq);
      document.getElementById(drawingRowId(next.seq))?.focus();
    }
  }

  return (
    <section className={scanCardClassName}>
      <ScanCardHead title="Pages" hint="Click a row to see its page on the right." />
      <div className={tableFlushWrapperClassName}>
        <table className={tableClassName}>
          <thead>
            <tr>
              <th className={tableHeaderCellClassName}>Pg</th>
              <th className={tableHeaderCellClassName}>Job</th>
              <th className={tableHeaderCellClassName}>Structure</th>
              <th className={tableHeaderCellClassName}>Found By</th>
              <th className={tableHeaderCellClassName}>Status Now</th>
              <th className={tableHeaderCellClassName}>Changed</th>
              <th className={tableHeaderCellClassName}>Description</th>
              <th className={tableHeaderCellClassName}>Price Each</th>
              <th className={tableHeaderCellClassName}>Page</th>
            </tr>
          </thead>
          <tbody className={tableBodyClassName}>
            {rows.map((row, index) => (
              <PageRow
                key={row.seq}
                row={row}
                first={index === 0}
                selected={row.seq === selectedSeq}
                onSelect={onSelect}
                onMove={moveSelection}
                canApprove={canApprove}
                canChangeQuotes={canChangeQuotes}
                busy={busy}
                lists={lists}
                actions={actions}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PageRow({
  row,
  first,
  selected,
  onSelect,
  onMove,
  canApprove,
  canChangeQuotes,
  busy,
  lists,
  actions,
}: {
  row: ApproveDrawingRow;
  /** The first row of the grid: there is no page above it. */
  first: boolean;
  selected: boolean;
  onSelect: (seq: number) => void;
  onMove: (delta: number) => void;
  canApprove: boolean;
  canChangeQuotes: boolean;
  busy: boolean;
  lists: DrawingPickLists;
  actions: DrawingGridActions;
}) {
  // "Change" on a row that has its structure opens the lists again.
  const [changing, setChanging] = useState(false);
  const [pickedJobId, setPickedJobId] = useState<string | null>(null);
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  const priceInput = useRef<HTMLInputElement>(null);

  const out = row.kind === "leftOut" || row.kind === "blank";
  const picking =
    canApprove && (row.kind === "needsStructure" || (changing && !out));
  const found = foundBy(row);
  const cell = `${tableCellClassName} ${selected ? "bg-sky-50" : ""} ${out ? "text-slate-400" : ""}`;
  const structureName = row.structureNumber?.trim() || "No number";

  // "Changed": the description and price cells of the row open up.
  const price = row.price;
  const editing = canApprove && row.canChange && row.changeTicked;
  // A change on a quoted structure goes on a quote revision.
  const lockedByQuote = price?.onQuote === true && !canChangeQuotes;
  const descriptionShown = row.typedDescription ?? row.description ?? "";
  const discounted =
    price != null && price.listPrice != null && price.discountPercent > 0;
  // With a discount the typed price is the list price; the percent stays.
  const priceBase = price ? (price.listPrice ?? price.unitPrice) : "";
  const priceShown = price ? priceText(price.typed ?? priceBase) : "";

  /** Saves what the two cells hold, when either differs from what is saved. */
  function saveTyped() {
    const descriptionBox = descriptionInput.current;
    const priceBox = priceInput.current;
    let description = descriptionBox?.value ?? descriptionShown;
    if (descriptionBox && description.trim() === "") {
      // Emptied: it goes back to the description on file.
      description = row.description ?? "";
      descriptionBox.value = description;
    }
    let typedPrice = priceBox?.value ?? priceShown;
    if (priceBox) {
      const parsed = parsePriceInput(typedPrice);
      if (parsed.ok) {
        // Emptied: it goes back to the price on the quote.
        typedPrice = priceText(parsed.value ?? priceBase);
        priceBox.value = typedPrice;
      }
    }
    if (description.trim() === descriptionShown.trim() && typedPrice === priceShown) {
      return;
    }
    actions.setChange(row, {
      changed: true,
      description,
      price: price?.onQuote ? typedPrice : null,
    });
  }

  function saveOnEnter(
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    }
  }

  const jobId = pickedJobId ?? row.jobId ?? lists.startJobId ?? "";
  const structures = jobId ? lists.structuresByJob[jobId] : undefined;

  function pickJob(next: string) {
    setPickedJobId(next);
    if (next) {
      lists.onJobPicked(next);
      if (!lists.structuresByJob[next]) {
        lists.needJob(next);
      }
    }
  }

  function pickStructure(value: string) {
    if (!value) {
      return;
    }
    setChanging(false);
    if (value === SAME_AS_ABOVE) {
      actions.sameAsAbove(row);
    } else if (value === USE_CODE) {
      actions.clearPick(row);
    } else {
      actions.setStructure(row, value);
    }
  }

  return (
    <tr
      id={drawingRowId(row.seq)}
      tabIndex={0}
      aria-selected={selected}
      onClick={() => onSelect(row.seq)}
      onKeyDown={(event) => {
        // Keys typed into a list or a button inside the row are theirs.
        if (event.target !== event.currentTarget) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(row.seq);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          onMove(1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          onMove(-1);
        }
      }}
      className="cursor-pointer align-top outline-none hover:bg-slate-50/60 focus-visible:bg-sky-50/60"
    >
      <td
        className={`${cell} whitespace-nowrap tabular-nums ${
          selected ? "shadow-[inset_3px_0_0_#0284c7]" : ""
        }`}
      >
        {row.pgLabel}
      </td>

      <td className={`${cell} ${picking ? "" : "whitespace-nowrap"}`}>
        {picking ? (
          <select
            value={jobId}
            disabled={busy}
            aria-label={`Job for page ${row.pgLabel}`}
            onChange={(event) => pickJob(event.target.value)}
            className={selectClassName}
          >
            <option value="">Pick the job</option>
            {lists.jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.label}
              </option>
            ))}
          </select>
        ) : (
          (row.jobNumber ?? "")
        )}
      </td>

      <td className={`${cell} ${picking ? "" : "whitespace-nowrap"}`}>
        {picking ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <select
              value=""
              disabled={busy}
              aria-label={`Structure for page ${row.pgLabel}`}
              onChange={(event) => pickStructure(event.target.value)}
              className={selectClassName}
            >
              <option value="">
                {jobId && !structures ? "Loading…" : "Pick structure"}
              </option>
              {(structures ?? []).map((structure) => (
                <option key={structure.id} value={structure.id}>
                  {structure.label} ({structure.statusLabel})
                </option>
              ))}
              {first ? null : (
                <option value={SAME_AS_ABOVE}>Same as page above</option>
              )}
              {row.hasCode && row.foundBy !== "code" ? (
                <option value={USE_CODE}>Go by the code on the page</option>
              ) : null}
            </select>
            {changing ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setChanging(false);
                  setPickedJobId(null);
                }}
                className={cellLinkClassName}
              >
                Cancel
              </button>
            ) : null}
          </span>
        ) : out ? (
          row.kind === "blank" ? (
            "Blank back"
          ) : (
            "Left out"
          )
        ) : row.kind === "reading" ? (
          ""
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="font-semibold text-slate-900">{structureName}</span>
            {canApprove ? (
              <button
                type="button"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(row.seq);
                  setChanging(true);
                }}
                title="Pick a different structure for this page"
                className={cellLinkClassName}
              >
                Change
              </button>
            ) : null}
          </span>
        )}
      </td>

      <td className={`${cell} whitespace-nowrap`}>
        <ResultPill label={found.label} tone={found.tone} />
      </td>

      <td className={`${cell} min-w-[8rem]`}>
        {row.kind === "ready" || row.kind === "blocked" ? (
          row.lead ? (
            <span className="font-medium text-slate-900">{row.statusLabel}</span>
          ) : null
        ) : null}
        {row.notes.map((note) => (
          <span
            key={note}
            className={`block ${
              row.kind === "ready" ? "text-slate-500" : "font-medium text-amber-900"
            }`}
          >
            {note}
          </span>
        ))}
      </td>

      <td className={cell}>
        {row.canChange ? (
          <input
            type="checkbox"
            checked={row.changeTicked}
            disabled={!canApprove || busy}
            aria-label={`${structureName} changed`}
            title="Tick when this structure changed from the sheet you sent"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              onSelect(row.seq);
              actions.setChange(row, { changed: event.target.checked });
            }}
            className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed"
          />
        ) : null}
      </td>

      <td className={`${cell} min-w-[9rem]`}>
        {row.kind === "ready" || row.kind === "blocked" ? (
          row.lead ? (
            editing ? (
              <>
                <textarea
                  // What is saved came back: show it.
                  key={descriptionShown}
                  ref={descriptionInput}
                  rows={2}
                  defaultValue={descriptionShown}
                  readOnly={lockedByQuote}
                  maxLength={500}
                  aria-label={`${structureName} description`}
                  onBlur={saveTyped}
                  onKeyDown={saveOnEnter}
                  className={`${inputClassName} block w-full min-w-[9rem] resize-y`}
                />
                <span className="mt-0.5 block text-2xs text-slate-500">
                  Was: {row.description?.trim() || "no description"}
                </span>
                {lockedByQuote ? (
                  <span className="mt-0.5 block text-2xs font-medium text-amber-900">
                    It is on a won quote: changing its description or price
                    takes the Quotes permission.
                  </span>
                ) : null}
              </>
            ) : (
              (row.description ?? "")
            )
          ) : (
            <span className="text-slate-500">Another page of {structureName}</span>
          )
        ) : null}
      </td>

      <td className={`${cell} whitespace-nowrap tabular-nums`}>
        {price == null ? null : !price.onQuote ? (
          <span className="text-slate-500">Not on a quote</span>
        ) : editing ? (
          <>
            <span className="flex items-center gap-1.5">
              {discounted ? <span className="text-2xs text-slate-500">List</span> : null}
              <input
                key={priceShown}
                ref={priceInput}
                type="text"
                inputMode="decimal"
                defaultValue={priceShown}
                readOnly={lockedByQuote}
                aria-label={`${structureName} ${discounted ? "list price" : "price"} each`}
                onBlur={saveTyped}
                onKeyDown={saveOnEnter}
                className={`${inputClassName} w-20`}
              />
            </span>
            {discounted ? (
              <span className="mt-0.5 block text-2xs text-slate-700">
                {percentText(price.discountPercent)}% off, net{" "}
                {priceText(price.newUnitPrice ?? price.unitPrice)}
              </span>
            ) : null}
            <span className="mt-0.5 block text-2xs text-slate-500">
              Was {priceText(priceBase)}
            </span>
          </>
        ) : (
          <>
            {priceText(price.unitPrice)}
            {discounted ? (
              <span className="block text-2xs text-slate-500">
                List {priceText(price.listPrice!)}, {percentText(price.discountPercent)}%
                off
              </span>
            ) : null}
          </>
        )}
      </td>

      <td className={`${cell} whitespace-nowrap`}>
        {canApprove && row.kind !== "reading" ? (
          <button
            type="button"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              actions.setLeftOut(row, !out);
            }}
            title={
              out
                ? "Put the page back with the others"
                : "Leave this page out: it is not filed with any structure"
            }
            className={cellButtonClassName}
          >
            {out ? "Put Back" : "Leave Out"}
          </button>
        ) : null}
        {editing && row.editSheetUrl ? (
          <a
            href={row.editSheetUrl}
            target="_blank"
            rel="noreferrer"
            title="Open this structure's drill sheet in a new tab, to redraw it the way it was approved"
            onClick={(event) => event.stopPropagation()}
            className={`${cellLinkClassName} mt-1 block`}
          >
            Edit sheet
          </a>
        ) : null}
      </td>
    </tr>
  );
}
