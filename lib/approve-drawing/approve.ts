import path from "path";
import { degrees, PDFDocument } from "pdf-lib";
import {
  Prisma,
  type PrismaClient,
} from "@/app/generated/prisma/client";
import { getJobSubfolders, getJobsRoot } from "@/lib/app-settings";
import { writeAuditLog } from "@/lib/auth/audit";
import {
  applyQuoteRevision,
  type QuoteRevisionMade,
} from "@/lib/approve-drawing/changes";
import {
  planDrawings,
  type DrawingStructureFacts,
  type DrawingStructurePlan,
} from "@/lib/approve-drawing/plan";
import {
  APPROVING_LOCK_STALE_MS,
  ApproveDrawingError,
  BATCH_GONE_MESSAGE,
  isApprovingNow,
  loadDrawingFacts,
} from "@/lib/approve-drawing/service";
import {
  approvedDrawingJobCopyName,
  approvedDrawingRelativePath,
  deleteDrawingBatchFolder,
  deleteDrawingSource,
  moveApprovedDrawing,
  readDrawingSource,
  removeApprovedDrawing,
  setAsideApprovedDrawing,
  writeApprovedDrawing,
} from "@/lib/approve-drawing/storage";
import {
  parseDrawingPages,
  parseDrawingSources,
  type DrawingScanPage,
} from "@/lib/approve-drawing/types";
import { registerJobFile } from "@/lib/job-files-service";
import { assertPathUnderJobsRoot } from "@/lib/job-path-security";
import { storagePathExists, writeFileWhole } from "@/lib/ticket-scan/storage";

/**
 * Approve (Production → Approve Drawing): for every structure whose pages
 * are ready, the pages become one signed PDF in storage/approved-drawings, a
 * copy goes into the job's cut sheets folder, and a structure that was Not
 * Submitted or Submitted is marked approved. Pages that still need a person
 * stay where they are.
 *
 * A structure whose row has "Changed" ticked also gets its new description
 * and price: on a new revision of its won quote, marked won
 * (lib/approve-drawing/changes.ts), or on the structure alone when it is on
 * no quote.
 */

export type ApproveDrawingActor = {
  id: string;
  displayName: string;
  /** May change quotes: a "Changed" row on a quoted structure needs it. */
  canChangeQuotes?: boolean;
};

/** What Approve did with one structure. */
export type ApprovedDrawingResult = {
  structureId: string;
  structureNumber: string | null;
  jobNumber: string | null;
  fileId: string;
  pageCount: number;
  /** This approval moved the structure to Approved. */
  markedApproved: boolean;
  /** An earlier approved copy was replaced (and kept as an earlier version). */
  replaced: boolean;
  /** The copy in the job folder: saved, not applicable, or failed (see warnings). */
  jobFolderCopy: "saved" | "none" | "failed";
  /** What "Changed" changed on it with this approval; null when nothing. */
  changed: { description: boolean; price: boolean } | null;
  warnings: string[];
};

export type ApproveDrawingsOutcome = {
  approved: ApprovedDrawingResult[];
  /** Structures that could not be filed, with the reason (their pages stay). */
  failures: { structure: string; error: string }[];
  /** The quote revisions made for changed structures, each marked won. */
  revisions: QuoteRevisionMade[];
  /** Left-out pages that went with the dropped PDFs once nothing was waiting. */
  clearedPages: number;
};

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function structureLabel(structure: DrawingStructureFacts): string {
  return structure.structureNumber?.trim() || "a structure with no number";
}

/**
 * Marks the batch as being approved, so a second click (or another screen)
 * cannot approve the same pages. With `expectedVersion`, a batch that changed
 * since the screen last saw it is refused.
 */
