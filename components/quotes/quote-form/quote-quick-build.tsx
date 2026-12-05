"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { OneOffCreatedSheet } from "@/app/quotes/one-off-actions";
import {
  loadQuickBuildForQuote,
  type QuickBuildForQuoteData,
} from "@/app/quotes/quote-sheets-actions";
import {
  OneOffDrillSheets,
  type OneOffForQuote,
} from "@/components/quotes/one-off/one-off-drill-sheets";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { describeActionFailure, isActionError } from "@/lib/action-result";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";
import { quickBuildSeedForLine } from "@/lib/quotes/workbook-line-quick-build";

/**
 * Quote form → Quick Build: the job's Quick Build screen (setup strip,
 * sideways grid, live drill sheet) laid over the whole window, so the quote
 * form underneath keeps everything typed on it. "Save and Add to Quote"
 * saves the drill sheets on the job and hands them to the quote; going back
 * adds nothing.
 *
 * With `workbookLine` it opens on that old workbook structure line instead
 * of an empty setup: the line's numbers fill a row, and saving puts the new
 * Quick Build line in the old line's place (the quote form does that part).
 */
export function QuoteQuickBuild({
  jobId,
  priceListId,
  quoteLabel,
  quoteStructureNumbers,
  workbookLine = null,
  onSheetsSaved,
  onClose,
}: {
  jobId: string;
  /** The quote's price list, so the grid's prices are the quote's. */
  priceListId: string | null;
  /** "quote 26-118-Q1", or "this new quote". */
  quoteLabel: string;
  /** Structure numbers the quote's lines use, so new rows don't repeat one. */
  quoteStructureNumbers: string[];
  /** An old workbook structure line of the quote to redo here. */
  workbookLine?: EditableQuoteLineItem | null;
  onSheetsSaved: (
    sheets: OneOffCreatedSheet[],
    complete: boolean,
  ) => void | Promise<void>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const [data, setData] = useState<QuickBuildForQuoteData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadQuickBuildForQuote(jobId, priceListId)
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (isActionError(result)) {
          setLoadError(result.error);
        } else {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            describeActionFailure(error, "Could not open Quick Build."),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, priceListId]);

  // The quote form behind must not scroll under this screen.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // New rows must not take a number a line of the quote already uses.
  const fixedJob = useMemo(() => {
    if (!data) {
      return null;
    }
    const known = new Set(
      data.job.structureNumbers.map((number) => number.trim().toLowerCase()),
    );
    return {
      ...data.job,
      structureNumbers: [
        ...data.job.structureNumbers,
        ...quoteStructureNumbers.filter(
          (number) => !known.has(number.trim().toLowerCase()),
        ),
      ],
    };
    // The numbers are read once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // The old line's own number is free for its row: the row takes its place.
  const seedJob = useMemo(() => {
    if (!fixedJob || !workbookLine) {
      return fixedJob;
    }
    const own = workbookLine.item.trim().toLowerCase();
    const onJob = new Set(
      (data?.job.structureNumbers ?? []).map((number) =>
        number.trim().toLowerCase(),
      ),
    );
    return {
      ...fixedJob,
      structureNumbers: fixedJob.structureNumbers.filter(
        (number) =>
          number.trim().toLowerCase() !== own || onJob.has(own),
      ),
    };
  }, [data, fixedJob, workbookLine]);

  const seed = useMemo(() => {
    if (!data || !fixedJob || !workbookLine) {
      return null;
    }
    return quickBuildSeedForLine(workbookLine, {
      takenNumbers: fixedJob.structureNumbers,
      rectOpeningSizes: data.rectOptions.openingSizes,
    });
    // The line is read once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fixedJob]);
  const initial = useMemo(
    () =>
      seed
        ? {
            shapeChoice: seed.shape,
            circular: seed.circular,
            rect: seed.rect,
          }
        : null,
    [seed],
  );
  const lineLabel = workbookLine?.item.trim() || "this structure";

  const forQuote = useMemo<OneOffForQuote>(
    () => ({ actionsSlot, onSheetsSaved, onUnsavedChange: setUnsaved }),
    [actionsSlot, onSheetsSaved],
  );
  const mount = useMemo(() => ({ kind: "job" as const, jobId }), [jobId]);

  async function goBack() {
    if (
      unsaved &&
      !(await confirm({
        title: workbookLine
          ? `Go back without changing ${lineLabel}?`
          : "Go back without adding?",
        message: workbookLine
          ? `Nothing typed here is saved. ${workbookLine.item.trim() || "The line"} stays on the quote as it is.`
          : "The rows typed here are not saved. Going back to the quote loses them.",
        confirmLabel: workbookLine
          ? "Go Back, Change Nothing"
          : "Go Back, Add Nothing",
        cancelLabel: "Stay Here",
        variant: "danger",
      }))
    ) {
      return;
    }
    onClose();
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quote-quick-build-title"
      data-quote-quick-build
      className="fixed inset-0 z-40 overflow-y-auto bg-page"
      // The live drill sheet sticks below the app's top bar; here that is
      // this screen's own bar.
      style={{ "--app-header-height": "4rem" } as CSSProperties}
    >
      <div className="sticky top-0 z-30 flex min-h-[var(--app-header-height)] flex-wrap items-center gap-x-4 gap-y-2 border-b border-sidebar-edge bg-sidebar px-6 py-2">
        <div className="min-w-0">
          <h2
            id="quote-quick-build-title"
            className="text-sm font-semibold text-slate-900"
          >
            {workbookLine
              ? `${lineLabel} in Quick Build, for ${quoteLabel}`
              : `Quick Build for ${quoteLabel}`}
          </h2>
          <p className="text-2xs text-slate-600">
            {data
              ? `${data.job.jobNumber} — ${data.job.projectName}. `
              : ""}
            {workbookLine
              ? `Save and Add to Quote saves the drill sheet on the job and puts it on the quote in place of the old ${lineLabel} line.`
              : "Save and Add to Quote saves the drill sheets on the job and puts them on the quote with their castings."}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void goBack()}
            className="rounded-lg btn-plain px-3 py-2 text-xs font-semibold"
          >
            {workbookLine
              ? "Back to Quote, Change Nothing"
              : "Back to Quote, Add Nothing"}
          </button>
          <div
            ref={setActionsSlot}
            className="flex flex-wrap items-center gap-3"
          />
        </div>
      </div>

      <div className="px-6 py-4">
        {loadError ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {loadError}
          </p>
        ) : !data || !fixedJob || !seedJob ? (
          <p className="text-xs text-slate-600">Opening Quick Build…</p>
        ) : (
          <div className="space-y-4">
            {seed ? (
              <div
                data-workbook-line-notes
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
              >
                <p className="font-semibold">
                  {lineLabel} was built in the old workbook. Its numbers are
                  in the {seed.rowNumbers.length === 1 ? "row" : "rows"} below.
                </p>
                {seed.notes.map((note) => (
                  <p key={note} className="mt-1">
                    {note}
                  </p>
                ))}
              </div>
            ) : null}
            <OneOffDrillSheets
              circularOptions={data.circularOptions}
              rectOptions={data.rectOptions}
              drafts={[]}
              resume={null}
              mount={mount}
              fixedJob={seedJob}
              forQuote={forQuote}
              prices={data.prices}
              initial={initial}
            />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
