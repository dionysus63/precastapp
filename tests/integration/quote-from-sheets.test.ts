import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing that has no meaning outside a request (see
// one-off-drill-sheets.test.ts). Quick Build's create action, the drill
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

import { createOneOffDrillSheets } from "@/app/quotes/one-off-actions";
import { createDrillSheetsFromQuote } from "@/app/quotes/structure-actions";
import {
  buildDrillSheetDetail,
  buildDrillSheetFormValues,
  drillSheetDetailInclude,
} from "@/lib/drill-sheet-detail";
import { loadDrillSheetFormOptions } from "@/lib/drill-sheet-options";
import { prisma } from "@/lib/prisma";
import {
  hiddenOnQuotingJobsWhere,
  notSubmittedQueueWheres,
} from "@/lib/production-queues";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySetup,
  stepRowWallHeight,
  type OneOffCircularOptions,
} from "@/lib/quotes/one-off-drill-sheets";
import { oneOffRowPrices } from "@/lib/quotes/one-off-prices";
import { loadOneOffPrices } from "@/lib/quotes/one-off-prices-load";
import {
  loadQuoteLinesFromJobSheets,
  loadSheetsForQuote,
  summarizeSheetsForQuote,
} from "@/lib/quotes/quote-from-sheets-load";
import {
  applySheetChanges,
  findSheetChanges,
  hasSheetChanges,
  isSavedSheetLine,
  removeLineWithCasting,
} from "@/lib/quotes/quote-sheet-changes";
import type { QuoteStructureConfig } from "@/lib/quotes/structure-workbook";

const tag = `QFS-${Date.now()}`;
// An odd mold size no real catalog uses, so the scratch row can't collide.
const DIAMETER = 9.41;
const BASE_PRICE = 500;
const WALL_PER_FOOT = 150;
const CASTING_PRICE = 385.5;

let priceListId: string;
let templateId: string;
let diameterConfigId: string;
let categoryId: string;
let castingId: string;
let jobId: string;
/** What Quick Build worked out for each row, by structure number. */
const built = new Map<string, QuoteStructureConfig>();
/** The price Quick Build's grid shows for each row, by structure number. */
const gridPrices = new Map<string, number | null>();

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

  // The rows as Quick Build's grid builds them, priced from the test list.
  const loaded = await loadDrillSheetFormOptions(priceListId);
  const options: OneOffCircularOptions = {
    templates: loaded.templateOptions,
    castings: loaded.castingOptions,
    pipeOpeningSizes: loaded.pipeOpeningSizes,
    diameterConfigs: loaded.diameterConfigs,
  };
  const numbers = ["MH-10", "MH-2", "MH-1"];
  const rows = buildRowsFromSetup(
    {
      ...createEmptySetup("CIRCULAR"),
      templateId,
      diameterFeet: String(DIAMETER),
      castingProductId: castingId,
      pipeType: "PVC",
      pipeSize: "8",
      quantity: String(numbers.length),
    },
    1,
  );
  const sheets = rows.map((initial, index) => {
    let row = initial;
    row.rimElevation = String(100 + index);
    row.openings[0].invert = String(92 + index * 0.5);
    if (numbers[index] === "MH-2") {
      // The wall lowered 6" by hand: part of the price.
      row = stepRowWallHeight(row, -1);
    }
    const result = computeCircularOneOffRow(row, options);
    expect(result.ready, result.status).toBe(true);
    built.set(numbers[index], result.config as QuoteStructureConfig);
    gridPrices.set(numbers[index], result.unitPrice ?? null);
    return {
      shape: "CIRCULAR" as const,
      structureNumber: numbers[index],
      config: result.config,
    };
  });

  const created = await createOneOffDrillSheets({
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
    sheets,
  });
  if ("error" in created) {
    throw new Error(created.error);
  }
  expect(created.errors).toEqual([]);
  jobId = created.jobId;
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