async function claimBatch(
  client: PrismaClient,
  batchId: string,
  expectedVersion: number | null,
): Promise<void> {
  const staleBefore = new Date(Date.now() - APPROVING_LOCK_STALE_MS);
  const claimed = await client.drawingScanBatch.updateMany({
    where: {
      id: batchId,
      ...(expectedVersion != null ? { version: expectedVersion } : {}),
      OR: [
        { approvingStartedAt: null },
        { approvingStartedAt: { lt: staleBefore } },
      ],
    },
    data: { approvingStartedAt: new Date(), version: { increment: 1 } },
  });
  if (claimed.count === 1) {
    return;
  }
  const row = await client.drawingScanBatch.findUnique({
    where: { id: batchId },
    select: { approvingStartedAt: true },
  });
  if (!row) {
    throw new ApproveDrawingError(BATCH_GONE_MESSAGE);
  }
  if (isApprovingNow(row.approvingStartedAt)) {
    throw new ApproveDrawingError(
      "These drawings are already being approved. Give it a moment.",
    );
  }
  throw new ApproveDrawingError(
    "These pages changed since this screen last loaded them. Check the rows, then click Approve again.",
  );
}

async function releaseBatch(client: PrismaClient, batchId: string): Promise<void> {
  await client.drawingScanBatch
    .updateMany({
      where: { id: batchId },
      data: { approvingStartedAt: null, version: { increment: 1 } },
    })
    .catch(() => undefined);
}

/** Opens each dropped PDF once, however many structures take pages from it. */
class SourcePdfs {
  private readonly loaded = new Map<string, Promise<PDFDocument>>();

  constructor(private readonly batchId: string) {}

  get(sourceId: string): Promise<PDFDocument> {
    let document = this.loaded.get(sourceId);
    if (!document) {
      document = readDrawingSource(this.batchId, sourceId).then((bytes) =>
        PDFDocument.load(bytes, { updateMetadata: false }),
      );
      this.loaded.set(sourceId, document);
    }
    return document;
  }
}

async function buildApprovedPdf(
  sources: SourcePdfs,
  structure: DrawingStructureFacts,
  pages: DrawingStructurePlan["pages"],
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  for (const page of pages) {
    const source = await sources.get(page.sourceId);
    if (page.sourcePage < 1 || page.sourcePage > source.getPageCount()) {
      throw new Error(`Page ${page.sourcePage} is not in the dropped PDF.`);
    }
    const [copied] = await output.copyPages(source, [page.sourcePage - 1]);
    if (page.rotation) {
      // On top of whatever turn the scanner already wrote into the page.
      copied!.setRotation(
        degrees((copied!.getRotation().angle + page.rotation) % 360),
      );
    }
    output.addPage(copied!);
  }
  output.setTitle(`${structureLabel(structure)} - Approved`);
  output.setSubject("Approved drill sheet");
  return output.save();
}

type JobFolderCopy = {
  status: ApprovedDrawingResult["jobFolderCopy"];
  path: string | null;
  warning: string | null;
};

/** The copy in the job's cut sheets folder. Never fails the approval. */
async function saveJobFolderCopy(
  client: PrismaClient,
  structure: DrawingStructureFacts,
  bytes: Uint8Array,
): Promise<JobFolderCopy> {
  if (!structure.jobId) {
    return { status: "none", path: null, warning: null };
  }
  const job = await client.job.findUnique({
    where: { id: structure.jobId },
    select: { folderPath: true },
  });
  const folderPath = job?.folderPath?.trim();
  if (!folderPath) {
    return { status: "none", path: null, warning: null };
  }
  try {
    if (!(await storagePathExists(folderPath))) {
      throw new Error(`the job folder was not found (${folderPath})`);
    }
    const subfolder = (await getJobSubfolders())[8] ?? "09 Cut Sheets";
    const outputPath = path.join(
      folderPath,
      subfolder,
      approvedDrawingJobCopyName(structure),
    );
    // The job folder comes from the database: keep the write inside the jobs root.
    assertPathUnderJobsRoot(await getJobsRoot(), outputPath);
    await writeFileWhole(outputPath, bytes);
    // Listing it on the job's Files tab is a nicety; the folder scan there
    // picks the file up later if this fails.
    await registerJobFile(client, structure.jobId, outputPath, subfolder).catch(
      () => undefined,
    );
    return { status: "saved", path: outputPath, warning: null };
  } catch (error) {
    return {
      status: "failed",
      path: null,
      warning: `The approved drawing is filed in the app, but its copy could not be put in the job folder: ${errorText(error, "the folder could not be written")}.`,
    };
  }
}

