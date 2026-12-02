import type { PrismaClient } from "@/app/generated/prisma/client";
import { structureStatusOptions } from "@/components/structures/structure-utils";
import { approvedDrawingDownloadUrl } from "@/lib/approve-drawing/current";
import {
  drawingDateLabel,
  resolveStructureChange,
  type DrawingStructureFacts,
} from "@/lib/approve-drawing/plan";
import { isApprovingNow, loadOpenDrawingPlan } from "@/lib/approve-drawing/service";
import { approvedDrawingJobCopyName } from "@/lib/approve-drawing/storage";
import { buildDrawingPgLabels } from "@/lib/approve-drawing/types";
import type {
  ApproveDrawingJobApproved,
  ApproveDrawingJobOption,
  ApproveDrawingOpen,
  ApproveDrawingRecent,
  ApproveDrawingRow,
  ApproveDrawingStructureOption,
  ApproveDrawingView,
} from "@/lib/approve-drawing/view-types";
import { NO_CODE_NOTE } from "@/lib/ticket-scan/reader";
import { rotateScanBox } from "@/lib/ticket-scan/types";

/**
 * Builds everything the Approve Drawing screen draws: the dropped pages with
 * what Approve would do, the lists for picking a structure by hand, and the
 * approved drawings filed lately.
 */

const RECENT_SHOWN = 12;
const JOBS_SHOWN = 600;

const STATUS_LABELS: Record<string, string> = Object.fromEntries(
  structureStatusOptions.map((option) => [option.value, option.label]),
);