/** A quote on the job with one structure line per number. */
async function createQuote(numbers: string[], quoteNumber: string) {
  return prisma.quote.create({
    data: {
      quoteNumber: `${tag}-${quoteNumber}`,
      jobId,
      customerName: "Walk-up Contractor",
      projectName: `${tag} Job`,
      lineItems: {
        create: numbers.map((number, index) => ({
          lineNumber: index + 1,
          lineType: "CONFIGURABLE_STRUCTURE" as const,
          // Typed by hand on a quote, so not always in the sheet's own case.
          itemCode: number.toLowerCase(),
          quantity: 1,
          unitPrice: 100,
          total: 100,
          structureConfigJson: built.get(number) as object,
        })),
      },
    },
  });
}

describe("a quote from a job's saved Quick Build sheets", () => {
  it("lists every structure at Quick Build's own price, then the castings", async () => {
    const result = await loadQuoteLinesFromJobSheets(jobId, null, priceListId);

    expect(result.structureCount).toBe(3);
    expect(result.leftOut).toEqual([]);
    expect(result.unpriced).toEqual([]);
    // MH-2 before MH-10, as numbers and not as text.
    expect(result.lineItems.map((line) => [line.lineNumber, line.type, line.item])).toEqual([
      [1, "CONFIGURABLE_STRUCTURE", "MH-1"],
      [2, "CONFIGURABLE_STRUCTURE", "MH-2"],
      [3, "CONFIGURABLE_STRUCTURE", "MH-10"],
      [4, "STOCK_PRODUCT", `${tag}-FC`],
    ]);

    for (const line of result.lineItems.slice(0, 3)) {
      const config = built.get(line.item)!;
      // Base plus wall per foot from the list (no boots in this catalog).
      const expected = BASE_PRICE + config.wallHeightFeet! * WALL_PER_FOOT;
      expect(config.totalPrice).toBeCloseTo(expected, 2);
      expect(Number(line.unitPrice)).toBeCloseTo(expected, 2);
      expect(line.qty).toBe("1");
      expect(line.structureConfig).toMatchObject({
        templateId,
        detailLevel: "DRILL_SHEET",
        wallHeightFeet: config.wallHeightFeet,
        rimElevation: config.rimElevation,
      });
      expect(line.statusNote).toBe("Drill sheet saved on the job.");
    }
    // The wall moved by hand comes through, so MH-2 is priced as built.
    expect(result.lineItems[1].structureConfig?.wallHeightAdjustInches).toBe(-6);

    expect(result.lineItems[3]).toMatchObject({
      qty: "3",
      unitPrice: String(CASTING_PRICE),
      productId: castingId,
      weight: "310",
    });
  });

  it("takes only the sheets it is given", async () => {
    const sheets = await loadSheetsForQuote(jobId);
    const mh2 = sheets.find((sheet) => sheet.structureNumber === "MH-2")!;
    const result = await loadQuoteLinesFromJobSheets(jobId, [mh2.id], priceListId);
    expect(result.lineItems.map((line) => [line.item, line.qty])).toEqual([
      ["MH-2", "1"],
      [`${tag}-FC`, "1"],
    ]);
  });

  it("prices a casting the list does not have at nothing, and says so", async () => {
    const other = await prisma.priceList.create({ data: { name: `${tag} Empty List` } });
    try {
      const result = await loadQuoteLinesFromJobSheets(jobId, null, other.id);
      expect(result.lineItems[3]).toMatchObject({ item: `${tag}-FC`, unitPrice: "0" });
      expect(result.unpriced).toContain(`${tag} Frame & Cover`);
    } finally {
      await prisma.priceList.delete({ where: { id: other.id } });
    }
  });

  it("leaves out a sheet one of the job's quotes already has, until that quote is dead", async () => {
    const quote = await createQuote(["MH-2"], "Q1");
    try {
      const summary = await summarizeSheetsForQuote(jobId);
      expect(summary.quotableCount).toBe(2);
      expect(summary.leftOut).toEqual([
        {
          structureNumber: "MH-2",
          quote: { id: quote.id, quoteNumber: quote.quoteNumber },
        },
      ]);
      const result = await loadQuoteLinesFromJobSheets(jobId, null, priceListId);
      expect(result.lineItems.map((line) => [line.item, line.qty])).toEqual([
        ["MH-1", "1"],
        ["MH-10", "1"],
        [`${tag}-FC`, "2"],
      ]);

      await prisma.quote.update({ where: { id: quote.id }, data: { status: "LOST" } });
      expect((await summarizeSheetsForQuote(jobId)).quotableCount).toBe(3);
    } finally {
      await prisma.quote.delete({ where: { id: quote.id } });
    }
  });
});