type ApprovalRun = {
  client: PrismaClient;
  batchId: string;
  actor: ApproveDrawingActor;
  sources: SourcePdfs;
  /** Pages still on the batch; shrinks as structures are filed. */
  remaining: DrawingScanPage[];
  /** Structures whose change already went on a quote revision. */
  changedOnQuote: Set<string>;
};

async function approveOneStructure(
  run: ApprovalRun,
  plan: DrawingStructurePlan,
  structure: DrawingStructureFacts,
): Promise<ApprovedDrawingResult> {
  const { client, actor } = run;
  const now = new Date();

  const current = await client.approvedDrawingFile.findMany({
    where: { jobStructureId: structure.id, isCurrent: true },
    select: { id: true, filePath: true },
  });
  const fresh = await client.jobStructure.findUnique({
    where: { id: structure.id },
    select: { status: true },
  });
  if (!fresh) {
    throw new ApproveDrawingError(
      "This structure was deleted a moment ago. Leave its pages out, or pick another structure.",
    );
  }

  const bytes = await buildApprovedPdf(run.sources, structure, plan.pages);
  const filePath = approvedDrawingRelativePath(structure);
  const seqs = new Set(plan.pages.map((page) => page.seq));
  const remaining = run.remaining.filter((page) => !seqs.has(page.seq));
  const marksApproved =
    fresh.status === "NOT_SUBMITTED" || fresh.status === "SUBMITTED";
  const change = plan.change;
  // A quoted structure's new words are on it already, with its revision.
  const describeHere =
    change?.description != null && !run.changedOnQuote.has(structure.id);

  // An earlier approved copy is kept, under another name. So is a file
  // nobody tracks that sits where the new one goes (left by an interrupted
  // approval): nothing signed is ever overwritten.
  const moves: { rowId: string | null; from: string; to: string }[] = [];
  let written = false;
  let fileId: string;
  try {
    for (const old of current) {
      const to = await setAsideApprovedDrawing(old.filePath);
      if (to) {
        moves.push({ rowId: old.id, from: old.filePath, to });
      }
    }
    const stray = await setAsideApprovedDrawing(filePath);
    if (stray) {
      moves.push({ rowId: null, from: filePath, to: stray });
    }
    await writeApprovedDrawing(filePath, bytes);
    written = true;

    // One transaction per structure: its approved-file row, its status, and
    // its pages leaving the batch all land together or not at all.
    fileId = await client.$transaction(async (tx) => {
      for (const old of current) {
        const moved = moves.find((move) => move.rowId === old.id);
        await tx.approvedDrawingFile.update({
          where: { id: old.id },
          data: {
            isCurrent: false,
            ...(moved ? { filePath: moved.to } : {}),
          },
        });
      }
      const created = await tx.approvedDrawingFile.create({
        data: {
          jobStructureId: structure.id,
          filePath,
          pageCount: plan.pages.length,
          fileSize: bytes.byteLength,
          sheetMadeAt: plan.sheetMadeAt ? new Date(plan.sheetMadeAt) : null,
          approvedBy: actor.displayName,
          changedAtApproval: change != null,
          descriptionBefore:
            change?.description != null ? (structure.description ?? "") : null,
          unitPriceBefore:
            change?.price != null && structure.quoteLine
              ? new Prisma.Decimal(structure.quoteLine.unitPrice)
              : null,
        },
        select: { id: true },
      });
      if (describeHere) {
        await tx.jobStructure.update({
          where: { id: structure.id },
          data: { description: change!.description },
        });
      }
      if (marksApproved) {
        await tx.jobStructure.update({
          where: { id: structure.id },
          data: {
            status: "APPROVED",
            approvedDate: now,
            // A signed copy came back: this is not a verbal or generated OK.
            usedGeneratedSubmittalForApproval: false,
          },
        });
      }
      await tx.drawingScanBatch.update({
        where: { id: run.batchId },
        data: { pagesJson: asJson(remaining) },
      });
      return created.id;
    });
  } catch (error) {
    // Nothing was recorded: put the files back the way they were.
    if (written) {
      await removeApprovedDrawing(filePath).catch(() => undefined);
    }
    for (const move of [...moves].reverse()) {
      await moveApprovedDrawing(move.to, move.from).catch(() => undefined);
    }
    throw error;
  }

  // The drawing is filed. Whatever goes wrong from here on is a warning on
  // the structure, never a failed approval.
  run.remaining = remaining;
  const result: ApprovedDrawingResult = {
    structureId: structure.id,
    structureNumber: structure.structureNumber,
    jobNumber: structure.jobNumber,
    fileId,
    pageCount: plan.pages.length,
    markedApproved: marksApproved,
    replaced: current.length > 0,
    jobFolderCopy: "none",
    changed: change
      ? { description: change.description != null, price: change.price != null }
      : null,
    warnings: [],
  };
  try {
    const copy = await saveJobFolderCopy(client, structure, bytes);
    result.jobFolderCopy = copy.status;
    if (copy.warning) {
      result.warnings.push(copy.warning);
    }
    if (copy.path) {
      await client.approvedDrawingFile.update({
        where: { id: fileId },
        data: { jobFolderCopyPath: copy.path },
      });
    }
  } catch (error) {
    result.jobFolderCopy = "failed";
    result.warnings.push(
      `The approved drawing is filed in the app, but its copy for the job folder ran into a problem: ${errorText(error, "unknown error")}.`,
    );
  }
  return result;
}

