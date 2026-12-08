import { describe, expect, it } from "vitest";

import {
  countDraftRows,
  defaultDraftName,
  describeDraftJob,
  describeDraftShape,
  normalizeDraftName,
  parseOneOffDraftState,
  serializeOneOffDraftState,
  type OneOffDraftState,
} from "@/lib/quotes/one-off-draft";
import {
  ONE_OFF_MAX_OPENINGS,
  buildRowsFromSetup,
  createEmptySection,
  createEmptySetup,
} from "@/lib/quotes/one-off-drill-sheets";

function sampleState(): OneOffDraftState {
  const setup = {
    ...createEmptySetup("CIRCULAR"),
    templateId: "tpl",
    diameterFeet: "4",
    castingProductId: "cast",
    pipeType: "PVC SDR35",
    pipeSize: "8",
    quantity: "2",
    startNumber: "3",
  };
  const rows = buildRowsFromSetup(setup, 2);
  rows[0].rimElevation = "100.5";
  rows[0].openings[0].invert = "95.25";
  rows[0].openings[0].angle = "90";
  rows[1].openings[1] = {
    invert: "94",
    pipeType: "RCP",
    pipeSize: "15",
    angle: "",
    wall: "LEFT",
    special: "WIDEN",
    widenInches: "36",
    moveDirection: "",
    moveInches: "",
  };
  return {
    version: 1,
    job: { mode: "existing", jobId: "job-1" },
    jobConfirmed: true,
    shapeChoice: "BOTH",
    circular: { setup, rows, openingCount: 2 },
    rect: createEmptySection("RECTANGULAR"),
  };
}

