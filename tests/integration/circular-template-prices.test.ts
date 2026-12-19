import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { loadDrillSheetFormOptions } from "@/lib/drill-sheet-options";
import {
  loadAndComputeDrillSheet,
  type DrillSheetPayload,
} from "@/lib/drill-sheet-persistence";
import { getDefaultPriceListId } from "@/lib/price-list-service";
import { prisma } from "@/lib/prisma";
import {
  copyStructurePriceEntries,
  getStructurePricingCompleteness,
  loadStructurePricing,
} from "@/lib/structure-pricing";

/**
 * Round structures (manholes) are priced by template, not by the mold they
 * are cast in: two templates on the same mold each hold their own wall price
 * per foot and base price, per price list, with the default list to fall
 * back on.
 */
const tag = `CIRCPRICE-${Date.now()}`;
// An inside diameter no other test uses (the mold column is unique).
const DIAMETER = 92.41;

let defaultListId: string;
let createdDefaultList = false;
let listId: string;
let copyListId: string;
let moldId: string;
let stormId: string;
let sewerId: string;
let unpricedId: string;
let stormDiameterId: string;
let sewerDiameterId: string;

function payloadFor(templateId: string, diameterId: string): DrillSheetPayload {
  return {
    templateId,
    diameterId,
    castingProductId: null,
    jobId: null,
    manholeNumber: "MH-1",
    contractor: "",
    project: "",
    date: "2026-12-06",
    hasSteps: false,
    inspection: "",
    approvedBy: "",
    useBase: "",
    useRiser: "",
    brickAdjustment: "",
    rimElevation: "100",
    openings: [
      {
        label: "A",
        pipeMaterial: "",
        pipeSizeInches: "",
        invertElevation: "94",
        angle: "0",
        connectionType: "",
      },
    ],
  };
}

beforeAll(async () => {
  const existingDefault = await getDefaultPriceListId();
  if (existingDefault) {
    defaultListId = existingDefault;
  } else {
    defaultListId = (
      await prisma.priceList.create({ data: { name: `${tag} default`, isDefault: true } })
    ).id;
    createdDefaultList = true;
  }
  listId = (await prisma.priceList.create({ data: { name: `${tag} list` } })).id;
  copyListId = (await prisma.priceList.create({ data: { name: `${tag} copy` } })).id;

  moldId = (
    await prisma.structureDiameterConfig.create({
      data: {
        label: `${tag} mold`,
        insideDiameterFeet: DIAMETER,
        wallThicknessInches: 8,
        maxBaseHeightFeet: 4,
        maxRiserHeightFeet: 4,
        keyHeightFeet: 0.33,
      },
    })
  ).id;

  const storm = await prisma.structureTemplate.create({
    data: {
      name: `${tag} storm`,
      shape: "CIRCULAR",
      diameters: { create: { insideDiameterFeet: DIAMETER } },
      circularPriceEntries: {
        create: [
          { priceListId: defaultListId, wallPricePerFoot: 135, basePrice: 530 },
          { priceListId: listId, wallPricePerFoot: 150, basePrice: 580 },
        ],
      },
    },
    include: { diameters: true },
  });
  stormId = storm.id;
  stormDiameterId = storm.diameters[0].id;

  // Same mold, another price, and only on the default list.
  const sewer = await prisma.structureTemplate.create({
    data: {
      name: `${tag} sewer`,
      shape: "CIRCULAR",
      diameters: { create: { insideDiameterFeet: DIAMETER } },
      circularPriceEntries: {
        create: { priceListId: defaultListId, wallPricePerFoot: 160, basePrice: 610 },
      },
    },
    include: { diameters: true },
  });
  sewerId = sewer.id;
  sewerDiameterId = sewer.diameters[0].id;

  unpricedId = (
    await prisma.structureTemplate.create({
      data: {
        name: `${tag} unpriced`,
        shape: "CIRCULAR",
        diameters: { create: { insideDiameterFeet: DIAMETER } },
      },
    })
  ).id;
});

afterAll(async () => {
  await prisma.structureTemplate.deleteMany({
    where: { id: { in: [stormId, sewerId, unpricedId] } },
  });
  await prisma.structureDiameterConfig.deleteMany({ where: { id: moldId } });
  await prisma.priceList.deleteMany({
    where: { id: { in: [listId, copyListId, ...(createdDefaultList ? [defaultListId] : [])] } },
  });
  await prisma.$disconnect();
});

