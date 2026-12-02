"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import {
  approveOpenDrawings,
  type ApproveDrawingActor,
} from "@/lib/approve-drawing/approve";
import {
  addDrawingFiles,
  clearDrawingPagePick,
  discardDrawingBatch,
  readNextDrawingPages,
  removeDrawingSource,
  setDrawingPageChange,
  setDrawingPageLeftOut,
  setDrawingPageSameAsAbove,
  setDrawingPageStructure,
  turnDrawingPage,
} from "@/lib/approve-drawing/service";
import { approvedDrawingJobCopyName } from "@/lib/approve-drawing/storage";
import {
  approvedDrawingDownloadUrl,
  listJobStructureOptions,
  loadApproveDrawingView,
  loadJobApproved,
} from "@/lib/approve-drawing/view";
import type {
  ApproveDrawingActionResult,
  ApproveDrawingDone,
  ApproveDrawingJobApproved,
  ApproveDrawingStructureOption,
  ApproveDrawingView,
} from "@/lib/approve-drawing/view-types";
import { hasPermission } from "@/lib/auth/permissions";
import { requireAuth, requirePermission } from "@/lib/auth/session";
import { withDatabaseRetry } from "@/lib/prisma";
import {
  isNextRedirectError,
  translatePrismaError,
} from "@/lib/server/action-errors";

/**
 * Server actions behind Production → Approve Drawing. Every one returns the
 * fresh screen (`view`), so the screen never has to reload to show what
 * changed: on the office LAN only action return values and full page loads
 * are reliable (see lib/reload-after-action.ts).
 */

type Outcome = {
  notice?: string | null;
  warning?: string | null;
  done?: ApproveDrawingDone | null;
};

/**
 * Approving a drawing approves its structure, so it takes Production. A
 * change on a quoted structure makes a quote revision, which takes Quotes too.
 */
async function requireApprover(): Promise<ApproveDrawingActor> {
  const user = await requirePermission(AppPermission.PRODUCTION_MANAGE);
  return {
    id: user.id,
    displayName: user.displayName,
    canChangeQuotes: await hasPermission(user, AppPermission.QUOTES_MANAGE),
  };
}

async function loadView(
  canApprove: boolean,
  canChangeQuotes: boolean,
): Promise<ApproveDrawingView> {
  return withDatabaseRetry((client) =>
    loadApproveDrawingView(client, { canApprove, canChangeQuotes }),
  );
}

async function run(
  body: (actor: ApproveDrawingActor) => Promise<Outcome | void>,
): Promise<ApproveDrawingActionResult> {
  let actor: ApproveDrawingActor;
  try {
    actor = await requireApprover();
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    return { error: translatePrismaError(error).message };
  }

  try {
    const outcome = (await body(actor)) ?? {};
    const view = await loadView(true, actor.canChangeQuotes === true);
    return {
      view,
      notice: outcome.notice ?? null,
      warning: outcome.warning ?? null,
      done: outcome.done ?? null,
    };
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    // The screen may be out of date (that is often why it failed): send the
    // current one along so it catches up.
    const view = await loadView(true, actor.canChangeQuotes === true).catch(
      () => undefined,
    );
    return { error: translatePrismaError(error).message, view };
  }
}

/** The screen as it is now (coming back to the window, or after Back). */
export async function refreshApproveDrawing(): Promise<ApproveDrawingActionResult> {
  try {
    const user = await requireAuth();
    if (!(await hasPermission(user, AppPermission.PRODUCTION_VIEW))) {
      return { error: "You don't have permission to do that." };
    }
    const canApprove = await hasPermission(user, AppPermission.PRODUCTION_MANAGE);
    const canChangeQuotes = await hasPermission(user, AppPermission.QUOTES_MANAGE);
    return { view: await loadView(canApprove, canChangeQuotes) };
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    return { error: translatePrismaError(error).message };
  }
}

/** Drop the approved drill sheets: adds the PDFs to the pages being worked on. */
export async function uploadApprovedDrawings(
  formData: FormData,
): Promise<ApproveDrawingActionResult> {
  return run(async (actor) => {
    const files = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File);
    const result = await withDatabaseRetry((client) =>
      addDrawingFiles(client, files, actor.displayName),
    );
    return {
      warning: result.skipped.length > 0 ? result.skipped.join(" ") : null,
    };
  });
}

/** Reads the next few pages. The screen calls this until none are waiting. */
export async function readApprovedDrawingPages(
  batchId: string,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) => readNextDrawingPages(client, batchId));
  });
}

export async function setApprovedDrawingPageStructure(
  batchId: string,
  seq: number,
  structureId: string,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) =>
      setDrawingPageStructure(client, batchId, seq, structureId),
    );
  });
}

