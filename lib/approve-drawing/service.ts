import { PDFDocument } from "pdf-lib";
import {
  Prisma,
  type PrismaClient,
} from "@/app/generated/prisma/client";
import { structureNeedsDrillSheet } from "@/components/structures/structure-utils";
import {
  MAX_CHANGE_DESCRIPTION,
  planDrawings,
  type DrawingPlan,
  type DrawingQuoteLine,
  type DrawingStructureFacts,
} from "@/lib/approve-drawing/plan";
import {
  deleteDrawingBatchFolder,
  deleteDrawingSource,
  newDrawingSourceId,
  readDrawingSource,
  writeDrawingSource,
} from "@/lib/approve-drawing/storage";
import {
  nextDrawingSourceLetter,
  parseDrawingPages,
  parseDrawingSources,
  type DrawingPageCode,
  type DrawingScanPage,
  type DrawingScanSource,
} from "@/lib/approve-drawing/types";
import {
  parseSheetScanCode,
  sheetScanTail,
  sheetScanTailToIdEnding,
} from "@/lib/drill-sheet-scan-code";
import {
  countPdfPages,
  NO_CODE_NOTE,
  readCodedPages,
  scanReaderFault,
  scanReaderProblem,
  type CodedPageRead,
} from "@/lib/ticket-scan/reader";
import { parsePriceInput } from "@/lib/pricing/price-input";
import { richTextToPlainText } from "@/lib/rich-text";
import { normalizeScanRotation } from "@/lib/ticket-scan/types";
import { assertUploadAllowed } from "@/lib/upload-validation";

/**
 * The signed drill sheets being worked on (Production → Approve Drawing):
 * saving the dropped PDFs, reading their pages, and every change made on the
 * grid before Approve.
 *
 * There is at most one DrawingScanBatch. Its pages and files are JSON on the
 * row, saved with a compare-and-set on `version`, so two people (or two
 * tabs) working the same pages cannot overwrite each other.
 */

/** A message meant for the person at the screen, as is. */
export class ApproveDrawingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApproveDrawingError";
  }
}

/** One dropped PDF can be this big (the upload limit of the app is 100 MB). */
export const MAX_DRAWING_FILE_BYTES = 90 * 1024 * 1024;
/** Pages waiting at once; Approve clears them out. */
export const MAX_OPEN_DRAWING_PAGES = 400;
/** Approve holds the batch this long at most; after that the lock is abandoned. */
export const APPROVING_LOCK_STALE_MS = 10 * 60 * 1000;

export const NOT_A_SHEET_CODE_NOTE =
  "A code was found, but it is not a drill sheet code";

const PDF_EXTENSIONS = [".pdf"] as const;
const SAVE_ATTEMPTS = 6;
/** pg_advisory_xact_lock key: only one "open the batch" at a time. */
const OPEN_BATCH_LOCK_KEY = 7_311_303;

export const BATCH_GONE_MESSAGE =
  "These pages are no longer waiting. They were approved or removed from another screen.";
export const BATCH_BUSY_MESSAGE =
  "These drawings are being approved right now. Give it a moment and try again.";
const BATCH_CHANGING_MESSAGE =
  "Someone else is changing these pages right now. Try again.";

export type OpenDrawingBatch = {
  id: string;
  version: number;
  nextSeq: number;
  sources: DrawingScanSource[];
  pages: DrawingScanPage[];
  approvingStartedAt: Date | null;
};

const BATCH_SELECT = {
  id: true,
  version: true,
  nextSeq: true,
  sourcesJson: true,
  pagesJson: true,
  approvingStartedAt: true,
} as const;

type BatchRow = {
  id: string;
  version: number;
  nextSeq: number;
  sourcesJson: unknown;
  pagesJson: unknown;
  approvingStartedAt: Date | null;
};