describe("the prices a round template's sheets work from", () => {
  it("gives two templates on one mold each their own price", async () => {
    const options = await loadDrillSheetFormOptions(null);
    const storm = options.templateOptions.find((entry) => entry.id === stormId);
    const sewer = options.templateOptions.find((entry) => entry.id === sewerId);
    expect(storm).toMatchObject({
      wallPricePerFoot: 135,
      basePrice: 530,
      priceMissing: false,
      priceUsedFallback: false,
    });
    expect(sewer).toMatchObject({
      wallPricePerFoot: 160,
      basePrice: 610,
      priceMissing: false,
    });
    // The mold itself carries no price any more.
    const mold = options.diameterConfigs.find(
      (entry) => entry.insideDiameterFeet === DIAMETER,
    );
    expect(mold).toBeDefined();
    expect(mold).not.toHaveProperty("wallPricePerFoot");
    expect(mold).not.toHaveProperty("basePrice");
  });

  it("uses the quote's price list and falls back on the default list", async () => {
    const options = await loadDrillSheetFormOptions(listId);
    expect(options.templateOptions.find((entry) => entry.id === stormId)).toMatchObject({
      wallPricePerFoot: 150,
      basePrice: 580,
      priceUsedFallback: false,
    });
    expect(options.templateOptions.find((entry) => entry.id === sewerId)).toMatchObject({
      wallPricePerFoot: 160,
      basePrice: 610,
      priceUsedFallback: true,
    });
  });

  it("flags a template nobody has priced", async () => {
    const options = await loadDrillSheetFormOptions(listId);
    expect(options.templateOptions.find((entry) => entry.id === unpricedId)).toMatchObject({
      wallPricePerFoot: 0,
      basePrice: 0,
      priceMissing: true,
    });
  });

  it("prices a saved sheet from its template", async () => {
    const storm = await loadAndComputeDrillSheet(payloadFor(stormId, stormDiameterId));
    const sewer = await loadAndComputeDrillSheet(payloadFor(sewerId, sewerDiameterId));
    // Same mold and the same structure, so the same wall.
    expect(sewer.result.wallHeightFeet).toBe(storm.result.wallHeightFeet);
    const wallFeet = storm.result.wallHeightFeet;
    expect(wallFeet).toBeGreaterThan(0);
    expect(Number(storm.pricing.wallPrice)).toBeCloseTo(530 + wallFeet * 135, 2);
    expect(Number(sewer.pricing.wallPrice)).toBeCloseTo(610 + wallFeet * 160, 2);
    expect(storm.result.totalPrice).toBeCloseTo(530 + wallFeet * 135, 2);

    const onList = await loadAndComputeDrillSheet(payloadFor(stormId, stormDiameterId), {
      priceListId: listId,
    });
    expect(Number(onList.pricing.wallPrice)).toBeCloseTo(580 + wallFeet * 150, 2);
  });

  it("bills a short wall as the template's minimum billed height", async () => {
    const before = await loadAndComputeDrillSheet(payloadFor(stormId, stormDiameterId));
    const wallFeet = before.result.wallHeightFeet;
    expect(before.result.minPricingApplied).toBeUndefined();
    const minimum = wallFeet + 3;
    await prisma.structureTemplate.update({
      where: { id: stormId },
      data: { rectMinPricingHeightFeet: minimum },
    });
    try {
      // The forms and Quick Build work from the template's option.
      const options = await loadDrillSheetFormOptions(null);
      expect(options.templateOptions.find((entry) => entry.id === stormId)).toMatchObject({
        minPricingHeightFeet: minimum,
      });
      expect(options.templateOptions.find((entry) => entry.id === sewerId)).toMatchObject({
        minPricingHeightFeet: 0,
      });

      const storm = await loadAndComputeDrillSheet(payloadFor(stormId, stormDiameterId));
      // The wall itself is no taller; only what is billed changes.
      expect(storm.result.wallHeightFeet).toBe(wallFeet);
      expect(storm.result.minPricingApplied).toBe(true);
      expect(storm.result.wallPrice).toBeCloseTo(530 + minimum * 135, 2);
      expect(Number(storm.pricing.wallPrice)).toBeCloseTo(530 + minimum * 135, 2);
      expect(Number(storm.pricing.totalPrice)).toBeCloseTo(storm.result.totalPrice, 2);

      // A minimum the wall already clears changes nothing.
      await prisma.structureTemplate.update({
        where: { id: stormId },
        data: { rectMinPricingHeightFeet: 1 },
      });
      const tall = await loadAndComputeDrillSheet(payloadFor(stormId, stormDiameterId));
      expect(tall.result.minPricingApplied).toBeUndefined();
      expect(Number(tall.pricing.wallPrice)).toBeCloseTo(530 + wallFeet * 135, 2);
    } finally {
      await prisma.structureTemplate.update({
        where: { id: stormId },
        data: { rectMinPricingHeightFeet: null },
      });
    }
  });
});

describe("price lists and round template prices", () => {
  it("copies a list's round template prices onto a copied list", async () => {
    await copyStructurePriceEntries(copyListId, listId);
    const pricing = await loadStructurePricing(copyListId);
    expect(pricing.circularTemplates.get(stormId)).toEqual({
      wallPricePerFoot: 150,
      basePrice: 580,
      usedFallback: false,
    });
    // The copied list had no price of its own for this one.
    expect(pricing.circularTemplates.get(sewerId)).toMatchObject({ usedFallback: true });
  });

  it("counts the active round templates a list prices", async () => {
    const before = await getStructurePricingCompleteness(listId);
    expect(before.circularTemplates.priced).toBeGreaterThanOrEqual(1);
    expect(before.circularTemplates.total).toBeGreaterThanOrEqual(3);
    await prisma.structureTemplate.update({
      where: { id: stormId },
      data: { status: "INACTIVE" },
    });
    const after = await getStructurePricingCompleteness(listId);
    expect(after.circularTemplates.priced).toBe(before.circularTemplates.priced - 1);
    expect(after.circularTemplates.total).toBe(before.circularTemplates.total - 1);
    await prisma.structureTemplate.update({
      where: { id: stormId },
      data: { status: "ACTIVE" },
    });
  });
});