describe("saved sheets picked on the quote form", () => {
  it("takes a picked sheet even when another quote of the job has it", async () => {
    const other = await createQuote(["MH-2"], "Q3");
    try {
      const sheets = await loadSheetsForQuote(jobId);
      const picked = sheets
        .filter((sheet) => sheet.structureNumber !== "MH-10")
        .map((sheet) => sheet.id);
      const result = await loadQuoteLinesFromJobSheets(jobId, picked, priceListId, {
        includeOnQuote: true,
      });
      expect(result.leftOut).toEqual([]);
      expect(result.lineItems.map((line) => [line.item, line.qty])).toEqual([
        ["MH-1", "1"],
        ["MH-2", "1"],
        [`${tag}-FC`, "2"],
      ]);
    } finally {
      await prisma.quote.delete({ where: { id: other.id } });
    }
  });

  it("does not count the quote being edited as another quote", async () => {
    const mine = await createQuote(["MH-1"], "Q4");
    const other = await createQuote(["MH-2"], "Q5");
    try {
      const onQuote = async (excludeQuoteId: string | null) =>
        Object.fromEntries(
          (await loadSheetsForQuote(jobId, null, excludeQuoteId)).map((sheet) => [
            sheet.structureNumber,
            sheet.onQuote?.quoteNumber ?? null,
          ]),
        );
      expect(await onQuote(null)).toEqual({
        "MH-1": mine.quoteNumber,
        "MH-2": other.quoteNumber,
        "MH-10": null,
      });
      expect(await onQuote(mine.id)).toEqual({
        "MH-1": null,
        "MH-2": other.quoteNumber,
        "MH-10": null,
      });
    } finally {
      await prisma.quote.deleteMany({ where: { id: { in: [mine.id, other.id] } } });
    }
  });
});

describe("the Production board and a job still in Quoting", () => {
  const onJob = (where: object) =>
    prisma.jobStructure.count({ where: { AND: [where, { jobId }] } });

  it("keeps the job's unsubmitted structures off the board until the job is won", async () => {
    // Quick Build's own new job starts Awarded: its structures show.
    const shown = notSubmittedQueueWheres(false);
    const before =
      (await onJob(shown.needsSubmittal)) + (await onJob(shown.skippableApproval));
    expect(before).toBe(3);
    expect(await onJob(hiddenOnQuotingJobsWhere)).toBe(0);

    await prisma.job.update({ where: { id: jobId }, data: { status: "QUOTING" } });
    try {
      expect(await onJob(shown.needsSubmittal)).toBe(0);
      expect(await onJob(shown.skippableApproval)).toBe(0);
      expect(await onJob(hiddenOnQuotingJobsWhere)).toBe(3);

      // "Show them" on the board brings them back.
      const all = notSubmittedQueueWheres(true);
      expect(
        (await onJob(all.needsSubmittal)) + (await onJob(all.skippableApproval)),
      ).toBe(3);

      // A structure someone moved forward is real work: no longer hidden.
      const first = await prisma.jobStructure.findFirstOrThrow({ where: { jobId } });
      await prisma.jobStructure.update({
        where: { id: first.id },
        data: { status: "APPROVED" },
      });
      expect(await onJob(hiddenOnQuotingJobsWhere)).toBe(2);
      expect(await onJob({ status: "APPROVED" })).toBe(1);
      await prisma.jobStructure.update({
        where: { id: first.id },
        data: { status: "NOT_SUBMITTED" },
      });
    } finally {
      await prisma.job.update({ where: { id: jobId }, data: { status: "AWARDED" } });
    }
  });
});

