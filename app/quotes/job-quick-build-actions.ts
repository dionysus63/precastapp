"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { createJobFolders, createJobRecord } from "@/lib/job-create";
import { withDatabaseRetry } from "@/lib/prisma";
import {
  isQuickBuildStarted,
  jobQuickBuildState,
  mergeDraftIntoQuickBuild,
  type JobQuickBuildSaveResult,
} from "@/lib/quotes/job-quick-build";
import {
  parseOneOffDraftState,
  serializeOneOffDraftState,
  type OneOffNewJobInput,
} from "@/lib/quotes/one-off-draft";
import { QUICK_BUILD_PATH } from "@/lib/quotes/quick-build-links";
import { createRowId } from "@/lib/quotes/structure-workbook";
import { returnActionError } from "@/lib/server/action-errors";

export type JobQuickBuildSaveInput = {
  jobId: string;
  /** The grids as they stand (OneOffDraftState), re-parsed server side. */
  state: unknown;
  /**
   * When this screen last loaded or saved the job's Quick Build (null if it
   * had none). A save is refused when someone else has saved since, so two
   * people working on the same job can't silently undo each other.
   */
  expectedSavedAt: string | null;
};

function formatSavedTime(date: Date): string {
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Saves the job's one Quick Build. The state is rebuilt from the client JSON
 * so a malformed field can't poison it. A state with nothing in it (no shape
 * picked, no rows) removes the record.
 */
export async function saveJobQuickBuild(input: JobQuickBuildSaveInput) {
  return returnActionError(async (): Promise<JobQuickBuildSaveResult> => {
    const user = await requirePermission(AppPermission.STRUCTURES_MANAGE);

    const jobId = String(input.jobId ?? "").trim();
    const parsed = parseOneOffDraftState(input.state);
    if (!jobId || !parsed) {
      throw new Error("There is nothing to save yet.");
    }
    const state = jobQuickBuildState(
      jobId,
      parsed.shapeChoice,
      parsed.circular,
      parsed.rect,
    );
    const savedBy = user.displayName ?? null;
    const expected =
      typeof input.expectedSavedAt === "string" && input.expectedSavedAt
        ? input.expectedSavedAt
        : null;

    const result = await withDatabaseRetry(async (client) => {
      const job = await client.job.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          quickBuild: { select: { updatedAt: true, savedBy: true } },
        },
      });
      if (!job) {
        throw new Error("That job was not found. It may have been deleted.");
      }
      const current = job.quickBuild;
      if (current && current.updatedAt.toISOString() !== expected) {
        throw new Error(
          `This job's Quick Build was saved ${formatSavedTime(current.updatedAt)}${
            current.savedBy ? ` by ${current.savedBy}` : ""
          }, after this screen opened. Reload the page to see that version; saving here would replace it.`,
        );
      }
      if (!isQuickBuildStarted(state)) {
        if (current) {
          await client.jobQuickBuild.deleteMany({ where: { jobId } });
        }
        return { savedAt: null, savedBy: null };
      }
      const stateJson = serializeOneOffDraftState(state);
      const saved = await client.jobQuickBuild.upsert({
        where: { jobId },
        create: { jobId, stateJson, savedBy },
        update: { stateJson, savedBy },
        select: { updatedAt: true, savedBy: true },
      });
      return {
        savedAt: saved.updatedAt.toISOString(),
        savedBy: saved.savedBy,
      };
    });

    revalidatePath(`/jobs/${jobId}`);
    return result;
  });
}

export type OpenJobQuickBuildInput = {
  job:
    | { mode: "existing"; jobId: string }
    | ({
        mode: "new";
        /** Being quoted, or already ours (as Quick Build used to assume). */
        status: "QUOTING" | "AWARDED";
      } & OneOffNewJobInput);
  /**
   * A draft saved for later before each job had its own Quick Build: its
   * structures go into this job's Quick Build and the draft is removed.
   */
  draftId?: string | null;
};

export type OpenJobQuickBuildResult = {
  jobId: string;
  jobNumber: string;
  projectName: string;
  jobCreated: boolean;
  /** False when a new job's folders couldn't be made on the file share. */
  folderCreated: boolean;
  /** Structures a draft brought into the job's Quick Build. */
  draftRows: number;
};

