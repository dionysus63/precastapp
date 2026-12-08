import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Server-action plumbing that has no meaning outside a request (see
// one-off-drill-sheets.test.ts). Job numbering and the saved structures run
// real.
// A new job records its creator, so the signed-in user must be a real user
// row: filled in beforeAll.
const actor = vi.hoisted(() => ({ id: "", displayName: "Draft Tester" }));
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

import {
  openJobQuickBuild,
  saveJobQuickBuild,
} from "@/app/quotes/job-quick-build-actions";
import { createOneOffDrillSheets } from "@/app/quotes/one-off-actions";
import { deleteOneOffDraft } from "@/app/quotes/one-off-draft-actions";
import { createJobRecord } from "@/lib/job-create";
import { prisma } from "@/lib/prisma";
import { loadJobQuickBuild } from "@/lib/quotes/job-quick-build-load";
import {
  serializeOneOffDraftState,
  type OneOffDraftState,
} from "@/lib/quotes/one-off-draft";
import {
  loadOneOffDraftForResume,
  loadOneOffDraftSummaries,
} from "@/lib/quotes/one-off-draft-load";
import {
  buildRowsFromSetup,
  computeCircularOneOffRow,
  createEmptySection,
  createEmptySetup,
  type OneOffCircularOptions,
} from "@/lib/quotes/one-off-drill-sheets";

const tag = `ONEOFFDRAFT-${Date.now()}`;
// An odd mold size no real catalog uses, so the scratch row can't collide.
const DIAMETER = 9.41;

let templateId: string;
let diameterConfigId: string;
let options: OneOffCircularOptions;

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

  options = {
    templates: [
      {
        id: templateId,
        name: template.name,
        agencyStandard: null,
        wallThicknessInches: 8,
        baseSlabThicknessInches: 8,
        topSlabThicknessInches: 16,
        minimumBrickInches: 4,
        connectionType: "KOR_N_SEAL",
        sumpMode: "DEFAULT",
        sumpFixedInches: null,
        openingToJointMinTopInches: 4,
        openingToJointMinBottomInches: 4,
        topSlabOpeningInches: null,
        defaultCastingProductId: null,
        defaultCastingHeightFeet: null,
        diameters: [{ id: "d", insideDiameterFeet: DIAMETER }],
        wallPricePerFoot: 0,
        basePrice: 0,
      },
    ],
    castings: [{ id: "cast", name: "Frame", heightFeet: 0.5 }],
    pipeOpeningSizes: [],
    diameterConfigs: [
      {
        label: null,
        insideDiameterFeet: DIAMETER,
        wallThicknessInches: 8,
        maxBaseHeightFeet: 4,
        maxRiserHeightFeet: 4,
        keyHeightFeet: 0.33,
      },
    ],
  };
});

afterAll(async () => {
  await prisma.oneOffDraft.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.jobStructure.deleteMany({ where: { structureTemplateId: templateId } });
  await prisma.job.deleteMany({ where: { projectName: { startsWith: tag } } });
  await prisma.user.deleteMany({ where: { id: actor.id } });
  await prisma.structureTemplate.deleteMany({ where: { id: templateId } });
  await prisma.structureDiameterConfig.deleteMany({ where: { id: diameterConfigId } });
  await prisma.$disconnect();
});

/** A circular grid with `numbers.length` rows, the first one fully ready. */
function circularSection(numbers: string[]) {
  const setup = {
    ...createEmptySetup("CIRCULAR"),
    templateId,
    diameterFeet: String(DIAMETER),
    castingProductId: "cast",
    pipeType: "PVC",
    pipeSize: "8",
    quantity: String(numbers.length),
  };
  const rows = buildRowsFromSetup(setup, 2);
  rows.forEach((row, index) => {
    row.structureNumber = numbers[index];
  });
  rows[0].rimElevation = "100";
  rows[0].openings[0].invert = "92";
  return { setup, rows, openingCount: 2 };
}

