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
import { quickBuildChoicesNotOnQuote } from "@/lib/quotes/quote-add-sheets";
import { loadQuoteLinesForQuickBuild } from "@/lib/quotes/quote-from-quick-build-load";
import {
  applySheetChanges,
  findSheetChanges,
} from "@/lib/quotes/quote-sheet-changes";
import {
  IN_QUICK_BUILD_NOTE,
  SHEET_ON_JOB_NOTE,
} from "@/lib/quotes/saved-sheet-line";
import type { QuoteStructureConfig } from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

const tag = `QFQB-${Date.now()}`;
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
    quantity: "5",
    prefix: "MH-",
    startNumber: "1",
  };
  const [first, second, third, fourth, fifth] = buildRowsFromSetup(setup, 1);
  const full = (row: OneOffRow, rim: number): OneOffRow => ({
    ...row,
    rimElevation: String(rim),
    openings: [{ ...row.openings[0], invert: String(rim - 8) }],
  });
  const rows: OneOffRow[] = [
    // Its drill sheet is made below, so its number is the job's.
    { ...full(first, 100), quoteReady: true },
    // Rim and inverts typed, marked For Quote.
    { ...full(second, 101), quoteReady: true },
    // Only a depth and a pipe count, marked For Quote.
    { ...third, depthFeet: "6.5", pipeCount: "1", quoteReady: true },
    // Priced, but nobody marked it.
    { ...fourth, depthFeet: "7", pipeCount: "1" },
    // Marked, but nothing typed: it does not price.
    { ...fifth, quoteReady: true },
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
        { setup, rows, openingCount: 1 },
        createEmptySection("RECTANGULAR"),
      ),
      expectedSavedAt: null,
    }),
  );
});

