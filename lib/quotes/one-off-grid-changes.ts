import type { OneOffRow } from "@/lib/quotes/one-off-drill-sheets";

/**
 * Quick Build grid: the All column (one value into every structure on a row)
 * and the list of changes Undo steps back through. Pure, so the grid only
 * draws what these work out.
 */

export type GridChoice = { value: string; label: string };

/** What the All column needs to know about one field of the grid. */
export type GridField = {
  header: string;
  kind: "text" | "select";
  get: (row: OneOffRow) => string;
  set: (row: OneOffRow, value: string) => OneOffRow;
  options?: (row: OneOffRow) => GridChoice[];
  /** Greyed out for structures the field doesn't apply to. */
  disabled?: (row: OneOffRow) => boolean;
};

export type AllCellState = {
  /** No structure takes this field right now, so there is nothing to set. */
  disabled: boolean;
  /** Every structure that takes the field holds `value`. */
  same: boolean;
  /** The value they share; blank when they differ. */
  value: string;
  /** Dropdowns: every choice some structure offers, in the order first met. */
  options: GridChoice[];
};

function takesField(field: GridField, row: OneOffRow): boolean {
  return !(field.disabled?.(row) ?? false);
}

/** What a row's All cell shows for the structures as they stand. */
export function allCellState(field: GridField, rows: OneOffRow[]): AllCellState {
  const open = rows.filter((row) => takesField(field, row));
  if (open.length === 0) {
    return { disabled: true, same: false, value: "", options: [] };
  }
  const first = field.get(open[0]);
  const same = open.every((row) => field.get(row) === first);
  const options: GridChoice[] = [];
  if (field.kind === "select") {
    const seen = new Set<string>();
    for (const row of open) {
      for (const option of field.options?.(row) ?? []) {
        if (!seen.has(option.value)) {
          seen.add(option.value);
          options.push(option);
        }
      }
    }
  }
  return { disabled: false, same, value: same ? first : "", options };
}

export type AllChange = {
  rows: OneOffRow[];
  /** Structures whose value this changed. */
  changed: number;
  /** Structures holding the value afterwards. */
  holding: number;
};

/**
 * Puts one value into every structure on a row of the grid. A structure the
 * field is greyed out on is left alone, and so is one whose dropdown does
 * not offer the value (a pipe size its pipe type does not come in).
 */
export function applyToAll(
  field: GridField,
  rows: OneOffRow[],
  value: string,
): AllChange {
  let changed = 0;
  let holding = 0;
  const next = rows.map((row) => {
    if (!takesField(field, row)) {
      return row;
    }
    if (field.get(row) === value) {
      holding += 1;
      return row;
    }
    if (
      field.kind === "select" &&
      !(field.options?.(row) ?? []).some((option) => option.value === value)
    ) {
      return row;
    }
    const updated = field.set(row, value);
    if (field.get(updated) !== value) {
      return row;
    }
    changed += 1;
    holding += 1;
    return updated;
  });
  return { rows: changed > 0 ? next : rows, changed, holding };
}

function structuresText(count: number): string {
  return count === 1 ? "1 structure" : `${count} structures`;
}

/** "Supplied By set to Others on 4 structures." */
export function allChangeText(
  header: string,
  label: string,
  change: Pick<AllChange, "holding">,
  total: number,
): string {
  const shown = label.trim();
  const what =
    shown === "" || shown === "—"
      ? `${header} cleared`
      : `${header} set to ${shown}`;
  if (change.holding >= total) {
    return `${what} on ${structuresText(total)}.`;
  }
  const left = total - change.holding;
  return `${what} on ${change.holding} of ${structuresText(total)}. The other ${
    left === 1 ? "one does" : `${left} do`
  } not take that value.`;
}

/** The structure's number, or "structure 3" while it has none. */
export function structureName(row: OneOffRow, rowIndex: number): string {
  return row.structureNumber.trim() || `structure ${rowIndex + 1}`;
}

/** "Rim changed on MH-3." */
export function cellChangeText(
  header: string,
  row: OneOffRow,
  rowIndex: number,
): string {
  return `${header} changed on ${structureName(row, rowIndex)}.`;
}

/** The grid as it stood before a change. */
export type GridSnapshot = { rows: OneOffRow[]; openingCount: number };

/** One change Undo can take back. */
export type GridUndoStep = {
  before: GridSnapshot;
  /** The rows the change left, to tell when something else moved them on. */
  after: OneOffRow[];
  /** What the line under the grid says about it. */
  text: string;
  /** Typing in one box carries the same key, so it stays one step. */
  mergeKey?: string;
};

/** Undo goes back this many changes. */
export const GRID_UNDO_LIMIT = 100;

/**
 * The steps Undo can still take back. They only hold while the grid shows
 * what the last step left: once the rows come from somewhere else (sheets
 * were created, a draft was opened), the list starts over.
 */
export function usableUndoSteps(
  steps: GridUndoStep[],
  rows: OneOffRow[],
): GridUndoStep[] {
  const last = steps[steps.length - 1];
  return last && last.after === rows ? steps : [];
}

/**
 * Adds a change to the list. With `merge`, a step that carries the same key
 * as the last one (the next letter typed in the same box) joins it instead.
 */
export function addUndoStep(
  steps: GridUndoStep[],
  step: GridUndoStep,
  merge = false,
): GridUndoStep[] {
  const last = steps[steps.length - 1];
  if (merge && last && step.mergeKey && last.mergeKey === step.mergeKey) {
    return [
      ...steps.slice(0, -1),
      { ...last, after: step.after, text: step.text },
    ];
  }
  const next = [...steps, step];
  return next.length > GRID_UNDO_LIMIT
    ? next.slice(next.length - GRID_UNDO_LIMIT)
    : next;
}

/** "Undo", or "Undo (3)" when there is more than one change to take back. */
export function undoButtonLabel(count: number): string {
  return count > 1 ? `Undo (${count})` : "Undo";
}
