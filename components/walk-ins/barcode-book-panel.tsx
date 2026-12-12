"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  forgetRemovedBarcodeBookChapterAction,
  markBarcodeBookPrinted,
} from "@/app/walk-ins/barcode-book/actions";
import { SectionCard } from "@/components/dashboard/section-card";
import { describeActionFailure } from "@/lib/action-result";
import { COVER_CHAPTER_KEY } from "@/lib/barcode-book/book-prints";
import type {
  BarcodeBookRow,
  BarcodeBookScreen,
} from "@/lib/barcode-book/book-screen";
import {
  tableBodyClassName,
  tableCellClassName,
  tableCompactClassName,
  tableHeaderCellStaticClassName,
  tableRowClassName,
} from "@/lib/table-styles";

/** How many changes a row lists before "and N more". */
const CHANGES_SHOWN = 8;

const tickBoxClassName = "h-4 w-4 rounded border-slate-300";
const smallButtonClassName =
  "rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold disabled:opacity-50";

/** The rows ticked when the screen opens: everything for a first printing,
 * afterwards only what the binder does not have right. */
function rowsToPrint(screen: BarcodeBookScreen): Set<string> {
  return new Set(
    screen.rows
      .filter((row) => !screen.everPrinted || row.needsPrint)
      .map((row) => row.key),
  );
}

function ChangesCell({ row }: { row: BarcodeBookRow }) {
  if (!row.lastPrinted) {
    return <span className="font-semibold text-amber-800">Never printed</span>;
  }
  if (row.changes.length === 0) {
    return <span className="text-slate-500">No changes</span>;
  }
  return (
    <ul className="space-y-0.5">
      {row.changes.slice(0, CHANGES_SHOWN).map((change) => (
        <li key={change} className="text-slate-900">
          {change}
        </li>
      ))}
      {row.changes.length > CHANGES_SHOWN ? (
        <li className="text-slate-500">
          and {row.changes.length - CHANGES_SHOWN} more
        </li>
      ) : null}
    </ul>
  );
}

/**
 * Walk-Ins → Barcode Book: tick chapters, open them as a PDF, and mark them
 * as printed so the app can say what changed since. The PDF opens through a
 * plain form in a new tab; the two saves answer with the whole screen.
 */
