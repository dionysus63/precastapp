import { describe, expect, it } from "vitest";
import {
  createEmptySetup,
  createRowFromSetup,
  type OneOffRow,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  GRID_UNDO_LIMIT,
  addUndoStep,
  allCellState,
  allChangeText,
  applyToAll,
  cellChangeText,
  structureName,
  undoButtonLabel,
  usableUndoSteps,
  type GridField,
  type GridUndoStep,
} from "@/lib/quotes/one-off-grid-changes";

function row(number: string, patch: Partial<OneOffRow> = {}): OneOffRow {
  return {
    ...createRowFromSetup(createEmptySetup("CIRCULAR"), number, 1),
    ...patch,
  };
}

const suppliedBy: GridField = {
  header: "Supplied By",
  kind: "select",
  get: (entry) => (entry.castingByOthers ? "OTHERS" : ""),
  options: () => [
    { value: "", label: "Us" },
    { value: "OTHERS", label: "Others" },
  ],
  set: (entry, value) => ({ ...entry, castingByOthers: value === "OTHERS" }),
};

const rim: GridField = {
  header: "Rim",
  kind: "text",
  get: (entry) => entry.rimElevation,
  set: (entry, value) => ({ ...entry, rimElevation: value }),
};

/** A dropdown whose choices depend on the structure, like a pipe size. */
const size: GridField = {
  header: "Size A",
  kind: "select",
  get: (entry) => entry.pipeSize,
  options: (entry) =>
    (entry.pipeType === "RCP" ? ["12", "15"] : ["8", "12"]).map((value) => ({
      value,
      label: `${value}"`,
    })),
  set: (entry, value) => ({ ...entry, pipeSize: value }),
};

/** A cell that is greyed out until the structure has a second casting. */
const suppliedBy2: GridField = {
  header: "Supplied By 2",
  kind: "select",
  get: (entry) => (entry.extraCastings?.[0]?.byOthers ? "OTHERS" : ""),
  options: () => [
    { value: "", label: "Us" },
    { value: "OTHERS", label: "Others" },
  ],
  set: (entry, value) =>
    entry.extraCastings?.[0]
      ? {
          ...entry,
          extraCastings: [
            { ...entry.extraCastings[0], byOthers: value === "OTHERS" },
          ],
        }
      : entry,
  disabled: (entry) => !entry.extraCastings?.[0],
};

describe("the All cell", () => {
  it("shows the value when every structure agrees", () => {
    const rows = [row("MH-1"), row("MH-2"), row("MH-3")];
    expect(allCellState(suppliedBy, rows)).toMatchObject({
      disabled: false,
      same: true,
      value: "",
    });
    expect(allCellState(suppliedBy, rows).options.map((o) => o.label)).toEqual([
      "Us",
      "Others",
    ]);
  });

  it("is blank when the structures differ", () => {
    const rows = [row("MH-1", { rimElevation: "100.00" }), row("MH-2")];
    expect(allCellState(rim, rows)).toMatchObject({ same: false, value: "" });
    const mixed = [row("MH-1"), row("MH-2", { castingByOthers: true })];
    expect(allCellState(suppliedBy, mixed)).toMatchObject({
      same: false,
      value: "",
    });
  });

  it("offers every choice some structure has, once each", () => {
    const rows = [
      row("MH-1", { pipeType: "PVC", pipeSize: "8" }),
      row("MH-2", { pipeType: "RCP", pipeSize: "15" }),
    ];
    expect(allCellState(size, rows).options.map((o) => o.value)).toEqual([
      "8",
      "12",
      "15",
    ]);
  });

  it("only looks at the structures the field applies to", () => {
    const second = { castingProductId: "c2", byOthers: true };
    const rows = [row("MH-1"), row("GT-1", { extraCastings: [second] })];
    expect(allCellState(suppliedBy2, rows)).toMatchObject({
      disabled: false,
      same: true,
      value: "OTHERS",
    });
    expect(allCellState(suppliedBy2, [row("MH-1"), row("MH-2")])).toEqual({
      disabled: true,
      same: false,
      value: "",
      options: [],
    });
  });
});

