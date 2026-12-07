import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing with no meaning outside a request. The quote
// actions, the totals math and the database run real.
const actor = vi.hoisted(() => ({ id: "", displayName: "Test User" }));
vi.mock("@/lib/auth/session", () => ({
  requirePermission: vi.fn(async () => actor),
}));
vi.mock("@/lib/auth/audit", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

import {
  createQuote,
  updateQuote,
  type CreateQuoteInput,
} from "@/app/quotes/actions";
import { prisma } from "@/lib/prisma";
import { mapQuoteToFormInitialValues } from "@/lib/quote-mapper";
import { QUOTE_PDF_INCLUDE, quotePrintsDiscounts } from "@/lib/quote-pdf-data";
import { reviseQuoteInTransaction } from "@/lib/quote-revision";
import { bootLineConfigJson } from "@/lib/quotes/structure-boots";

const tag = `QDISC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let quoteCounter = 0;

type LineInput = CreateQuoteInput["lineItems"][number];

function lineInput(lineNumber: number, overrides: Partial<LineInput>): LineInput {
  return {
    lineNumber,
    lineType: "STOCK_PRODUCT",
    productId: null,
    itemCode: `R-${lineNumber}`,
    description: "Drainage ring",
    quantity: 2,
    unit: "EA",
    unitPrice: 1000,
    weight: null,
    yards: null,
    taxable: false,
    total: 0,
    statusNote: null,
    notes: null,
    ...overrides,
  };
}

function quoteInput(
  jobId: string | null,
  lineItems: LineInput[],
  overrides: Partial<CreateQuoteInput> = {},
): CreateQuoteInput {
  return {
    customerId: null,
    customerName: `${tag} Contractor`,
    jobId,
    // The job number and project name are the job's; what the browser sends
    // for them is not used.
    jobNumber: null,
    projectName: "",
    projectAddress: null,
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    status: "DRAFT",
    quoteType: "STOCK_ONLY",
    estimator: null,
    quoteDate: null,
    bidDueDate: null,
    expirationDate: null,
    priceListId: null,
    customerPO: null,
    taxRate: 0,
    internalNotes: null,
    customerNotes: null,
    termsAndConditions: null,
    fob: null,
    leadTime: null,
    deliveryNotes: null,
    lineItems,
    // The server works the totals out itself from the lines.
    totals: {
      subtotal: 0,
      discount: 0,
      delivery: 0,
      taxableAmount: 0,
      salesTax: 0,
      total: 0,
      totalWeight: 0,
      totalYards: 0,
    },
    ...overrides,
  };
}

async function createAndLoad(
  lineItems: LineInput[],
  overrides: Partial<CreateQuoteInput> = {},
) {
  const job = await createJob();
  const result = await createQuote(quoteInput(job.id, lineItems, overrides));
  expect(result).toBeUndefined();
  return loadQuote({ projectName: job.projectName });
}

/** Every quote belongs to a job: one job per quote, found by its name. */
function createJob() {
  quoteCounter += 1;
  return prisma.job.create({
    data: {
      jobNumber: `${tag}-${quoteCounter}`,
      year: 2099,
      yearTwoDigit: 99,
      sequenceNumber: Math.floor(Math.random() * 1_000_000_000),
      customerName: `${tag} Contractor`,
      projectName: `${tag} Project ${quoteCounter}`,
    },
  });
}

function loadQuote(where: { projectName: string } | { id: string }) {
  return prisma.quote.findFirstOrThrow({
    where,
    include: { lineItems: { orderBy: { lineNumber: "asc" } } },
  });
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
});

afterAll(async () => {
  await prisma.quote.deleteMany({
    where: { customerName: `${tag} Contractor` },
  });
  await prisma.job.deleteMany({
    where: { customerName: `${tag} Contractor` },
  });
  await prisma.auditLog.deleteMany({ where: { userId: actor.id } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
  await prisma.$disconnect();
});

describe("quote line discounts", () => {
  it("bills a discounted line at its net price and keeps list price and percent", async () => {
    const quote = await createAndLoad(
      [
        // The browser's own net price is not trusted: 1 is replaced by 900.
        lineInput(1, { unitPrice: 1, listPrice: 1000, discountPercent: 10 }),
        lineInput(2, { unitPrice: 500, listPrice: 500, discountPercent: 0 }),
      ],
      { discountBasis: "PICKUP", showDiscount: false },
    );

    const [discounted, plain] = quote.lineItems;
    expect(Number(discounted.unitPrice)).toBe(900);
    expect(Number(discounted.listPrice)).toBe(1000);
    expect(Number(discounted.discountPercent)).toBe(10);
    expect(discounted.discountTyped).toBe(false);
    expect(Number(discounted.total)).toBe(1800);

    expect(Number(plain.unitPrice)).toBe(500);
    expect(plain.listPrice).toBeNull();
    expect(plain.discountPercent).toBeNull();
    expect(Number(plain.total)).toBe(1000);

    // Totals come from the net prices; nothing sits in the old whole-quote
    // discount amount.
    expect(Number(quote.subtotal)).toBe(2800);
    expect(Number(quote.total)).toBe(2800);
    expect(Number(quote.discountAmount)).toBe(0);
    expect(quote.discountBasis).toBe("PICKUP");
    expect(quote.showDiscount).toBe(false);
  });

  it("starts a quote as delivered with its discounts shown", async () => {
    const quote = await createAndLoad([lineInput(1, {})]);
    expect(quote.discountBasis).toBe("DELIVERED");
    expect(quote.showDiscount).toBe(true);
    expect(quote.lineItems[0].listPrice).toBeNull();
    expect(Number(quote.lineItems[0].unitPrice)).toBe(1000);
  });

  it("opens the saved quote with the list price and its discount in the form", async () => {
    const quote = await createAndLoad([
      lineInput(1, { listPrice: 1000, discountPercent: 12.5, discountTyped: true }),
      lineInput(2, { unitPrice: 500, listPrice: 500 }),
    ]);

    const form = mapQuoteToFormInitialValues(
      quote as unknown as Parameters<typeof mapQuoteToFormInitialValues>[0],
    );
    expect(form.discountBasis).toBe("DELIVERED");
    expect(form.showDiscount).toBe(true);
    expect(form.lineItems[0]).toMatchObject({
      unitPrice: "1000",
      discountPercent: "12.5",
      discountTyped: true,
    });
    // No discount is saved as "none", not as "follow today's standard".
    expect(form.lineItems[1]).toMatchObject({
      unitPrice: "500",
      discountPercent: "",
      discountTyped: false,
    });
  });

  it("re-prices the line when its discount is changed on an edit", async () => {
    const quote = await createAndLoad([
      lineInput(1, { listPrice: 1000, discountPercent: 10 }),
    ]);

    const result = await updateQuote(
      quote.id,
      quoteInput(
        quote.jobId,
        [
          lineInput(1, {
            existingLineItemId: quote.lineItems[0].id,
            unitPrice: 900,
            listPrice: 1000,
            discountPercent: 15,
            discountTyped: true,
          }),
        ],
        { expectedUpdatedAt: quote.updatedAt.toISOString(), showDiscount: false },
      ),
    );
    expect(result).toBeUndefined();

    const saved = await loadQuote({ id: quote.id });
    expect(Number(saved.lineItems[0].unitPrice)).toBe(850);
    expect(Number(saved.lineItems[0].discountPercent)).toBe(15);
    expect(saved.lineItems[0].discountTyped).toBe(true);
    expect(Number(saved.subtotal)).toBe(1700);
    expect(saved.showDiscount).toBe(false);
  });

  it("keeps a discount typed down to 0% on the line", async () => {
    const quote = await createAndLoad([
      lineInput(1, { listPrice: 1000, discountPercent: 0, discountTyped: true }),
    ]);
    const [line] = quote.lineItems;
    expect(Number(line.unitPrice)).toBe(1000);
    expect(Number(line.listPrice)).toBe(1000);
    expect(Number(line.discountPercent)).toBe(0);
    expect(line.discountTyped).toBe(true);
  });

  it("carries discounts, the basis and the show switch onto a revision", async () => {
    const quote = await createAndLoad(
      [lineInput(1, { listPrice: 1000, discountPercent: 20, discountTyped: true })],
      { status: "SENT", discountBasis: "PICKUP", showDiscount: false },
    );

    const revisionId = await prisma.$transaction((tx) =>
      reviseQuoteInTransaction(tx, quote.id),
    );
    const revision = await loadQuote({ id: revisionId });

    expect(revision.discountBasis).toBe("PICKUP");
    expect(revision.showDiscount).toBe(false);
    expect(Number(revision.lineItems[0].unitPrice)).toBe(800);
    expect(Number(revision.lineItems[0].listPrice)).toBe(1000);
    expect(Number(revision.lineItems[0].discountPercent)).toBe(20);
    expect(revision.lineItems[0].discountTyped).toBe(true);
    expect(Number(revision.subtotal)).toBe(1600);
  });

  it("prints the discount table only while the quote shows its discounts", async () => {
    const shown = await createAndLoad([
      lineInput(1, { listPrice: 1000, discountPercent: 10 }),
    ]);
    const hidden = await createAndLoad(
      [lineInput(1, { listPrice: 1000, discountPercent: 10 })],
      { showDiscount: false },
    );
    const forPdf = (id: string) =>
      prisma.quote.findUniqueOrThrow({ where: { id }, include: QUOTE_PDF_INCLUDE });

    expect(quotePrintsDiscounts(await forPdf(shown.id))).toBe(true);
    expect(quotePrintsDiscounts(await forPdf(hidden.id))).toBe(false);
  });
});

describe("the quote's check boxes for structure line descriptions", () => {
  it("start all shown, save with the quote and come back in the form", async () => {
    const plain = await createAndLoad([lineInput(1, {})]);
    expect(plain).toMatchObject({
      showStructureRimInvert: true,
      showStructureWallHeight: true,
      showStructurePipes: true,
    });

    const quote = await createAndLoad([lineInput(1, {})], {
      structureDescriptionParts: { rimInvert: true, wallHeight: false, pipes: false },
    });
    expect(quote).toMatchObject({
      showStructureRimInvert: true,
      showStructureWallHeight: false,
      showStructurePipes: false,
    });
    const form = mapQuoteToFormInitialValues(
      quote as unknown as Parameters<typeof mapQuoteToFormInitialValues>[0],
    );
    expect(form.structureDescriptionParts).toEqual({
      rimInvert: true,
      wallHeight: false,
      pipes: false,
    });

    const result = await updateQuote(
      quote.id,
      quoteInput(
        quote.jobId,
        [lineInput(1, { existingLineItemId: quote.lineItems[0].id })],
        {
          expectedUpdatedAt: quote.updatedAt.toISOString(),
          structureDescriptionParts: { rimInvert: false, wallHeight: false, pipes: true },
        },
      ),
    );
    expect(result).toBeUndefined();
    expect(await loadQuote({ id: quote.id })).toMatchObject({
      showStructureRimInvert: false,
      showStructureWallHeight: false,
      showStructurePipes: true,
    });
  });

  it("go onto a revision", async () => {
    const quote = await createAndLoad([lineInput(1, {})], {
      status: "SENT",
      structureDescriptionParts: { rimInvert: false, wallHeight: true, pipes: false },
    });
    const revisionId = await prisma.$transaction((tx) =>
      reviseQuoteInTransaction(tx, quote.id),
    );
    expect(await loadQuote({ id: revisionId })).toMatchObject({
      showStructureRimInvert: false,
      showStructureWallHeight: true,
      showStructurePipes: false,
    });
  });
});

describe("the quote's Boots on their own lines box", () => {
  const bootKey = '12" hdpe|s106-12|95.00';
  const manholeConfig = {
    templateId: "tpl",
    diameterFeet: 4,
    rimElevation: 24.5,
    lowInvertElevation: 18.2,
    bootCount: 2,
    wallPrice: 2000,
    bootsPrice: 190,
    boots: [{ label: '12" HDPE', model: "S106-12", qty: 2, unitPrice: 95 }],
    bootsOnOwnLines: true,
    totalPrice: 2000,
  };

  it("starts cleared, saves with the quote and its boot lines, and comes back in the form", async () => {
    const plain = await createAndLoad([lineInput(1, {})]);
    expect(plain.bootsOnOwnLines).toBe(false);

    const quote = await createAndLoad(
      [
        lineInput(1, {
          lineType: "CONFIGURABLE_STRUCTURE",
          itemCode: "MH-1",
          quantity: 1,
          unitPrice: 2000,
          structureConfigJson: manholeConfig,
        }),
        lineInput(2, {
          lineType: "MISC",
          itemCode: "BOOT",
          description: '12" HDPE Boot (S106-12)',
          quantity: 2,
          unitPrice: 95,
          structureConfigJson: bootLineConfigJson(bootKey),
        }),
      ],
      { bootsOnOwnLines: true },
    );
    expect(quote.bootsOnOwnLines).toBe(true);

    const form = mapQuoteToFormInitialValues(
      quote as unknown as Parameters<typeof mapQuoteToFormInitialValues>[0],
    );
    expect(form.bootsOnOwnLines).toBe(true);
    expect(form.lineItems?.[0]).toMatchObject({
      item: "MH-1",
      unitPrice: "2000",
      structureConfig: { bootsOnOwnLines: true, totalPrice: 2000, bootsPrice: 190 },
    });
    expect(form.lineItems?.[0].bootKey ?? null).toBeNull();
    expect(form.lineItems?.[1]).toMatchObject({ item: "BOOT", qty: "2", bootKey });

    const result = await updateQuote(
      quote.id,
      quoteInput(
        quote.jobId,
        [lineInput(1, { existingLineItemId: quote.lineItems[0].id })],
        { expectedUpdatedAt: quote.updatedAt.toISOString(), bootsOnOwnLines: false },
      ),
    );
    expect(result).toBeUndefined();
    expect((await loadQuote({ id: quote.id })).bootsOnOwnLines).toBe(false);
  });

  it("goes onto a revision", async () => {
    const quote = await createAndLoad([lineInput(1, {})], {
      status: "SENT",
      bootsOnOwnLines: true,
    });
    const revisionId = await prisma.$transaction((tx) =>
      reviseQuoteInTransaction(tx, quote.id),
    );
    expect((await loadQuote({ id: revisionId })).bootsOnOwnLines).toBe(true);
  });
});

describe("every quote belongs to a job", () => {
  it("does not save a new quote with no job", async () => {
    const result = await createQuote(quoteInput(null, [lineInput(1, {})]));
    expect(result?.error).toMatch(/Pick the job/);
  });

  it("takes job number and project name from the job, not from the browser", async () => {
    const job = await createJob();
    const result = await createQuote(
      quoteInput(job.id, [lineInput(1, {})], {
        jobNumber: "TYPED-NUMBER",
        projectName: "Typed project name",
      }),
    );
    expect(result).toBeUndefined();

    const quote = await loadQuote({ projectName: job.projectName });
    expect(quote.jobId).toBe(job.id);
    expect(quote.jobNumber).toBe(job.jobNumber);
    expect(quote.quoteNumber).toContain(job.jobNumber);
  });

  it("does not save an edit that takes the job off a quote", async () => {
    const quote = await createAndLoad([lineInput(1, {})]);
    const result = await updateQuote(
      quote.id,
      quoteInput(null, [lineInput(1, {})]),
    );
    expect(result?.error).toMatch(/Pick the job/);
    expect((await loadQuote({ id: quote.id })).jobId).toBe(quote.jobId);
  });

  it("follows the job when an edit moves the quote to another job", async () => {
    const quote = await createAndLoad([lineInput(1, {})]);
    const other = await createJob();
    const result = await updateQuote(
      quote.id,
      quoteInput(other.id, [lineInput(1, {})], {
        jobNumber: quote.jobNumber,
        projectName: quote.projectName,
      }),
    );
    expect(result).toBeUndefined();

    const saved = await loadQuote({ id: quote.id });
    expect(saved.jobId).toBe(other.id);
    expect(saved.jobNumber).toBe(other.jobNumber);
    expect(saved.projectName).toBe(other.projectName);
  });
});
