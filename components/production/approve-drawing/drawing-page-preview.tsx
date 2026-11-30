"use client";

import { useState } from "react";
import {
  KeepZoomButton,
  PdfZoomButtons,
  usePreviewZoom,
} from "@/components/common/pdf-zoom-buttons";
import {
  PaperNote,
  paperSizeStyle,
  pictureUrlAtZoom,
} from "@/components/invoices/invoice-paper";
import {
  barButtonClassName,
  scanCardClassName,
} from "@/components/invoices/scan-in/scan-ui";
import type { ApproveDrawingRow } from "@/lib/approve-drawing/view-types";
import type { PdfZoom } from "@/lib/preview-zoom";

/**
 * The paper beside the grid: the dropped page of the selected row, turned
 * upright, with a box around the drill sheet code that was read. The zoom
 * buttons make the paper larger than its pane (it then scrolls both ways),
 * and "Keep zoom" makes the zoom showing the one Approve Drawing opens at
 * for the user's account.
 */
export function DrawingPagePreview({
  row,
  onPrevious,
  onNext,
  hasPrevious,
  hasNext,
  actions,
}: {
  row: ApproveDrawingRow | null;
  /** Step to the row above / below in the grid. */
  onPrevious: () => void;
  onNext: () => void;
  hasPrevious: boolean;
  hasNext: boolean;
  /** Buttons for the selected page (Turn, Leave Out…). */
  actions?: React.ReactNode;
}) {
  const zoomState = usePreviewZoom("approve-drawing");
  const zoom = zoomState.zoom;
  const hasPaper = row != null && row.kind !== "reading";
  const about = row
    ? row.kind === "leftOut"
      ? "Left out"
      : row.kind === "blank"
        ? "Blank back"
        : row.kind === "reading"
          ? "Not read yet"
          : row.structureId
            ? [row.jobNumber, row.structureNumber?.trim() || "No number"]
                .filter(Boolean)
                .join(" · ")
            : "No structure yet"
    : null;

  return (
    <section className={`${scanCardClassName} flex flex-col`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="text-sm font-semibold text-slate-900">
          {row ? `Page ${row.pgLabel}` : "No page selected"}
        </p>
        {about ? <p className="text-xs text-slate-500">{about}</p> : null}
        <div className="ml-auto inline-flex gap-1">
          <button
            type="button"
            onClick={onPrevious}
            disabled={!hasPrevious}
            aria-label="Previous page"
            title="The row above"
            className={`${barButtonClassName} px-2.5 py-1`}
          >
            ‹
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            aria-label="Next page"
            title="The row below"
            className={`${barButtonClassName} px-2.5 py-1`}
          >
            ›
          </button>
        </div>
      </div>

      {row && (actions || hasPaper) ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-1.5">
          {actions}
          {hasPaper ? (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <PdfZoomButtons
                zoomIndex={zoomState.zoomIndex}
                onZoomIndex={zoomState.setZoomIndex}
                buttonClassName={barButtonClassName}
              />
              <KeepZoomButton zoom={zoomState} className={barButtonClassName} />
            </div>
          ) : null}
        </div>
      ) : null}

      {row?.kind === "needsStructure" ? (
        <p className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {row.hasCode
            ? "The code on this page is not for a structure on this server."
            : "No code found on this page."}{" "}
          Pick the structure in the row, or leave the page out.
        </p>
      ) : null}

      <div
        className={
          zoom === 1
            ? "bg-slate-100 p-3"
            : // Zoomed, the paper scrolls in a box no taller than the window
              // leaves it (the same room the Scan In preview takes).
              "max-h-[min(calc(100vh_-_var(--app-header-height)_-_6.8125rem),55.875rem)] overflow-auto bg-slate-100 p-3"
        }
        data-drawing-preview-scroll
      >
        {!row ? (
          <PaperNote text="Click a row to see its page here." />
        ) : row.kind === "reading" ? (
          <PaperNote text="This page has not been read yet." />
        ) : (
          <DrawingPaper key={row.imageUrl} row={row} zoom={zoom} />
        )}
      </div>
    </section>
  );
}

function DrawingPaper({ row, zoom }: { row: ApproveDrawingRow; zoom: PdfZoom }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  // A sheet scanned sideways is wider than tall: let it take the pane's width.
  const [wide, setWide] = useState(false);
  const box = row.codeBox;
  // Keep the label inside the page when the code sits near the left edge.
  const labelOnLeft = box ? box.left + box.width < 0.45 : false;

  return (
    <div
      style={paperSizeStyle(wide ? "fill" : "fit", zoom)}
      className="relative mx-auto w-full border border-slate-300 bg-white shadow"
    >
      {state === "failed" ? (
        <div className="grid aspect-[612/792] place-items-center px-10 text-center text-sm text-slate-500">
          This page&apos;s picture could not be loaded.
        </div>
      ) : (
        /* A plain img: the picture is drawn by the server per page and is
           not something next/image should resize or cache. */
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={pictureUrlAtZoom(row.imageUrl, zoom)}
          alt={`Dropped page ${row.pgLabel}${row.structureNumber ? `, structure ${row.structureNumber}` : ""}`}
          onLoad={(event) => {
            const picture = event.currentTarget;
            setWide(picture.naturalWidth > picture.naturalHeight);
            setState("ready");
          }}
          onError={() => setState("failed")}
          className={`block h-auto w-full ${state === "loading" ? "min-h-[24rem] opacity-0" : ""}`}
        />
      )}
      {state === "loading" ? (
        <p className="absolute inset-0 grid place-items-center text-sm text-slate-400">
          Loading the page…
        </p>
      ) : null}
      {state === "ready" && box ? (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-emerald-600"
          style={{
            left: `${box.left * 100}%`,
            top: `${box.top * 100}%`,
            width: `${box.width * 100}%`,
            height: `${box.height * 100}%`,
          }}
        >
          <span
            className={`absolute bottom-full mb-1 whitespace-nowrap rounded-sm bg-emerald-600 px-1.5 py-0.5 text-2xs font-semibold text-white ${
              labelOnLeft ? "-left-0.5" : "-right-0.5"
            }`}
          >
            Code read
          </span>
        </div>
      ) : null}
    </div>
  );
}
