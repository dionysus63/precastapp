import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing that has no meaning outside a request. Everything
// else runs real: Prisma, the PDF reader, the files on disk.
vi.mock("@/lib/auth/session", () => ({
  requirePermission: vi.fn().mockResolvedValue({
    id: "test-user",
    displayName: "Test User",
  }),
  requireAuth: vi.fn().mockResolvedValue({
    id: "test-user",
    displayName: "Test User",
  }),
}));
vi.mock("@/lib/auth/permissions", () => ({
  hasPermission: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/auth/audit", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));

const folders = vi.hoisted(() => ({ jobsRoot: "" }));
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  getJobsRoot: async () => folders.jobsRoot,
}));

import {
  approveDroppedDrawings,
  discardApprovedDrawings,
  setApprovedDrawingPageChange,
  loadApproveDrawingJobApproved,
  loadApproveDrawingJobStructures,
  readApprovedDrawingPages,
  setApprovedDrawingPageLeftOut,
  setApprovedDrawingPageSameAsAbove,
  setApprovedDrawingPageStructure,
  turnApprovedDrawingPage,
  uploadApprovedDrawings,
} from "@/app/production/approve-drawing/actions";
import type {
  ApproveDrawingActionResult,
  ApproveDrawingRow,
  ApproveDrawingView,
} from "@/lib/approve-drawing/view-types";
import { hasPermission } from "@/lib/auth/permissions";
import { drawSheetScanCode } from "@/lib/drill-sheet-pdf-scan-code";
import { sheetScanCodePrint } from "@/lib/drill-sheet-scan-code";
import { prisma } from "@/lib/prisma";
import { reviseQuoteInTransaction } from "@/lib/quote-revision";
import { plainTextToRichText, richTextToPlainText } from "@/lib/rich-text";
import { renderPdfPageImage } from "@/lib/ticket-scan/reader";

const stamp = String(Date.now()).slice(-6);
const tag = `APPDRAW-${stamp}`;
const jobNumber = `${tag}-JOB`;

let storageDir: string;
let jobId: string;
let jobFolder: string;

type TestStructure = { id: string; structureNumber: string };
const structures: Record<string, TestStructure> = {};

async function createStructure(
  key: string,
  structureNumber: string,
  data: {
    status?:
      | "NOT_SUBMITTED"
      | "SUBMITTED"
      | "APPROVED"
      | "IN_PRODUCTION"
      | "MADE"
      | "SHIPPED";
    needsSubmittal?: boolean;
  } = {},
): Promise<TestStructure> {
  const structure = await prisma.jobStructure.create({
    data: {
      jobId,
      structureType: "CUSTOM_STRUCTURE",
      structureNumber,
      description: `${tag} ${structureNumber}`,
      quantity: 1,
      unit: "EA",
      status: data.status ?? "SUBMITTED",
      needsSubmittal: data.needsSubmittal ?? false,
    },
  });
  structures[key] = { id: structure.id, structureNumber };
  return structures[key]!;
}

type DrawingPageSpec =
  | { sheet: TestStructure; shape?: "round" | "rect"; turn?: 0 | 90 | 180 | 270 }
  | { codeText: string }
  | { text: string }
  | { blank: true };

/** A "returned PDF": one letter page per spec, the code where the sheet prints it. */
async function buildDrawings(pages: DrawingPageSpec[], name: string): Promise<File> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const spec of pages) {
    // Each coded page is built on its own, the way a sheet is, then copied in.
    if ("sheet" in spec || "codeText" in spec) {
      const sheet = await PDFDocument.create();
      const sheetFont = await sheet.embedFont(StandardFonts.Helvetica);
      const sheetPage = sheet.addPage([612, 792]);
      sheetPage.drawText("DRILL SHEET", { x: 60, y: 720, size: 18, font: sheetFont });
      const print =
        "sheet" in spec
          ? sheetScanCodePrint(spec.sheet.id, new Date())
          : { text: spec.codeText, label: "ZZZZZZZZ" };
      await drawSheetScanCode(
        sheet,
        print!,
        "sheet" in spec ? (spec.shape ?? "round") : "round",
      );
      if ("sheet" in spec && spec.turn) {
        sheetPage.setRotation(degrees(spec.turn));
      }
      const [copied] = await document.copyPages(sheet, [0]);
      document.addPage(copied!);
      continue;
    }
    const page = document.addPage([612, 792]);
    if ("text" in spec) {
      page.drawText(spec.text, { x: 60, y: 600, size: 12, font });
    }
  }
  const bytes = await document.save();
  return new File([Buffer.from(bytes)], name, { type: "application/pdf" });
}