function newJobDraft(projectName: string): OneOffDraftState {
  return {
    version: 1,
    job: {
      mode: "new",
      fields: {
        customerId: null,
        customerName: "Walk-up Contractor",
        projectName,
        projectAddress: "",
        city: "",
        state: "",
        zip: "",
        contactName: "",
        contactPhone: "",
        contactEmail: "",
      },
      customerLabel: "",
    },
    jobConfirmed: true,
    shapeChoice: "CIRCULAR",
    circular: circularSection(["MH-1", "MH-2"]),
    rect: createEmptySection("RECTANGULAR"),
  };
}

function unwrap<T>(result: T | { error: string }): T {
  if (result && typeof result === "object" && "error" in result) {
    throw new Error(result.error);
  }
  return result as T;
}

/** A draft as "Save for Later" used to store it, before one grid per job. */
async function seedDraft(name: string, state: OneOffDraftState) {
  return prisma.oneOffDraft.create({
    data: {
      name,
      jobId: state.job?.mode === "existing" ? state.job.jobId : null,
      draftJson: serializeOneOffDraftState(state),
      savedBy: "Draft Tester",
    },
  });
}

async function makeJob(projectName: string) {
  return createJobRecord({
    year: new Date().getFullYear(),
    customerId: null,
    customerName: "Walk-up Contractor",
    projectName,
    projectAddress: "9 Elm St",
    city: null,
    state: null,
    zip: null,
    status: "QUOTING",
    bidDate: null,
    awardedDate: null,
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    notes: null,
    createdById: null,
  });
}

describe("the job's one Quick Build", () => {
  it("saves the grid on the job and loads it back", async () => {
    const job = await makeJob(`${tag} Kept`);
    const state: OneOffDraftState = {
      ...newJobDraft(`${tag} Kept`),
      job: { mode: "existing", jobId: job.id },
    };
    state.circular.rows![1].depthFeet = "6.5";
    state.circular.rows![1].pipeCount = "2";
    state.circular.rows![1].quoteReady = true;

    expect(await loadJobQuickBuild(job.id)).toBeNull();
    const saved = unwrap(
      await saveJobQuickBuild({ jobId: job.id, state, expectedSavedAt: null }),
    );
    expect(saved.savedBy).toBe("Draft Tester");
    expect(saved.savedAt).not.toBeNull();

    const loaded = await loadJobQuickBuild(job.id);
    expect(loaded).toMatchObject({ savedBy: "Draft Tester", savedAt: saved.savedAt });
    expect(loaded!.state).toEqual(state);
    expect(loaded!.state.circular.rows![1]).toMatchObject({
      depthFeet: "6.5",
      pipeCount: "2",
      quoteReady: true,
    });

    // A second save from the same screen replaces it: still one record.
    state.circular.rows![0].rimElevation = "101";
    const again = unwrap(
      await saveJobQuickBuild({
        jobId: job.id,
        state,
        expectedSavedAt: saved.savedAt,
      }),
    );
    expect(await prisma.jobQuickBuild.count({ where: { jobId: job.id } })).toBe(1);
    expect((await loadJobQuickBuild(job.id))!.state.circular.rows![0].rimElevation).toBe(
      "101",
    );

    // A screen that opened before that save cannot overwrite it.
    const stale = await saveJobQuickBuild({
      jobId: job.id,
      state: { ...state, shapeChoice: "BOTH" },
      expectedSavedAt: saved.savedAt,
    });
    expect(stale).toMatchObject({
      error: expect.stringContaining("after this screen opened"),
    });
    expect((await loadJobQuickBuild(job.id))!.state.shapeChoice).toBe("CIRCULAR");

    // Saving a grid with nothing in it clears the job's Quick Build.
    const cleared = unwrap(
      await saveJobQuickBuild({
        jobId: job.id,
        state: {
          ...state,
          shapeChoice: null,
          circular: createEmptySection("CIRCULAR"),
        },
        expectedSavedAt: again.savedAt,
      }),
    );
    expect(cleared.savedAt).toBeNull();
    expect(await loadJobQuickBuild(job.id)).toBeNull();
  });

  it("always files the grid under the job it was saved for", async () => {
    const job = await makeJob(`${tag} Filed`);
    // The JSON claims a new job; the record still belongs to this one.
    unwrap(
      await saveJobQuickBuild({
        jobId: job.id,
        state: newJobDraft(`${tag} Filed`),
        expectedSavedAt: null,
      }),
    );
    const loaded = await loadJobQuickBuild(job.id);
    expect(loaded!.state.job).toEqual({ mode: "existing", jobId: job.id });
    expect(loaded!.state.jobConfirmed).toBe(true);
  });

  it("refuses malformed state and a job that is gone", async () => {
    expect(
      await saveJobQuickBuild({ jobId: "x", state: "nonsense", expectedSavedAt: null }),
    ).toEqual({ error: "There is nothing to save yet." });
    expect(
      await saveJobQuickBuild({
        jobId: "no-such-job",
        state: newJobDraft("x"),
        expectedSavedAt: null,
      }),
    ).toEqual({ error: "That job was not found. It may have been deleted." });
  });

  it("goes away with the job", async () => {
    const job = await makeJob(`${tag} Deleted`);
    unwrap(
      await saveJobQuickBuild({
        jobId: job.id,
        state: newJobDraft(`${tag} Deleted`),
        expectedSavedAt: null,
      }),
    );
    await prisma.job.delete({ where: { id: job.id } });
    expect(await prisma.jobQuickBuild.count({ where: { jobId: job.id } })).toBe(0);
  });
});