function optional(value: string): string | null {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed : null;
}

/**
 * The Quick Build page's way in: every Quick Build belongs to a job, so this
 * finds the job (or creates it), moves a draft into its Quick Build when one
 * is named, and says where to go.
 */
export async function openJobQuickBuild(input: OpenJobQuickBuildInput) {
  return returnActionError(async (): Promise<OpenJobQuickBuildResult> => {
    const actor = await requirePermission(AppPermission.STRUCTURES_MANAGE);
    if (input.job.mode === "new") {
      await requirePermission(AppPermission.JOBS_MANAGE);
    }

    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    const draft = draftId
      ? await withDatabaseRetry((client) =>
          client.oneOffDraft.findUnique({
            where: { id: draftId },
            select: { id: true, draftJson: true },
          }),
        )
      : null;
    const draftState = draft ? parseOneOffDraftState(draft.draftJson) : null;
    if (draftId && !draftState) {
      throw new Error(
        "That saved draft was not found. It may have been deleted or already opened.",
      );
    }

    let job: { id: string; jobNumber: string; projectName: string } | null;
    let folderCreated = true;
    if (input.job.mode === "existing") {
      const jobId = String(input.job.jobId ?? "").trim();
      job = await withDatabaseRetry((client) =>
        client.job.findUnique({
          where: { id: jobId },
          select: { id: true, jobNumber: true, projectName: true },
        }),
      );
      if (!job) {
        throw new Error("That job was not found. It may have been deleted.");
      }
    } else {
      const fields = input.job;
      if (!String(fields.projectName ?? "").trim()) {
        throw new Error("Enter a project name for the new job.");
      }
      if (!fields.customerId && !String(fields.customerName ?? "").trim()) {
        throw new Error("Pick or type a contractor for the new job.");
      }
      const awarded = fields.status === "AWARDED";
      const created = await createJobRecord({
        year: new Date().getFullYear(),
        customerId: fields.customerId,
        customerName: String(fields.customerName ?? "").trim(),
        projectName: fields.projectName.trim(),
        projectAddress: optional(fields.projectAddress),
        city: optional(fields.city),
        state: optional(fields.state),
        zip: optional(fields.zip),
        status: awarded ? "AWARDED" : "QUOTING",
        bidDate: null,
        awardedDate: awarded ? new Date() : null,
        contactName: optional(fields.contactName),
        contactEmail: optional(fields.contactEmail),
        contactPhone: optional(fields.contactPhone),
        notes: null,
        createdById: actor.id,
      });
      folderCreated = await createJobFolders(created);
      job = created;
    }

    let draftRows = 0;
    if (draft && draftState) {
      const jobId = job.id;
      const savedBy = actor.displayName ?? null;
      draftRows = await withDatabaseRetry((client) =>
        client.$transaction(async (tx) => {
          const current = await tx.jobQuickBuild.findUnique({
            where: { jobId },
            select: { stateJson: true },
          });
          const base = current ? parseOneOffDraftState(current.stateJson) : null;
          const merged = mergeDraftIntoQuickBuild(
            jobId,
            base,
            draftState,
            createRowId,
          );
          const before =
            (base?.circular.rows?.length ?? 0) + (base?.rect.rows?.length ?? 0);
          const after =
            (merged.circular.rows?.length ?? 0) + (merged.rect.rows?.length ?? 0);
          if (isQuickBuildStarted(merged)) {
            const stateJson = serializeOneOffDraftState(merged);
            await tx.jobQuickBuild.upsert({
              where: { jobId },
              create: { jobId, stateJson, savedBy },
              update: { stateJson, savedBy },
            });
          }
          await tx.oneOffDraft.deleteMany({ where: { id: draft.id } });
          return Math.max(0, after - before);
        }),
      );
    }

    revalidatePath(QUICK_BUILD_PATH);
    revalidatePath("/jobs");
    revalidatePath(`/jobs/${job.id}`);
    return {
      jobId: job.id,
      jobNumber: job.jobNumber,
      projectName: job.projectName,
      jobCreated: input.job.mode === "new",
      folderCreated,
      draftRows,
    };
  });
}