describe("prices in the Quick Build grid", () => {
  it("shows each structure at the price its quote line gets", async () => {
    const result = await loadQuoteLinesFromJobSheets(jobId, null, priceListId, {
      includeOnQuote: true,
    });
    const structureLines = result.lineItems.filter(
      (line) => line.type === "CONFIGURABLE_STRUCTURE",
    );
    expect(structureLines).toHaveLength(3);
    for (const line of structureLines) {
      const shown = gridPrices.get(line.item);
      expect(shown, line.item).toBeGreaterThan(0);
      expect(Number(line.unitPrice)).toBeCloseTo(shown!, 2);
    }
  });

  it("reads the casting's price from the list asked for, for an account that may see quotes", async () => {
    const manager = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const prices = await loadOneOffPrices(manager, priceListId);
    expect(prices?.priceListName).toBe(`${tag} List`);
    expect(prices?.castingPrices[castingId]).toBe(CASTING_PRICE);
    expect(
      oneOffRowPrices({ castingProductId: castingId }, { unitPrice: 1100 }, prices!),
    ).toEqual({
      structure: 1100,
      casting: CASTING_PRICE,
      castingUnpriced: false,
      castingByOthers: false,
      castingCount: 1,
      structureUnpriced: false,
    });

    // The scratch casting has no price on the default list.
    const onDefault = await loadOneOffPrices(manager);
    expect(onDefault).not.toBeNull();
    expect(onDefault?.castingPrices[castingId]).toBeUndefined();
  });

  it("gives no prices to an account that may not see quotes", async () => {
    const manager = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    expect(
      await loadOneOffPrices({ ...manager, role: "PRODUCTION" }, priceListId),
    ).toBeNull();
    expect(
      await loadOneOffPrices(
        { ...manager, deniedPermissions: ["QUOTES_VIEW", "QUOTES_MANAGE"] },
        priceListId,
      ),
    ).toBeNull();
    // Seeing quotes is enough; changing them is not needed.
    expect(
      await loadOneOffPrices({ ...manager, role: "OFFICE" }, priceListId),
    ).not.toBeNull();
    expect(await loadOneOffPrices(null, priceListId)).toBeNull();
  });
});

describe("Create Drill Sheets on a quote made from saved sheets", () => {
  it("links the sheets the job already has instead of making them again", async () => {
    const quote = await createQuote(["MH-1", "MH-2", "MH-10"], "Q2");
    const before = await prisma.jobStructure.findMany({
      where: { jobId },
      select: { id: true, structureNumber: true },
    });
    expect(before).toHaveLength(3);

    const result = await createDrillSheetsFromQuote(quote.id);
    expect(result).toEqual({ created: 0, linked: 3 });

    const after = await prisma.jobStructure.findMany({
      where: { jobId },
      select: { id: true, quoteId: true },
    });
    expect(after.map((structure) => structure.id).sort()).toEqual(
      before.map((structure) => structure.id).sort(),
    );
    expect(after.every((structure) => structure.quoteId === quote.id)).toBe(true);

    const lines = await prisma.quoteLineItem.findMany({
      where: { quoteId: quote.id },
      select: { itemCode: true, jobStructureId: true },
    });
    for (const line of lines) {
      const sheet = before.find(
        (structure) => structure.structureNumber?.toLowerCase() === line.itemCode,
      );
      expect(line.jobStructureId).toBe(sheet?.id);
    }

    // Pressing it again changes nothing, and every sheet now counts as quoted.
    expect(await createDrillSheetsFromQuote(quote.id)).toEqual({ created: 0, linked: 0 });
    const summary = await summarizeSheetsForQuote(jobId);
    expect(summary.quotableCount).toBe(0);
    expect(summary.leftOut).toHaveLength(3);
  });
});

