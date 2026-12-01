import type {
  DrawingFoundBy,
  DrawingPlanCounts,
  DrawingRowKind,
} from "@/lib/approve-drawing/plan";
import type { ScanBox } from "@/lib/ticket-scan/types";

/**
 * Everything the Approve Drawing screen draws, as plain data. The server
 * builds it (lib/approve-drawing/view.ts) and every action returns a fresh
 * one, so the screen never has to re-fetch. No Node imports: the screen uses
 * these types too.
 */

/** One dropped page in the grid. */
export type ApproveDrawingRow = {
  seq: number;
  /** The Pg column: page number in its file, with the file's letter when
   * more than one file was dropped ("B3"). */
  pgLabel: string;
  kind: DrawingRowKind;
  /** How the page got its structure; null when it has none. */
  foundBy: DrawingFoundBy | null;
  /** A drill sheet code was read on the page. */
  hasCode: boolean;
  structureId: string | null;
  structureNumber: string | null;
  description: string | null;
  jobId: string | null;
  jobNumber: string | null;
  projectName: string | null;
  /** The structure's status now: "Submitted", "Approved" … */
  statusLabel: string;
  /** First page of its structure here: carries the structure's notes. */
  lead: boolean;
  notes: string[];
  /** Picture of the page for the preview, upright. */
  imageUrl: string;
  /** Where the code was found, on the picture as shown. */
  codeBox: ScanBox | null;
};

export type ApproveDrawingSource = {
  id: string;
  fileName: string;
  pageCount: number;
  /** "A", "B" … shown in the Pg column when there is more than one file. */
  letter: string;
};

export type ApproveDrawingOpen = {
  id: string;
  /** Sent back with Approve, so a stale screen cannot approve. */
  version: number;
  sources: ApproveDrawingSource[];
  counts: DrawingPlanCounts;
  /** Approve is running right now (someone clicked it a moment ago). */
  approving: boolean;
};

/** A job in the "pick the job" list of a page with no code. */
export type ApproveDrawingJobOption = {
  id: string;
  /** "26-014 Mott St Drainage" */
  label: string;
};

/** A structure in the "pick the structure" list. */
export type ApproveDrawingStructureOption = {
  id: string;
  /** "MH-1 · 48 in manhole, 6.50 ft wall" */
  label: string;
  statusLabel: string;
};

/** An approved drawing on file, newest first. */
export type ApproveDrawingRecent = {
  fileId: string;
  /** "11-30-2026, 3:42 PM" */
  filedLabel: string;
  approvedBy: string | null;
  jobId: string | null;
  jobNumber: string | null;
  projectName: string | null;
  structureId: string;
  structureNumber: string | null;
  pageCount: number;
  /** False for a copy a newer approval replaced. */
  isCurrent: boolean;
  downloadUrl: string;
  /** "MH-1 - Approved.pdf" */
  fileName: string;
};

/** One approved structure of the job the screen was opened from. */
export type ApproveDrawingJobApprovedRow = {
  structureId: string;
  structureNumber: string | null;
  description: string | null;
  /** "Approved", "In Production" … */
  statusLabel: string;
  /** "11-30-2026"; empty when no date was kept. */
  approvedLabel: string;
  /** The signed copy on file; null when it was approved without one. */
  drawing: { downloadUrl: string; pageCount: number } | null;
};

/**
 * The structures already approved on the job whose Production tab opened the
 * screen: what is done there, before the next PDF is dropped.
 */
export type ApproveDrawingJobApproved = {
  jobId: string;
  jobNumber: string;
  /** Every structure of the job, approved or not. */
  structureCount: number;
  rows: ApproveDrawingJobApprovedRow[];
};

export type ApproveDrawingView = {
  /** When the server built this (ms), to spot a screen restored by Back. */
  loadedAt: number;
  /** Has the Production permission that Approve needs. */
  canApprove: boolean;
  open: ApproveDrawingOpen | null;
  rows: ApproveDrawingRow[];
  jobs: ApproveDrawingJobOption[];
  /** Structures of the jobs the pages already point at, by job id. */
  structuresByJob: Record<string, ApproveDrawingStructureOption[]>;
  /** The job most pages belong to: where a page with no code starts. */
  defaultJobId: string | null;
  recent: ApproveDrawingRecent[];
};

/** What one Approve click did, for the green and amber notes above the grid. */
export type ApproveDrawingDone = {
  approved: {
    structureId: string;
    label: string;
    pageCount: number;
    markedApproved: boolean;
    replaced: boolean;
    jobFolderCopy: "saved" | "none" | "failed";
    downloadUrl: string;
    fileName: string;
    warnings: string[];
  }[];
  failures: { structure: string; error: string }[];
};

export type ApproveDrawingActionResult =
  | {
      view: ApproveDrawingView;
      notice?: string | null;
      warning?: string | null;
      done?: ApproveDrawingDone | null;
      error?: undefined;
    }
  | { error: string; view?: ApproveDrawingView };