afterAll(async () => {
  await prisma.quote.deleteMany({ where: { jobId } });
  await prisma.jobStructure.deleteMany({ where: { structureTemplateId: templateId } });
  await prisma.job.deleteMany({ where: { projectName: { startsWith: tag } } });
  await prisma.structureTemplate.deleteMany({ where: { id: templateId } });
  await prisma.structureDiameterConfig.deleteMany({ where: { id: diameterConfigId } });
  await prisma.product.deleteMany({ where: { id: castingId } });
  await prisma.productCategory.deleteMany({ where: { id: categoryId } });
  await prisma.priceList.deleteMany({ where: { id: priceListId } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
  await prisma.$disconnect();
});

/** The quote lines for everything the list offers a new quote. */
async function linesForEverything(): Promise<EditableQuoteLineItem[]> {
  const choices = unwrap(await loadQuickBuildChoices(jobId, null, priceListId));
  const result = unwrap(
    await loadQuoteLinesForSheets({
      jobId,
      sheetIds: choices.sheets.map((sheet) => sheet.id),
      gridNumbers: choices.grid.map((entry) => entry.structureNumber),
      priceListId,
    }),
  );
  return result.lineItems;
}

describe("a quote picking from the job's Quick Build", () => {
  it("offers the saved sheets and the grid structures marked For Quote", async () => {
    const choices = unwrap(await loadQuickBuildChoices(jobId, null, priceListId));
    expect(choices.sheets.map((sheet) => sheet.structureNumber)).toEqual(["MH-1"]);
    // MH-1 is still in the grid too, but its number is the saved sheet's.
    expect(choices.grid.map((entry) => entry.structureNumber)).toEqual([
      "MH-2",
      "MH-3",
    ]);
    const [full, byDepth] = choices.grid;
    expect(full).toMatchObject({
      shape: "CIRCULAR",
      templateName: `${tag} MH`,
      depthFeet: null,
      pipeCount: null,
      onQuote: null,
    });
    expect(byDepth).toMatchObject({ depthFeet: 6.5, pipeCount: 1, onQuote: null });
    // Base plus wall per foot from the quote's price list.
    expect(full.unitPrice).toBeCloseTo(
      BASE_PRICE + full.wallHeightFeet! * WALL_PER_FOOT,
      2,
    );
    expect(byDepth.unitPrice).toBeCloseTo(
      BASE_PRICE + byDepth.wallHeightFeet! * WALL_PER_FOOT,
      2,
    );

    const list = quickBuildChoicesNotOnQuote(choices.sheets, choices.grid, []);
    expect(list.map((entry) => [entry.structureNumber, entry.kind])).toEqual([
      ["MH-1", "sheet"],
      ["MH-2", "grid"],
      ["MH-3", "grid"],
    ]);
  });

  it("puts the ticked ones on the quote with their castings", async () => {
    const lines = await linesForEverything();
    expect(lines.map((line) => [line.lineNumber, line.type, line.item])).toEqual([
      [1, "CONFIGURABLE_STRUCTURE", "MH-1"],
      [2, "CONFIGURABLE_STRUCTURE", "MH-2"],
      [3, "CONFIGURABLE_STRUCTURE", "MH-3"],
      [4, "STOCK_PRODUCT", `${tag}-FC`],
    ]);
    expect(lines.map((line) => line.statusNote ?? null)).toEqual([
      SHEET_ON_JOB_NOTE,
      IN_QUICK_BUILD_NOTE,
      IN_QUICK_BUILD_NOTE,
      null,
    ]);
    // One casting for each of the three structures, at the list's price.
    expect(lines[3].qty).toBe("3");
    expect(Number(lines[3].unitPrice)).toBe(CASTING_PRICE);
    expect(lines[1].description).toContain("Rim 101.00, Inv 93.00");
    expect(lines[2].description).toContain("6.50' Deep");
    expect(lines[2].description).not.toContain("Rim ");
    expect(lines[2].structureConfig?.depthFeet).toBe(6.5);
    expect(lines[2].structureConfig?.detailLevel).toBe("QUOTE");
    for (const line of lines.slice(0, 3)) {
      expect(Number(line.unitPrice)).toBeGreaterThan(BASE_PRICE);
      expect(line.structureConfig?.totalPrice).toBe(Number(line.unitPrice));
    }

    // Only a grid structure: nothing of the saved sheets comes along.
    const onlyGrid = unwrap(
      await loadQuoteLinesForSheets({ jobId, gridNumbers: ["mh-3"], priceListId }),
    );
    expect(onlyGrid.lineItems.map((line) => [line.item, line.qty])).toEqual([
      ["MH-3", "1"],
      [`${tag}-FC`, "1"],
    ]);
    // A number that is not marked For Quote gives nothing.
    const notMarked = unwrap(
      await loadQuoteLinesForSheets({ jobId, gridNumbers: ["MH-4"], priceListId }),
    );
    expect(notMarked.lineItems).toEqual([]);
    expect(
      await loadQuoteLinesForSheets({ jobId, sheetIds: [], gridNumbers: [] }),
    ).toEqual({ error: "Pick at least one structure to add." });
  });

  it("names the other quote of the job that already has a structure", async () => {
    const quote = await prisma.quote.create({
      data: {
        quoteNumber: `${tag}-Q1`,
        jobId,
        customerName: "Walk-up Contractor",
        projectName: `${tag} Job`,
        lineItems: {
          create: {
            lineNumber: 1,
            lineType: "CONFIGURABLE_STRUCTURE",
            itemCode: "mh-2",
            quantity: 1,
            unitPrice: 100,
            total: 100,
            statusNote: IN_QUICK_BUILD_NOTE,
          },
        },
      },
    });
    const choices = unwrap(await loadQuickBuildChoices(jobId, null, priceListId));
    expect(choices.grid.map((entry) => entry.onQuote?.quoteNumber ?? null)).toEqual([
      `${tag}-Q1`,
      null,
    ]);
    // On that quote itself the structure is its own.
    const own = unwrap(await loadQuickBuildChoices(jobId, quote.id, priceListId));
    expect(own.grid.map((entry) => entry.onQuote)).toEqual([null, null]);

    // Start Quote takes what no quote has yet and names the rest.
    const started = await loadQuoteLinesForQuickBuild(
      jobId,
      { sheetIds: null, gridNumbers: "all" },
      priceListId,
    );
    expect(started.lineItems.map((line) => line.item)).toEqual([
      "MH-1",
      "MH-3",
      `${tag}-FC`,
    ]);
    expect(started.structureCount).toBe(2);
    expect(started.lineItems[2].qty).toBe("2");
    expect(started.leftOut).toEqual([
      {
        structureNumber: "MH-2",
        quote: { id: quote.id, quoteNumber: `${tag}-Q1` },
      },
    ]);
    await prisma.quote.delete({ where: { id: quote.id } });
  });

  it("shows a change made in the grid as an update for the quote", async () => {
    const current = await linesForEverything();
    const record = await prisma.jobQuickBuild.findUniqueOrThrow({ where: { jobId } });
    const rows = [...gridRows.values()].map((row) =>
      row.structureNumber === "MH-3" ? { ...row, depthFeet: "9" } : row,
    );
    unwrap(
      await saveJobQuickBuild({
        jobId,
        state: jobQuickBuildState(
          jobId,
          "CIRCULAR",
          {
            setup: { ...createEmptySetup("CIRCULAR"), templateId },
            rows,
            openingCount: 1,
          },
          createEmptySection("RECTANGULAR"),
        ),
        expectedSavedAt: record.updatedAt.toISOString(),
      }),
    );
    const fresh = await linesForEverything();
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures.map((change) => change.structureNumber)).toEqual([
      "MH-3",
    ]);
    expect(changes.structures[0].what[0]).toBe("Depth 6.50' to 9.00'");
    expect(changes.structures[0].newPrice).toBeGreaterThan(
      changes.structures[0].oldPrice,
    );
    expect(changes.castings).toEqual([]);
    const updated = applySheetChanges(current, fresh);
    expect(updated[2].description).toContain("9.00' Deep");
    expect(findSheetChanges(updated, fresh).structures).toEqual([]);
  });

  it("hands a line over to the drill sheet once it is made", async () => {
    const current = await linesForEverything();
    const gridLine = current.find((line) => line.item === "MH-2")!;
    expect(gridLine.statusNote).toBe(IN_QUICK_BUILD_NOTE);

    // Create Drill Sheets in the job's Quick Build, from the same row.
    const created = unwrap(
      await createOneOffDrillSheets({
        job: { mode: "existing", jobId },
        sheets: [sheetFor(gridRows.get("MH-2")!)],
      }),
    );
    expect(created.errors).toEqual([]);

    const choices = unwrap(await loadQuickBuildChoices(jobId, null, priceListId));
    expect(choices.sheets.map((sheet) => sheet.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
    ]);
    // MH-2 is the saved sheet's number now, whatever the grid still holds.
    expect(choices.grid.map((entry) => entry.structureNumber)).toEqual(["MH-3"]);

    const fresh = await linesForEverything();
    const sheetLine = fresh.find((line) => line.item === "MH-2")!;
    expect(sheetLine.statusNote).toBe(SHEET_ON_JOB_NOTE);
    // The sheet is the structure the quote priced: same price, same words.
    expect(sheetLine.unitPrice).toBe(gridLine.unitPrice);
    expect(sheetLine.description).toBe(gridLine.description);
    const made = sheetLine.structureConfig as QuoteStructureConfig;
    expect(made.wallHeightFeet).toBe(gridLine.structureConfig?.wallHeightFeet);

    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toMatchObject([
      { structureNumber: "MH-2", what: ["Drill sheet made"], priceKept: false },
    ]);
    expect(changes.castings).toEqual([]);
    const updated = applySheetChanges(current, fresh);
    expect(updated.find((line) => line.item === "MH-2")?.statusNote).toBe(
      SHEET_ON_JOB_NOTE,
    );
    expect(findSheetChanges(updated, fresh).structures).toEqual([]);
  });
});