// Last, because it changes the job's sheets.
describe("a quote whose drill sheets changed later", () => {
  const load = () =>
    loadQuoteLinesFromJobSheets(jobId, null, priceListId, { includeOnQuote: true });

  it("sees no change while the sheets are as the quote has them", async () => {
    const onQuote = (await load()).lineItems;
    const structures = onQuote.filter((line) => line.type === "CONFIGURABLE_STRUCTURE");
    expect(structures).toHaveLength(3);
    for (const line of structures) {
      expect(isSavedSheetLine(line)).toBe(true);
      // The casting is how the count on the quote follows the sheets.
      expect(line.structureConfig?.castingProductId).toBe(castingId);
    }
    // Read again: other line ids, same structures.
    const fresh = (await load()).lineItems;
    expect(hasSheetChanges(findSheetChanges(onQuote, fresh))).toBe(false);
    expect(applySheetChanges(onQuote, fresh)).toEqual(onQuote);
  });

  it("lists a sheet with a new rim and another casting, and takes both on Update Quote", async () => {
    const onQuote = (await load()).lineItems;
    // A price typed by hand on MH-10's line of the quote.
    const typed = onQuote.map((line) =>
      line.item === "MH-10" ? { ...line, unitPrice: "999.00" } : line,
    );

    const otherCasting = await prisma.product.create({
      data: {
        productCode: `${tag}-FG`,
        name: `${tag} Frame & Grate`,
        productType: "CASTING",
        categoryId,
        isCasting: true,
        heightFeet: 0.5,
        priceListItems: { create: { priceListId, unitPrice: 410 } },
      },
    });
    try {
      const sheets = await prisma.jobStructure.findMany({
        where: { jobId },
        select: { id: true, structureNumber: true, calc: { select: { id: true } } },
      });
      const sheet = (number: string) =>
        sheets.find((entry) => entry.structureNumber === number)!;
      // MH-1: the rim comes up a foot. MH-2: a grate in place of the cover.
      // MH-10: the rim comes up too, under the typed price.
      for (const number of ["MH-1", "MH-10"]) {
        const calc = await prisma.jobStructureCalc.findUniqueOrThrow({
          where: { id: sheet(number).calc!.id },
          select: { id: true, rimElevation: true },
        });
        await prisma.jobStructureCalc.update({
          where: { id: calc.id },
          data: { rimElevation: Number(calc.rimElevation) + 1 },
        });
      }
      await prisma.jobStructureCasting.updateMany({
        where: { jobStructureId: sheet("MH-2").id },
        data: { castingProductId: otherCasting.id },
      });

      const fresh = (await load()).lineItems;
      const changes = findSheetChanges(typed, fresh);
      expect(changes.structures.map((change) => change.structureNumber)).toEqual([
        "MH-1",
        "MH-2",
        "MH-10",
      ]);
      const [first, second, third] = changes.structures;
      const freshPrice = (number: string) =>
        Number(fresh.find((line) => line.item === number)!.unitPrice);
      // MH-1 is the third row built: rim 102, and the wall follows the rim.
      expect(first.what).toEqual(["Rim 102.00' to 103.00'", "Wall 6.50' to 7.50'"]);
      // A foot more wall at the list's price per foot.
      expect(first.newPrice).toBeCloseTo(first.oldPrice + WALL_PER_FOOT, 2);
      expect(first.newPrice).toBeCloseTo(freshPrice("MH-1"), 2);
      expect(first.priceKept).toBe(false);
      expect(second.what).toEqual(["Casting"]);
      expect(second.newPrice).toBeCloseTo(second.oldPrice, 2);
      expect(third).toMatchObject({ oldPrice: 999, newPrice: 999, priceKept: true });
      expect(third.sheetPrice).toBeCloseTo(freshPrice("MH-10"), 2);
      expect(
        changes.castings.map((change) => [change.productId, change.oldQty, change.newQty]),
      ).toEqual([
        [castingId, 3, 2],
        [otherCasting.id, 0, 1],
      ]);

      const updated = applySheetChanges(typed, fresh);
      expect(updated.map((line) => [line.lineNumber, line.item, line.qty, line.unitPrice])).toEqual([
        [1, "MH-1", "1", freshPrice("MH-1").toFixed(2)],
        [2, "MH-2", "1", freshPrice("MH-2").toFixed(2)],
        [3, "MH-10", "1", "999.00"],
        [4, `${tag}-FC`, "2", String(CASTING_PRICE)],
        [5, `${tag}-FG`, "1", "410"],
      ]);
      expect(updated[0].structureConfig?.rimElevation).toBe(103);
      expect(updated[1].structureConfig?.castingProductId).toBe(otherCasting.id);
      // Nothing more to take, also when the sheets are read again.
      expect(hasSheetChanges(findSheetChanges(updated, fresh))).toBe(false);
      expect(
        hasSheetChanges(findSheetChanges(updated, (await load()).lineItems)),
      ).toBe(false);
    } finally {
      await prisma.jobStructureCasting.updateMany({
        where: { castingProductId: otherCasting.id },
        data: { castingProductId: castingId },
      });
      await prisma.product.deleteMany({ where: { id: otherCasting.id } });
    }
  });
});

