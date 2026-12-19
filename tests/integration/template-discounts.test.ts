import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing that has no meaning outside a request: permission
// checks come from the session cookie and revalidatePath needs a request
// store. Everything else (Prisma, transactions, business rules) runs real.
vi.mock("@/lib/auth/session", () => ({
  requirePermission: vi.fn().mockResolvedValue({
    id: "test-user",
    displayName: "Test User",
  }),
}));
vi.mock("@/lib/auth/audit", () => ({
  writeAuditLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));

import {
  createDeliveryTicket,
  type DeliveryTicketLineInput,
  type SaveDeliveryTicketInput,
} from "@/app/delivery-tickets/actions";
import { saveStructurePrices } from "@/app/pricing/actions";
import {
  getQuoteLineFulfillment,
  markDeliveryTicketDelivered,
} from "@/lib/delivery-fulfillment";
import { INVOICE_PDF_INCLUDE } from "@/lib/invoice-pdf-data";
import { convertDeliveryTicketToInvoice } from "@/lib/invoicing-service";
import {
  loadDiscountPricingForProducts,
  loadQuoteDiscountPricing,
} from "@/lib/pricing/pricing-data";
import { loadStructurePriceTables } from "@/lib/pricing/structure-price-data";
import type { StructurePriceTableKey } from "@/lib/pricing/structure-price-tables";
import { prisma } from "@/lib/prisma";
import {
  buildNestedCreate,
  parseTemplateData,
} from "@/lib/structure-template-payload";

/**
 * A structure belongs to no product group: its template holds what it is
 * discounted delivered and picked up. The manhole template here ends up at 5%
 * delivered and 15% picked up, the catch basin template at nothing delivered
 * and 12.5% picked up, and a third template has no discount at all.
 */
const tag = `TPLDISC-${Date.now()}`;
// An inside diameter no other test uses.
const DIAMETER = 92.47;

const MANHOLE_LIST = 2000; // 1900 delivered, 1700 picked up
const BASIN_PRICE = 1600; // as quoted delivered, 1400 picked up
const AWARDED_LIST = 2400; // typed 20% off: 1920 on every load
const PLAIN_PRICE = 1250; // template without discounts

let customerId: string;
let jobId: string;
let listId: string;
let manholeId: string;
let basinId: string;
let plainId: string;
let basinStructureId: string;
let quoteId: string;
let manholeLineId: string;
let basinLineId: string;
let awardedLineId: string;
let plainLineId: string;

async function rowOf(table: StructurePriceTableKey, rowId: string) {
  const tables = await loadStructurePriceTables(listId);
  const row = tables[table].find((entry) => entry.id === rowId);
  if (!row) {
    throw new Error(`No ${table} row ${rowId}`);
  }
  return row;
}

async function discountsOf(templateId: string) {
  const template = await prisma.structureTemplate.findUniqueOrThrow({
    where: { id: templateId },
    select: { deliveredDiscountPercent: true, pickupDiscountPercent: true },
  });
  return {
    delivered: Number(template.deliveredDiscountPercent),
    pickup: Number(template.pickupDiscountPercent),
  };
}

function ticketLine(
  quoteLineItemId: string,
  code: string,
  jobStructureId?: string,
): DeliveryTicketLineInput {
  return {
    quoteLineItemId,
    productId: null,
    jobStructureId: jobStructureId ?? null,
    lineType: jobStructureId ? "CONFIGURABLE_STRUCTURE" : "MISC",
    itemCode: `${tag}-${code}`,
    description: code,
    quantity: 1,
    unitPrice: null,
  };
}

function jobTicket(
  fulfillmentMethod: "DELIVERY" | "PICKUP",
  lines: DeliveryTicketLineInput[],
): SaveDeliveryTicketInput {
  return {
    ticketType: "JOB",
    fulfillmentMethod,
    status: "DRAFT",
    jobId,
    quoteId,
    priceListId: listId,
    jobNumber: `${tag}-JOB`,
    quoteNumber: `${tag}-Q1`,
    customerName: `${tag} Contractor`,
    projectName: `${tag} project`,
    lines,
  };
}

/** Create, deliver and invoice a ticket; returns the invoice as the PDF loads it. */
async function deliverAndInvoice(input: SaveDeliveryTicketInput) {
  const created = await createDeliveryTicket(input);
  expect(created).toMatchObject({ success: true });
  const ticketId = (created as { ticketId: string }).ticketId;
  await markDeliveryTicketDelivered(prisma, ticketId);
  const invoiceId = await convertDeliveryTicketToInvoice(prisma, ticketId);
  return prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: INVOICE_PDF_INCLUDE,
  });
}