describe("drafts saved for later before one Quick Build per job", () => {
  it("lists a draft with its job and moves it into that job's Quick Build", async () => {
    const job = await makeJob(`${tag} Moved`);
    const state: OneOffDraftState = {
      ...newJobDraft(`${tag} Moved`),
      job: { mode: "existing", jobId: job.id },
    };
    const draft = await seedDraft(`${tag} moved`, state);

    const summary = (await loadOneOffDraftSummaries({ jobId: job.id })).find(
      (entry) => entry.id === draft.id,
    );
    expect(summary).toMatchObject({
      name: `${tag} moved`,
      jobId: job.id,
      jobMissing: false,
      shapeChoice: "CIRCULAR",
      rowCount: 2,
    });

    const opened = unwrap(
      await openJobQuickBuild({
        job: { mode: "existing", jobId: job.id },
        draftId: draft.id,
      }),
    );
    expect(opened).toMatchObject({
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobCreated: false,
      draftRows: 2,
    });
    expect(await prisma.oneOffDraft.findUnique({ where: { id: draft.id } })).toBeNull();
    const loaded = await loadJobQuickBuild(job.id);
    expect(loaded!.state.circular.rows!.map((row) => row.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
    ]);

    // A second draft for the same job is added after what is there. Its rows
    // reuse the first draft's ids here, so they are given new ones.
    const second: OneOffDraftState = {
      ...state,
      circular: {
        ...state.circular,
        rows: state.circular.rows!.map((row, index) => ({
          ...row,
          structureNumber: `MH-${index + 3}`,
        })),
      },
    };
    const secondDraft = await seedDraft(`${tag} moved two`, second);
    const openedAgain = unwrap(
      await openJobQuickBuild({
        job: { mode: "existing", jobId: job.id },
        draftId: secondDraft.id,
      }),
    );
    expect(openedAgain.draftRows).toBe(2);
    const rows = (await loadJobQuickBuild(job.id))!.state.circular.rows!;
    expect(rows.map((row) => row.structureNumber)).toEqual([
      "MH-1",
      "MH-2",
      "MH-3",
      "MH-4",
    ]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(4);

    // Opening it again finds nothing: it was removed with the move.
    expect(
      await openJobQuickBuild({
        job: { mode: "existing", jobId: job.id },
        draftId: draft.id,
      }),
    ).toMatchObject({ error: expect.stringContaining("was not found") });
  });

  it("creates the job for a new-job draft, as Quoting or Awarded", async () => {
    const state = newJobDraft(`${tag} Fresh`);
    const draft = await seedDraft(`${tag} fresh`, state);
    const summary = (await loadOneOffDraftSummaries()).find(
      (entry) => entry.id === draft.id,
    );
    expect(summary).toMatchObject({
      jobLabel: `New job — ${tag} Fresh (Walk-up Contractor)`,
      jobId: null,
      jobMissing: false,
    });
    if (state.job?.mode !== "new") {
      throw new Error("expected a new-job draft");
    }

    const opened = unwrap(
      await openJobQuickBuild({
        job: { mode: "new", status: "QUOTING", ...state.job.fields },
        draftId: draft.id,
      }),
    );
    expect(opened).toMatchObject({ jobCreated: true, draftRows: 2 });
    const job = await prisma.job.findUniqueOrThrow({ where: { id: opened.jobId } });
    expect(job).toMatchObject({
      projectName: `${tag} Fresh`,
      status: "QUOTING",
      awardedDate: null,
    });
    const loaded = await loadJobQuickBuild(job.id);
    expect(loaded!.state.job).toEqual({ mode: "existing", jobId: job.id });
    expect(loaded!.state.circular.rows).toHaveLength(2);
    expect(await prisma.oneOffDraft.findUnique({ where: { id: draft.id } })).toBeNull();

    // With no draft, a new job that is already ours starts Awarded.
    const awarded = unwrap(
      await openJobQuickBuild({
        job: {
          mode: "new",
          status: "AWARDED",
          ...state.job.fields,
          projectName: `${tag} Ours`,
        },
      }),
    );
    const ours = await prisma.job.findUniqueOrThrow({ where: { id: awarded.jobId } });
    expect(ours.status).toBe("AWARDED");
    expect(ours.awardedDate).not.toBeNull();
    expect(awarded.draftRows).toBe(0);
    expect(await loadJobQuickBuild(ours.id)).toBeNull();

    expect(
      await openJobQuickBuild({
        job: { mode: "new", status: "QUOTING", ...state.job.fields, projectName: " " },
      }),
    ).toEqual({ error: "Enter a project name for the new job." });
  });

  it("reloads an existing job on resume and notices when it is gone", async () => {
    const job = await makeJob(`${tag} Existing`);
    const state: OneOffDraftState = {
      ...newJobDraft(`${tag} Existing`),
      job: { mode: "existing", jobId: job.id },
    };
    const saved = await seedDraft(`${tag} existing`, state);

    const resumed = await loadOneOffDraftForResume(saved.id);
    expect(resumed).not.toBeNull();
    expect(resumed!.jobMissing).toBe(false);
    expect(resumed!.job).toMatchObject({
      id: job.id,
      jobNumber: job.jobNumber,
      projectAddress: "9 Elm St",
      structureNumbers: [],
      sheetCount: 0,
    });
    expect(resumed!.state).toEqual(state);

    await prisma.job.delete({ where: { id: job.id } });

    const afterDelete = await loadOneOffDraftForResume(saved.id);
    expect(afterDelete!.jobMissing).toBe(true);
    expect(afterDelete!.job).toBeNull();
    const summary = (await loadOneOffDraftSummaries()).find((entry) => entry.id === saved.id);
    expect(summary).toMatchObject({
      jobMissing: true,
      jobId: null,
      jobLabel: "Job no longer exists",
    });

    unwrap(await deleteOneOffDraft(saved.id));
    expect(await prisma.oneOffDraft.findUnique({ where: { id: saved.id } })).toBeNull();
  });

  it("removes the draft once its sheets are created", async () => {
    const state = newJobDraft(`${tag} Created`);
    const saved = await seedDraft(`${tag} created`, state);

    const row = state.circular.rows![0];
    const computed = computeCircularOneOffRow(row, options);
    expect(computed.ready).toBe(true);
    const draftJob = state.job;
    if (draftJob?.mode !== "new") {
      throw new Error("expected a new-job draft");
    }
    const result = unwrap(
      await createOneOffDrillSheets({
        job: { mode: "new", ...draftJob.fields },
        sheets: [
          {
            shape: "CIRCULAR",
            structureNumber: row.structureNumber,
            config: { ...computed.config, castingProductId: null },
          },
        ],
        draftId: saved.id,
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.sheets).toHaveLength(1);
    expect(await prisma.oneOffDraft.findUnique({ where: { id: saved.id } })).toBeNull();
  });
});