describe("a casting supplied by others", () => {
  it("is saved with the sheet, named on the structure line and left off the quote", async () => {
    const created = await createOneOffDrillSheets({
      job: { mode: "existing", jobId },
      sheets: [
        {
          shape: "CIRCULAR" as const,
          structureNumber: "MH-20",
          config: { ...built.get("MH-2")!, castingByOthers: true },
        },
      ],
    });
    if ("error" in created) {
      throw new Error(created.error);
    }
    expect(created.errors).toEqual([]);
    const sheetId = created.sheets[0].id;

    const saved = await prisma.jobStructureCasting.findMany({
      where: { jobStructureId: sheetId },
      select: { castingProductId: true, byOthers: true },
    });
    expect(saved).toEqual([{ castingProductId: castingId, byOthers: true }]);

    const result = await loadQuoteLinesFromJobSheets(jobId, [sheetId], priceListId, {
      includeOnQuote: true,
    });
    // The structure alone: its casting is not sold here.
    expect(result.lineItems.map((line) => [line.type, line.item])).toEqual([
      ["CONFIGURABLE_STRUCTURE", "MH-20"],
    ]);
    const line = result.lineItems[0];
    expect(line.description.endsWith(", Casting by others")).toBe(true);
    expect(line.structureConfig).toMatchObject({
      castingProductId: castingId,
      castingByOthers: true,
      // The casting still sets the wall: same height and price as MH-2.
      wallHeightFeet: built.get("MH-2")!.wallHeightFeet,
    });
    expect(Number(line.unitPrice)).toBeCloseTo(built.get("MH-2")!.totalPrice!, 2);

    // With the job's other sheets the count is theirs only.
    const all = await loadQuoteLinesFromJobSheets(jobId, null, priceListId, {
      includeOnQuote: true,
    });
    const casting = all.lineItems.find((entry) => entry.productId === castingId);
    const structures = all.lineItems.filter(
      (entry) => entry.type === "CONFIGURABLE_STRUCTURE",
    );
    expect(Number(casting?.qty)).toBe(structures.length - 1);
  });
});