export const ANSWER_FIRST_MESSAGE =
  "Answer the question above the pages first: tick Nothing changed, or tick Changed on the rows that did.";
export const QUOTES_PERMISSION_MESSAGE =
  "A change on a quoted structure makes a new quote revision, which needs the Quotes permission. Untick Changed, or ask someone who has it.";

async function approveClaimedBatch(
  client: PrismaClient,
  batchId: string,
  actor: ApproveDrawingActor,
  nothingChanged: boolean,
): Promise<ApproveDrawingsOutcome> {
  const row = await client.drawingScanBatch.findUnique({
    where: { id: batchId },
    select: { sourcesJson: true, pagesJson: true },
  });
  if (!row) {
    throw new ApproveDrawingError(BATCH_GONE_MESSAGE);
  }
  const sources = parseDrawingSources(row.sourcesJson);
  const pages = parseDrawingPages(row.pagesJson);
  const facts = await loadDrawingFacts(client, pages);
  const plan = planDrawings({ pages, ...facts });
  if (plan.counts.reading > 0) {
    throw new ApproveDrawingError(
      "Some pages are still being read. Wait for the reading to finish, then click Approve.",
    );
  }
  if (plan.structures.length === 0) {
    throw new ApproveDrawingError(
      "No page is ready to approve yet. Pick the structure for the pages that need one.",
    );
  }

  if (plan.counts.changeTicked === 0 && !nothingChanged) {
    throw new ApproveDrawingError(ANSWER_FIRST_MESSAGE);
  }
  if (plan.revisions.length > 0 && !actor.canChangeQuotes) {
    throw new ApproveDrawingError(QUOTES_PERMISSION_MESSAGE);
  }

  const run: ApprovalRun = {
    client,
    batchId,
    actor,
    sources: new SourcePdfs(batchId),
    remaining: pages,
    changedOnQuote: new Set(),
  };
  const approved: ApprovedDrawingResult[] = [];
  const failures: ApproveDrawingsOutcome["failures"] = [];

  // First the quotes: one new revision per quote, holding every changed
  // structure on it, marked won. A structure whose revision could not be
  // made is not filed either, so its row stays with what was typed.
  const revisions: QuoteRevisionMade[] = [];
  const skipped = new Set<string>();
  const planByStructure = new Map(
    plan.structures.map((entry) => [entry.structureId, entry]),
  );
  for (const revision of plan.revisions) {
    try {
      revisions.push(
        await applyQuoteRevision(
          client,
          revision,
          revision.structureIds.map((structureId) => ({
            structureId,
            change: planByStructure.get(structureId)!.change!,
          })),
        ),
      );
      for (const structureId of revision.structureIds) {
        run.changedOnQuote.add(structureId);
      }
    } catch (error) {
      console.error(
        `[approve drawing] quote ${revision.quoteNumber} could not be revised`,
        error,
      );
      for (const structureId of revision.structureIds) {
        skipped.add(structureId);
        failures.push({
          structure: structureLabel(facts.structures.get(structureId)!),
          error: `Its change could not go on quote ${revision.quoteNumber}: ${errorText(error, "the revision could not be made")}`,
        });
      }
    }
  }

  for (const structurePlan of plan.structures) {
    if (skipped.has(structurePlan.structureId)) {
      continue;
    }
    const structure = facts.structures.get(structurePlan.structureId)!;
    try {
      approved.push(await approveOneStructure(run, structurePlan, structure));
    } catch (error) {
      console.error(
        `[approve drawing] ${structureLabel(structure)} could not be filed`,
        error,
      );
      failures.push({
        structure: structureLabel(structure),
        error: errorText(error, "It could not be filed."),
      });
    }
  }

  // What is left: the pages still waiting for a person. Pages that were left
  // out go with the dropped PDFs once nothing else is waiting.
  const waiting = run.remaining.filter((page) => !page.leftOut && !page.blank);
  let clearedPages = 0;
  if (waiting.length === 0) {
    clearedPages = run.remaining.length;
    await client.drawingScanBatch.deleteMany({ where: { id: batchId } });
    await deleteDrawingBatchFolder(batchId).catch(() => undefined);
  } else {
    const stillUsed = new Set(run.remaining.map((page) => page.sourceId));
    await client.drawingScanBatch.update({
      where: { id: batchId },
      data: {
        sourcesJson: asJson(sources.filter((source) => stillUsed.has(source.id))),
        pagesJson: asJson(run.remaining),
      },
    });
    for (const source of sources) {
      if (!stillUsed.has(source.id)) {
        await deleteDrawingSource(batchId, source.id).catch(() => undefined);
      }
    }
  }

  if (approved.length > 0) {
    const marked = approved.filter((entry) => entry.markedApproved).length;
    await writeAuditLog({
      userId: actor.id,
      action: "approveDrawing.approve",
      entityType: "JobStructure",
      entityId: approved[0]!.structureId,
      summary: `${actor.displayName} filed ${approved.length} approved drawing${approved.length === 1 ? "" : "s"} (${approved.map((entry) => entry.structureNumber ?? "no number").join(", ")}); ${marked} marked approved`,
      metadata: {
        drawings: approved.map((entry) => ({
          structureId: entry.structureId,
          structureNumber: entry.structureNumber,
          jobNumber: entry.jobNumber,
          pages: entry.pageCount,
          markedApproved: entry.markedApproved,
          replaced: entry.replaced,
          changed: entry.changed,
        })),
        quoteRevisions: revisions.map((entry) => entry.quoteNumber),
        failures,
      },
    }).catch(() => undefined);
  }

  return { approved, failures, revisions, clearedPages };
}

/**
 * Approves everything that is ready. `expectedVersion` is the version the
 * screen last saw: when the pages changed since, nothing is approved and the
 * person is asked to look again.
 */
export async function approveOpenDrawings(
  client: PrismaClient,
  batchId: string,
  actor: ApproveDrawingActor,
  options: {
    expectedVersion?: number | null;
    /** "Nothing changed, all as drawn" is ticked on the screen. */
    nothingChanged?: boolean;
  } = {},
): Promise<ApproveDrawingsOutcome> {
  await claimBatch(client, batchId, options.expectedVersion ?? null);
  try {
    return await approveClaimedBatch(
      client,
      batchId,
      actor,
      options.nothingChanged === true,
    );
  } finally {
    await releaseBatch(client, batchId);
  }
}
