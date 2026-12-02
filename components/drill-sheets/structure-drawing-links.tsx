import { DrillSheetPdfLink } from "@/components/drill-sheets/drill-sheet-pdf-link";
import {
  approvedDrawingDownloadUrl,
  type ApprovedDrawingInfo,
} from "@/lib/approve-drawing/current";

const SHEET_LINK_CLASS =
  "inline-flex rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-2xs font-medium text-sky-800 hover:bg-sky-100";
const APP_SHEET_CLASS = "inline-flex rounded-md btn-plain px-2 py-1 text-2xs font-medium";

/**
 * The drawing of one structure, wherever its drill sheet is offered. Once a
 * signed copy is on file (Production → Approve Drawing) that copy is the
 * working drawing: "Approved Drawing" opens it and "App sheet" opens the
 * app's own sheet, with a note when the sheet was saved after the signed
 * copy and one when the structure was changed at approval. Without one, the
 * drill sheet link is what it always was.
 *
 * Works from server and client components. Sits inside the caller's row of
 * buttons, so it renders its pieces side by side with no wrapper.
 */
export function StructureDrawingLinks({
  drillSheetId,
  approved,
  sheetLabel = "View PDF",
  className,
  appSheetClassName,
  noSignedCopyNote = false,
}: {
  /** Set when the structure has a drill sheet in the app. */
  drillSheetId: string | null;
  approved: ApprovedDrawingInfo | null;
  /** The drill sheet link's label when there is no signed copy. */
  sheetLabel?: string;
  /** Look of the main link (the signed copy, or the drill sheet without one). */
  className?: string;
  /** Look of "App sheet" beside the signed copy. */
  appSheetClassName?: string;
  /** Say so when an approved structure has no signed copy on file. */
  noSignedCopyNote?: boolean;
}) {
  if (!approved) {
    if (!drillSheetId) {
      return null;
    }
    return (
      <>
        <DrillSheetPdfLink
          drillSheetId={drillSheetId}
          label={sheetLabel}
          className={className}
        />
        {noSignedCopyNote ? (
          <span className="text-2xs text-slate-500">
            No signed copy, approved the old way
          </span>
        ) : null}
      </>
    );
  }

  return (
    <>
      <a
        href={approvedDrawingDownloadUrl(approved.fileId)}
        target="_blank"
        rel="noopener noreferrer"
        title={`The signed copy, approved ${approved.approvedOn}`}
        className={className ?? SHEET_LINK_CLASS}
      >
        Approved Drawing
      </a>
      {drillSheetId ? (
        <DrillSheetPdfLink
          drillSheetId={drillSheetId}
          label="App sheet"
          className={appSheetClassName ?? className ?? APP_SHEET_CLASS}
        />
      ) : null}
      {approved.changedAtApproval ? (
        <span className="text-2xs text-slate-600">
          Changed at approval {approved.approvedOn}
        </span>
      ) : null}
      {approved.changedNote ? (
        <span className="text-2xs font-medium text-amber-700">
          {approved.changedNote}
        </span>
      ) : null}
    </>
  );
}
