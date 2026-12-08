import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing that has no meaning outside a request (see
// one-off-drill-sheets.test.ts). The job's saved Quick Build, the drill
// sheet calculator, the price lists and the quote lines run real.
const actor = vi.hoisted(() => ({ id: "", displayName: "Test User" }));
vi.mock("@/lib/auth/session", () => ({
  requirePermission: vi.fn(async () => actor),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/job-folders", () => ({
  createJobFoldersForJob: vi.fn().mockResolvedValue("C:\\test-job-folders\\job"),
}));

import { saveJobQuickBuild } from "@/app/quotes/job-quick-build-actions";
import { createOneOffDrillSheets } from "@/app/quotes/one-off-actions";
import {
  loadQuickBuildChoices,
  loadQuoteLinesForSheets,
} from "@/app/quotes/quote-sheets-actions";
import { createDrillSheetsFromQuote } from "@/app/quotes/structure-actions";
import { linkJobStructuresFromQuote } from "@/lib/job-structure-workflow";
import { loadOneOffJobDetails } from "@/lib/quotes/one-off-job";
import { loadDrillSheetFormOptions } from "@/lib/drill-sheet-options";
import { prisma } from "@/lib/prisma";
import { jobQuickBuildState } from "@/lib/quotes/job-quick-build";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySection,
  createEmptySetup,
  type OneOffCircularOptions,
  type OneOffRow,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  IN_QUICK_BUILD_NOTE,
  SHEET_ON_JOB_NOTE,
} from "@/lib/quotes/saved-sheet-line";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

const tag = `QBAW-${Date.now()}`;
// An odd mold size no real catalog uses, so the scratch row can't collide.
const DIAMETER = 9.43;
const BASE_PRICE = 500;
const WALL_PER_FOOT = 150;
const CASTING_PRICE = 385.5;

let priceListId: string;
let templateId: string;
let diameterConfigId: string;
let categoryId: string;
let castingId: string;
let jobId: string;
let options: OneOffCircularOptions;
/** The grid's rows by structure number, as they are saved on the job. */
const gridRows = new Map<string, OneOffRow>();

function unwrap<T>(result: T | { error: string }): T {
  if (result && typeof result === "object" && "error" in result) {
    throw new Error((result as { error: string }).error);
  }
  return result as T;
}

function sheetFor(row: OneOffRow) {
  const result = computeCircularOneOffRow(row, options);
  expect(result.ready, result.status).toBe(true);
  return {
    shape: "CIRCULAR" as const,
    structureNumber: row.structureNumber,
    config: result.config,
  };
}

beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      username: `${tag}-user`.toLowerCase(),
      displayName: `${tag} User`,
      initials: "TU",
      role: "MANAGER",
    },
  });
  actor.id = user.id;
  const priceList = await prisma.priceList.create({ data: { name: `${tag} List` } });
  priceListId = priceList.id;
  const category = await prisma.productCategory.create({
    data: { name: `${tag} Castings`, productType: "CASTING" },
  });
  categoryId = category.id;
  const casting = await prisma.product.create({
    data: {
      productCode: `${tag}-FC`,
      name: `${tag} Frame & Cover`,
      productType: "CASTING",
      categoryId,
      isCasting: true,
      heightFeet: 0.5,
      weight: 310,
      priceListItems: { create: { priceListId, unitPrice: CASTING_PRICE } },
    },
  });
  castingId = casting.id;
  const template = await prisma.structureTemplate.create({
    data: {
      name: `${tag} MH`,
      shape: "CIRCULAR",
      wallThicknessInches: 8,
      castingProductId: castingId,
      diameters: { create: { insideDiameterFeet: DIAMETER } },
      circularPriceEntries: {
        create: { priceListId, wallPricePerFoot: WALL_PER_FOOT, basePrice: BASE_PRICE },
      },
    },
  });
  templateId = template.id;
  const config = await prisma.structureDiameterConfig.create({
    data: {
      insideDiameterFeet: DIAMETER,
      wallThicknessInches: 8,
      maxBaseHeightFeet: 4,
      maxRiserHeightFeet: 4,
      keyHeightFeet: 0.33,
    },
  });
  diameterConfigId = config.id;

  const loaded = await loadDrillSheetFormOptions(priceListId);
  options = {
    templates: loaded.templateOptions,
    castings: loaded.castingOptions,
    pipeOpeningSizes: loaded.pipeOpeningSizes,
    diameterConfigs: loaded.diameterConfigs,
  };

  const setup = {
    ...createEmptySetup("CIRCULAR"),
    templateId,
    diameterFeet: String(DIAMETER),
    castingProductId: castingId,
    pipeType: "PVC",
    pipeSize: "8",
    quantity: "4",
    prefix: "MH-",
    startNumber: "1",
  };
  const [first, second, third, fourth] = buildRowsFromSetup(setup, 1);
  const full = (row: OneOffRow, rim: number): OneOffRow => ({
    ...row,
    rimElevation: String(rim),
    openings: [{ ...row.openings[0], invert: String(rim - 8) }],
  });
  const rows: OneOffRow[] = [
    // Its drill sheet is made below, before any quote: the job's own sheet.
    full(first, 100),
    // Rim and inverts typed, marked For Quote.
    { ...full(second, 101), quoteReady: true },
    // Only a depth and a pipe count, marked For Quote.
    { ...third, depthFeet: "6.5", pipeCount: "1", quoteReady: true },
    // Not on any quote.
    full(fourth, 103),
  ];
  for (const row of rows) {
    gridRows.set(row.structureNumber, row);
  }

  const created = unwrap(
    await createOneOffDrillSheets({
      job: {
        mode: "new",
        customerId: null,
        customerName: "Walk-up Contractor",
        projectName: `${tag} Job`,
        projectAddress: "1 Main St",
        city: "",
        state: "NY",
        zip: "",
        contactName: "",
        contactPhone: "",
        contactEmail: "",
      },
      sheets: [sheetFor(rows[0])],
    }),
  );
  expect(created.errors).toEqual([]);
  jobId = created.jobId;

  unwrap(
    await saveJobQuickBuild({
      jobId,
      state: jobQuickBuildState(
        jobId,
        "CIRCULAR",
        { setup, rows: rows.slice(1), openingCount: 1 },
        createEmptySection("RECTANGULAR"),
      ),
      expectedSavedAt: null,
    }),
  );
});