describe("a structure with more than one casting", () => {
  const GRATE_PRICE = 412;
  let grateId = "";

  beforeAll(async () => {
    const grate = await prisma.product.create({
      data: {
        productCode: `${tag}-FG`,
        name: `${tag} Frame & Grate`,
        productType: "CASTING",
        categoryId,
        isCasting: true,
        // Taller than the cover: were it to set the wall, the price moved.
        heightFeet: 1.5,
        priceListItems: { create: { priceListId, unitPrice: GRATE_PRICE } },
      },
    });
    grateId = grate.id;
  });

  afterAll(async () => {
    await prisma.structureTemplateCasting.deleteMany({
      where: { structureTemplateId: templateId },
    });
    await prisma.jobStructureCasting.deleteMany({
      where: { castingProductId: grateId },
    });
    await prisma.product.deleteMany({ where: { id: grateId } });
  });

  it("starts a new Quick Build structure with every casting of its template", async () => {
    await prisma.structureTemplateCasting.createMany({
      data: [
        { structureTemplateId: templateId, castingProductId: grateId, position: 1 },
        { structureTemplateId: templateId, castingProductId: castingId, position: 2 },
      ],
    });
    const loaded = await loadDrillSheetFormOptions(priceListId);
    const template = loaded.templateOptions.find((entry) => entry.id === templateId);
    expect(template?.defaultCastingProductId).toBe(castingId);
    expect(template?.defaultExtraCastingProductIds).toEqual([grateId, castingId]);

    const [row] = buildRowsFromSetup(
      {
        ...createEmptySetup("CIRCULAR"),
        templateId,
        diameterFeet: String(DIAMETER),
        castingProductId: castingId,
        extraCastings: [
          { castingProductId: grateId, byOthers: false },
          { castingProductId: castingId, byOthers: false },
        ],
        pipeType: "PVC",
        pipeSize: "8",
        quantity: "1",
      },
      1,
    );
    expect(row.extraCastings).toEqual([
      { castingProductId: grateId, byOthers: false },
      { castingProductId: castingId, byOthers: false },
    ]);
  });

  it("saves them in order, prints them, counts them on the quote and takes them off with the structure", async () => {
    const extraCastings = [
      { castingProductId: grateId, byOthers: false },
      { castingProductId: castingId, byOthers: false },
      { castingProductId: grateId, byOthers: true },
    ];
    const created = await createOneOffDrillSheets({
      job: { mode: "existing", jobId },
      sheets: [
        {
          shape: "CIRCULAR" as const,
          structureNumber: "GT-30",
          config: { ...built.get("MH-2")!, extraCastings },
        },
      ],
    });
    if ("error" in created) {
      throw new Error(created.error);
    }
    expect(created.errors).toEqual([]);
    const sheetId = created.sheets[0].id;

    const saved = await prisma.jobStructureCasting.findMany({
      where: { jobStructureId: sheetId },
      orderBy: { position: "asc" },
      select: { castingProductId: true, byOthers: true, position: true },
    });
    expect(saved).toEqual([
      { castingProductId: castingId, byOthers: false, position: 0 },
      { castingProductId: grateId, byOthers: false, position: 1 },
      { castingProductId: castingId, byOthers: false, position: 2 },
      { castingProductId: grateId, byOthers: true, position: 3 },
    ]);

    // The sheet's own page and edit form.
    const sheet = await prisma.jobStructure.findUniqueOrThrow({
      where: { id: sheetId },
      include: drillSheetDetailInclude,
    });
    const loaded = await loadDrillSheetFormOptions(priceListId);
    const values = buildDrillSheetFormValues(
      sheet,
      loaded.templateOptions.find((entry) => entry.id === templateId)?.diameters ?? [],
    );
    expect(values.castingProductId).toBe(castingId);
    expect(values.extraCastings).toEqual(extraCastings);
    expect(buildDrillSheetDetail(sheet, loaded.diameterConfigs)?.meta.castingName).toBe(
      `(2) ${tag} Frame & Cover, ${tag} Frame & Grate, ${tag} Frame & Grate (by others)`,
    );

    // On a quote: the structure, then one line per casting we supply.
    const result = await loadQuoteLinesFromJobSheets(jobId, [sheetId], priceListId, {
      includeOnQuote: true,
    });
    expect(
      result.lineItems.map((line) => [line.type, line.productId ?? line.item, line.qty]),
    ).toEqual([
      ["CONFIGURABLE_STRUCTURE", "GT-30", "1"],
      ["STOCK_PRODUCT", castingId, "2"],
      ["STOCK_PRODUCT", grateId, "1"],
    ]);
    const line = result.lineItems[0];
    expect(line.description.endsWith(", 1 of 4 castings by others")).toBe(true);
    expect(line.structureConfig).toMatchObject({
      castingProductId: castingId,
      extraCastings,
      // Only the first casting sets the wall: same height and price as MH-2,
      // whatever the taller grate would have done.
      wallHeightFeet: built.get("MH-2")!.wallHeightFeet,
    });
    expect(Number(line.unitPrice)).toBeCloseTo(built.get("MH-2")!.totalPrice!, 2);
    expect(Number(result.lineItems[2].unitPrice)).toBe(GRATE_PRICE);

    // The grid's Casting $ for the row: the three we supply.
    const manager = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const prices = await loadOneOffPrices(manager, priceListId);
    expect(
      oneOffRowPrices(
        { castingProductId: castingId, extraCastings },
        { unitPrice: 1100 },
        prices!,
      ),
    ).toMatchObject({
      casting: CASTING_PRICE * 2 + GRATE_PRICE,
      castingCount: 3,
      castingUnpriced: false,
    });

    // Taking the structure off the quote takes all three with it.
    const numbered = result.lineItems.map((entry, index) => ({
      ...entry,
      lineNumber: index + 1,
    }));
    const removed = removeLineWithCasting(numbered, line.id);
    expect(removed.lineItems).toEqual([]);
    expect(
      removed.castings.map((change) => [change.productId, change.oldQty, change.newQty]),
    ).toEqual([
      [castingId, 2, 0],
      [grateId, 1, 0],
    ]);
  });
});