function pricing(line: {
  unitPrice: { toString(): string };
  listPrice: { toString(): string } | null;
  discountPercent: { toString(): string } | null;
}) {
  return {
    unitPrice: Number(line.unitPrice),
    listPrice: line.listPrice != null ? Number(line.listPrice) : null,
    discountPercent:
      line.discountPercent != null ? Number(line.discountPercent) : null,
  };
}

beforeAll(async () => {
  listId = (await prisma.priceList.create({ data: { name: `${tag} list` } })).id;

  manholeId = (
    await prisma.structureTemplate.create({
      data: {
        name: `${tag} manhole`,
        shape: "CIRCULAR",
        diameters: { create: { insideDiameterFeet: DIAMETER } },
        circularPriceEntries: {
          create: { priceListId: listId, wallPricePerFoot: 150, basePrice: 580 },
        },
      },
    })
  ).id;
  basinId = (
    await prisma.structureTemplate.create({
      data: {
        name: `${tag} catch basin`,
        shape: "RECTANGULAR",
        topSlabThicknessInches: 0,
        baseSlabThicknessInches: 8,
        rectSizes: { create: { insideLengthInches: 48, insideWidthInches: 30 } },
        rectPriceEntries: {
          create: {
            priceListId: listId,
            wallPricePerFoot: 210,
            topSlabPrice: 0,
            baseSlabPrice: 340,
          },
        },
      },
    })
  ).id;
  plainId = (
    await prisma.structureTemplate.create({
      data: {
        name: `${tag} plain`,
        shape: "CIRCULAR",
        diameters: { create: { insideDiameterFeet: DIAMETER } },
      },
    })
  ).id;

  const customer = await prisma.customer.create({
    data: { name: `${tag} Contractor` },
  });
  customerId = customer.id;
  const job = await prisma.job.create({
    data: {
      jobNumber: `${tag}-JOB`,
      year: 2099,
      yearTwoDigit: 99,
      sequenceNumber: Number(String(Date.now()).slice(-7)),
      customerId,
      customerName: customer.name,
      projectName: `${tag} project`,
      status: "AWARDED",
    },
  });
  jobId = job.id;

  // The catch basin is on the job as a made structure: its template comes
  // from the structure, not from the quote line.
  basinStructureId = (
    await prisma.jobStructure.create({
      data: {
        jobId,
        structureTemplateId: basinId,
        structureType: "CONFIGURABLE_PRODUCT",
        structureNumber: "CB-1",
        quantity: 6,
        status: "MADE",
      },
    })
  ).id;

  const quote = await prisma.quote.create({
    data: {
      jobId,
      customerId,
      customerName: customer.name,
      projectName: `${tag} project`,
      status: "WON",
      priceListId: listId,
      taxRate: 0,
      quoteNumber: `${tag}-Q1`,
      discountBasis: "DELIVERED",
      lineItems: {
        create: [
          {
            // Quoted with the template's delivered discount.
            lineNumber: 1,
            lineType: "CONFIGURABLE_STRUCTURE",
            itemCode: `${tag}-MH1`,
            description: "Manhole MH-1",
            quantity: 6,
            unitPrice: 1900,
            listPrice: MANHOLE_LIST,
            discountPercent: 5,
            taxable: false,
            total: 1900 * 6,
            structureConfigJson: { templateId: manholeId, wallHeightFeet: 6 },
          },
          {
            // Nothing off delivered, so the line carries no discount.
            lineNumber: 2,
            lineType: "CONFIGURABLE_STRUCTURE",
            jobStructureId: basinStructureId,
            itemCode: `${tag}-CB1`,
            description: "Catch basin CB-1",
            quantity: 6,
            unitPrice: BASIN_PRICE,
            taxable: false,
            total: BASIN_PRICE * 6,
          },
          {
            // Awarded: the discount was typed on the quote.
            lineNumber: 3,
            lineType: "CONFIGURABLE_STRUCTURE",
            itemCode: `${tag}-MH2`,
            description: "Manhole MH-2",
            quantity: 6,
            unitPrice: 1920,
            listPrice: AWARDED_LIST,
            discountPercent: 20,
            discountTyped: true,
            taxable: false,
            total: 1920 * 6,
            structureConfigJson: { templateId: manholeId, wallHeightFeet: 8 },
          },
          {
            lineNumber: 4,
            lineType: "CONFIGURABLE_STRUCTURE",
            itemCode: `${tag}-MH3`,
            description: "Manhole MH-3",
            quantity: 6,
            unitPrice: PLAIN_PRICE,
            taxable: false,
            total: PLAIN_PRICE * 6,
            structureConfigJson: { templateId: plainId, wallHeightFeet: 4 },
          },
        ],
      },
    },
    include: { lineItems: { orderBy: { lineNumber: "asc" } } },
  });
  quoteId = quote.id;
  [manholeLineId, basinLineId, awardedLineId, plainLineId] = quote.lineItems.map(
    (line) => line.id,
  ) as [string, string, string, string];
});

