import type { PrismaClient } from "@/app/generated/prisma/client";
import { drawingDateLabel, SHEET_CHANGE_SLACK_MS } from "@/lib/approve-drawing/plan";

/**
 * A structure's approved drawing, for every screen that offers its drill
 * sheet: the signed copy filed by Approve Drawing is the working drawing from
 * then on, and the app's own sheet stays beside it. No Node imports here:
 * client screens import the type.
 */

/** What a screen needs to offer the approved drawing of one structure. */
export type ApprovedDrawingInfo = {
  fileId: string;
  /** "11-30-2026": the day the signed copy was filed. */
  approvedOn: string;
  /** Set when the app's own sheet was saved after the signed copy. */
  changedNote: string | null;
  /**
   * "Changed" was ticked for it on Approve Drawing: it came back approved
   * with a different description or price than the sheet that was sent.
   */
  changedAtApproval: boolean;
};

export const CHANGED_AFTER_APPROVAL_NOTE = "Changed in the app after approval";
export const CHANGED_BEFORE_APPROVAL_NOTE =
  "Changed in the app after this copy was made";

/** `approvedDrawings: CURRENT_APPROVED_DRAWING` on a JobStructure query. */
export const CURRENT_APPROVED_DRAWING = {
  where: { isCurrent: true },
  orderBy: { createdAt: "desc" },
  take: 1,
  select: { id: true, createdAt: true, sheetMadeAt: true, changedAtApproval: true },
} as const;

/** `calc: SHEET_SAVED_AT` on a JobStructure query that does not load the calc row. */
export const SHEET_SAVED_AT = { select: { updatedAt: true } } as const;

/** The two relations together, for a query that loads neither yet. */
export const APPROVED_DRAWING_INCLUDE = {
  calc: SHEET_SAVED_AT,
  approvedDrawings: CURRENT_APPROVED_DRAWING,
} as const;

export type ApprovedDrawingSource = {
  /** The app's sheet: only its saves write this row. */
  calc?: { updatedAt: Date } | null;
  approvedDrawings?: {
    id: string;
    createdAt: Date;
    sheetMadeAt: Date | null;
    changedAtApproval?: boolean;
  }[];
};

export function approvedDrawingDownloadUrl(fileId: string): string {
  return `/api/approved-drawings/${fileId}/download`;
}

/**
 * The approved drawing on file for a structure row, or null when it has none
 * (never approved, or approved the old way).
 */
export function approvedDrawingInfo(
  row: ApprovedDrawingSource,
): ApprovedDrawingInfo | null {
  const file = row.approvedDrawings?.[0];
  if (!file) {
    return null;
  }
  const savedAt = row.calc?.updatedAt.getTime() ?? null;
  let changedNote: string | null = null;
  if (savedAt != null) {
    if (savedAt > file.createdAt.getTime()) {
      changedNote = CHANGED_AFTER_APPROVAL_NOTE;
    } else if (
      file.sheetMadeAt &&
      // The code on the sheet keeps its time to the minute.
      savedAt > file.sheetMadeAt.getTime() + SHEET_CHANGE_SLACK_MS
    ) {
      changedNote = CHANGED_BEFORE_APPROVAL_NOTE;
    }
  }
  return {
    fileId: file.id,
    approvedOn: drawingDateLabel(file.createdAt.toISOString()),
    changedNote,
    changedAtApproval: file.changedAtApproval === true,
  };
}

/** The approved drawing of one structure, for a page about that structure alone. */
export async function loadApprovedDrawingInfo(
  client: Pick<PrismaClient, "jobStructure">,
  structureId: string,
): Promise<ApprovedDrawingInfo | null> {
  const row = await client.jobStructure.findUnique({
    where: { id: structureId },
    select: APPROVED_DRAWING_INCLUDE,
  });
  return row ? approvedDrawingInfo(row) : null;
}