function toBatch(row: BatchRow): OpenDrawingBatch {
  return {
    id: row.id,
    version: row.version,
    nextSeq: row.nextSeq,
    sources: parseDrawingSources(row.sourcesJson),
    pages: parseDrawingPages(row.pagesJson),
    approvingStartedAt: row.approvingStartedAt,
  };
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/** True while Approve is running on the batch (and has not been abandoned). */
export function isApprovingNow(approvingStartedAt: Date | null): boolean {
  return (
    approvingStartedAt != null &&
    Date.now() - approvingStartedAt.getTime() < APPROVING_LOCK_STALE_MS
  );
}

/** The pages being worked on, or null when nothing is waiting. */
export async function loadOpenDrawingBatch(
  client: PrismaClient | Prisma.TransactionClient,
): Promise<OpenDrawingBatch | null> {
  const row = await client.drawingScanBatch.findFirst({
    orderBy: { createdAt: "asc" },
    select: BATCH_SELECT,
  });
  return row ? toBatch(row) : null;
}

/**
 * Loads the batch, hands it to `change` to edit in place, and saves it if
 * nobody else saved in between; otherwise loads again and retries. Refuses
 * while Approve is running on the batch.
 */
export async function changeDrawingBatch<T>(
  client: PrismaClient,
  batchId: string,
  change: (batch: OpenDrawingBatch) => T | Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
    const row = await client.drawingScanBatch.findUnique({
      where: { id: batchId },
      select: BATCH_SELECT,
    });
    if (!row) {
      throw new ApproveDrawingError(BATCH_GONE_MESSAGE);
    }
    if (isApprovingNow(row.approvingStartedAt)) {
      throw new ApproveDrawingError(BATCH_BUSY_MESSAGE);
    }
    const batch = toBatch(row);
    const result = await change(batch);
    const saved = await client.drawingScanBatch.updateMany({
      where: { id: batchId, version: row.version },
      data: {
        sourcesJson: asJson(batch.sources),
        pagesJson: asJson(batch.pages),
        nextSeq: batch.nextSeq,
        version: { increment: 1 },
      },
    });
    if (saved.count === 1) {
      return result;
    }
  }
  throw new ApproveDrawingError(BATCH_CHANGING_MESSAGE);
}