afterAll(async () => {
  await prisma.quote.deleteMany({ where: { jobId } });
  await prisma.jobStructure.deleteMany({ where: { jobId } });
  await prisma.job.deleteMany({ where: { projectName: { startsWith: tag } } });
  await prisma.structureTemplate.deleteMany({ where: { id: templateId } });
  await prisma.structureDiameterConfig.deleteMany({ where: { id: diameterConfigId } });
  await prisma.product.deleteMany({ where: { id: castingId } });
  await prisma.productCategory.deleteMany({ where: { id: categoryId } });
  await prisma.priceList.deleteMany({ where: { id: priceListId } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
  await prisma.$disconnect();
});

let quoteId: string;

/** Saves a quote of the job with the grid structures marked For Quote. */
async function saveQuoteFromGrid(): Promise<EditableQuoteLineItem[]> {
  const result = unwrap(
    await loadQuoteLinesForSheets({
      jobId,
      sheetIds: [],
      gridNumbers: ["MH-2", "MH-3"],
      priceListId,
    }),
  );
  const structures = result.lineItems.filter(
    (line) => line.type === "CONFIGURABLE_STRUCTURE",
  );
  const quote = await prisma.quote.create({
    data: {
      quoteNumber: `${tag}-Q1`,
      jobId,
      priceListId,
      customerName: "Walk-up Contractor",
      projectName: `${tag} Job`,
      lineItems: {
        create: structures.map((line, index) => ({
          lineNumber: index + 1,
          lineType: "CONFIGURABLE_STRUCTURE" as const,
          itemCode: line.item,
          description: line.description,
          quantity: 1,
          unit: "EA",
          unitPrice: Number(line.unitPrice),
          total: Number(line.unitPrice),
          statusNote: line.statusNote ?? null,
          structureConfigJson: JSON.parse(JSON.stringify(line.structureConfig)),
        })),
      },
    },
  });
  quoteId = quote.id;
  return structures;
}

describe("the job's Quick Build after its quote is won", () => {
  let quoted: EditableQuoteLineItem[];

  it("leaves the grid structures free to use once the win puts them on the job", async () => {
    quoted = await saveQuoteFromGrid();
    expect(quoted.map((line) => [line.item, line.statusNote])).toEqual([
      ["MH-2", IN_QUICK_BUILD_NOTE],
      ["MH-3", IN_QUICK_BUILD_NOTE],
    ]);

    // Mark Won: each structure line gets a structure on the job.
    expect(await linkJobStructuresFromQuote(prisma, quoteId)).toBe(2);
    const holders = await prisma.jobStructure.findMany({
      where: { jobId, structureTemplateId: null },
      select: { structureNumber: true, quoteId: true },
      orderBy: { structureNumber: "asc" },
    });
    expect(holders).toEqual([
      { structureNumber: "MH-2", quoteId },
      { structureNumber: "MH-3", quoteId },
    ]);

    const job = await loadOneOffJobDetails(jobId, { quotedPrices: true });
    // Their numbers are on the job, and known as waiting for their sheets.
    expect([...job!.structureNumbers].sort()).toEqual(["MH-1", "MH-2", "MH-3"]);
    expect(
      job!.awaitingSheets?.map((entry) => ({
        number: entry.structureNumber,
        quote: entry.quoteNumber,
        fromQuickBuild: entry.fromQuickBuild,
        price: entry.quotedPrice,
        depth: entry.depthFeet,
      })),
    ).toEqual([
      {
        number: "MH-2",
        quote: `${tag}-Q1`,
        fromQuickBuild: true,
        price: Number(quoted[0].unitPrice),
        depth: null,
      },
      {
        number: "MH-3",
        quote: `${tag}-Q1`,
        fromQuickBuild: true,
        price: Number(quoted[1].unitPrice),
        depth: 6.5,
      },
    ]);
    // An account that may not see prices gets the same list without them.
    const noPrices = await loadOneOffJobDetails(jobId);
    expect(noPrices!.awaitingSheets?.map((entry) => entry.quotedPrice)).toEqual([
      null,
      null,
    ]);

    // Another quote of the job still finds both structures in the grid.
    const choices = unwrap(await loadQuickBuildChoices(jobId, null, priceListId));
    expect(
      choices.grid.map((entry) => [
        entry.structureNumber,
        entry.onQuote?.quoteNumber ?? null,
      ]),
    ).toEqual([
      ["MH-2", `${tag}-Q1`],
      ["MH-3", `${tag}-Q1`],
    ]);
  });

  it("does not make a sheet from the quote's own copy of a grid structure", async () => {
    // MH-2 has its full rim and inverts on the quote line, but the grid is
    // where its numbers live.
    expect(unwrap(await createDrillSheetsFromQuote(quoteId))).toEqual({
      created: 0,
      linked: 0,
    });
    expect(
      await prisma.jobStructure.count({
        where: { jobId, structureTemplateId: null },
      }),
    ).toBe(2);
  });

  it("hands the drill sheet made in the grid to the won quote's structure", async () => {
    const holder = await prisma.jobStructure.findFirstOrThrow({
      where: { jobId, structureNumber: "MH-2" },
      select: { id: true },
    });
    const created = unwrap(
      await createOneOffDrillSheets({
        job: { mode: "existing", jobId },
        sheets: [sheetFor(gridRows.get("MH-2")!)],
      }),
    );
    expect(created.errors).toEqual([]);
    expect(created.sheets).toMatchObject([
      { id: holder.id, structureNumber: "MH-2", wonQuoteNumber: `${tag}-Q1` },
    ]);

    // One MH-2 on the job: the quote's structure, now a drill sheet.
    const structures = await prisma.jobStructure.findMany({
      where: { jobId, structureNumber: "MH-2" },
      select: {
        id: true,
        quoteId: true,
        structureTemplateId: true,
        calc: { select: { rimElevation: true } },
        quoteLineItems: { select: { statusNote: true, unitPrice: true } },
      },
    });
    expect(structures).toHaveLength(1);
    expect(structures[0]).toMatchObject({
      id: holder.id,
      quoteId,
      structureTemplateId: templateId,
    });
    expect(Number(structures[0].calc?.rimElevation)).toBe(101);
    // The won quote keeps its price; its line now says the sheet is saved.
    expect(structures[0].quoteLineItems).toHaveLength(1);
    expect(structures[0].quoteLineItems[0].statusNote).toBe(SHEET_ON_JOB_NOTE);
    expect(Number(structures[0].quoteLineItems[0].unitPrice)).toBe(
      Number(quoted[0].unitPrice),
    );

    const job = await loadOneOffJobDetails(jobId, { quotedPrices: true });
    expect(job!.awaitingSheets?.map((entry) => entry.structureNumber)).toEqual([
      "MH-3",
    ]);
    expect(job!.sheetCount).toBe(2);
  });

  it("makes the sheet of a structure quoted by depth once its numbers are typed", async () => {
    const row = gridRows.get("MH-3")!;
    const typed: OneOffRow = {
      ...row,
      rimElevation: "102",
      openings: [{ ...row.openings[0], invert: "93" }],
    };
    const created = unwrap(
      await createOneOffDrillSheets({
        job: { mode: "existing", jobId },
        sheets: [sheetFor(typed)],
      }),
    );
    expect(created.errors).toEqual([]);
    expect(created.sheets[0].wonQuoteNumber).toBe(`${tag}-Q1`);
    const structure = await prisma.jobStructure.findFirstOrThrow({
      where: { jobId, structureNumber: "MH-3" },
      select: { quoteId: true, structureTemplateId: true },
    });
    expect(structure).toEqual({ quoteId, structureTemplateId: templateId });
    const job = await loadOneOffJobDetails(jobId);
    expect(job!.awaitingSheets).toEqual([]);
  });

  it("still refuses a number a real structure of the job has", async () => {
    expect(
      await createOneOffDrillSheets({
        job: { mode: "existing", jobId },
        sheets: [sheetFor(gridRows.get("MH-2")!)],
      }),
    ).toEqual({
      error: expect.stringContaining("MH-2. Renumber those rows."),
    });
    // A structure no quote has makes a new one, as before.
    const created = unwrap(
      await createOneOffDrillSheets({
        job: { mode: "existing", jobId },
        sheets: [sheetFor(gridRows.get("MH-4")!)],
      }),
    );
    expect(created.sheets[0].wonQuoteNumber).toBeNull();
    expect(await prisma.jobStructure.count({ where: { jobId } })).toBe(4);
  });
});