afterAll(async () => {
  await prisma.invoice.deleteMany({
    where: { customerName: { startsWith: tag } },
  });
  await prisma.deliveryTicket.deleteMany({
    where: { customerName: { startsWith: tag } },
  });
  await prisma.quote.deleteMany({ where: { quoteNumber: { startsWith: tag } } });
  await prisma.jobStructure.deleteMany({ where: { jobId } });
  await prisma.job.deleteMany({ where: { jobNumber: { startsWith: tag } } });
  await prisma.customer.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.structureTemplate.deleteMany({
    where: { name: { startsWith: tag } },
  });
  await prisma.priceList.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.$disconnect();
});

describe("a template's discounts on the Pricing screen", () => {
  it("start at none for every template", async () => {
    expect(await discountsOf(manholeId)).toEqual({ delivered: 0, pickup: 0 });
    expect((await rowOf("roundTemplates", manholeId)).values).toMatchObject({
      deliveredDiscountPercent: null,
      pickupDiscountPercent: null,
    });
    expect((await rowOf("rectTemplates", basinId)).values).toMatchObject({
      deliveredDiscountPercent: null,
      pickupDiscountPercent: null,
    });
  });

  it("are saved on the template and leave its prices alone", async () => {
    const result = await saveStructurePrices(listId, "roundTemplates", [
      {
        rowId: manholeId,
        values: {
          wallPricePerFoot: "150",
          basePrice: "580",
          deliveredDiscountPercent: "5",
          pickupDiscountPercent: "15%",
        },
      },
    ]);
    expect(result).toMatchObject({
      rows: [
        {
          id: manholeId,
          values: {
            wallPricePerFoot: "150.00",
            basePrice: "580.00",
            deliveredDiscountPercent: "5",
            pickupDiscountPercent: "15",
          },
        },
      ],
    });
    expect(await discountsOf(manholeId)).toEqual({ delivered: 5, pickup: 15 });
    expect(
      await prisma.circularTemplatePriceListEntry.findUniqueOrThrow({
        where: { priceListId_templateId: { priceListId: listId, templateId: manholeId } },
      }),
    ).toMatchObject({ wallPricePerFoot: expect.anything(), basePrice: expect.anything() });
    expect((await rowOf("roundTemplates", manholeId)).values).toEqual({
      wallPricePerFoot: "150.00",
      basePrice: "580.00",
      minPricingHeightFeet: null,
      deliveredDiscountPercent: "5",
      pickupDiscountPercent: "15",
    });
  });

  it("work the same on a catch basin template, one way only if wanted", async () => {
    const result = await saveStructurePrices(listId, "rectTemplates", [
      {
        rowId: basinId,
        // The grid sends every box of the row.
        values: {
          wallPricePerFoot: "210",
          minPricingHeightFeet: "",
          topSlabPrice: "",
          baseSlabPrice: "340",
          deliveredDiscountPercent: "",
          pickupDiscountPercent: "12.5",
        },
      },
    ]);
    expect(result).not.toHaveProperty("error");
    expect(await discountsOf(basinId)).toEqual({ delivered: 0, pickup: 12.5 });
    const row = await rowOf("rectTemplates", basinId);
    expect(row.values).toMatchObject({
      wallPricePerFoot: "210.00",
      baseSlabPrice: "340.00",
      deliveredDiscountPercent: null,
      pickupDiscountPercent: "12.5",
    });
  });

  it("can be set on a template the list has no prices for", async () => {
    const result = await saveStructurePrices(listId, "roundTemplates", [
      {
        rowId: plainId,
        values: {
          wallPricePerFoot: "",
          basePrice: "",
          deliveredDiscountPercent: "8",
          pickupDiscountPercent: "8",
        },
      },
    ]);
    expect(result).not.toHaveProperty("error");
    expect(await discountsOf(plainId)).toEqual({ delivered: 8, pickup: 8 });
    expect(
      await prisma.circularTemplatePriceListEntry.count({ where: { templateId: plainId } }),
    ).toBe(0);
    // Cleared again: back to none.
    await saveStructurePrices(listId, "roundTemplates", [
      {
        rowId: plainId,
        values: {
          wallPricePerFoot: "",
          basePrice: "",
          deliveredDiscountPercent: "",
          pickupDiscountPercent: "",
        },
      },
    ]);
    expect(await discountsOf(plainId)).toEqual({ delivered: 0, pickup: 0 });
  });

  it("refuses a discount over 100% and saves nothing", async () => {
    const result = await saveStructurePrices(listId, "roundTemplates", [
      {
        rowId: manholeId,
        values: {
          wallPricePerFoot: "999",
          basePrice: "999",
          deliveredDiscountPercent: "120",
          pickupDiscountPercent: "15",
        },
      },
    ]);
    expect(result).toMatchObject({ error: expect.stringContaining("Delivered Disc %") });
    expect(await discountsOf(manholeId)).toEqual({ delivered: 5, pickup: 15 });
    expect((await rowOf("roundTemplates", manholeId)).values).toMatchObject({
      wallPricePerFoot: "150.00",
    });
  });
});