async function openOrCreateBatch(
  client: PrismaClient,
  uploadedBy: string | null,
): Promise<string> {
  return client.$transaction(async (tx) => {
    // Two drops at the same moment must land in the same batch.
    // (Cast to text: Prisma cannot read the function's "void" result.)
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${OPEN_BATCH_LOCK_KEY})::text AS locked`;
    const existing = await tx.drawingScanBatch.findFirst({
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (existing) {
      return existing.id;
    }
    const created = await tx.drawingScanBatch.create({
      data: { sourcesJson: [], pagesJson: [], uploadedBy },
      select: { id: true },
    });
    return created.id;
  });
}

function looksLikePdf(bytes: Uint8Array): boolean {
  // "%PDF-" within the first kilobyte (some scanners put a few bytes before it).
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-");
}

export type AddDrawingFilesResult = {
  batchId: string;
  added: { fileName: string; pageCount: number }[];
  /** Files left out, with the reason, in plain words. */
  skipped: string[];
};

/**
 * Adds dropped PDFs to the pages being worked on (starting a batch if there
 * is none). Nothing is read yet: the screen asks for that in small bites
 * with `readNextDrawingPages`, so it can show progress.
 */
export async function addDrawingFiles(
  client: PrismaClient,
  files: File[],
  uploadedBy: string | null,
): Promise<AddDrawingFilesResult> {
  if (files.length === 0) {
    throw new ApproveDrawingError("Choose the PDF of the approved drill sheets.");
  }

  type Checked = { file: File; bytes: Buffer; pageCount: number };
  const checked: Checked[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    try {
      assertUploadAllowed(file, {
        maxBytes: MAX_DRAWING_FILE_BYTES,
        allowedExtensions: PDF_EXTENSIONS,
      });
    } catch (error) {
      skipped.push(
        `${file.name}: ${error instanceof Error ? error.message : "not allowed"}`,
      );
      continue;
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!looksLikePdf(bytes)) {
      skipped.push(`${file.name}: this is not a PDF. Scan to PDF and drop that file.`);
      continue;
    }
    let pageCount = 0;
    try {
      pageCount = await countPdfPages(bytes);
      // Approve splits the pages with pdf-lib: make sure it can open this too.
      await PDFDocument.load(bytes, { updateMetadata: false });
    } catch {
      // Is it this PDF, or the reader on the server?
      const readerFault = await scanReaderFault();
      if (readerFault) {
        console.error("[approve drawing] the scan reader is not working", readerFault.error);
        skipped.push(`${file.name}: ${scanReaderProblem(readerFault.error)}`);
      } else {
        skipped.push(
          `${file.name}: this PDF could not be opened (it may be damaged or password protected).`,
        );
      }
      continue;
    }
    if (pageCount < 1) {
      skipped.push(`${file.name}: this PDF has no pages.`);
      continue;
    }
    checked.push({ file, bytes, pageCount });
  }

  if (checked.length === 0) {
    throw new ApproveDrawingError(skipped.join(" "));
  }

  const batchId = await openOrCreateBatch(client, uploadedBy);
  const added: AddDrawingFilesResult["added"] = [];
  for (const { file, bytes, pageCount } of checked) {
    const sourceId = newDrawingSourceId();
    await writeDrawingSource(batchId, sourceId, bytes);
    let reason: string | null;
    try {
      reason = await changeDrawingBatch(client, batchId, (batch): string | null => {
        if (
          batch.sources.some(
            (source) =>
              source.fileName === file.name && source.fileSize === file.size,
          )
        ) {
          return `${file.name} is already here.`;
        }
        if (batch.pages.length + pageCount > MAX_OPEN_DRAWING_PAGES) {
          return `${file.name}: ${MAX_OPEN_DRAWING_PAGES} pages can wait here at a time. Approve what is here first, then drop this one.`;
        }
        batch.sources.push({
          id: sourceId,
          letter: nextDrawingSourceLetter(batch.sources),
          fileName: file.name,
          pageCount,
          fileSize: file.size,
          uploadedAt: new Date().toISOString(),
          uploadedBy,
        });
        for (let page = 1; page <= pageCount; page += 1) {
          batch.pages.push({
            seq: batch.nextSeq,
            sourceId,
            sourcePage: page,
            read: false,
            blank: false,
            code: null,
            codeBox: null,
            rotation: 0,
            readNote: null,
            pickedStructureId: null,
            sameAsAbove: false,
            leftOut: false,
            change: null,
          });
          batch.nextSeq += 1;
        }
        return null;
      });
    } catch (error) {
      await deleteDrawingSource(batchId, sourceId).catch(() => undefined);
      throw error;
    }
    if (reason) {
      await deleteDrawingSource(batchId, sourceId).catch(() => undefined);
      skipped.push(reason);
    } else {
      added.push({ fileName: file.name, pageCount });
    }
  }

  await removeDrawingBatchIfEmpty(client, batchId);
  return { batchId, added, skipped };
}

/** Drops the batch's row and folder once it holds no pages. */
export async function removeDrawingBatchIfEmpty(
  client: PrismaClient,
  batchId: string,
): Promise<boolean> {
  const row = await client.drawingScanBatch.findUnique({
    where: { id: batchId },
    select: { pagesJson: true, version: true },
  });
  if (!row || parseDrawingPages(row.pagesJson).length > 0) {
    return false;
  }
  const removed = await client.drawingScanBatch.deleteMany({
    where: { id: batchId, version: row.version },
  });
  if (removed.count === 0) {
    return false;
  }
  await deleteDrawingBatchFolder(batchId).catch(() => undefined);
  return true;
}

function toPageCode(code: ReturnType<typeof parseSheetScanCode>): DrawingPageCode | null {
  return code
    ? { structureTail: code.structureTail, madeAt: code.madeAt.toISOString() }
    : null;
}

/**
 * Reads the next few pages nobody has looked at yet. Returns how many are
 * still waiting, so the screen keeps calling until it is 0.
 */
export async function readNextDrawingPages(
  client: PrismaClient,
  batchId: string,
  limit = 4,
): Promise<{ read: number; remaining: number }> {
  const row = await client.drawingScanBatch.findUnique({
    where: { id: batchId },
    select: BATCH_SELECT,
  });
  if (!row) {
    throw new ApproveDrawingError(BATCH_GONE_MESSAGE);
  }
  const batch = toBatch(row);
  const unread = batch.pages.filter((page) => !page.read);
  if (unread.length === 0 || isApprovingNow(row.approvingStartedAt)) {
    return { read: 0, remaining: unread.length };
  }

  // One file per call: the PDF is opened once for its pages.
  const sourceId = unread[0]!.sourceId;
  const targets = unread
    .filter((page) => page.sourceId === sourceId)
    .slice(0, Math.max(1, limit));

  let reads: Map<number, CodedPageRead<DrawingPageCode>>;
  try {
    const bytes = await readDrawingSource(batchId, sourceId);
    reads = await readCodedPages(
      bytes,
      targets.map((page) => page.sourcePage),
      {
        parse: (text) => toPageCode(parseSheetScanCode(text)),
        otherCodeNote: NOT_A_SHEET_CODE_NOTE,
      },
    );
  } catch (error) {
    // The file is gone or unreadable: mark its pages so the screen moves on.
    const note =
      error instanceof Error ? error.message : "This page could not be opened";
    reads = new Map(
      targets.map((page) => [
        page.sourcePage,
        { blank: false, code: null, codeBox: null, rotation: 0 as const, readNote: note },
      ]),
    );
  }

  let applied = 0;
  const remaining = await changeDrawingBatch(client, batchId, (fresh) => {
    applied = 0;
    for (const target of targets) {
      const page = fresh.pages.find((entry) => entry.seq === target.seq);
      const read = reads.get(target.sourcePage);
      if (!page || page.read || !read) {
        continue;
      }
      page.read = true;
      page.blank = read.blank;
      page.code = read.code;
      page.codeBox = read.codeBox;
      page.readNote = read.readNote;
      // A turn made by hand while the page was being read stays.
      if (read.code) {
        page.rotation = read.rotation;
      }
      applied += 1;
    }
    return fresh.pages.filter((entry) => !entry.read).length;
  });
  return { read: applied, remaining };
}

function findPage(batch: OpenDrawingBatch, seq: number): DrawingScanPage {
  const page = batch.pages.find((entry) => entry.seq === seq);
  if (!page) {
    throw new ApproveDrawingError(
      "That page is no longer here. It was approved or removed from another screen.",
    );
  }
  return page;
}

/** Says by hand which structure a page belongs to. */
export async function setDrawingPageStructure(
  client: PrismaClient,
  batchId: string,
  seq: number,
  structureId: string,
): Promise<void> {
  const id = structureId.trim();
  const structure = id
    ? await client.jobStructure.findUnique({ where: { id }, select: { id: true } })
    : null;
  if (!structure) {
    throw new ApproveDrawingError(
      "That structure was not found. It may have been deleted.",
    );
  }
  await changeDrawingBatch(client, batchId, (batch) => {
    const page = findPage(batch, seq);
    page.pickedStructureId = structure.id;
    page.sameAsAbove = false;
    page.leftOut = false;
    page.blank = false;
    // What was typed was for the structure the page had before.
    page.change = null;
  });
}

/** "Same as page above": the page goes with the structure of the page before it. */
export async function setDrawingPageSameAsAbove(
  client: PrismaClient,
  batchId: string,
  seq: number,
): Promise<void> {
  await changeDrawingBatch(client, batchId, (batch) => {
    const page = findPage(batch, seq);
    page.pickedStructureId = null;
    page.sameAsAbove = true;
    page.leftOut = false;
    page.blank = false;
    page.change = null;
  });
}

/** Takes a pick back off a page: it goes by its code again, if it has one. */
export async function clearDrawingPagePick(
  client: PrismaClient,
  batchId: string,
  seq: number,
): Promise<void> {
  await changeDrawingBatch(client, batchId, (batch) => {
    const page = findPage(batch, seq);
    page.pickedStructureId = null;
    page.sameAsAbove = false;
    page.change = null;
  });
}

/** "Leave Out" / "Put Back". */
export async function setDrawingPageLeftOut(
  client: PrismaClient,
  batchId: string,
  seq: number,
  leftOut: boolean,
): Promise<void> {
  await changeDrawingBatch(client, batchId, (batch) => {
    const page = findPage(batch, seq);
    page.leftOut = leftOut;
    if (leftOut) {
      page.change = null;
    }
    if (!leftOut && page.blank) {
      // Putting back a page that was dropped as blank: it is not blank to them.
      page.blank = false;
      page.readNote ??= NO_CODE_NOTE;
    }
  });
}

/**
 * "Changed" on a structure's row: ticked with what was typed so far, or
 * unticked. Nothing changes on the structure or its quote until Approve.
 * `description` and `price` null = that cell was not touched.
 */
export async function setDrawingPageChange(
  client: PrismaClient,
  batchId: string,
  seq: number,
  input: { changed: boolean; description?: string | null; price?: string | null },
): Promise<void> {
  let description: string | null = null;
  let price: string | null = null;
  if (input.changed) {
    const words = input.description?.replace(/\s+/g, " ").trim() ?? "";
    if (words.length > MAX_CHANGE_DESCRIPTION) {
      throw new ApproveDrawingError(
        `That description is too long. Keep it under ${MAX_CHANGE_DESCRIPTION} characters.`,
      );
    }
    description = words || null;
    const parsed = parsePriceInput(input.price ?? "");
    if (!parsed.ok) {
      throw new ApproveDrawingError(parsed.error);
    }
    price = parsed.value;
  }
  await changeDrawingBatch(client, batchId, async (batch) => {
    findPage(batch, seq);
    const facts = await loadDrawingFacts(client, batch.pages);
    const plan = planDrawings({ pages: batch.pages, ...facts });
    const row = plan.rows.find((entry) => entry.seq === seq);
    if (!row?.structureId) {
      throw new ApproveDrawingError(
        "Pick the structure for this page first, then tick Changed.",
      );
    }
    const structure = facts.structures.get(row.structureId)!;
    // One entry per structure, kept on the row that was ticked.
    for (const other of plan.rows) {
      if (other.structureId === row.structureId) {
        findPage(batch, other.seq).change = null;
      }
    }
    if (input.changed) {
      findPage(batch, seq).change = {
        description,
        // A structure on no won quote has no price to change.
        price: structure.quoteLine ? price : null,
      };
    }
  });
}

/** Turns a page a quarter turn clockwise. */
export async function turnDrawingPage(
  client: PrismaClient,
  batchId: string,
  seq: number,
): Promise<void> {
  await changeDrawingBatch(client, batchId, (batch) => {
    const page = findPage(batch, seq);
    page.rotation = normalizeScanRotation(page.rotation + 90);
  });
}

/** Takes one dropped file, and its pages, back off the screen. */
export async function removeDrawingSource(
  client: PrismaClient,
  batchId: string,
  sourceId: string,
): Promise<void> {
  await changeDrawingBatch(client, batchId, (batch) => {
    if (!batch.sources.some((source) => source.id === sourceId)) {
      throw new ApproveDrawingError("That file is no longer here.");
    }
    batch.sources = batch.sources.filter((source) => source.id !== sourceId);
    batch.pages = batch.pages.filter((page) => page.sourceId !== sourceId);
  });
  await deleteDrawingSource(batchId, sourceId).catch(() => undefined);
  await removeDrawingBatchIfEmpty(client, batchId);
}

/** "Start Over": throws every waiting page away. Nothing in it is approved. */
export async function discardDrawingBatch(
  client: PrismaClient,
  batchId: string,
): Promise<void> {
  const row = await client.drawingScanBatch.findUnique({
    where: { id: batchId },
    select: { approvingStartedAt: true },
  });
  if (!row) {
    return;
  }
  if (isApprovingNow(row.approvingStartedAt)) {
    throw new ApproveDrawingError(BATCH_BUSY_MESSAGE);
  }
  await client.drawingScanBatch.deleteMany({ where: { id: batchId } });
  await deleteDrawingBatchFolder(batchId).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// What the database knows about the structures named on the pages
// ---------------------------------------------------------------------------

export const DRAWING_STRUCTURE_SELECT = {
  id: true,
  structureNumber: true,
  description: true,
  status: true,
  needsSubmittal: true,
  needsCutSheet: true,
  structureTemplateId: true,
  structureType: true,
  jobId: true,
  job: { select: { jobNumber: true, projectName: true } },
  calc: { select: { updatedAt: true } },
  documents: {
    where: { documentType: "JOB_SPECIFIC_SUBMITTAL" },
    select: { id: true },
    take: 1,
  },
  approvedDrawings: {
    where: { isCurrent: true },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, createdAt: true },
  },
  // Its line on the job's won quote: where its price lives.
  quoteLineItems: {
    where: { quote: { status: "WON" } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      id: true,
      description: true,
      unitPrice: true,
      listPrice: true,
      discountPercent: true,
      quote: {
        select: {
          id: true,
          quoteNumber: true,
          revisionNumber: true,
          originalQuoteId: true,
        },
      },
    },
  },
  _count: { select: { deliveryTicketLineItems: true } },
} as const satisfies Prisma.JobStructureSelect;

type StructureRow = Prisma.JobStructureGetPayload<{
  select: typeof DRAWING_STRUCTURE_SELECT;
}>;

/** The newest revision of a quote family, by the family's first quote. */
type QuoteFamilyHead = { id: string; quoteNumber: string; revisionNumber: number };

function toQuoteLine(
  line: StructureRow["quoteLineItems"][number] | undefined,
  heads: Map<string, QuoteFamilyHead>,
): DrawingQuoteLine | null {
  if (!line) {
    return null;
  }
  const quote = line.quote;
  const head = heads.get(quote.originalQuoteId ?? quote.id);
  const discount = line.discountPercent?.toNumber() ?? 0;
  return {
    lineId: line.id,
    quoteId: quote.id,
    quoteNumber: quote.quoteNumber,
    description: line.description ? richTextToPlainText(line.description) : "",
    unitPrice: line.unitPrice.toFixed(2),
    listPrice:
      line.listPrice != null && discount > 0 ? line.listPrice.toFixed(2) : null,
    discountPercent: discount,
    nextRevision: (head?.revisionNumber ?? quote.revisionNumber) + 1,
    revisionBlock:
      head && head.id !== quote.id
        ? `Quote ${quote.quoteNumber} already has a newer revision, ${head.quoteNumber}, that is not won yet. Finish or delete that revision first, or untick Changed`
        : null,
  };
}

export function toDrawingStructureFacts(
  row: StructureRow,
  heads: Map<string, QuoteFamilyHead> = new Map(),
): DrawingStructureFacts {
  const approved = row.approvedDrawings[0] ?? null;
  return {
    id: row.id,
    structureNumber: row.structureNumber,
    description: row.description,
    status: row.status,
    needsSubmittal: row.needsSubmittal,
    needsDrillSheet: structureNeedsDrillSheet(row),
    hasSubmittal: row.documents.length > 0,
    jobId: row.jobId,
    jobNumber: row.job?.jobNumber ?? null,
    projectName: row.job?.projectName ?? null,
    sheetChangedAt: row.calc?.updatedAt.toISOString() ?? null,
    approvedCopy: approved
      ? { fileId: approved.id, filedAt: approved.createdAt.toISOString() }
      : null,
    hasAppSheet: row.structureTemplateId != null,
    quoteLine: toQuoteLine(row.quoteLineItems[0], heads),
    onTicket: row._count.deliveryTicketLineItems > 0,
  };
}

/** The newest revision in the family of each won quote the structures are on. */
async function loadQuoteFamilyHeads(
  client: PrismaClient | Prisma.TransactionClient,
  rows: StructureRow[],
): Promise<Map<string, QuoteFamilyHead>> {
  const heads = new Map<string, QuoteFamilyHead>();
  const rootIds = new Set<string>();
  for (const row of rows) {
    const quote = row.quoteLineItems[0]?.quote;
    if (quote) {
      rootIds.add(quote.originalQuoteId ?? quote.id);
    }
  }
  if (rootIds.size === 0) {
    return heads;
  }
  const roots = [...rootIds];
  const family = await client.quote.findMany({
    where: { OR: [{ id: { in: roots } }, { originalQuoteId: { in: roots } }] },
    select: {
      id: true,
      quoteNumber: true,
      revisionNumber: true,
      originalQuoteId: true,
    },
  });
  for (const quote of family) {
    const rootId = quote.originalQuoteId ?? quote.id;
    const head = heads.get(rootId);
    if (!head || quote.revisionNumber > head.revisionNumber) {
      heads.set(rootId, {
        id: quote.id,
        quoteNumber: quote.quoteNumber,
        revisionNumber: quote.revisionNumber,
      });
    }
  }
  return heads;
}

export type DrawingFacts = {
  structures: Map<string, DrawingStructureFacts>;
  idsByTail: Map<string, string[]>;
};

/** The structures the pages point at: picked by hand, or named by a code. */
export async function loadDrawingFacts(
  client: PrismaClient | Prisma.TransactionClient,
  pages: DrawingScanPage[],
): Promise<DrawingFacts> {
  const pickedIds = new Set<string>();
  const tails = new Set<string>();
  for (const page of pages) {
    if (page.pickedStructureId) {
      pickedIds.add(page.pickedStructureId);
    }
    if (page.code) {
      tails.add(page.code.structureTail);
    }
  }
  const structures = new Map<string, DrawingStructureFacts>();
  const idsByTail = new Map<string, string[]>();
  if (pickedIds.size === 0 && tails.size === 0) {
    return { structures, idsByTail };
  }
  const rows = await client.jobStructure.findMany({
    where: {
      OR: [
        ...(pickedIds.size > 0 ? [{ id: { in: [...pickedIds] } }] : []),
        ...[...tails].map((tail) => ({
          id: { endsWith: sheetScanTailToIdEnding(tail) },
        })),
      ],
    },
    select: DRAWING_STRUCTURE_SELECT,
  });
  const heads = await loadQuoteFamilyHeads(client, rows);
  for (const row of rows) {
    structures.set(row.id, toDrawingStructureFacts(row, heads));
    const tail = sheetScanTail(row.id);
    if (tail && tails.has(tail)) {
      idsByTail.set(tail, [...(idsByTail.get(tail) ?? []), row.id]);
    }
  }
  return { structures, idsByTail };
}

/** The waiting pages with their plan: what each page is and what Approve would do. */
export async function loadOpenDrawingPlan(client: PrismaClient): Promise<{
  batch: OpenDrawingBatch;
  facts: DrawingFacts;
  plan: DrawingPlan;
} | null> {
  const batch = await loadOpenDrawingBatch(client);
  if (!batch) {
    return null;
  }
  const facts = await loadDrawingFacts(client, batch.pages);
  const plan = planDrawings({ pages: batch.pages, ...facts });
  return { batch, facts, plan };
}