export async function setApprovedDrawingPageSameAsAbove(
  batchId: string,
  seq: number,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) =>
      setDrawingPageSameAsAbove(client, batchId, seq),
    );
  });
}

export async function clearApprovedDrawingPagePick(
  batchId: string,
  seq: number,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) => clearDrawingPagePick(client, batchId, seq));
  });
}

export async function setApprovedDrawingPageLeftOut(
  batchId: string,
  seq: number,
  leftOut: boolean,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) =>
      setDrawingPageLeftOut(client, batchId, seq, leftOut),
    );
  });
}

/**
 * "Changed" on a structure's row: ticked or not, and the description and
 * price typed for it. Nothing changes on the structure until Approve.
 */
export async function setApprovedDrawingPageChange(
  batchId: string,
  seq: number,
  change: { changed: boolean; description?: string | null; price?: string | null },
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) =>
      setDrawingPageChange(client, batchId, seq, change),
    );
  });
}

export async function turnApprovedDrawingPage(
  batchId: string,
  seq: number,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) => turnDrawingPage(client, batchId, seq));
  });
}

export async function removeApprovedDrawingFile(
  batchId: string,
  sourceId: string,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) =>
      removeDrawingSource(client, batchId, sourceId),
    );
  });
}

export async function discardApprovedDrawings(
  batchId: string,
): Promise<ApproveDrawingActionResult> {
  return run(async () => {
    await withDatabaseRetry((client) => discardDrawingBatch(client, batchId));
    return { notice: "Pages removed. Nothing in them was approved." };
  });
}

/**
 * Approve: every structure that is ready gets its signed drawing filed and,
 * when it was not approved yet, is marked approved. `version` is the pages as
 * the screen last saw them; if they changed since, nothing is approved.
 * `nothingChanged` is the "Nothing changed, all as drawn" tick: without it,
 * at least one row has to have Changed ticked.
 */
export async function approveDroppedDrawings(
  batchId: string,
  version: number,
  nothingChanged: boolean,
): Promise<ApproveDrawingActionResult> {
  return run(async (actor) => {
    const outcome = await withDatabaseRetry((client) =>
      approveOpenDrawings(client, batchId, actor, {
        expectedVersion: version,
        nothingChanged,
      }),
    );
    revalidatePath("/production");
    revalidatePath("/jobs", "layout");
    if (outcome.revisions.length > 0) {
      revalidatePath("/quotes", "layout");
    }

    const done: ApproveDrawingDone = {
      approved: outcome.approved.map((entry) => ({
        structureId: entry.structureId,
        label: [entry.jobNumber, entry.structureNumber?.trim() || "No number"]
          .filter(Boolean)
          .join(" · "),
        pageCount: entry.pageCount,
        markedApproved: entry.markedApproved,
        replaced: entry.replaced,
        jobFolderCopy: entry.jobFolderCopy,
        changed: entry.changed,
        downloadUrl: approvedDrawingDownloadUrl(entry.fileId),
        fileName: approvedDrawingJobCopyName({
          id: entry.structureId,
          structureNumber: entry.structureNumber,
        }),
        warnings: entry.warnings,
      })),
      failures: outcome.failures,
      revisions: outcome.revisions.map((revision) => ({
        quoteId: revision.quoteId,
        quoteNumber: revision.quoteNumber,
      })),
    };
    const nothingDone = done.approved.length === 0 && done.failures.length === 0;
    return {
      done: nothingDone ? null : done,
      notice:
        nothingDone && outcome.clearedPages > 0
          ? `${outcome.clearedPages} left-out page${outcome.clearedPages === 1 ? "" : "s"} taken off the screen.`
          : null,
    };
  });
}

/** The structures of a job the pages do not point at yet, for the pick list. */
export async function loadApproveDrawingJobStructures(
  jobId: string,
): Promise<{ structures: ApproveDrawingStructureOption[] } | { error: string }> {
  try {
    await requirePermission(AppPermission.PRODUCTION_VIEW);
    const byJob = await withDatabaseRetry((client) =>
      listJobStructureOptions(client, [jobId]),
    );
    return { structures: byJob[jobId] ?? [] };
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    return { error: translatePrismaError(error).message };
  }
}

/**
 * The structures already approved on the job the screen was opened from,
 * asked for again after Approve so the table shows what was just done.
 */
export async function loadApproveDrawingJobApproved(
  jobId: string,
): Promise<{ jobApproved: ApproveDrawingJobApproved | null } | { error: string }> {
  try {
    await requirePermission(AppPermission.PRODUCTION_VIEW);
    const jobApproved = await withDatabaseRetry((client) =>
      loadJobApproved(client, jobId),
    );
    return { jobApproved };
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    return { error: translatePrismaError(error).message };
  }
}