describe("a template's discounts on the template page", () => {
  it("are stored with a new template", async () => {
    const payload = parseTemplateData({
      name: `${tag} typed`,
      shape: "RECTANGULAR",
      wallThicknessInches: "8",
      baseSlabThicknessInches: "8",
      topSlabThicknessInches: "8",
      minimumBrickInches: "0",
      openingToJointMinTopInches: "0",
      openingToJointMinBottomInches: "0",
      rectSizes: [{ insideLengthInches: "48", insideWidthInches: "48" }],
      deliveredDiscountPercent: "7.5",
      pickupDiscountPercent: "",
    });
    const created = await prisma.structureTemplate.create({
      data: buildNestedCreate(payload),
    });
    expect(await discountsOf(created.id)).toEqual({ delivered: 7.5, pickup: 0 });
    await prisma.structureTemplate.delete({ where: { id: created.id } });
  });
});

describe("what quotes and loads are told", () => {
  it("hands the quote form each template that has a discount", async () => {
    const { templateRates } = await loadQuoteDiscountPricing(prisma);
    expect(templateRates?.[manholeId]).toEqual({
      deliveredPercent: 5,
      pickupPercent: 15,
    });
    expect(templateRates?.[basinId]).toEqual({
      deliveredPercent: 0,
      pickupPercent: 12.5,
    });
    expect(templateRates).not.toHaveProperty(plainId);
  });

  it("hands tickets and invoices the same, even with no product on the load", async () => {
    const { templateRates } = await loadDiscountPricingForProducts([], prisma);
    expect(templateRates?.[manholeId]).toEqual({
      deliveredPercent: 5,
      pickupPercent: 15,
    });
  });

  it("gives each structure line its price delivered and picked up", async () => {
    const lines = await getQuoteLineFulfillment(prisma, quoteId);
    const byId = new Map(lines.map((line) => [line.quoteLineItemId, line]));
    // The template named by the line's own configuration.
    expect(byId.get(manholeLineId)).toMatchObject({
      quotedUnitPrice: 1900,
      loadUnitPrice: { DELIVERED: 1900, PICKUP: 1700 },
    });
    // The template of the structure on the job.
    expect(byId.get(basinLineId)?.loadUnitPrice).toEqual({
      DELIVERED: BASIN_PRICE,
      PICKUP: 1400,
    });
    // An awarded price and a template without discounts: as quoted.
    expect(byId.get(awardedLineId)?.loadUnitPrice).toEqual({
      DELIVERED: 1920,
      PICKUP: 1920,
    });
    expect(byId.get(plainLineId)?.loadUnitPrice).toEqual({
      DELIVERED: PLAIN_PRICE,
      PICKUP: PLAIN_PRICE,
    });
  });
});

