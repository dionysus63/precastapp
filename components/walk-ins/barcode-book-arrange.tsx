"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  moveBarcodeBookChapterAction,
  renderBarcodeBookChapterPreviewAction,
  resetBarcodeBookChapterOrderAction,
  saveBarcodeBookChapterAction,
  setBarcodeBookHideCodesAction,
  type BarcodeBookArrangeRefused,
} from "@/app/walk-ins/barcode-book/actions";
import {
  LivePdfPreview,
  isPreviewBesideInputs,
  portraitPreviewDrawerPaneClassName,
  portraitPreviewSplitClassName,
  previewDrawerOnlyClassName,
} from "@/components/common/live-pdf-preview";
import { SectionCard } from "@/components/dashboard/section-card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { describeActionFailure } from "@/lib/action-result";
import type {
  BarcodeBookArrange,
  BarcodeBookArrangeChapter,
  BarcodeBookArrangeRow,
} from "@/lib/barcode-book/book-arrange";
import {
  BOOK_COLUMNS_PER_PAGE,
  layOutColumns,
  pagesForColumns,
} from "@/lib/barcode-book/book-layout";
import { formatUsd } from "@/lib/format";
import { moveRowsToSlot } from "@/lib/product-groups/group-editing";
import {
  tableBodyClassName,
  tableCellClassName,
  tableClassName,
  tableHeaderCellClassName,
  tableHeaderCellWrapClassName,
} from "@/lib/table-styles";

const toolButtonClassName =
  "rounded-md btn-plain px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50";
const arrowButtonClassName =
  "h-7 w-7 rounded-md btn-plain text-2xs font-bold leading-none disabled:cursor-not-allowed disabled:opacity-40";
const tickBoxClassName = "h-4 w-4 cursor-pointer accent-slate-900 align-middle";
const pickedRowClassName = "bg-sky-100";
/** A dark line above the row whose product starts a page. */
const pageStartRowClassName =
  "[&>td]:border-t-[3px] [&>td]:border-t-charcoal";

type Saved = { arrange: BarcodeBookArrange };

const NO_ROWS: BarcodeBookArrangeRow[] = [];

/** Where a row prints: its page in the chapter and the column on it. */
type Landing = { page: number; side: "left" | "right"; startsPage: boolean };

/** Lays the rows out the way the PDF does and says where each one lands. */
function landings(rows: readonly BarcodeBookArrangeRow[]): {
  byMember: Map<string, Landing>;
  pageCount: number;
} {
  const columns = layOutColumns(rows);
  const byMember = new Map<string, Landing>();
  columns.forEach((column, columnIndex) => {
    const leftColumn = columnIndex % BOOK_COLUMNS_PER_PAGE === 0;
    column.forEach((row, rowIndex) => {
      byMember.set(row.memberId, {
        page: Math.floor(columnIndex / BOOK_COLUMNS_PER_PAGE) + 1,
        side: leftColumn ? "left" : "right",
        startsPage: leftColumn && rowIndex === 0 && columnIndex > 0,
      });
    });
  });
  return { byMember, pageCount: pagesForColumns(columns.length) };
}

const previewRequestKey = (
  chapter: BarcodeBookArrangeChapter,
  hideCodes: boolean,
) =>
  JSON.stringify({
    groupId: chapter.groupId,
    hideCodes,
    rows: chapter.rows.map((row) => ({
      memberId: row.memberId,
      newPage: row.newPage,
    })),
  });

function loadChapterPreview(requestKey: string) {
  const { groupId, rows, hideCodes } = JSON.parse(requestKey);
  return renderBarcodeBookChapterPreviewAction(groupId, rows, hideCodes);
}

/**
 * Walk-Ins → Barcode Book → Arrange: the chapters in binder order, the
 * picked chapter's products in the order they print, and that chapter's PDF.
 * Asked for by Nick on 2026-12-14: change the order, start a new page where
 * he chooses, no sub-group headings, and a tick that leaves the product
 * codes off the pages.
 *
 * Every change shows at once and saves by itself. Each save answers with the
 * book as the database holds it, which then replaces what is on screen (only
 * the newest answer: an older one would undo what was done since).
 */