export function structureStatusText(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function drawingPageImageUrl(
  batchId: string,
  seq: number,
  rotation: number,
): string {
  // `turn` only makes the address change when the page is turned, so the
  // browser does not show the old picture; the server uses its own record.
  return `/api/drawing-scans/${batchId}/pages/${seq}/image?turn=${rotation}`;
}

export { approvedDrawingDownloadUrl };

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** "11-30-2026, 3:42 PM": when a drawing was approved. */
export function formatApprovedMoment(date: Date): string {
  const hours = date.getHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${date.getFullYear()}, ${hour12}:${pad(date.getMinutes())} ${hours < 12 ? "AM" : "PM"}`;
}

function jobLabel(job: { jobNumber: string; projectName: string | null }): string {
  return [job.jobNumber, job.projectName?.trim()].filter(Boolean).join(" ");
}

function structureOptionLabel(structure: {
  structureNumber: string | null;
  description: string | null;
}): string {
  const number = structure.structureNumber?.trim() || "No number";
  const description = structure.description?.trim() ?? "";
  const short =
    description.length > 60 ? `${description.slice(0, 57).trimEnd()}…` : description;
  return short ? `${number} · ${short}` : number;
}

const compareNumbers = (a: string | null, b: string | null) =>
  (a ?? "").localeCompare(b ?? "", undefined, { numeric: true });

/** The structures of one job, for the pick list of a page with no code. */
export async function listJobStructureOptions(
  client: PrismaClient,
  jobIds: string[],
): Promise<Record<string, ApproveDrawingStructureOption[]>> {
  const byJob: Record<string, ApproveDrawingStructureOption[]> = {};
  if (jobIds.length === 0) {
    return byJob;
  }
  const structures = await client.jobStructure.findMany({
    where: { jobId: { in: jobIds } },
    select: {
      id: true,
      jobId: true,
      structureNumber: true,
      description: true,
      status: true,
    },
  });
  structures.sort((a, b) => compareNumbers(a.structureNumber, b.structureNumber));
  for (const jobId of jobIds) {
    byJob[jobId] = [];
  }
  for (const structure of structures) {
    if (!structure.jobId) {
      continue;
    }
    byJob[structure.jobId]!.push({
      id: structure.id,
      label: structureOptionLabel(structure),
      statusLabel: structureStatusText(structure.status),
    });
  }
  return byJob;
}

async function listJobOptions(client: PrismaClient): Promise<ApproveDrawingJobOption[]> {
  const jobs = await client.job.findMany({
    where: { jobStructures: { some: {} } },
    select: { id: true, jobNumber: true, projectName: true },
    orderBy: { createdAt: "desc" },
    take: JOBS_SHOWN,
  });
  return jobs
    .sort((a, b) => compareNumbers(b.jobNumber, a.jobNumber))
    .map((job) => ({ id: job.id, label: jobLabel(job) }));
}

async function listRecent(client: PrismaClient): Promise<ApproveDrawingRecent[]> {
  const files = await client.approvedDrawingFile.findMany({
    orderBy: { createdAt: "desc" },
    take: RECENT_SHOWN,
    select: {
      id: true,
      pageCount: true,
      isCurrent: true,
      approvedBy: true,
      createdAt: true,
      jobStructure: {
        select: {
          id: true,
          structureNumber: true,
          job: { select: { id: true, jobNumber: true, projectName: true } },
        },
      },
    },
  });
  return files.map((file) => ({
    fileId: file.id,
    filedLabel: formatApprovedMoment(file.createdAt),
    approvedBy: file.approvedBy,
    jobId: file.jobStructure.job?.id ?? null,
    jobNumber: file.jobStructure.job?.jobNumber ?? null,
    projectName: file.jobStructure.job?.projectName ?? null,
    structureId: file.jobStructure.id,
    structureNumber: file.jobStructure.structureNumber,
    pageCount: file.pageCount,
    isCurrent: file.isCurrent,
    downloadUrl: approvedDrawingDownloadUrl(file.id),
    fileName: approvedDrawingJobCopyName(file.jobStructure),
  }));
}

/** Statuses a structure has once its drawing is approved. */
const APPROVED_STATUSES = ["APPROVED", "IN_PRODUCTION", "MADE", "SHIPPED"] as const;

/**
 * The structures already approved on one job, by structure number: for the
 * screen opened from that job's Production tab. Null when the job is gone.
 */
export async function loadJobApproved(
  client: PrismaClient,
  jobId: string,
): Promise<ApproveDrawingJobApproved | null> {
  const job = await client.job.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      jobNumber: true,
      _count: { select: { jobStructures: true } },
      jobStructures: {
        where: {
          OR: [
            { status: { in: [...APPROVED_STATUSES] } },
            { approvedDrawings: { some: { isCurrent: true } } },
          ],
        },
        select: {
          id: true,
          structureNumber: true,
          description: true,
          status: true,
          approvedDate: true,
          approvedDrawings: {
            where: { isCurrent: true },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { id: true, pageCount: true, createdAt: true },
          },
        },
      },
    },
  });
  if (!job) {
    return null;
  }
  const structures = [...job.jobStructures].sort((a, b) =>
    compareNumbers(a.structureNumber, b.structureNumber),
  );
  return {
    jobId: job.id,
    jobNumber: job.jobNumber,
    structureCount: job._count.jobStructures,
    rows: structures.map((structure) => {
      const file = structure.approvedDrawings[0] ?? null;
      const approvedAt = structure.approvedDate ?? file?.createdAt ?? null;
      return {
        structureId: structure.id,
        structureNumber: structure.structureNumber,
        description: structure.description,
        statusLabel: structureStatusText(structure.status),
        approvedLabel: approvedAt ? drawingDateLabel(approvedAt.toISOString()) : "",
        drawing: file
          ? {
              downloadUrl: approvedDrawingDownloadUrl(file.id),
              pageCount: file.pageCount,
            }
          : null,
      };
    }),
  };
}

/** The job most of the matched pages belong to. */
function mostCommonJob(structures: (DrawingStructureFacts | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const structure of structures) {
    if (structure?.jobId) {
      counts.set(structure.jobId, (counts.get(structure.jobId) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [jobId, count] of counts) {
    if (count > bestCount) {
      best = jobId;
      bestCount = count;
    }
  }
  return best;
}

export async function loadApproveDrawingView(
  client: PrismaClient,
  options: { canApprove: boolean; canChangeQuotes?: boolean },
): Promise<ApproveDrawingView> {
  const [loaded, jobs, recent] = await Promise.all([
    loadOpenDrawingPlan(client),
    listJobOptions(client),
    listRecent(client),
  ]);

  let open: ApproveDrawingOpen | null = null;
  let rows: ApproveDrawingRow[] = [];
  let structuresByJob: Record<string, ApproveDrawingStructureOption[]> = {};
  let defaultJobId: string | null = null;

  if (loaded) {
    const { batch, facts, plan } = loaded;
    const pgLabels = buildDrawingPgLabels(batch.sources, batch.pages);
    const pageBySeq = new Map(batch.pages.map((page) => [page.seq, page]));
    // What a ticked "Changed" would really change, blocked rows included.
    const changeByStructure = new Map(
      plan.rows
        .filter((row) => row.lead && row.structureId && row.typed)
        .map((row) => [
          row.structureId!,
          resolveStructureChange(facts.structures.get(row.structureId!)!, row.typed),
        ]),
    );
    rows = plan.rows.map((row) => {
      const page = pageBySeq.get(row.seq)!;
      const structure = row.structureId
        ? facts.structures.get(row.structureId)
        : undefined;
      const canChange =
        row.lead && structure != null && (row.kind === "ready" || row.kind === "blocked");
      const change = row.structureId
        ? (changeByStructure.get(row.structureId) ?? null)
        : null;
      const line = structure?.quoteLine ?? null;
      return {
        seq: row.seq,
        pgLabel: pgLabels.get(row.seq) ?? String(row.seq),
        kind: row.kind,
        foundBy: row.foundBy,
        hasCode: page.code != null,
        structureId: structure?.id ?? null,
        structureNumber: structure?.structureNumber ?? null,
        description: structure?.description ?? null,
        jobId: structure?.jobId ?? null,
        jobNumber: structure?.jobNumber ?? null,
        projectName: structure?.projectName ?? null,
        statusLabel: structure ? structureStatusText(structure.status) : "",
        lead: row.lead,
        // Why no code was read, unless it only repeats the "No code" beside it.
        notes:
          row.kind === "needsStructure" &&
          !page.code &&
          page.readNote &&
          page.readNote !== NO_CODE_NOTE
            ? [...row.notes, page.readNote]
            : row.notes,
        canChange,
        changeTicked: canChange && row.changeTicked,
        typedDescription: canChange ? (row.typed?.description ?? null) : null,
        price: canChange
          ? {
              onQuote: line != null,
              unitPrice: line?.unitPrice ?? "",
              listPrice: line?.listPrice ?? null,
              discountPercent: line?.discountPercent ?? 0,
              typed: line ? (row.typed?.price ?? null) : null,
              newUnitPrice: row.lead ? (change?.unitPrice ?? null) : null,
            }
          : null,
        editSheetUrl:
          canChange && structure.hasAppSheet ? `/drill-sheets/${structure.id}` : null,
        imageUrl: drawingPageImageUrl(batch.id, row.seq, page.rotation),
        codeBox: page.codeBox ? rotateScanBox(page.codeBox, page.rotation) : null,
      };
    });

    const matched = plan.rows.map((row) =>
      row.structureId ? facts.structures.get(row.structureId) : undefined,
    );
    defaultJobId = mostCommonJob(matched);
    const jobsInPlay = [
      ...new Set(
        matched
          .map((structure) => structure?.jobId)
          .filter((jobId): jobId is string => Boolean(jobId)),
      ),
    ];
    structuresByJob = await listJobStructureOptions(client, jobsInPlay);

    open = {
      id: batch.id,
      version: batch.version,
      sources: batch.sources.map((source) => ({
        id: source.id,
        fileName: source.fileName,
        pageCount: source.pageCount,
        letter: source.letter,
      })),
      counts: plan.counts,
      approving: isApprovingNow(batch.approvingStartedAt),
      revisions: plan.revisions.map((revision) => ({
        quoteNumber: revision.quoteNumber,
        revisionLabel: `R${revision.nextRevision}`,
        structures: revision.structureIds.map(
          (id) => facts.structures.get(id)?.structureNumber?.trim() || "No number",
        ),
        changesPrice: revision.changesPrice,
      })),
    };
  }

  return {
    loadedAt: Date.now(),
    canApprove: options.canApprove,
    canChangeQuotes: options.canChangeQuotes ?? false,
    open,
    rows,
    jobs,
    structuresByJob,
    defaultJobId,
    recent,
  };
}