describe("one-off draft state", () => {
  it("round-trips through JSON unchanged", () => {
    const state = sampleState();
    const parsed = parseOneOffDraftState(serializeOneOffDraftState(state));
    expect(parsed).toEqual(state);
  });

  it("accepts an already-parsed object from the client", () => {
    const state = sampleState();
    expect(parseOneOffDraftState(JSON.parse(JSON.stringify(state)))).toEqual(
      state,
    );
  });

  it("keeps a structure's depth and pipe count, and only when typed", () => {
    const state = sampleState();
    state.circular.rows![0].depthFeet = "6.50";
    state.circular.rows![0].pipeCount = "2";
    const parsed = parseOneOffDraftState(serializeOneOffDraftState(state));
    expect(parsed).toEqual(state);
    expect(parsed!.circular.rows![0]).toMatchObject({
      depthFeet: "6.50",
      pipeCount: "2",
    });
    expect("depthFeet" in parsed!.circular.rows![1]).toBe(false);
    expect("pipeCount" in parsed!.circular.rows![1]).toBe(false);
  });

  it("keeps the For Quote mark, and only a real one", () => {
    const state = sampleState();
    state.circular.rows![0].quoteReady = true;
    const parsed = parseOneOffDraftState(serializeOneOffDraftState(state));
    expect(parsed).toEqual(state);
    expect(parsed!.circular.rows![0].quoteReady).toBe(true);
    expect("quoteReady" in parsed!.circular.rows![1]).toBe(false);

    const raw = JSON.parse(serializeOneOffDraftState(state));
    raw.circular.rows[1].quoteReady = "yes";
    expect("quoteReady" in parseOneOffDraftState(raw)!.circular.rows![1]).toBe(false);
  });

  it("rejects things that aren't a draft", () => {
    expect(parseOneOffDraftState("not json")).toBeNull();
    expect(parseOneOffDraftState(null)).toBeNull();
    expect(parseOneOffDraftState([1, 2])).toBeNull();
  });

  it("falls back field by field instead of failing on a malformed draft", () => {
    const parsed = parseOneOffDraftState({
      job: { mode: "existing", jobId: "" },
      jobConfirmed: true,
      shapeChoice: "TRIANGLE",
      circular: {
        openingCount: 99,
        setup: { templateId: 5 },
        rows: [
          { id: "r1", structureNumber: "MH-1", openings: [{ invert: 7, wall: "SIDEWAYS" }] },
          { structureNumber: "no id" },
          "junk",
        ],
      },
      rect: "nope",
    });
    expect(parsed).not.toBeNull();
    // A blank job id is no job, so the step can't count as confirmed.
    expect(parsed!.job).toBeNull();
    expect(parsed!.jobConfirmed).toBe(false);
    expect(parsed!.shapeChoice).toBeNull();
    expect(parsed!.circular.openingCount).toBe(ONE_OFF_MAX_OPENINGS);
    expect(parsed!.circular.setup.templateId).toBe("");
    expect(parsed!.circular.setup.prefix).toBe("MH-");
    expect(parsed!.circular.rows).toHaveLength(1);
    const row = parsed!.circular.rows![0];
    expect(row.openings).toHaveLength(ONE_OFF_MAX_OPENINGS);
    // A stored cell keeps its blank angle; only the wall it can't read falls
    // back to a new inlet A's (Down).
    expect(row.openings[0]).toEqual({
      invert: "",
      pipeType: "",
      pipeSize: "",
      angle: "",
      wall: "DOWN",
      special: "",
      widenInches: "",
      moveDirection: "",
      moveInches: "",
    });
    expect(parsed!.rect).toEqual(createEmptySection("RECTANGULAR"));
  });

  it("keeps an inlet's Widen special and drops one it doesn't know", () => {
    const state = sampleState();
    const parsed = parseOneOffDraftState(serializeOneOffDraftState(state));
    expect(parsed!.circular.rows![1].openings[1]).toMatchObject({
      special: "WIDEN",
      widenInches: "36",
    });

    const raw = JSON.parse(serializeOneOffDraftState(state));
    raw.circular.rows[1].openings[1].special = "TELEPORT";
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "",
      widenInches: "",
    });
    // Drafts saved before specials existed simply have none.
    delete raw.circular.rows[1].openings[1].special;
    delete raw.circular.rows[1].openings[1].widenInches;
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "",
      widenInches: "",
    });
  });

  it("keeps an inlet's Move, and only with the Move special", () => {
    const state = sampleState();
    state.circular.rows![1].openings[1] = {
      ...state.circular.rows![1].openings[1],
      special: "MOVE",
      widenInches: "",
      moveDirection: "UP",
      moveInches: "6",
    };
    const raw = JSON.parse(serializeOneOffDraftState(state));
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "MOVE",
      moveDirection: "UP",
      moveInches: "6",
    });

    // A direction the app doesn't know is dropped, to be picked again.
    raw.circular.rows[1].openings[1].moveDirection = "SIDEWAYS";
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "MOVE",
      moveDirection: "",
      moveInches: "6",
    });
    // Move inputs never ride along under another special.
    raw.circular.rows[1].openings[1].moveDirection = "UP";
    raw.circular.rows[1].openings[1].special = "WIDEN";
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "WIDEN",
      moveDirection: "",
      moveInches: "",
    });
    // Widen + Move keeps both sets of inputs.
    raw.circular.rows[1].openings[1].special = "WIDEN_MOVE";
    raw.circular.rows[1].openings[1].widenInches = "30";
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      special: "WIDEN_MOVE",
      widenInches: "30",
      moveDirection: "UP",
      moveInches: "6",
    });
    // Drafts saved before Move existed simply have none.
    delete raw.circular.rows[1].openings[1].moveDirection;
    delete raw.circular.rows[1].openings[1].moveInches;
    raw.circular.rows[1].openings[1].special = "";
    expect(parseOneOffDraftState(raw)!.circular.rows![1].openings[1]).toMatchObject({
      moveDirection: "",
      moveInches: "",
    });
  });

  it("opens a draft saved before inlets had their own pipe", () => {
    const state = sampleState();
    const stored = JSON.parse(serializeOneOffDraftState(state)) as {
      rectUnlocked?: boolean;
      circular: {
        rows: { openings: { pipeType?: string; pipeSize?: string }[] }[];
      };
    };
    stored.rectUnlocked = true;
    for (const row of stored.circular.rows) {
      for (const cell of row.openings) {
        delete cell.pipeType;
        delete cell.pipeSize;
      }
    }
    const parsed = parseOneOffDraftState(stored);
    const row = parsed!.circular.rows![0];
    // A blank inlet pipe means "use the row's default" when calculating.
    expect(row.openings.map((cell) => [cell.pipeType, cell.pipeSize])).toEqual([
      ["", ""],
      ["", ""],
    ]);
    expect(row.pipeType).toBe("PVC SDR35");
    expect(row.pipeSize).toBe("8");
    expect(parsed).not.toHaveProperty("rectUnlocked");
  });

  it("keeps a new-job draft's typed fields and contractor label", () => {
    const state: OneOffDraftState = {
      ...sampleState(),
      job: {
        mode: "new",
        fields: {
          customerId: null,
          customerName: "ACME",
          projectName: "Main St",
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
    };
    const parsed = parseOneOffDraftState(serializeOneOffDraftState(state));
    expect(parsed!.job).toEqual(state.job);
    expect(describeDraftJob(parsed!.job, null)).toBe("New job — Main St (ACME)");
  });
});

describe("describing a draft", () => {
  it("counts only the rows the chosen shape would create", () => {
    const state = sampleState();
    expect(countDraftRows(state)).toBe(2);
    expect(countDraftRows({ ...state, shapeChoice: "RECTANGULAR" })).toBe(0);
    expect(countDraftRows({ ...state, shapeChoice: null })).toBe(0);
  });

  it("labels the job, or says when it is gone", () => {
    const job = { jobNumber: "J26-0412", projectName: "Main St", customerName: "ACME" };
    expect(describeDraftJob({ mode: "existing", jobId: "x" }, job)).toBe(
      "J26-0412 — Main St (ACME)",
    );
    expect(describeDraftJob({ mode: "existing", jobId: "x" }, null)).toBe(
      "Job no longer exists",
    );
    expect(describeDraftJob(null, null)).toBe("");
    expect(describeDraftShape("BOTH")).toBe("Circular + rectangular");
  });

  it("names a draft after its job, else the date", () => {
    expect(defaultDraftName("J26-0412 — Main St (ACME)")).toBe(
      "J26-0412 — Main St (ACME)",
    );
    expect(defaultDraftName("", new Date(2026, 9, 31))).toBe("Quick Build Oct 31");
    expect(normalizeDraftName("  two   words \n")).toBe("two words");
    expect(normalizeDraftName("x".repeat(200))).toHaveLength(80);
  });
});