describe("invoicing a load of structures", () => {
  it("bills a delivered load as quoted", async () => {
    const invoice = await deliverAndInvoice(
      jobTicket("DELIVERY", [
        ticketLine(manholeLineId, "MH1"),
        ticketLine(basinLineId, "CB1", basinStructureId),
      ]),
    );
    const [manhole, basin] = invoice.lineItems;
    expect(pricing(manhole!)).toEqual({
      unitPrice: 1900,
      listPrice: MANHOLE_LIST,
      discountPercent: 5,
    });
    expect(pricing(basin!)).toEqual({
      unitPrice: BASIN_PRICE,
      listPrice: null,
      discountPercent: null,
    });
    expect(Number(invoice.total)).toBe(1900 + BASIN_PRICE);
  });

  it("bills a picked-up load at each template's picked up discount", async () => {
    const invoice = await deliverAndInvoice(
      jobTicket("PICKUP", [
        ticketLine(manholeLineId, "MH1"),
        ticketLine(basinLineId, "CB1", basinStructureId),
        ticketLine(awardedLineId, "MH2"),
        ticketLine(plainLineId, "MH3"),
      ]),
    );
    const [manhole, basin, awarded, plain] = invoice.lineItems;
    expect(pricing(manhole!)).toEqual({
      unitPrice: 1700,
      listPrice: MANHOLE_LIST,
      discountPercent: 15,
    });
    expect(manhole!.description).toBe("MH1 (pickup price)");
    expect(pricing(basin!)).toEqual({
      unitPrice: 1400,
      listPrice: BASIN_PRICE,
      discountPercent: 12.5,
    });
    expect(pricing(awarded!)).toEqual({
      unitPrice: 1920,
      listPrice: AWARDED_LIST,
      discountPercent: 20,
    });
    expect(awarded!.description).toBe("MH2");
    expect(pricing(plain!)).toEqual({
      unitPrice: PLAIN_PRICE,
      listPrice: null,
      discountPercent: null,
    });
    expect(Number(invoice.total)).toBe(1700 + 1400 + 1920 + PLAIN_PRICE);
  });
});
