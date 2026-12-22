import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
import { circularPayloadFromValues } from "@/components/jobs/bulk-edit/bulk-edit-payloads";
import {
  parseDrillSheetPayloadData,
  updateJobStructureFromPayload,
} from "@/lib/drill-sheet-persistence";
import { findSavedSheetsBehind } from "@/lib/drill-sheet-saved-check";
import { loadJobStructuresForBulkEdit } from "@/lib/job-structures-bulk-edit";
import { prisma } from "@/lib/prisma";
import { loadOneOffEditData } from "@/lib/quotes/one-off-edit";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySetup,
} from "@/lib/quotes/one-off-drill-sheets";
import { loadOneOffOptions } from "@/lib/quotes/one-off-page-data";

const tag = `BEHIND-${Date.now()}`;
// An odd mold size no real catalog uses, so the scratch row can't collide.
const DIAMETER = 9.41;

let templateId: string;
let diameterConfigId: string;
let jobId: string;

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
  const template = await prisma.structureTemplate.create({
    data: {
      name: `${tag} MH`,
      shape: "CIRCULAR",
      wallThicknessInches: 8,
      diameters: { create: { insideDiameterFeet: DIAMETER } },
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

  // A casting only the grid knows, so the rows are ready; the sheets are
  // saved with none (as one-off-drill-sheets.test.ts does).
  const loaded = await loadOneOffOptions([templateId]);
  const circularOptions = {
    ...loaded.circularOptions,
    castings: [{ id: "cast", name: "Frame", heightFeet: 0.5 }],
  };
  const rows = buildRowsFromSetup(
    {
      ...createEmptySetup("CIRCULAR"),
      templateId,
      diameterFeet: String(DIAMETER),
      castingProductId: "cast",
      pipeType: "PVC",
      pipeSize: "8",
      quantity: "2",
    },
    1,
  );
  // MH-1's wall needs two risers under a 4' limit and one under a 5' limit;
  // MH-2's short wall is the same either way.
  const rims = ["103", "100"];
  const sheets = rows.map((row, index) => {
    row.rimElevation = rims[index];
    row.openings[0].invert = "92";
    const result = computeCircularOneOffRow(row, circularOptions);
    return {
      shape: "CIRCULAR" as const,
      structureNumber: `MH-${index + 1}`,
      config: { ...result.config, castingProductId: null },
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
  await prisma.jobStructure.deleteMany({ where: { structureTemplateId: templateId } });
  await prisma.job.deleteMany({ where: { projectName: { startsWith: tag } } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
  await prisma.structureTemplate.deleteMany({ where: { id: templateId } });
  await prisma.structureDiameterConfig.deleteMany({ where: { id: diameterConfigId } });
  await prisma.$disconnect();
});

async function loadSheets() {
  const data = await loadJobStructuresForBulkEdit(prisma, jobId);
  return data.circular;
}

async function behindByNumber() {
  const sheets = await loadSheets();
  const behind = await findSavedSheetsBehind(sheets);
  return new Map(
    sheets.flatMap((sheet) => {
      const differences = behind.get(sheet.structureId);
      return differences ? [[sheet.values.manholeNumber, differences] as const] : [];
    }),
  );
}

describe("findSavedSheetsBehind", () => {
  it("finds nothing on sheets that were just saved", async () => {
    expect((await loadSheets()).length).toBe(2);
    expect(await behindByNumber()).toEqual(new Map());
  });

  it("names the sheet a mold change reaches, and only that one", async () => {
    await prisma.structureDiameterConfig.update({
      where: { id: diameterConfigId },
      data: { maxRiserHeightFeet: 5 },
    });
    expect(await behindByNumber()).toEqual(
      new Map([["MH-1", ["base and riser heights"]]]),
    );
  });

  it("carries it into the Quick Build grid's data", async () => {
    const { circularOptions, rectOptions } = await loadOneOffOptions([templateId]);
    const data = await loadOneOffEditData(
      jobId,
      null,
      circularOptions.templates,
      rectOptions.templates,
      rectOptions.openingSizes,
    );
    expect(
      data?.circular.map((sheet) => [sheet.values.manholeNumber, sheet.behind]),
    ).toEqual([
      ["MH-1", ["base and riser heights"]],
      ["MH-2", undefined],
    ]);
  });

  it("is cleared by saving the sheet again as it stands", async () => {
    const sheet = (await loadSheets()).find(
      (entry) => entry.values.manholeNumber === "MH-1",
    )!;
    const payload = parseDrillSheetPayloadData(
      circularPayloadFromValues(sheet.values),
    );
    payload.jobId = jobId;
    await updateJobStructureFromPayload(sheet.structureId, payload, sheet.updatedAt);

    expect(await behindByNumber()).toEqual(new Map());
    const sections = await prisma.jobStructureSection.findMany({
      where: { jobStructureId: sheet.structureId },
      orderBy: { sortOrder: "asc" },
    });
    expect(sections.map((section) => Number(section.heightFeet))).toEqual([4, 5]);
    // The sheet keeps the date it had.
    const calc = await prisma.jobStructureCalc.findUniqueOrThrow({
      where: { jobStructureId: sheet.structureId },
    });
    expect(calc.sheetDate).not.toBeNull();
  });
});