export function BarcodeBookPanel({ initial }: { initial: BarcodeBookScreen }) {
  const [screen, setScreen] = useState(initial);
  const [ticked, setTicked] = useState(() => rowsToPrint(initial));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const tickedRows = screen.rows.filter((row) => ticked.has(row.key));
  const needingPrint = screen.rows.filter((row) => row.needsPrint);
  const nothingTicked = tickedRows.length === 0;

  function toggle(key: string) {
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function markPrinted() {
    setError(null);
    const keys = tickedRows.map((row) => row.key);
    startTransition(async () => {
      try {
        const result = await markBarcodeBookPrinted(keys);
        if ("error" in result) {
          setError(result.error);
          return;
        }
        setScreen(result.screen);
        setTicked(rowsToPrint(result.screen));
        toast.success(
          `Marked as printed: ${result.marked} ${result.marked === 1 ? "part" : "parts"} of the book.`,
        );
      } catch (caught) {
        setError(describeActionFailure(caught, "Could not mark the book as printed."));
      }
    });
  }

  function forgetChapter(key: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await forgetRemovedBarcodeBookChapterAction(key);
        if ("error" in result) {
          setError(result.error);
          return;
        }
        setScreen(result.screen);
      } catch (caught) {
        setError(describeActionFailure(caught, "Could not take the chapter off the list."));
      }
    });
  }

  const hasChapters = screen.rows.some((row) => row.key !== COVER_CHAPTER_KEY);

  return (
    <>
      <SectionCard
        title="Print the book"
        description="One chapter for every product group, in the order set on Settings, Product Groups. Prices are list prices. The book is built from what is in the app right now."
      >
        {!hasChapters ? (
          <p className="text-xs text-slate-600">
            No product group has products yet, so there is nothing to print.
            Add products to a group on Settings, Product Groups.
          </p>
        ) : (
          <form
            action="/api/barcode-book/pdf"
            method="get"
            target="_blank"
            className="space-y-3"
          >
            <input type="hidden" name="pick" value="1" />
            <p className="text-xs text-slate-700" aria-live="polite">
              {!screen.everPrinted
                ? "The book has not been marked as printed yet. Print all of it, then press Mark as Printed."
                : needingPrint.length === 0
                  ? "The book is up to date: nothing changed since it was printed."
                  : `${needingPrint.length} ${needingPrint.length === 1 ? "part needs" : "parts need"} printing. They are ticked below.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setTicked(new Set(screen.rows.map((row) => row.key)))
                }
                className={smallButtonClassName}
              >
                Tick All
              </button>
              <button
                type="button"
                onClick={() =>
                  setTicked(new Set(needingPrint.map((row) => row.key)))
                }
                className={smallButtonClassName}
              >
                Tick What Changed
              </button>
              <button
                type="button"
                onClick={() => setTicked(new Set())}
                className={smallButtonClassName}
              >
                Untick All
              </button>
            </div>
            <table className={tableCompactClassName}>
              <thead>
                <tr>
                  <th className={tableHeaderCellStaticClassName}>Print</th>
                  <th className={tableHeaderCellStaticClassName}>Chapter</th>
                  <th className={tableHeaderCellStaticClassName}>Products</th>
                  <th className={tableHeaderCellStaticClassName}>Pages</th>
                  <th className={tableHeaderCellStaticClassName}>
                    Last printed
                  </th>
                  <th className={tableHeaderCellStaticClassName}>
                    Changes since
                  </th>
                </tr>
              </thead>
              <tbody className={tableBodyClassName}>
                {screen.rows.map((row) => {
                  const isCover = row.key === COVER_CHAPTER_KEY;
                  return (
                    <tr key={row.key} className={tableRowClassName}>
                      <td className={tableCellClassName}>
                        <input
                          type="checkbox"
                          name={isCover ? "cover" : "group"}
                          value={isCover ? "1" : row.key}
                          checked={ticked.has(row.key)}
                          onChange={() => toggle(row.key)}
                          aria-label={`Print ${row.name}`}
                          className={tickBoxClassName}
                        />
                      </td>
                      <td className={tableCellClassName}>
                        <span className="font-semibold text-slate-900">
                          {row.name}
                        </span>
                        {isCover ? (
                          <span className="ml-1.5 text-slate-500">
                            New Walk-In Ticket barcode, how to scan, chapter
                            list
                          </span>
                        ) : null}
                      </td>
                      <td className={tableCellClassName}>
                        {row.productCount ?? ""}
                      </td>
                      <td className={tableCellClassName}>{row.pageCount}</td>
                      <td className={`${tableCellClassName} whitespace-nowrap`}>
                        {row.lastPrinted ?? ""}
                      </td>
                      <td className={`${tableCellClassName} max-w-xl`}>
                        <ChangesCell row={row} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={nothingTicked}
                className="rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                Open Book PDF
              </button>
              <button
                type="button"
                onClick={markPrinted}
                disabled={nothingTicked || pending}
                className="rounded-lg btn-plain px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {pending ? "Saving..." : "Mark as Printed"}
              </button>
              <span className="text-xs text-slate-600">
                {screen.productCount} product
                {screen.productCount === 1 ? "" : "s"} on {screen.pageCount}{" "}
                page{screen.pageCount === 1 ? "" : "s"} in the whole book.
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Print at 100% (Actual size), not Fit to page, so the barcodes
              keep their size. Once the pages are in the binder, press Mark
              as Printed: from then on this screen shows what changed.
            </p>
            {error ? (
              <p role="alert" className="text-xs font-semibold text-red-700">
                {error}
              </p>
            ) : null}
          </form>
        )}
      </SectionCard>

      {screen.removedChapters.length > 0 ? (
        <SectionCard
          title="No longer in the book"
          count={screen.removedChapters.length}
          description="These chapters were printed, and their group has since been deleted or emptied. Take their pages out of the binder, then press Pages Removed."
        >
          <table className={tableCompactClassName}>
            <thead>
              <tr>
                <th className={tableHeaderCellStaticClassName}>Chapter</th>
                <th className={tableHeaderCellStaticClassName}>Last printed</th>
                <th className={tableHeaderCellStaticClassName} />
              </tr>
            </thead>
            <tbody className={tableBodyClassName}>
              {screen.removedChapters.map((chapter) => (
                <tr key={chapter.key} className={tableRowClassName}>
                  <td
                    className={`${tableCellClassName} font-semibold text-slate-900`}
                  >
                    {chapter.name}
                  </td>
                  <td className={tableCellClassName}>{chapter.lastPrinted}</td>
                  <td className={tableCellClassName}>
                    <button
                      type="button"
                      onClick={() => forgetChapter(chapter.key)}
                      disabled={pending}
                      className={smallButtonClassName}
                    >
                      Pages Removed
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      ) : null}

      {screen.problems.length > 0 ? (
        <SectionCard
          title="Printed without a barcode"
          count={screen.problems.length}
          description="These are in the book with their description and price, but their code cannot be a barcode that scans. Change the code on the product, or pick these on screen."
        >
          <table className={tableCompactClassName}>
            <thead>
              <tr>
                <th className={tableHeaderCellStaticClassName}>Chapter</th>
                <th className={tableHeaderCellStaticClassName}>Description</th>
                <th className={tableHeaderCellStaticClassName}>Code</th>
                <th className={tableHeaderCellStaticClassName}>Why</th>
              </tr>
            </thead>
            <tbody className={tableBodyClassName}>
              {screen.problems.map((problem) => (
                <tr key={problem.key} className={tableRowClassName}>
                  <td className={tableCellClassName}>{problem.chapterName}</td>
                  <td className={tableCellClassName}>{problem.name}</td>
                  <td className={tableCellClassName}>{problem.code}</td>
                  <td className={tableCellClassName}>{problem.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      ) : null}

      {screen.outsideBookCount > 0 ? (
        <SectionCard
          title="Not in the book"
          count={screen.outsideBookCount}
          description="These products can go on a ticket but are in no product group, so the book does not have them. Put a product in a group on Settings, Product Groups to add it."
        >
          <table className={tableCompactClassName}>
            <thead>
              <tr>
                <th className={tableHeaderCellStaticClassName}>Description</th>
                <th className={tableHeaderCellStaticClassName}>Code</th>
              </tr>
            </thead>
            <tbody className={tableBodyClassName}>
              {screen.outsideBook.map((product) => (
                <tr key={product.id} className={tableRowClassName}>
                  <td className={tableCellClassName}>{product.name}</td>
                  <td className={tableCellClassName}>{product.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {screen.outsideBookCount > screen.outsideBook.length ? (
            <p className="mt-2 text-xs text-slate-600">
              and {screen.outsideBookCount - screen.outsideBook.length} more.
            </p>
          ) : null}
        </SectionCard>
      ) : null}
    </>
  );
}
