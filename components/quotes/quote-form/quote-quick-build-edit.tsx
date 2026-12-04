"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  loadQuickBuildEditForQuote,
  type QuickBuildEditForQuoteData,
} from "@/app/quotes/quote-sheets-actions";
import {
  OneOffEditSheets,
  type OneOffEditForQuote,
  type OneOffEditSavedSheet,
} from "@/components/quotes/one-off/one-off-edit-sheets";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { describeActionFailure, isActionError } from "@/lib/action-result";

/**
 * Quote form → the edit button of a Quick Build structure line: the drill
 * sheets behind the quote's Quick Build lines, in the Quick Build grids,
 * laid over the whole window so the quote form underneath keeps everything
 * typed on it. "Save and Update Quote" saves the changed sheets on the job
 * and brings the quote's lines up to date; going back changes nothing.
 */
export function QuoteQuickBuildEdit({
  jobId,
  sheetIds,
  activeSheetId,
  priceListId,
  quoteLabel,
  onSheetsSaved,
  onClose,
}: {
  jobId: string;
  /** The saved sheets behind the quote's Quick Build structure lines. */
  sheetIds: string[];
  /** The sheet of the line whose edit button was clicked. */
  activeSheetId: string | null;
  /** The quote's price list, so the grid's prices are the quote's. */
  priceListId: string | null;
  /** "quote 26-118-Q1", or "this new quote". */
  quoteLabel: string;
  onSheetsSaved: (
    sheets: OneOffEditSavedSheet[],
    complete: boolean,
  ) => void | Promise<void>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const [data, setData] = useState<QuickBuildEditForQuoteData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  // The sheets are read once, when the screen opens.
  const [openedSheetIds] = useState(sheetIds);

  useEffect(() => {
    let cancelled = false;
    loadQuickBuildEditForQuote({ jobId, sheetIds: openedSheetIds, priceListId })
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
  }, [jobId, openedSheetIds, priceListId]);

  // The quote form behind must not scroll under this screen.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const forQuote = useMemo<OneOffEditForQuote>(
    () => ({ actionsSlot, onSheetsSaved, onUnsavedChange: setUnsaved }),
    [actionsSlot, onSheetsSaved],
  );

  async function goBack() {
    if (
      unsaved &&
      !(await confirm({
        title: "Go back without saving?",
        message:
          "The changes typed here are not saved. Going back to the quote loses them.",
        confirmLabel: "Go Back, Change Nothing",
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
      aria-labelledby="quote-quick-build-edit-title"
      data-quote-quick-build-edit
      className="fixed inset-0 z-40 overflow-y-auto bg-page"
      // The live drill sheet sticks below the app's top bar; here that is
      // this screen's own bar.
      style={{ "--app-header-height": "4rem" } as CSSProperties}
    >
      <div className="sticky top-0 z-30 flex min-h-[var(--app-header-height)] flex-wrap items-center gap-x-4 gap-y-2 border-b border-sidebar-edge bg-sidebar px-6 py-2">
        <div className="min-w-0">
          <h2
            id="quote-quick-build-edit-title"
            className="text-sm font-semibold text-slate-900"
          >
            Quick Build structures on {quoteLabel}
          </h2>
          <p className="text-2xs text-slate-600">
            {data
              ? `${data.data.job.jobNumber} — ${data.data.job.projectName}. `
              : ""}
            Save and Update Quote saves the changed drill sheets on the job
            and brings their lines on the quote up to date.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void goBack()}
            className="rounded-lg btn-plain px-3 py-2 text-xs font-semibold"
          >
            Back to Quote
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
        ) : !data ? (
          <p className="text-xs text-slate-600">Opening Quick Build…</p>
        ) : (
          <OneOffEditSheets
            data={data.data}
            circularOptions={data.circularOptions}
            rectOptions={data.rectOptions}
            prices={data.prices}
            forQuote={forQuote}
            initialActiveId={activeSheetId}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