function viewOf(result: ApproveDrawingActionResult): ApproveDrawingView {
  if (typeof result.error === "string") {
    throw new Error(`Action failed: ${result.error}`);
  }
  return result.view!;
}

async function drop(file: File): Promise<ApproveDrawingView> {
  const formData = new FormData();
  formData.append("files", file);
  let view = viewOf(await uploadApprovedDrawings(formData));
  // The screen asks for the reading in small bites until none are waiting.
  for (let turn = 0; turn < 30 && (view.open?.counts.reading ?? 0) > 0; turn += 1) {
    view = viewOf(await readApprovedDrawingPages(view.open!.id));
  }
  expect(view.open?.counts.reading ?? 0).toBe(0);
  return view;
}

function rowFor(view: ApproveDrawingView, pgLabel: string): ApproveDrawingRow {
  const row = view.rows.find((entry) => entry.pgLabel === pgLabel);
  if (!row) {
    throw new Error(
      `No row ${pgLabel}; rows are ${view.rows.map((entry) => entry.pgLabel).join(", ")}`,
    );
  }
  return row;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function pageCountOf(filePath: string): Promise<number> {
  return (await PDFDocument.load(await readFile(filePath))).getPageCount();
}

const tail = (structure: TestStructure) => structure.id.slice(-8).toUpperCase();
const approvedPath = (structure: TestStructure, suffix = "") =>
  path.join(
    storageDir,
    "approved-drawings",
    jobNumber,
    `${structure.structureNumber} ${tail(structure)}${suffix}.pdf`,
  );

beforeAll(async () => {
  storageDir = await mkdtemp(path.join(os.tmpdir(), "approve-drawing-storage-"));
  process.env.PRECASTAPP_STORAGE_DIR = storageDir;
  folders.jobsRoot = await mkdtemp(path.join(os.tmpdir(), "approve-drawing-jobs-"));
  jobFolder = path.join(folders.jobsRoot, `${tag} job`);
  await mkdir(jobFolder, { recursive: true });
  // Pages left by an earlier, interrupted run would mix in.
  await prisma.drawingScanBatch.deleteMany({});

  const customer = await prisma.customer.create({
    data: { name: `${tag} Contractor` },
  });
  const job = await prisma.job.create({
    data: {
      jobNumber,
      year: 2099,
      yearTwoDigit: 99,
      sequenceNumber: Number(stamp) + 4_000_000,
      customerId: customer.id,
      customerName: customer.name,
      projectName: `${tag} project`,
      status: "AWARDED",
      folderPath: jobFolder,
    },
  });
  jobId = job.id;

  await createStructure("submitted", "MH-1");
  await createStructure("approved", "MH-2", { status: "APPROVED" });
  await createStructure("needsSubmittal", "MH-3", {
    status: "NOT_SUBMITTED",
    needsSubmittal: true,
  });
  await createStructure("inProduction", "CB-1", { status: "IN_PRODUCTION" });
  await createStructure("notSubmitted", "CB-2", { status: "NOT_SUBMITTED" });
});

afterAll(async () => {
  await prisma.drawingScanBatch.deleteMany({});
  await prisma.quote.deleteMany({ where: { jobId } });
  await prisma.jobFile.deleteMany({ where: { jobId } });
  await prisma.jobStructure.deleteMany({ where: { jobId } });
  await prisma.job.deleteMany({ where: { id: jobId } });
  await prisma.customer.deleteMany({ where: { name: `${tag} Contractor` } });
  await prisma.$disconnect();
  delete process.env.PRECASTAPP_STORAGE_DIR;
  await rm(storageDir, { recursive: true, force: true });
  await rm(folders.jobsRoot, { recursive: true, force: true });
});

describe("Approve Drawing", () => {
  it("reads the dropped drill sheets and finds each page's structure", async () => {
    const file = await buildDrawings(
      [
        { sheet: structures.submitted! },
        { text: "Second page of MH-1, printed before sheets had a code" },
        { sheet: structures.approved!, shape: "rect", turn: 180 },
        { blank: true },
        { sheet: structures.needsSubmittal! },
        { text: "An older sheet with no code on it" },
        { codeText: "LD/ZZZZZZZZ/00001" },
        { text: "Cover letter" },
      ],
      "returned sheets.pdf",
    );
    const view = await drop(file);

    expect(view.open?.counts).toMatchObject({
      pages: 8,
      reading: 0,
      codesRead: 4,
      drawings: 2,
      marksApproved: 1,
      leftOut: 1,
    });
    expect(view.rows.map((row) => row.kind)).toEqual([
      "ready",
      "needsStructure",
      "ready",
      "blank",
      "blocked",
      "needsStructure",
      "needsStructure",
      "needsStructure",
    ]);
    expect(rowFor(view, "1")).toMatchObject({
      foundBy: "code",
      structureId: structures.submitted!.id,
      structureNumber: "MH-1",
      jobNumber,
      statusLabel: "Submitted",
      lead: true,
    });
    // Scanned upside down: the code still reads, and the page is turned upright.
    expect(rowFor(view, "3")).toMatchObject({
      foundBy: "code",
      structureId: structures.approved!.id,
      statusLabel: "Approved",
    });
    expect(rowFor(view, "3").imageUrl).toMatch(/turn=180$/);
    expect(rowFor(view, "3").codeBox).not.toBeNull();
    expect(rowFor(view, "5").notes[0]).toMatch(/submittal uploaded/);
    expect(rowFor(view, "6")).toMatchObject({ hasCode: false, foundBy: null });
    expect(rowFor(view, "7")).toMatchObject({ hasCode: true, foundBy: "code" });
    expect(rowFor(view, "7").notes[0]).toMatch(/not for a structure on this server/);

    // The lists for picking by hand start on the job the pages belong to.
    expect(view.defaultJobId).toBe(jobId);
    expect(view.jobs.some((job) => job.id === jobId)).toBe(true);
    expect(view.structuresByJob[jobId]!.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^CB-1 · /)]),
    );
    const lazy = await loadApproveDrawingJobStructures(jobId);
    expect("structures" in lazy && lazy.structures.length).toBe(5);
  });

  it("takes a pick by hand, the page above, a turn and a page left out", async () => {
    const batch = await prisma.drawingScanBatch.findFirstOrThrow();
    let view = viewOf(await setApprovedDrawingPageSameAsAbove(batch.id, 2));
    expect(rowFor(view, "2")).toMatchObject({
      kind: "ready",
      foundBy: "above",
      structureId: structures.submitted!.id,
      lead: false,
    });

    view = viewOf(
      await setApprovedDrawingPageStructure(
        batch.id,
        6,
        structures.inProduction!.id,
      ),
    );
    expect(rowFor(view, "6")).toMatchObject({
      kind: "ready",
      foundBy: "picked",
      structureNumber: "CB-1",
      statusLabel: "In Production",
    });
    expect(rowFor(view, "6").notes).toEqual([
      "Already in production: it keeps its status and gets this drawing",
    ]);

    view = viewOf(await turnApprovedDrawingPage(batch.id, 6));
    expect(rowFor(view, "6").imageUrl).toMatch(/turn=90$/);

    view = viewOf(await setApprovedDrawingPageLeftOut(batch.id, 7, true));
    view = viewOf(await setApprovedDrawingPageLeftOut(batch.id, 8, true));
    expect(rowFor(view, "8").kind).toBe("leftOut");
    expect(view.open?.counts).toMatchObject({
      drawings: 3,
      marksApproved: 1,
      needsYou: 1,
      leftOut: 3,
    });

    const missing = await setApprovedDrawingPageStructure(batch.id, 6, "nope");
    expect(missing).toMatchObject({ error: expect.stringMatching(/not found/) });
  });

  it("refuses to approve from a screen that is out of date", async () => {
    const batch = await prisma.drawingScanBatch.findFirstOrThrow();
    const result = await approveDroppedDrawings(batch.id, batch.version - 1, true);
    expect(typeof result.error).toBe("string");
    expect(
      await prisma.approvedDrawingFile.count({
        where: { jobStructure: { jobId } },
      }),
    ).toBe(0);
  });

  it("lists the structures already approved on a job", async () => {
    const result = await loadApproveDrawingJobApproved(jobId);
    const jobApproved = "jobApproved" in result ? result.jobApproved : null;
    expect(jobApproved).toMatchObject({ jobId, jobNumber, structureCount: 5 });
    // Approved the old way: no signed copy on file yet.
    expect(
      jobApproved?.rows.map((row) => [row.structureNumber, row.statusLabel, row.drawing]),
    ).toEqual([
      ["CB-1", "In Production", null],
      ["MH-2", "Approved", null],
    ]);

    const gone = await loadApproveDrawingJobApproved("no-such-job");
    expect("jobApproved" in gone ? gone.jobApproved : "error").toBeNull();
  });

  it("approves: files the signed copies and marks the structures approved", async () => {
    const batch = await prisma.drawingScanBatch.findFirstOrThrow();

    // "Did any structure change?" has to be answered first.
    const unanswered = await approveDroppedDrawings(batch.id, batch.version, false);
    expect(unanswered).toMatchObject({
      error: expect.stringMatching(/Answer the question/),
    });
    expect(
      await prisma.approvedDrawingFile.count({ where: { jobStructure: { jobId } } }),
    ).toBe(0);

    // The refusal sent the screen the pages as they are now.
    const current = "view" in unanswered ? unanswered.view!.open! : batch;
    const result = await approveDroppedDrawings(current.id, current.version, true);
    const view = viewOf(result);
    const done = "done" in result ? result.done : null;

    expect(done?.failures).toEqual([]);
    expect(done?.approved.map((entry) => entry.label)).toEqual([
      `${jobNumber} · MH-1`,
      `${jobNumber} · MH-2`,
      `${jobNumber} · CB-1`,
    ]);
    expect(done?.approved.map((entry) => entry.markedApproved)).toEqual([
      true,
      false,
      false,
    ]);
    expect(done?.approved.map((entry) => entry.jobFolderCopy)).toEqual([
      "saved",
      "saved",
      "saved",
    ]);
    expect(done?.approved[0]!.fileName).toBe("MH-1 - Approved.pdf");

    // The signed pages are the approved drawing: two pages for MH-1.
    expect(await pageCountOf(approvedPath(structures.submitted!))).toBe(2);
    expect(await pageCountOf(approvedPath(structures.approved!))).toBe(1);
    expect(await pageCountOf(approvedPath(structures.inProduction!))).toBe(1);
    // The upside-down scan is filed upright.
    const upright = await PDFDocument.load(
      await readFile(approvedPath(structures.approved!)),
    );
    expect(upright.getPage(0).getRotation().angle % 360).toBe(0);

    const submitted = await prisma.jobStructure.findUniqueOrThrow({
      where: { id: structures.submitted!.id },
    });
    expect(submitted.status).toBe("APPROVED");
    expect(submitted.approvedDate).not.toBeNull();
    const inProduction = await prisma.jobStructure.findUniqueOrThrow({
      where: { id: structures.inProduction!.id },
    });
    expect(inProduction.status).toBe("IN_PRODUCTION");

    const files = await prisma.approvedDrawingFile.findMany({
      where: { jobStructure: { jobId } },
    });
    expect(files).toHaveLength(3);
    expect(files.every((file) => file.isCurrent && file.approvedBy === "Test User")).toBe(
      true,
    );
    expect(files.find((file) => file.jobStructureId === submitted.id)).toMatchObject({
      pageCount: 2,
      filePath: `${jobNumber}/MH-1 ${tail(structures.submitted!)}.pdf`,
    });

    // A copy goes into the job folder's cut sheets folder.
    const cutSheets = path.join(jobFolder, "09 Cut Sheets");
    expect((await readdir(cutSheets)).sort()).toEqual([
      "CB-1 - Approved.pdf",
      "MH-1 - Approved.pdf",
      "MH-2 - Approved.pdf",
    ]);

    // The page that is held back stays, with the pages that were left out.
    expect(view.open?.counts).toMatchObject({ pages: 4, drawings: 0, needsYou: 1 });
    expect(view.rows.map((row) => row.kind)).toEqual([
      "blank",
      "blocked",
      "leftOut",
      "leftOut",
    ]);
    expect(view.recent.slice(0, 3).map((entry) => entry.structureNumber).sort()).toEqual([
      "CB-1",
      "MH-1",
      "MH-2",
    ]);

    // The job's own list now holds the three, each with its signed copy.
    const after = await loadApproveDrawingJobApproved(jobId);
    const rows = "jobApproved" in after ? (after.jobApproved?.rows ?? []) : [];
    expect(
      rows.map((row) => [row.structureNumber, row.statusLabel, row.drawing?.pageCount]),
    ).toEqual([
      ["CB-1", "In Production", 1],
      ["MH-1", "Approved", 2],
      ["MH-2", "Approved", 1],
    ]);
    expect(rows[1]!.approvedLabel).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(rows[1]!.drawing?.downloadUrl).toMatch(/^\/api\/approved-drawings\//);
  });

  it("starts over without approving anything", async () => {
    const batch = await prisma.drawingScanBatch.findFirstOrThrow();
    const view = viewOf(await discardApprovedDrawings(batch.id));
    expect(view.open).toBeNull();
    expect(view.rows).toEqual([]);
    expect(await prisma.drawingScanBatch.count()).toBe(0);
    expect(await exists(path.join(storageDir, "drawing-scans", batch.id))).toBe(false);
    const held = await prisma.jobStructure.findUniqueOrThrow({
      where: { id: structures.needsSubmittal!.id },
    });
    expect(held.status).toBe("NOT_SUBMITTED");
  });

  it("replaces an approved copy and keeps the earlier one", async () => {
    const file = await buildDrawings(
      [
        { sheet: structures.submitted! },
        { sheet: structures.notSubmitted!, shape: "rect" },
      ],
      "second round.pdf",
    );
    const view = await drop(file);
    expect(rowFor(view, "1").notes).toEqual([
      expect.stringMatching(/^Replaces the copy approved \d\d-\d\d-\d{4}$/),
    ]);
    expect(rowFor(view, "2")).toMatchObject({
      kind: "ready",
      statusLabel: "Not Submitted",
    });

    const result = await approveDroppedDrawings(
      view.open!.id,
      view.open!.version,
      true,
    );
    const after = viewOf(result);
    const done = "done" in result ? result.done : null;
    expect(done?.approved.map((entry) => entry.replaced)).toEqual([true, false]);
    expect(done?.approved.map((entry) => entry.markedApproved)).toEqual([false, true]);

    // Everything was dealt with: the dropped PDF is gone.
    expect(after.open).toBeNull();
    expect(await prisma.drawingScanBatch.count()).toBe(0);
    expect(await exists(path.join(storageDir, "drawing-scans", view.open!.id))).toBe(
      false,
    );

    expect(await pageCountOf(approvedPath(structures.submitted!))).toBe(1);
    expect(
      await pageCountOf(approvedPath(structures.submitted!, " (earlier version 1)")),
    ).toBe(2);
    const copies = await prisma.approvedDrawingFile.findMany({
      where: { jobStructureId: structures.submitted!.id },
      orderBy: { createdAt: "asc" },
    });
    expect(copies.map((copy) => copy.isCurrent)).toEqual([false, true]);
    expect(copies[0]!.filePath).toMatch(/\(earlier version 1\)\.pdf$/);

    const notSubmitted = await prisma.jobStructure.findUniqueOrThrow({
      where: { id: structures.notSubmitted!.id },
    });
    expect(notSubmitted.status).toBe("APPROVED");
  });

  it("refuses a file that is not a PDF", async () => {
    const formData = new FormData();
    formData.append(
      "files",
      new File([Buffer.from("just some text")], "notes.pdf", {
        type: "application/pdf",
      }),
    );
    const result = await uploadApprovedDrawings(formData);
    expect(result).toMatchObject({ error: expect.stringMatching(/not a PDF/) });
    expect(await prisma.drawingScanBatch.count()).toBe(0);
  });

  it("draws an approved page as a picture", async () => {
    const bytes = await readFile(approvedPath(structures.inProduction!));
    const image = await renderPdfPageImage(bytes, 1);
    expect(image.pageCount).toBe(1);
    // JPEG magic bytes.
    expect([...image.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });

  describe("Changed", () => {
    let quoteId: string;
    const quoteNumber = `${tag}-Q`;

    beforeAll(async () => {
      await createStructure("quoted", "MH-10");
      await createStructure("discounted", "MH-11");
      await createStructure("unquoted", "CB-9");
      const quote = await prisma.quote.create({
        data: {
          quoteNumber,
          jobId,
          jobNumber,
          customerName: `${tag} Contractor`,
          projectName: `${tag} project`,
          status: "WON",
          subtotal: 6970,
          taxableAmount: 0,
          total: 6970,
          lineItems: {
            create: [
              {
                lineNumber: 1,
                sortOrder: 1,
                lineType: "CUSTOM_STRUCTURE",
                itemCode: "MH-10",
                description: plainTextToRichText(`${tag} MH-10`),
                jobStructureId: structures.quoted!.id,
                quantity: 1,
                unitPrice: 2150,
                total: 2150,
                taxable: false,
              },
              {
                lineNumber: 2,
                sortOrder: 2,
                lineType: "CUSTOM_STRUCTURE",
                itemCode: "MH-11",
                description: plainTextToRichText(`${tag} MH-11`),
                jobStructureId: structures.discounted!.id,
                quantity: 2,
                listPrice: 2400,
                discountPercent: 10,
                unitPrice: 2160,
                total: 4320,
                taxable: false,
              },
              {
                lineNumber: 3,
                sortOrder: 3,
                lineType: "STOCK_PRODUCT",
                itemCode: "RING",
                description: "Riser ring",
                quantity: 1,
                unitPrice: 500,
                total: 500,
                taxable: false,
              },
            ],
          },
        },
      });
      quoteId = quote.id;
      await prisma.jobStructure.updateMany({
        where: { id: { in: [structures.quoted!.id, structures.discounted!.id] } },
        data: { quoteId },
      });
    });

    it("shows each structure's price and takes what is typed for a changed row", async () => {
      const file = await buildDrawings(
        [
          { sheet: structures.quoted! },
          { sheet: structures.discounted! },
          { sheet: structures.unquoted!, shape: "rect" },
        ],
        "changed sheets.pdf",
      );
      let view = await drop(file);
      expect(view.canChangeQuotes).toBe(true);
      expect(rowFor(view, "1")).toMatchObject({
        canChange: true,
        changeTicked: false,
        price: { onQuote: true, unitPrice: "2150.00", listPrice: null, typed: null },
      });
      expect(rowFor(view, "2").price).toMatchObject({
        onQuote: true,
        unitPrice: "2160.00",
        listPrice: "2400.00",
        discountPercent: 10,
      });
      expect(rowFor(view, "3").price).toMatchObject({ onQuote: false });
      expect(view.open?.revisions).toEqual([]);

      const batchId = view.open!.id;
      view = viewOf(
        await setApprovedDrawingPageChange(batchId, 1, { changed: true }),
      );
      expect(rowFor(view, "1")).toMatchObject({ changeTicked: true });
      expect(rowFor(view, "1").notes).toEqual([
        "Changed is ticked, but the description and price are as they were",
      ]);
      expect(view.open?.counts).toMatchObject({ changeTicked: 1, changed: 0 });

      view = viewOf(
        await setApprovedDrawingPageChange(batchId, 1, {
          changed: true,
          description: "  48 in manhole,  7.50 ft wall ",
          price: "$2,480",
        }),
      );
      expect(rowFor(view, "1")).toMatchObject({
        typedDescription: "48 in manhole, 7.50 ft wall",
        price: { typed: "2480.00", newUnitPrice: "2480.00" },
        notes: [],
      });

      // On a discounted line the typed price is the list price.
      view = viewOf(
        await setApprovedDrawingPageChange(batchId, 2, {
          changed: true,
          price: "2600",
        }),
      );
      expect(rowFor(view, "2").price).toMatchObject({
        typed: "2600.00",
        newUnitPrice: "2340.00",
      });

      // A structure on no won quote only takes the description.
      view = viewOf(
        await setApprovedDrawingPageChange(batchId, 3, {
          changed: true,
          description: "Catch basin as built",
          price: "900",
        }),
      );
      expect(rowFor(view, "3")).toMatchObject({
        typedDescription: "Catch basin as built",
        price: { onQuote: false, typed: null },
      });

      expect(view.open?.counts).toMatchObject({ drawings: 3, changeTicked: 3, changed: 3 });
      expect(view.open?.revisions).toEqual([
        {
          quoteNumber,
          revisionLabel: "R1",
          structures: ["MH-10", "MH-11"],
          changesPrice: true,
        },
      ]);

      const bad = await setApprovedDrawingPageChange(batchId, 1, {
        changed: true,
        price: "about 2k",
      });
      expect(bad).toMatchObject({ error: expect.stringMatching(/Type a price/) });
    });

    it("needs the Quotes permission to change a quoted structure", async () => {
      const batch = await prisma.drawingScanBatch.findFirstOrThrow();
      vi.mocked(hasPermission).mockImplementation(
        async (_user, permission) => permission !== "QUOTES_MANAGE",
      );
      try {
        const result = await approveDroppedDrawings(batch.id, batch.version, false);
        expect(result).toMatchObject({
          error: expect.stringMatching(/Quotes permission/),
        });
        expect("view" in result ? result.view?.canChangeQuotes : null).toBe(false);
      } finally {
        vi.mocked(hasPermission).mockResolvedValue(true);
      }
      expect(await prisma.quote.count({ where: { originalQuoteId: quoteId } })).toBe(0);
      expect(
        await prisma.approvedDrawingFile.count({
          where: { jobStructureId: structures.quoted!.id },
        }),
      ).toBe(0);
    });

    it("approves: one won quote revision with the new description and prices", async () => {
      const batch = await prisma.drawingScanBatch.findFirstOrThrow();
      const result = await approveDroppedDrawings(batch.id, batch.version, false);
      const view = viewOf(result);
      const done = "done" in result ? result.done : null;

      expect(done?.failures).toEqual([]);
      expect(done?.approved.map((entry) => [entry.label, entry.changed])).toEqual([
        [`${jobNumber} · MH-10`, { description: true, price: true }],
        [`${jobNumber} · MH-11`, { description: false, price: true }],
        [`${jobNumber} · CB-9`, { description: true, price: false }],
      ]);
      expect(done?.revisions).toHaveLength(1);
      expect(view.open).toBeNull();

      // The quote it was is Revised; the new revision is the won one.
      const old = await prisma.quote.findUniqueOrThrow({
        where: { id: quoteId },
        include: { lineItems: { orderBy: { lineNumber: "asc" } } },
      });
      expect(old.status).toBe("REVISED");
      expect(old.lineItems.map((line) => line.unitPrice.toFixed(2))).toEqual([
        "2150.00",
        "2160.00",
        "500.00",
      ]);
      const revision = await prisma.quote.findFirstOrThrow({
        where: { originalQuoteId: quoteId },
        include: { lineItems: { orderBy: { lineNumber: "asc" } } },
      });
      expect(revision).toMatchObject({ status: "WON", revisionNumber: 1, jobId });
      expect(done?.revisions[0]).toEqual({
        quoteId: revision.id,
        quoteNumber: revision.quoteNumber,
      });
      const [first, second, third] = revision.lineItems;
      expect(richTextToPlainText(first!.description ?? "")).toBe("48 in manhole, 7.50 ft wall");
      expect(first).toMatchObject({
        jobStructureId: structures.quoted!.id,
        previousLineItemId: old.lineItems[0]!.id,
      });
      expect(first!.unitPrice.toFixed(2)).toBe("2480.00");
      expect(first!.total.toFixed(2)).toBe("2480.00");
      expect(first!.listPrice).toBeNull();
      // The awarded percent stays on the new list price.
      expect(second!.listPrice?.toFixed(2)).toBe("2600.00");
      expect(second!.discountPercent?.toFixed(2)).toBe("10.00");
      expect(second!.unitPrice.toFixed(2)).toBe("2340.00");
      expect(second!.total.toFixed(2)).toBe("4680.00");
      expect(richTextToPlainText(second!.description ?? "")).toBe(`${tag} MH-11`);
      expect(third!.unitPrice.toFixed(2)).toBe("500.00");
      expect(revision.subtotal.toFixed(2)).toBe("7660.00");
      expect(revision.total.toFixed(2)).toBe("7660.00");

      // The structures say what their quote lines say, and are approved.
      const quoted = await prisma.jobStructure.findUniqueOrThrow({
        where: { id: structures.quoted!.id },
      });
      expect(quoted).toMatchObject({
        description: "48 in manhole, 7.50 ft wall",
        status: "APPROVED",
        quoteId: revision.id,
      });
      const unquoted = await prisma.jobStructure.findUniqueOrThrow({
        where: { id: structures.unquoted!.id },
      });
      expect(unquoted).toMatchObject({
        description: "Catch basin as built",
        status: "APPROVED",
        quoteId: null,
      });

      // Each approved copy remembers what it was before.
      const files = await prisma.approvedDrawingFile.findMany({
        where: {
          jobStructureId: {
            in: [
              structures.quoted!.id,
              structures.discounted!.id,
              structures.unquoted!.id,
            ],
          },
        },
      });
      const fileOf = (structure: TestStructure) =>
        files.find((file) => file.jobStructureId === structure.id)!;
      expect(fileOf(structures.quoted!)).toMatchObject({
        changedAtApproval: true,
        descriptionBefore: `${tag} MH-10`,
      });
      expect(fileOf(structures.quoted!).unitPriceBefore?.toFixed(2)).toBe("2150.00");
      expect(fileOf(structures.discounted!)).toMatchObject({
        changedAtApproval: true,
        descriptionBefore: null,
      });
      expect(fileOf(structures.discounted!).unitPriceBefore?.toFixed(2)).toBe("2160.00");
      expect(fileOf(structures.unquoted!)).toMatchObject({
        changedAtApproval: true,
        descriptionBefore: `${tag} CB-9`,
        unitPriceBefore: null,
      });
    });

    it("holds a change back while the quote has a revision that is not won", async () => {
      const won = await prisma.quote.findFirstOrThrow({
        where: { originalQuoteId: quoteId, status: "WON" },
      });
      const draftId = await prisma.$transaction((tx) =>
        reviseQuoteInTransaction(tx, won.id),
      );
      const draft = await prisma.quote.findUniqueOrThrow({ where: { id: draftId } });

      let view = await drop(
        await buildDrawings([{ sheet: structures.quoted! }], "again.pdf"),
      );
      const batchId = view.open!.id;
      expect(rowFor(view, "1")).toMatchObject({
        kind: "ready",
        price: { unitPrice: "2480.00" },
      });
      view = viewOf(
        await setApprovedDrawingPageChange(batchId, 1, {
          changed: true,
          price: "2500",
        }),
      );
      expect(rowFor(view, "1").kind).toBe("blocked");
      expect(rowFor(view, "1").notes[0]).toContain(draft.quoteNumber);
      expect(view.open?.counts).toMatchObject({ drawings: 0 });

      view = viewOf(await setApprovedDrawingPageChange(batchId, 1, { changed: false }));
      expect(rowFor(view, "1")).toMatchObject({ kind: "ready", changeTicked: false });
      expect(rowFor(view, "1").price).toMatchObject({ typed: null });
      await discardApprovedDrawings(batchId);
    });
  });
});