export function BarcodeBookArrangePanel({
  initial,
}: {
  initial: BarcodeBookArrange;
}) {
  const confirm = useConfirm();
  const [arrange, setArrange] = useState(initial);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savesRunning, setSavesRunning] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [previewDrawerOpen, setPreviewDrawerOpen] = useState(false);
  const latestSave = useRef(0);

  useEffect(() => {
    if (!previewDrawerOpen) {
      return;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewDrawerOpen]);

  const { chapters, hideCodes } = arrange;
  const picked =
    chapters.find((chapter) => chapter.groupId === pickedId) ??
    chapters[0] ??
    null;
  const rows = picked?.rows ?? NO_ROWS;
  const landing = useMemo(() => landings(rows), [rows]);
  const chapterPages = useMemo(
    () =>
      new Map(
        chapters.map((chapter) => [
          chapter.groupId,
          landings(chapter.rows).pageCount,
        ]),
      ),
    [chapters],
  );

  // ---------------------------------------------------------------- saving

  async function change(
    optimistic: BarcodeBookArrange,
    call: () => Promise<Saved | BarcodeBookArrangeRefused>,
  ) {
    const request = ++latestSave.current;
    setArrange(optimistic);
    setError(null);
    setSavesRunning((count) => count + 1);
    try {
      const result = await call();
      const isNewest = request === latestSave.current;
      if ("error" in result) {
        setError(result.error);
        toast.error(result.error);
      }
      if (isNewest && result.arrange) {
        setArrange(result.arrange);
      }
    } catch (caught) {
      const message = describeActionFailure(
        caught,
        "That change could not be saved. Reload the page and try again.",
      );
      setError(message);
      toast.error(message);
    } finally {
      setSavesRunning((count) => count - 1);
    }
  }

  function saveRows(nextRows: BarcodeBookArrangeRow[]) {
    if (!picked) {
      return;
    }
    const groupId = picked.groupId;
    void change(
      {
        ...arrange,
        chapters: chapters.map((chapter) =>
          chapter.groupId === groupId
            ? { ...chapter, rows: nextRows, hasOwnOrder: true }
            : chapter,
        ),
      },
      () =>
        saveBarcodeBookChapterAction(
          groupId,
          nextRows.map((row) => ({
            memberId: row.memberId,
            newPage: row.newPage,
          })),
        ),
    );
  }

  function moveRow(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= rows.length) {
      return;
    }
    const next = [...rows];
    [next[index], next[to]] = [next[to]!, next[index]!];
    saveRows(next);
  }

  function toggleNewPage(memberId: string) {
    saveRows(
      rows.map((row) =>
        row.memberId === memberId ? { ...row, newPage: !row.newPage } : row,
      ),
    );
  }

  function moveChapter(groupId: string, direction: "up" | "down") {
    const from = chapters.findIndex((chapter) => chapter.groupId === groupId);
    const to = direction === "up" ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= chapters.length) {
      return;
    }
    const next = [...chapters];
    [next[from], next[to]] = [next[to]!, next[from]!];
    void change({ ...arrange, chapters: next }, () =>
      moveBarcodeBookChapterAction(groupId, direction),
    );
  }

  function toggleHideCodes() {
    const hide = !hideCodes;
    void change({ ...arrange, hideCodes: hide }, () =>
      setBarcodeBookHideCodesAction(hide),
    );
  }

  async function backToGroupOrder() {
    if (!picked) {
      return;
    }
    const groupId = picked.groupId;
    const confirmed = await confirm({
      title: "Use the Product Groups order?",
      message: `"${picked.name}" goes back to the order set on Settings, Product Groups, and follows it from now on. The New page ticks stay on their products.`,
      confirmLabel: "Use That Order",
    });
    if (!confirmed) {
      return;
    }
    void change(arrange, () => resetBarcodeBookChapterOrderAction(groupId));
  }

  // ------------------------------------------------------------------ drag

  function clearDrag() {
    setDragId(null);
    setDropSlot(null);
  }

  /** Above the row when the pointer is in its top half, else under it. */
  function slotFor(event: DragEvent<HTMLTableRowElement>, index: number) {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY - box.top < box.height / 2 ? index : index + 1;
  }

  function dropRow(slot: number) {
    const dragged = dragId;
    clearDrag();
    if (!dragged) {
      return;
    }
    const order = moveRowsToSlot(
      rows.map((row) => row.memberId),
      new Set([dragged]),
      slot,
    );
    if (order.every((memberId, index) => memberId === rows[index]?.memberId)) {
      return;
    }
    const rowById = new Map(rows.map((row) => [row.memberId, row]));
    saveRows(order.map((memberId) => rowById.get(memberId)!));
  }

  // ---------------------------------------------------------------- render

  if (!picked) {
    return (
      <p className="text-xs text-slate-600">
        No product group has products yet, so there is nothing to arrange. Add
        products to a group on Settings, Product Groups.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setPreviewDrawerOpen(!isPreviewBesideInputs())}
          className={`${toolButtonClassName} ${previewDrawerOnlyClassName}`}
        >
          Show chapter PDF
        </button>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-900">
          <input
            type="checkbox"
            checked={hideCodes}
            onChange={toggleHideCodes}
            className={tickBoxClassName}
          />
          Hide product codes
        </label>
        <span className="text-xs text-slate-500">
          {hideCodes
            ? "The whole book prints without codes, the price where the code was."
            : "The whole book prints the code under each barcode."}
        </span>
        <span className="text-xs text-slate-500" aria-live="polite">
          {savesRunning > 0 ? "Saving…" : "Changes save by themselves."}
        </span>
        {error ? (
          <span role="alert" className="text-xs font-semibold text-red-700">
            {error}
          </span>
        ) : null}
      </div>

      <div className={portraitPreviewSplitClassName}>
        <div className="flex min-w-0 flex-wrap items-start gap-4">
          <SectionCard
            title="Chapters"
            count={chapters.length}
            noPadding
            className="min-w-0 flex-[0_1_19rem]"
          >
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={`${tableHeaderCellClassName} w-px`}>Move</th>
                  <th className={tableHeaderCellClassName}>Chapter</th>
                  <th className={`${tableHeaderCellClassName} w-px`}>Pages</th>
                </tr>
              </thead>
              <tbody className={tableBodyClassName}>
                {chapters.map((chapter, index) => {
                  const isPicked = chapter.groupId === picked.groupId;
                  return (
                    <tr
                      key={chapter.groupId}
                      data-chapter={chapter.name}
                      aria-current={isPicked ? "true" : undefined}
                      onClick={() => setPickedId(chapter.groupId)}
                      className={`cursor-pointer ${
                        isPicked ? pickedRowClassName : "hover:bg-slate-50/60"
                      }`}
                    >
                      <td className={`${tableCellClassName} whitespace-nowrap`}>
                        <span className="flex gap-1">
                          <button
                            type="button"
                            aria-label={`Move ${chapter.name} up`}
                            disabled={index === 0}
                            onClick={(event) => {
                              event.stopPropagation();
                              moveChapter(chapter.groupId, "up");
                            }}
                            className={arrowButtonClassName}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${chapter.name} down`}
                            disabled={index === chapters.length - 1}
                            onClick={(event) => {
                              event.stopPropagation();
                              moveChapter(chapter.groupId, "down");
                            }}
                            className={arrowButtonClassName}
                          >
                            ▼
                          </button>
                        </span>
                      </td>
                      <td
                        className={`${tableCellClassName} font-semibold text-slate-900`}
                      >
                        {chapter.name}
                      </td>
                      <td className={`${tableCellClassName} tabular-nums`}>
                        {chapterPages.get(chapter.groupId) ?? 1}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-slate-200 px-3 py-2 text-2xs text-slate-500">
              The order in the binder. Each chapter starts on a new page.
              Moving one also moves its group on Settings, Product Groups.
            </p>
          </SectionCard>

          <SectionCard
            title={picked.name}
            count={rows.length}
            noPadding
            className="min-w-0 flex-[1_1_34rem]"
            action={
              picked.hasOwnOrder ? (
                <button
                  type="button"
                  onClick={() => void backToGroupOrder()}
                  className={toolButtonClassName}
                >
                  Use Product Groups Order
                </button>
              ) : null
            }
          >
            <div className="overflow-x-auto">
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={`${tableHeaderCellClassName} w-px`}>Move</th>
                    <th className={`${tableHeaderCellClassName} w-px`}>#</th>
                    <th className={tableHeaderCellClassName}>Description</th>
                    <th className={tableHeaderCellClassName}>Code</th>
                    <th className={`${tableHeaderCellWrapClassName} w-px`}>
                      List price
                    </th>
                    <th className={`${tableHeaderCellWrapClassName} w-px`}>
                      New page
                    </th>
                    <th className={`${tableHeaderCellClassName} w-px`}>
                      Lands on
                    </th>
                  </tr>
                </thead>
                <tbody className={tableBodyClassName}>
                  {rows.map((row, index) => {
                    const lands = landing.byMember.get(row.memberId);
                    const edge =
                      dragId == null
                        ? ""
                        : dropSlot === index
                          ? "[&>td]:border-t-2 [&>td]:border-t-sky-500"
                          : dropSlot === index + 1 && index === rows.length - 1
                            ? "[&>td]:border-b-2 [&>td]:border-b-sky-500"
                            : "";
                    return (
                      <tr
                        key={row.memberId}
                        data-product-code={row.code}
                        data-page-start={lands?.startsPage ? "true" : undefined}
                        onDragOver={(event) => {
                          if (dragId == null) {
                            return;
                          }
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDropSlot(slotFor(event, index));
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          dropRow(slotFor(event, index));
                        }}
                        className={`hover:bg-slate-50/60 ${
                          dragId === row.memberId ? "opacity-40" : ""
                        } ${edge || (lands?.startsPage ? pageStartRowClassName : "")}`}
                      >
                        <td className={`${tableCellClassName} whitespace-nowrap`}>
                          <span className="flex gap-1">
                            <button
                              type="button"
                              aria-label={`Move ${row.code} up`}
                              disabled={index === 0}
                              onClick={() => moveRow(index, -1)}
                              className={arrowButtonClassName}
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${row.code} down`}
                              disabled={index === rows.length - 1}
                              onClick={() => moveRow(index, 1)}
                              className={arrowButtonClassName}
                            >
                              ▼
                            </button>
                          </span>
                        </td>
                        <td
                          className={`${tableCellClassName} select-none text-slate-500`}
                        >
                          <span
                            draggable
                            onDragStart={(event) => {
                              setDragId(row.memberId);
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData(
                                "text/plain",
                                row.memberId,
                              );
                              const tableRow =
                                event.currentTarget.closest("tr");
                              if (tableRow) {
                                event.dataTransfer.setDragImage(
                                  tableRow,
                                  16,
                                  12,
                                );
                              }
                            }}
                            onDragEnd={clearDrag}
                            title="Drag to move this row"
                            className="block cursor-grab tabular-nums active:cursor-grabbing"
                          >
                            {index + 1}
                          </span>
                        </td>
                        <td
                          className={`${tableCellClassName} font-semibold text-slate-900`}
                        >
                          {row.name || row.code}
                        </td>
                        <td
                          className={`${tableCellClassName} whitespace-nowrap text-slate-600`}
                        >
                          {row.code}
                        </td>
                        <td
                          className={`${tableCellClassName} whitespace-nowrap tabular-nums`}
                        >
                          {formatUsd(row.listPrice)}
                        </td>
                        <td className={tableCellClassName}>
                          {index > 0 ? (
                            <input
                              type="checkbox"
                              aria-label={`Start a new page at ${row.code}`}
                              checked={row.newPage}
                              onChange={() => toggleNewPage(row.memberId)}
                              className={tickBoxClassName}
                            />
                          ) : null}
                        </td>
                        <td
                          className={`${tableCellClassName} whitespace-nowrap text-slate-600`}
                        >
                          {lands ? `Page ${lands.page}, ${lands.side}` : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-200 px-3 py-2 text-2xs text-slate-500">
              Any product can go anywhere in its chapter: press the arrows, or
              drag a row by its number. Tick New page to start a page at that
              product. A dark line marks where each page starts.{" "}
              {picked.hasOwnOrder
                ? "This chapter has its own order: a product added to its group later prints at the end until it is moved. The walk-in ticket's list keeps the Product Groups order."
                : "Until it is arranged here, this chapter follows the order on Settings, Product Groups."}
            </p>
          </SectionCard>
        </div>

        <div
          className={portraitPreviewDrawerPaneClassName(previewDrawerOpen)}
          data-preview-drawer={previewDrawerOpen ? "open" : "closed"}
        >
          <LivePdfPreview
            title="Chapter PDF"
            subject={picked.name}
            requestKey={previewRequestKey(picked, hideCodes)}
            load={loadChapterPreview}
            emptyNote="Pick a chapter to see its pages here."
            loadingNote="Drawing the chapter…"
            live={false}
            debounceMs={400}
            actions={
              <button
                type="button"
                onClick={() => setPreviewDrawerOpen(false)}
                className={`rounded btn-plain px-2 py-0.5 text-2xs font-semibold ${previewDrawerOnlyClassName}`}
              >
                Close preview
              </button>
            }
          />
        </div>
      </div>
    </div>
  );
}