describe("changing a whole row", () => {
  it("puts the value into every structure", () => {
    const rows = [row("MH-1"), row("MH-2", { castingByOthers: true }), row("MH-3")];
    const change = applyToAll(suppliedBy, rows, "OTHERS");
    expect(change.rows.map((entry) => entry.castingByOthers)).toEqual([
      true,
      true,
      true,
    ]);
    expect(change.changed).toBe(2);
    expect(change.holding).toBe(3);
    // The one that already had it is the same row, untouched.
    expect(change.rows[1]).toBe(rows[1]);
    expect(allChangeText("Supplied By", "Others", change, rows.length)).toBe(
      "Supplied By set to Others on 3 structures.",
    );
  });

  it("changes nothing when every structure already has the value", () => {
    const rows = [row("MH-1"), row("MH-2")];
    const change = applyToAll(suppliedBy, rows, "");
    expect(change.changed).toBe(0);
    expect(change.rows).toBe(rows);
  });

  it("types one number into every structure", () => {
    const rows = [row("MH-1", { rimElevation: "100.00" }), row("MH-2")];
    const change = applyToAll(rim, rows, "101.50");
    expect(change.rows.map((entry) => entry.rimElevation)).toEqual([
      "101.50",
      "101.50",
    ]);
    expect(allChangeText("Rim", "101.50", change, 2)).toBe(
      "Rim set to 101.50 on 2 structures.",
    );
    const cleared = applyToAll(rim, change.rows, "");
    expect(allChangeText("Rim", "", cleared, 2)).toBe(
      "Rim cleared on 2 structures.",
    );
  });

  it("leaves a structure whose dropdown does not offer the value", () => {
    const rows = [
      row("MH-1", { pipeType: "PVC", pipeSize: "8" }),
      row("MH-2", { pipeType: "RCP", pipeSize: "12" }),
      row("MH-3", { pipeType: "RCP", pipeSize: "12" }),
    ];
    const change = applyToAll(size, rows, "15");
    expect(change.rows.map((entry) => entry.pipeSize)).toEqual(["8", "15", "15"]);
    expect(change.rows[0]).toBe(rows[0]);
    expect(allChangeText("Size A", '15"', change, 3)).toBe(
      'Size A set to 15" on 2 of 3 structures. The other one does not take that value.',
    );
  });

  it("leaves a structure the cell is greyed out on", () => {
    const second = { castingProductId: "c2", byOthers: false };
    const rows = [
      row("MH-1"),
      row("GT-1", { extraCastings: [second] }),
      row("MH-2"),
    ];
    const change = applyToAll(suppliedBy2, rows, "OTHERS");
    expect(change.changed).toBe(1);
    expect(change.rows[0]).toBe(rows[0]);
    expect(change.rows[1].extraCastings?.[0].byOthers).toBe(true);
    expect(allChangeText("Supplied By 2", "Others", change, 3)).toBe(
      "Supplied By 2 set to Others on 1 of 3 structures. The other 2 do not take that value.",
    );
  });

  it("says one structure in the singular", () => {
    const rows = [row("MH-1")];
    const change = applyToAll(suppliedBy, rows, "OTHERS");
    expect(allChangeText("Supplied By", "Others", change, 1)).toBe(
      "Supplied By set to Others on 1 structure.",
    );
  });
});

describe("what the Undo line says about one cell", () => {
  it("names the structure, or counts it while it has no number", () => {
    expect(cellChangeText("Rim", row("MH-3"), 2)).toBe("Rim changed on MH-3.");
    expect(structureName(row("  "), 4)).toBe("structure 5");
  });
});

describe("the list of changes Undo steps back through", () => {
  const start = [row("MH-1")];
  const step = (
    before: OneOffRow[],
    after: OneOffRow[],
    text: string,
    mergeKey?: string,
  ): GridUndoStep => ({
    before: { rows: before, openingCount: 1 },
    after,
    text,
    mergeKey,
  });

  it("keeps every change in order", () => {
    const one = [row("MH-1", { rimElevation: "1" })];
    const two = [row("MH-1", { rimElevation: "1", castingByOthers: true })];
    let steps = addUndoStep([], step(start, one, "Rim changed on MH-1."));
    steps = addUndoStep(steps, step(one, two, "Supplied By changed on MH-1."));
    expect(steps.map((entry) => entry.text)).toEqual([
      "Rim changed on MH-1.",
      "Supplied By changed on MH-1.",
    ]);
    // Undo hands back the rows from before the last step, and the step
    // before it is the one the grid then shows.
    expect(steps[1].before.rows).toBe(one);
    expect(usableUndoSteps(steps.slice(0, -1), one)).toHaveLength(1);
  });

  it("joins the letters typed in one box into one step", () => {
    const a = [row("MH-1", { rimElevation: "1" })];
    const b = [row("MH-1", { rimElevation: "10" })];
    const c = [row("MH-1", { rimElevation: "101" })];
    let steps = addUndoStep([], step(start, a, "Rim changed on MH-1.", "cell:x:rim"));
    steps = addUndoStep(steps, step(a, b, "Rim changed on MH-1.", "cell:x:rim"), true);
    steps = addUndoStep(steps, step(b, c, "Rim changed on MH-1.", "cell:x:rim"), true);
    expect(steps).toHaveLength(1);
    expect(steps[0].before.rows).toBe(start);
    expect(steps[0].after).toBe(c);
  });

  it("starts a new step once the box was left, or for another box", () => {
    const a = [row("MH-1", { rimElevation: "1" })];
    const b = [row("MH-1", { rimElevation: "12" })];
    let steps = addUndoStep([], step(start, a, "Rim", "cell:x:rim"));
    // Same box, but it was left in between (merge is off).
    steps = addUndoStep(steps, step(a, b, "Rim", "cell:x:rim"), false);
    expect(steps).toHaveLength(2);
    // Another box, typed straight after.
    steps = addUndoStep(steps, step(b, start, "Inv A", "cell:x:inv-0"), true);
    expect(steps).toHaveLength(3);
  });

  it("starts over once the rows come from somewhere else", () => {
    const a = [row("MH-1", { rimElevation: "1" })];
    const steps = addUndoStep([], step(start, a, "Rim changed on MH-1."));
    expect(usableUndoSteps(steps, a)).toBe(steps);
    expect(usableUndoSteps(steps, [row("MH-9")])).toEqual([]);
    expect(usableUndoSteps([], start)).toEqual([]);
  });

  it("stops growing at the limit, dropping the oldest", () => {
    let steps: GridUndoStep[] = [];
    let before = start;
    for (let index = 0; index < GRID_UNDO_LIMIT + 5; index += 1) {
      const after = [row("MH-1", { rimElevation: String(index) })];
      steps = addUndoStep(steps, step(before, after, `Change ${index}`));
      before = after;
    }
    expect(steps).toHaveLength(GRID_UNDO_LIMIT);
    expect(steps[0].text).toBe("Change 5");
  });

  it("counts on the button past one", () => {
    expect(undoButtonLabel(1)).toBe("Undo");
    expect(undoButtonLabel(4)).toBe("Undo (4)");
  });
});
