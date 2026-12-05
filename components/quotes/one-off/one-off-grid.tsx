"use client";

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatWallHeightAdjust } from "@/lib/drill-sheet";
import {
  MAX_STRUCTURE_CASTINGS,
  compactExtraCastings,
  templateExtraCastings,
  type ExtraCasting,
} from "@/lib/structure-castings";
import {
  RECT_MOVE_DIRECTION_LABELS,
  isRectMoveDirection,
  rectMoveDirections,
} from "@/lib/rect-opening-move";
import { RECT_WALL_LABELS, RECT_WALLS, type RectWall } from "@/lib/rect-structure";
import {
  RECT_STEPS_POSITION_LABELS,
  RECT_STEPS_POSITION_OPTIONS,
  normalizeRectStepsPosition,
} from "@/lib/rect-steps";
import {
  ONE_OFF_MAX_OPENINGS,
  ONE_OFF_MAX_ROWS,
  ONE_OFF_OPENING_SPECIALS,
  createRowFromSetup,
  isOpeningSpecial,
  nextFreeStructureNumber,
  openingLetter,
  openingPipe,
  removeStructureQuestion,
  resizeRowOpenings,
  setOpeningPipeType,
  setOpeningSpecial,
  setOpeningWall,
  specialMoves,
  specialWidens,
  sizesForPipeType,
  standardRectOpeningWidth,
  stepRowWallHeight,
  wallHeightArrowState,
  type OneOffCircularOptions,
  type OneOffRectOptions,
  type OneOffRow,
  type OneOffRowResult,
  type OneOffSetup,
  type OneOffShape,
  type PipeTypeChoice,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  parseTsvPaste,
  createRowId,
  templateDiameterFeet,
} from "@/lib/quotes/structure-workbook";
import {
  formatOneOffPrice,
  oneOffPriceTotals,
  oneOffRowPrices,
  type OneOffPrices,
} from "@/lib/quotes/one-off-prices";

/** Width of each structure column, fixed so the grid stays compact. */
const STRUCTURE_COLUMN_PX = 64;
/** Width of the field-name column down the left, at Normal text size. */
const LABEL_COLUMN_PX = 88;
/**
 * The label column grows with the user's Text Size so "Structure #" stays on
 * one line. Structure columns stay 64px at every size (they fit up to Extra
 * Large), so the same number of structures shows.
 */
const LABEL_COLUMN_WIDTH = `calc(${LABEL_COLUMN_PX}px * var(--text-scale, 1))`;

const cellInputClassName =
  "block h-8 w-full min-w-0 border-0 bg-transparent px-1 text-xsm text-slate-900 placeholder:text-slate-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500";
const labelCellClassName =
  "sticky left-0 z-10 border-b border-r border-slate-300 bg-slate-50 px-2 text-left text-xs font-semibold text-slate-600";

type SelectOption = { value: string; label: string };

/**
 * One grid column. Every editable cell is described the same way so arrow
 * keys, Enter and multi-cell paste work across text and dropdown cells.
 */
type GridColumn = {
  key: string;
  header: string;
  kind: "text" | "select";
  numeric?: boolean;
  /** Numeric cells round to this many places when the cell is left. */
  decimals?: number;
  get: (row: OneOffRow) => string;
  set: (row: OneOffRow, value: string) => OneOffRow;
  options?: (row: OneOffRow) => SelectOption[];
  placeholder?: string;
  /** A per-structure placeholder (e.g. the standard width for its pipe). */
  placeholderFor?: (row: OneOffRow) => string;
  /** Hover text for the cell. */
  titleFor?: (row: OneOffRow) => string;
  /** Dropdowns only: blank is a real choice, not a missing pick. */
  allowBlank?: boolean;
  /** Greyed out for structures the field doesn't apply to. */
  disabled?: (row: OneOffRow) => boolean;
  /** Dropdowns only: hover text for a greyed-out cell. */
  disabledTitle?: string;
  /** Starts a new group (each opening's fields) with a heading row. */
  groupStart?: boolean;
  groupLabel?: string;
  /** Long names (template, casting) wrap to two lines in the narrow cell. */
  wrap?: boolean;
};

type OneOffGridProps = {
  shape: OneOffShape;
  rows: OneOffRow[];
  results: OneOffRowResult[];
  openingCount: number;
  setup: OneOffSetup;
  pipeChoices: PipeTypeChoice[];
  /** Structure numbers used elsewhere (the job, the other grid). */
  takenNumbers: string[];
  duplicateNumbers: Set<string>;
  circularOptions: OneOffCircularOptions;
  rectOptions: OneOffRectOptions;
  onRowsChange: (rows: OneOffRow[]) => void;
  onOpeningCountChange: (count: number) => void;
  /**
   * Editing saved sheets: rows can't be added, copied or removed, and
   * `changedRowIds` marks the rows that will be saved.
   */
  editMode?: boolean;
  changedRowIds?: Set<string>;
  /** The row the sheet preview shows; clicking or typing in a row picks it. */
  activeRowId?: string | null;
  onActiveRowChange?: (rowId: string) => void;
  /**
   * Set for an account that may see quote prices: the grid then shows each
   * structure's price, its casting's price and the totals. Null leaves the
   * grid without prices.
   */
  prices?: OneOffPrices | null;
};

function setOpening(
  row: OneOffRow,
  index: number,
  patch: Partial<OneOffRow["openings"][number]>,
): OneOffRow {
  return {
    ...row,
    openings: row.openings.map((cell, cellIndex) =>
      cellIndex === index ? { ...cell, ...patch } : cell,
    ),
  };
}

/** How the grid is typed in; rendered above the grid so it can span the page. */
export function OneOffGridHint({ editMode = false }: { editMode?: boolean }) {
  return (
    <p className="text-2xs text-slate-500">
      One column per structure, fields down the side. Enter moves down, Tab
      moves to the next structure, arrows move between cells, and a block
      copied from Excel (laid out the same way) pastes in. Rim and inverts
      round to two places and angles to whole degrees when you leave the cell.{" "}
      {editMode
        ? "Clearing an invert removes that opening from the sheet."
        : "Leave an invert blank for no pipe in that opening."}
    </p>
  );
}

export function OneOffGrid({
  shape,
  rows,
  results,
  openingCount,
  setup,
  pipeChoices,
  takenNumbers,
  duplicateNumbers,
  circularOptions,
  rectOptions,
  onRowsChange,
  onOpeningCountChange,
  editMode = false,
  changedRowIds,
  activeRowId = null,
  onActiveRowChange,
  prices = null,
}: OneOffGridProps) {
  const confirm = useConfirm();
  const tableRef = useRef<HTMLTableElement>(null);
  const isCircular = shape === "CIRCULAR";

  // Which inlets have Widen (or Widen + Move) picked on any structure ("010" = inlet B only):
  // the Width row for an inlet is only there once it's needed.
  const widenedInlets = Array.from({ length: openingCount }, (_, index) =>
    rows.some((row) => specialWidens(row.openings[index]?.special)) ? "1" : "0",
  ).join("");
  // Likewise for Move: its direction and inches rows.
  const movedInlets = Array.from({ length: openingCount }, (_, index) =>
    rows.some((row) => specialMoves(row.openings[index]?.special)) ? "1" : "0",
  ).join("");

  // "Widen + Move" is too long for the narrow cell on one line, so an inlet's
  // Special row goes to two lines once some structure has picked it.
  const widenMoveInlets = Array.from({ length: openingCount }, (_, index) =>
    rows.some((row) => row.openings[index]?.special === "WIDEN_MOVE") ? "1" : "0",
  ).join("");

  // The "Casting 2" / "Supplied By 2" rows: there once a structure has a
  // second casting (its template gave it one), or after "+ Casting row".
  const [addedCastingSlots, setAddedCastingSlots] = useState(0);
  const extraCastingSlots = Math.min(
    MAX_STRUCTURE_CASTINGS - 1,
    Math.max(
      addedCastingSlots,
      ...rows.map((row) => row.extraCastings?.length ?? 0),
    ),
  );

  const columns = useMemo<GridColumn[]>(() => {
    const templateOptions: SelectOption[] = (
      isCircular ? circularOptions.templates : rectOptions.templates
    ).map((template) => ({ value: template.id, label: template.name }));
    const castingOptions: SelectOption[] = (
      isCircular ? circularOptions.castings : rectOptions.castings
    ).map((casting) => ({ value: casting.id, label: casting.name }));
    const pipeTypeOptions: SelectOption[] = pipeChoices.map((choice) => ({
      value: choice.label,
      label: choice.label,
    }));

    const result: GridColumn[] = [
      {
        key: "structureNumber",
        header: "Structure #",
        kind: "text",
        get: (row) => row.structureNumber,
        set: (row, value) => ({ ...row, structureNumber: value }),
      },
      {
        key: "template",
        header: "Template",
        kind: "select",
        wrap: true,
        get: (row) => row.templateId,
        options: () => templateOptions,
        set: (current, value) => {
          if (value === current.templateId) {
            return current;
          }
          // A structure moved to another template takes that template's
          // other castings (a grease trap's second one); the first casting
          // stays as picked.
          const templateExtras = templateExtraCastings(
            (isCircular ? circularOptions.templates : rectOptions.templates).find(
              (entry) => entry.id === value,
            ),
          );
          const row: OneOffRow = { ...current, extraCastings: templateExtras };
          if (!isCircular) {
            if (row.insideLengthFeet === undefined) {
              return { ...row, templateId: value };
            }
            // A saved sheet moved to another template takes its size.
            const preset = rectOptions.templates.find(
              (entry) => entry.id === value,
            )?.presetSizes[0];
            return {
              ...row,
              templateId: value,
              insideLengthFeet: preset ? String(preset.insideLengthFeet) : "",
              insideWidthFeet: preset ? String(preset.insideWidthFeet) : "",
            };
          }
          const template = circularOptions.templates.find(
            (entry) => entry.id === value,
          );
          const diameters = template?.diameters ?? [];
          const keepDiameter = diameters.some(
            (entry) => String(entry.insideDiameterFeet) === row.diameterFeet,
          );
          return {
            ...row,
            templateId: value,
            diameterFeet: keepDiameter
              ? row.diameterFeet
              : diameters[0]
                ? String(diameters[0].insideDiameterFeet)
                : "",
          };
        },
      },
    ];

    if (isCircular) {
      result.push({
        key: "diameter",
        header: "Dia (ft)",
        kind: "select",
        get: (row) => row.diameterFeet,
        options: (row) =>
          (
            circularOptions.templates.find((entry) => entry.id === row.templateId)
              ?.diameters ?? []
          ).map((entry) => ({
            value: String(entry.insideDiameterFeet),
            label: `${entry.insideDiameterFeet}'`,
          })),
        set: (row, value) => ({ ...row, diameterFeet: value }),
        // The template's mold sets the diameter; the cell only opens up when
        // a saved sheet's size no longer matches its template.
        disabled: (row) => {
          const locked = templateDiameterFeet(
            circularOptions.templates.find(
              (entry) => entry.id === row.templateId,
            ),
          );
          return locked != null && String(locked) === row.diameterFeet;
        },
      });
    }

    result.push(
      {
        key: "casting",
        header: "Casting",
        kind: "select",
        wrap: true,
        get: (row) => row.castingProductId,
        options: () => castingOptions,
        set: (row, value) => ({ ...row, castingProductId: value }),
      },
      {
        key: "rim",
        header: "Rim",
        kind: "text",
        numeric: true,
        decimals: 2,
        placeholder: "0.00",
        get: (row) => row.rimElevation,
        set: (row, value) => ({ ...row, rimElevation: value }),
      },
    );

    // Each inlet: invert, its own pipe (type and size), then angle (circular)
    // or wall (rect). Structures often take more than one kind of pipe.
    for (let index = 0; index < openingCount; index += 1) {
      const letter = openingLetter(index);
      result.push(
        {
          key: `inv-${index}`,
          header: `Inv ${letter}`,
          kind: "text",
          numeric: true,
          decimals: 2,
          placeholder: "0.00",
          groupStart: true,
          groupLabel: `Inlet ${letter}`,
          get: (row) => row.openings[index]?.invert ?? "",
          set: (row, value) => setOpening(row, index, { invert: value }),
        },
        // Both show the pipe the inlet will use, so a blank cell never
        // hides a fallback to the row's default.
        {
          key: `type-${index}`,
          header: `Type ${letter}`,
          kind: "select",
          get: (row) => {
            const cell = row.openings[index];
            return cell ? openingPipe(row, cell).pipeType : "";
          },
          options: () => pipeTypeOptions,
          set: (row, value) => setOpeningPipeType(row, index, value, pipeChoices),
        },
        {
          key: `size-${index}`,
          header: `Size ${letter}`,
          kind: "select",
          get: (row) => {
            const cell = row.openings[index];
            return cell ? openingPipe(row, cell).pipeSize : "";
          },
          options: (row) => {
            const cell = row.openings[index];
            const pipeType = cell ? openingPipe(row, cell).pipeType : "";
            return sizesForPipeType(pipeChoices, pipeType).map((size) => ({
              value: String(size),
              label: `${size}"`,
            }));
          },
          set: (row, value) => setOpening(row, index, { pipeSize: value }),
        },
      );
      if (isCircular) {
        result.push({
          key: `ang-${index}`,
          header: `Angle ${letter}`,
          kind: "text",
          numeric: true,
          decimals: 0,
          placeholder: "0",
          get: (row) => row.openings[index]?.angle ?? "",
          set: (row, value) => setOpening(row, index, { angle: value }),
        });
      } else {
        result.push({
          key: `wall-${index}`,
          header: `Wall ${letter}`,
          kind: "select",
          get: (row) => row.openings[index]?.wall ?? "UP",
          options: () =>
            RECT_WALLS.map((wall) => ({
              value: wall,
              label: RECT_WALL_LABELS[wall],
            })),
          set: (row, value) =>
            RECT_WALLS.includes(value as RectWall)
              ? setOpeningWall(row, index, value as RectWall)
              : row,
        });
        // Special changes to this opening; each one brings its own inputs
        // in the rows right below it.
        result.push({
          key: `special-${index}`,
          header: `Special ${letter}`,
          kind: "select",
          allowBlank: true,
          wrap: widenMoveInlets[index] === "1",
          get: (row) => row.openings[index]?.special ?? "",
          options: () => [
            { value: "", label: "—" },
            ...ONE_OFF_OPENING_SPECIALS.map((special) => ({
              value: special.value,
              label: special.label,
            })),
          ],
          set: (row, value) =>
            isOpeningSpecial(value) ? setOpeningSpecial(row, index, value) : row,
        });
        if (widenedInlets[index] === "1") {
          const standardWidth = (row: OneOffRow) => {
            const cell = row.openings[index];
            return cell
              ? standardRectOpeningWidth(
                  rectOptions.openingSizes,
                  openingPipe(row, cell),
                )
              : null;
          };
          result.push({
            key: `widen-${index}`,
            header: `Width ${letter}`,
            kind: "text",
            numeric: true,
            decimals: 0,
            get: (row) => row.openings[index]?.widenInches ?? "",
            set: (row, value) =>
              specialWidens(row.openings[index]?.special)
                ? setOpening(row, index, { widenInches: value })
                : row,
            disabled: (row) => !specialWidens(row.openings[index]?.special),
            placeholderFor: (row) => {
              const standard = standardWidth(row);
              return standard != null ? String(standard) : "";
            },
            titleFor: (row) => {
              const standard = standardWidth(row);
              return standard != null
                ? `Opening width in whole inches. Standard for this pipe is ${standard}".`
                : "Opening width in whole inches.";
            },
          });
        }
        if (movedInlets[index] === "1") {
          const isMoved = (row: OneOffRow) =>
            specialMoves(row.openings[index]?.special);
          result.push(
            {
              // Which way, as the sheet is read: Left or Right on the Up and
              // Down walls, Up or Down on the Left and Right walls.
              key: `movedir-${index}`,
              header: `Move ${letter}`,
              kind: "select",
              get: (row) => row.openings[index]?.moveDirection ?? "",
              options: (row) =>
                rectMoveDirections(row.openings[index]?.wall ?? "UP").map(
                  (direction) => ({
                    value: direction,
                    label: RECT_MOVE_DIRECTION_LABELS[direction],
                  }),
                ),
              set: (row, value) =>
                isMoved(row) &&
                isRectMoveDirection(value) &&
                rectMoveDirections(row.openings[index].wall).includes(value)
                  ? setOpening(row, index, { moveDirection: value })
                  : row,
              disabled: (row) => !isMoved(row),
              disabledTitle: `Pick Move or Widen + Move under Special ${letter} first`,
            },
            {
              key: `moveby-${index}`,
              header: `Inches ${letter}`,
              kind: "text",
              numeric: true,
              decimals: 0,
              get: (row) => row.openings[index]?.moveInches ?? "",
              set: (row, value) =>
                isMoved(row) ? setOpening(row, index, { moveInches: value }) : row,
              disabled: (row) => !isMoved(row),
              titleFor: () =>
                "How far to move the opening off the middle of the wall, in whole inches.",
            },
          );
        }
      }
    }

    // Last, so a block pasted from Excel (casting, rim, inverts) still lines
    // up with the rows above.
    result.push({
      key: "casting-by",
      header: "Supplied By",
      kind: "select",
      allowBlank: true,
      groupStart: true,
      groupLabel: "Casting",
      get: (row) => (row.castingByOthers ? "OTHERS" : ""),
      options: () => [
        { value: "", label: "Us" },
        { value: "OTHERS", label: "Others" },
      ],
      set: (row, value) => ({ ...row, castingByOthers: value === "OTHERS" }),
      titleFor: (row) =>
        row.castingByOthers
          ? "The contractor supplies this casting. Its height still sets the wall, and it is left off the quote."
          : "We supply this casting, and it goes on the quote. Pick Others when the contractor supplies it.",
    });

    // A structure's other castings (a grease trap takes two): they count,
    // price and print, but only the first casting sets the wall height.
    for (let slot = 0; slot < extraCastingSlots; slot += 1) {
      const number = slot + 2;
      const setSlot = (
        row: OneOffRow,
        patch: Partial<ExtraCasting>,
      ): OneOffRow => {
        const slots: (ExtraCasting | null)[] = Array.from(
          { length: Math.max(extraCastingSlots, slot + 1) },
          (_, index) => row.extraCastings?.[index] ?? null,
        );
        slots[slot] = {
          castingProductId: "",
          byOthers: false,
          ...(slots[slot] ?? {}),
          ...patch,
        };
        return { ...row, extraCastings: compactExtraCastings(slots) };
      };
      result.push(
        {
          key: `casting-${number}`,
          header: `Casting ${number}`,
          kind: "select",
          wrap: true,
          allowBlank: true,
          get: (row) => row.extraCastings?.[slot]?.castingProductId ?? "",
          options: () => [{ value: "", label: "—" }, ...castingOptions],
          set: (row, value) => setSlot(row, { castingProductId: value }),
        },
        {
          key: `casting-by-${number}`,
          header: `Supplied By ${number}`,
          kind: "select",
          allowBlank: true,
          get: (row) =>
            row.extraCastings?.[slot]?.byOthers ? "OTHERS" : "",
          options: (row) =>
            row.extraCastings?.[slot]
              ? [
                  { value: "", label: "Us" },
                  { value: "OTHERS", label: "Others" },
                ]
              : [],
          set: (row, value) =>
            row.extraCastings?.[slot]
              ? setSlot(row, { byOthers: value === "OTHERS" })
              : row,
          disabled: (row) => !row.extraCastings?.[slot],
          disabledTitle: `Pick Casting ${number} first`,
        },
      );
    }

    return result;
  }, [
    circularOptions,
    isCircular,
    openingCount,
    pipeChoices,
    rectOptions,
    widenedInlets,
    movedInlets,
    widenMoveInlets,
    extraCastingSlots,
  ]);

  // Picking a special drops the cursor into its first cell (Widen's width,
  // Move's direction) once its row has been drawn.
  const pendingFocus = useRef<{ rowIndex: number; key: string } | null>(null);
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) {
      return;
    }
    pendingFocus.current = null;
    const colIndex = columns.findIndex((column) => column.key === pending.key);
    if (colIndex < 0) {
      return;
    }
    const el = tableRef.current?.querySelector<
      HTMLInputElement | HTMLSelectElement
    >(`[data-grid-row="${pending.rowIndex}"][data-grid-col="${colIndex}"]`);
    if (el && !el.disabled) {
      el.focus();
      if (el instanceof HTMLInputElement) {
        el.select();
      }
    }
  });

  const allNumbers = useMemo(
    () => [...takenNumbers, ...rows.map((row) => row.structureNumber)],
    [rows, takenNumbers],
  );

  function newRow(existing: string[]): OneOffRow {
    const number = nextFreeStructureNumber(setup.prefix, existing);
    return createRowFromSetup(setup, `${setup.prefix}${number}`, openingCount);
  }

  /** "15.025" becomes "15.03" in a 2-place cell; non-numbers are left alone. */
  function roundedValue(column: GridColumn, value: string): string {
    if (column.decimals == null) {
      return value;
    }
    const trimmed = value.trim();
    const parsed = Number(trimmed);
    if (trimmed === "" || !Number.isFinite(parsed)) {
      return value;
    }
    const rounded = parsed.toFixed(column.decimals);
    return rounded === trimmed ? value : rounded;
  }

  function roundCell(rowIndex: number, column: GridColumn) {
    const row = rows[rowIndex];
    if (!row) {
      return;
    }
    const value = column.get(row);
    const rounded = roundedValue(column, value);
    if (rounded !== value) {
      patchCell(rowIndex, column, rounded);
    }
  }

  function patchCell(rowIndex: number, column: GridColumn, value: string) {
    if (
      column.key.startsWith("special-") &&
      (value === "WIDEN" || value === "WIDEN_MOVE")
    ) {
      pendingFocus.current = {
        rowIndex,
        key: column.key.replace("special-", "widen-"),
      };
    }
    if (column.key.startsWith("special-") && value === "MOVE") {
      pendingFocus.current = {
        rowIndex,
        key: column.key.replace("special-", "movedir-"),
      };
    }
    onRowsChange(
      rows.map((row, index) =>
        index === rowIndex ? column.set(row, value) : row,
      ),
    );
  }

  /** Picks where the steps go on one structure; blank takes them off. */
  function setSteps(rowIndex: number, value: string) {
    onActiveRowChange?.(rows[rowIndex].id);
    onRowsChange(
      rows.map((row, index) =>
        index === rowIndex
          ? { ...row, stepsPosition: normalizeRectStepsPosition(value) ?? "" }
          : row,
      ),
    );
  }

  /** One click of a wall height arrow: 6" up or down for that structure. */
  function stepWallHeight(rowIndex: number, direction: 1 | -1) {
    onActiveRowChange?.(rows[rowIndex].id);
    onRowsChange(
      rows.map((row, index) =>
        index === rowIndex ? stepRowWallHeight(row, direction) : row,
      ),
    );
  }

  /**
   * Moves to the cell `step` away, passing over greyed-out cells (a Width
   * cell on a structure that isn't widened) in the direction of travel.
   */
  function focusCell(
    rowIndex: number,
    colIndex: number,
    step: { row: number; col: number },
  ) {
    let nextRow = rowIndex + step.row;
    let nextCol = colIndex + step.col;
    let el: HTMLInputElement | HTMLSelectElement | null = null;
    for (;;) {
      el =
        tableRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[data-grid-row="${nextRow}"][data-grid-col="${nextCol}"]`,
        ) ?? null;
      if (!el || !el.disabled) {
        break;
      }
      nextRow += step.row;
      nextCol += step.col;
    }
    el?.focus();
    if (el instanceof HTMLInputElement) {
      el.select();
    }
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIndex: number,
    colIndex: number,
  ) {
    const target = event.currentTarget;
    const isInput = target instanceof HTMLInputElement;

    // The grid is drawn sideways (fields down, structures across), so Enter
    // and up/down step through a structure's fields; left/right move to the
    // neighbouring structure.
    if (event.key === "Enter") {
      event.preventDefault();
      focusCell(rowIndex, colIndex, { row: 0, col: event.shiftKey ? -1 : 1 });
      return;
    }
    // Dropdowns keep their own up/down; text cells move like a spreadsheet.
    if (isInput && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      focusCell(rowIndex, colIndex, {
        row: 0,
        col: event.key === "ArrowUp" ? -1 : 1,
      });
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const atEdge = !isInput
        ? true
        : event.key === "ArrowLeft"
          ? target.selectionStart === 0 && target.selectionEnd === 0
          : target.selectionStart === target.value.length;
      if (atEdge) {
        event.preventDefault();
        focusCell(rowIndex, colIndex, {
          row: event.key === "ArrowLeft" ? -1 : 1,
          col: 0,
        });
      }
    }
  }

  /**
   * Excel-style paste for the sideways grid: a block copied from a
   * spreadsheet laid out the same way (fields down, structures across) fills
   * cells below and to the right of the one pasted into, adding structures
   * when it runs past the last column. Dropdown cells take a value whose text
   * matches one of their choices.
   */
  function handlePaste(
    event: ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIndex: number,
  ) {
    const text = event.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) {
      return;
    }
    event.preventDefault();

    const block = parseTsvPaste(text);
    const widest = block.reduce((max, cells) => Math.max(max, cells.length), 0);
    const next = [...rows];
    const numbers = [...allNumbers];
    while (
      !editMode &&
      next.length < rowIndex + widest &&
      next.length < ONE_OFF_MAX_ROWS
    ) {
      const added = newRow(numbers);
      numbers.push(added.structureNumber);
      next.push(added);
    }

    block.forEach((cells, fieldOffset) => {
      const column = columns[colIndex + fieldOffset];
      if (!column) {
        return;
      }
      cells.forEach((raw, structureOffset) => {
        const targetIndex = rowIndex + structureOffset;
        if (targetIndex >= next.length) {
          return;
        }
        const value = raw.trim();
        const row = next[targetIndex];
        if (column.kind === "text") {
          next[targetIndex] = column.set(row, roundedValue(column, value));
          return;
        }
        const wanted = value.toLowerCase().replace(/["']/g, "");
        const match = column
          .options?.(row)
          .find(
            (option) =>
              option.value.toLowerCase() === wanted ||
              option.label.toLowerCase().replace(/["']/g, "") === wanted,
          );
        if (match) {
          next[targetIndex] = column.set(row, match.value);
        }
      });
    });

    onRowsChange(next);
  }

  function addRow() {
    if (rows.length >= ONE_OFF_MAX_ROWS) {
      return;
    }
    onRowsChange([...rows, newRow(allNumbers)]);
  }

  function duplicateRow(rowIndex: number) {
    if (rows.length >= ONE_OFF_MAX_ROWS) {
      return;
    }
    const source = rows[rowIndex];
    const number = nextFreeStructureNumber(setup.prefix, allNumbers);
    const copy: OneOffRow = {
      ...source,
      id: createRowId(),
      structureNumber: `${setup.prefix}${number}`,
      openings: source.openings.map((cell) => ({ ...cell })),
    };
    onRowsChange([
      ...rows.slice(0, rowIndex + 1),
      copy,
      ...rows.slice(rowIndex + 1),
    ]);
  }

  /** The ✕ under a structure: asks first, since there is no undo. */
  async function removeRow(rowIndex: number) {
    const row = rows[rowIndex];
    if (!row || !(await confirm(removeStructureQuestion(row, rowIndex)))) {
      return;
    }
    onRowsChange(rows.filter((entry) => entry.id !== row.id));
  }

  function changeOpeningCount(count: number) {
    const clamped = Math.min(ONE_OFF_MAX_OPENINGS, Math.max(1, count));
    onOpeningCountChange(clamped);
    onRowsChange(resizeRowOpenings(rows, clamped));
  }

  const lastOpeningHasData = rows.some(
    (row) => (row.openings[openingCount - 1]?.invert ?? "").trim() !== "",
  );

  const tableWidth = `calc(${LABEL_COLUMN_WIDTH} + ${STRUCTURE_COLUMN_PX * rows.length}px)`;

  /** Per-structure facts the read-only rows show. */
  const summaries = rows.map((row, rowIndex) => {
    const result = results[rowIndex];
    const isDuplicate = duplicateNumbers.has(
      row.structureNumber.trim().toLowerCase(),
    );
    const statusText = isDuplicate
      ? "Structure # is used twice or already on the job"
      : (result?.status ?? "");
    const tone: "ok" | "warn" | "error" | "idle" = isDuplicate
      ? "error"
      : result?.ready
        ? statusText === "Ready"
          ? "ok"
          : "warn"
        : "idle";
    return {
      result,
      isDuplicate,
      statusText,
      tone,
      prices: prices ? oneOffRowPrices(row, result, prices) : null,
    };
  });
  const priceTotals = prices ? oneOffPriceTotals(rows, results, prices) : null;

  function structureCellClass(rowIndex: number, extra = ""): string {
    const row = rows[rowIndex];
    const active = activeRowId === row.id;
    const changed = changedRowIds?.has(row.id) ?? false;
    const tint = active ? "bg-sky-50" : changed ? "bg-amber-50/60" : "bg-white";
    return `border-b border-r border-slate-300 p-0 ${tint} ${extra}`;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="flex items-center gap-1.5">
          <span className="text-2xs font-medium text-slate-600">
            Openings: {openingCount}
          </span>
          <button
            type="button"
            onClick={() => changeOpeningCount(openingCount - 1)}
            disabled={openingCount <= 1 || lastOpeningHasData}
            title={
              lastOpeningHasData
                ? `Clear the Inv ${openingLetter(openingCount - 1)} row first`
                : "Remove the last opening"
            }
            className="rounded btn-plain px-2 py-0.5 text-2xs font-semibold disabled:opacity-40"
          >
            − Opening
          </button>
          <button
            type="button"
            onClick={() => changeOpeningCount(openingCount + 1)}
            disabled={openingCount >= ONE_OFF_MAX_OPENINGS}
            className="rounded btn-plain px-2 py-0.5 text-2xs font-semibold disabled:opacity-40"
          >
            + Opening
          </button>
        </div>
      </div>

      <div className="max-w-full overflow-x-auto">
        <table
          ref={tableRef}
          className="border-separate border-spacing-0 rounded-lg border border-slate-300 text-left"
          style={{ width: tableWidth, tableLayout: "fixed" }}
        >
          <colgroup>
            <col style={{ width: LABEL_COLUMN_WIDTH }} />
            {rows.map((row) => (
              <col key={row.id} style={{ width: STRUCTURE_COLUMN_PX }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th
                className={`${labelCellClassName} h-9 text-3xs uppercase tracking-wide`}
              >
                #
              </th>
              {rows.map((row, rowIndex) => {
                const active = activeRowId === row.id;
                return (
                  <th
                    key={row.id}
                    onClick={() => onActiveRowChange?.(row.id)}
                    title={
                      active
                        ? "Previewing this structure"
                        : "Click to preview this structure"
                    }
                    className={`h-9 cursor-pointer border-b border-r border-slate-300 px-1 text-left text-xsm font-semibold ${
                      active
                        ? "bg-sky-100 text-sky-800 shadow-[inset_0_3px_0_0_#0369a1]"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                    }`}
                  >
                    {rowIndex + 1}
                    {active ? <span className="ml-1 text-sky-700">◂</span> : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {columns.map((column, colIndex) => {
              const groupRow = column.groupStart ? (
                <tr key={`group-${column.key}`}>
                  <td
                    colSpan={rows.length + 1}
                    className="sticky left-0 h-6 border-b border-slate-300 bg-slate-200 px-2 text-3xs font-bold uppercase tracking-wide text-slate-600"
                  >
                    {column.groupLabel}
                  </td>
                </tr>
              ) : null;
              return (
                <Fragment key={column.key}>
                  {groupRow}
                  <tr>
                    <th scope="row" className={`${labelCellClassName} h-8`}>
                      {column.header}
                    </th>
                    {rows.map((row, rowIndex) => {
                      const value = column.get(row);
                      const duplicateCell =
                        column.key === "structureNumber" &&
                        summaries[rowIndex].isDuplicate;
                      const cellClass = structureCellClass(
                        rowIndex,
                        duplicateCell ? "bg-red-50" : "",
                      );
                      const pick = () => onActiveRowChange?.(row.id);

                      if (column.kind === "select") {
                        const listed = column.options?.(row) ?? [];
                        const selectDisabled = column.disabled?.(row) ?? false;
                        // A greyed-out cell shows nothing, like a text cell.
                        const missing =
                          value === "" && !column.allowBlank && !selectDisabled;
                        // A saved sheet can hold a value no longer offered.
                        const options =
                          value === "" ||
                          listed.some((option) => option.value === value)
                            ? listed
                            : [
                                {
                                  value,
                                  label:
                                    column.key === "template" ||
                                    column.key === "casting" ||
                                    /^casting-\d+$/.test(column.key)
                                      ? "(no longer offered)"
                                      : value,
                                },
                                ...listed,
                              ];
                        const currentLabel =
                          options.find((option) => option.value === value)?.label ??
                          "";
                        // Keyed so the dropdown keeps the cursor when its cell
                        // switches between one line and two.
                        const select = (
                          <select
                            key="select"
                            value={value}
                            disabled={selectDisabled}
                            data-grid-row={rowIndex}
                            data-grid-col={colIndex}
                            title={
                              selectDisabled
                                ? (column.disabledTitle ?? "Set by the template")
                                : currentLabel || undefined
                            }
                            style={column.wrap ? { opacity: 0 } : undefined}
                            onChange={(event) =>
                              patchCell(rowIndex, column, event.target.value)
                            }
                            onKeyDown={(event) =>
                              handleKeyDown(event, rowIndex, colIndex)
                            }
                            className={
                              column.wrap
                                ? "absolute inset-0 h-full w-full cursor-pointer focus:outline-none"
                                : `${cellInputClassName} cursor-pointer pr-0 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 disabled:opacity-100 ${missing ? "bg-amber-50 text-amber-800" : ""}`
                            }
                          >
                            {missing ? <option value="">— pick —</option> : null}
                            {selectDisabled && value === "" ? (
                              <option value="" />
                            ) : null}
                            {options.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        );
                        if (column.wrap) {
                          // Native dropdowns can't wrap, so a two-line label
                          // sits under a transparent select that takes the
                          // clicks and keys.
                          return (
                            <td
                              key={row.id}
                              className={`${cellClass} relative focus-within:ring-2 focus-within:ring-inset focus-within:ring-sky-500`}
                              onFocusCapture={pick}
                              onClick={pick}
                            >
                              <div
                                key="label"
                                className="flex h-11 items-start gap-0.5 px-1 py-1"
                              >
                                <span
                                  className={`line-clamp-2 min-w-0 flex-1 break-words text-2xs leading-[1.25] ${missing ? "text-amber-800" : "text-slate-900"}`}
                                >
                                  {currentLabel || "— pick —"}
                                </span>
                                <span aria-hidden="true" className="mt-0.5 text-4xs text-slate-400">
                                  ▼
                                </span>
                              </div>
                              {select}
                            </td>
                          );
                        }
                        return (
                          <td
                            key={row.id}
                            className={cellClass}
                            onFocusCapture={pick}
                            onClick={pick}
                          >
                            {select}
                          </td>
                        );
                      }
                      const disabled = column.disabled?.(row) ?? false;
                      return (
                        <td
                          key={row.id}
                          className={cellClass}
                          title={
                            disabled ? undefined : column.titleFor?.(row) || undefined
                          }
                          onFocusCapture={pick}
                          onClick={pick}
                        >
                          <input
                            type="text"
                            inputMode={column.numeric ? "decimal" : undefined}
                            value={disabled ? "" : value}
                            disabled={disabled}
                            placeholder={
                              disabled
                                ? undefined
                                : (column.placeholderFor?.(row) ?? column.placeholder)
                            }
                            data-grid-row={rowIndex}
                            data-grid-col={colIndex}
                            onChange={(event) =>
                              patchCell(rowIndex, column, event.target.value)
                            }
                            onKeyDown={(event) =>
                              handleKeyDown(event, rowIndex, colIndex)
                            }
                            onPaste={(event) =>
                              handlePaste(event, rowIndex, colIndex)
                            }
                            onBlur={() => roundCell(rowIndex, column)}
                            className={`${cellInputClassName} disabled:cursor-not-allowed disabled:bg-slate-100 ${column.numeric ? "tabular-nums" : ""}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                </Fragment>
              );
            })}

            {/* Sets the calculated rows apart from the last inlet's cells. */}
            <tr aria-hidden="true">
              <td
                colSpan={rows.length + 1}
                className="sticky left-0 h-6 border-b border-slate-300 bg-slate-200"
              />
            </tr>
            <tr>
              <th scope="row" className={`${labelCellClassName} h-8`}>
                Wall Ht
              </th>
              {rows.map((row, rowIndex) => {
                // A wall moved by hand stands out from a calculated one.
                const adjust = row.wallHeightAdjustInches ?? 0;
                return (
                  <td
                    key={row.id}
                    onClick={() => onActiveRowChange?.(row.id)}
                    title={
                      adjust !== 0
                        ? `Moved ${formatWallHeightAdjust(adjust)} by hand`
                        : undefined
                    }
                    className={`${structureCellClass(rowIndex)} h-8 whitespace-nowrap px-1 text-xsm tabular-nums ${
                      adjust !== 0
                        ? "font-bold text-sky-700"
                        : "font-medium text-slate-900"
                    }`}
                  >
                    {summaries[rowIndex].result?.wallHeightFeet != null
                      ? `${summaries[rowIndex].result?.wallHeightFeet?.toFixed(2)}'`
                      : "—"}
                  </td>
                );
              })}
            </tr>
            <tr>
              <th scope="row" className={`${labelCellClassName} h-8`}>
                Wall ± 6&quot;
              </th>
              {rows.map((row, rowIndex) => {
                const adjust = row.wallHeightAdjustInches ?? 0;
                const { result } = summaries[rowIndex];
                const { canRaise, canLower } = wallHeightArrowState(row, result);
                const calculated = result?.wallHeightFeet != null;
                const arrowClassName =
                  "flex w-[21px] shrink-0 items-center justify-center bg-slate-100 text-slate-700 hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-slate-100";
                return (
                  <td
                    key={row.id}
                    onClick={() => onActiveRowChange?.(row.id)}
                    className={`${structureCellClass(rowIndex)} h-8`}
                  >
                    <div className="flex h-8 items-stretch">
                      <button
                        type="button"
                        onClick={() => stepWallHeight(rowIndex, -1)}
                        disabled={!canLower}
                        aria-label={`Lower the wall 6 inches on structure ${rowIndex + 1}`}
                        title={
                          canLower
                            ? 'Lower the wall 6"'
                            : calculated
                              ? "The wall cannot go any lower"
                              : "Enter the rim and inverts first"
                        }
                        className={`${arrowClassName} border-r border-slate-200`}
                      >
                        <svg
                          aria-hidden="true"
                          width="11"
                          height="11"
                          viewBox="0 0 12 12"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M2 4 L6 8.5 L10 4" />
                        </svg>
                      </button>
                      <span className="flex min-w-0 flex-1 items-center justify-center text-3xs font-bold tabular-nums text-sky-700">
                        {formatWallHeightAdjust(adjust)}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepWallHeight(rowIndex, 1)}
                        disabled={!canRaise}
                        aria-label={`Raise the wall 6 inches on structure ${rowIndex + 1}`}
                        title={
                          canRaise
                            ? 'Raise the wall 6"'
                            : calculated
                              ? "No brick left to raise the wall into"
                              : "Enter the rim and inverts first"
                        }
                        className={`${arrowClassName} border-l border-slate-200`}
                      >
                        <svg
                          aria-hidden="true"
                          width="11"
                          height="11"
                          viewBox="0 0 12 12"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M2 8 L6 3.5 L10 8" />
                        </svg>
                      </button>
                    </div>
                  </td>
                );
              })}
            </tr>
            {isCircular ? null : (
              <tr>
                <th scope="row" className={`${labelCellClassName} h-11`}>
                  Steps
                </th>
                {rows.map((row, rowIndex) => {
                  const steps = normalizeRectStepsPosition(row.stepsPosition);
                  const label = steps ? RECT_STEPS_POSITION_LABELS[steps] : "";
                  return (
                    <td
                      key={row.id}
                      onClick={() => onActiveRowChange?.(row.id)}
                      className={`${structureCellClass(rowIndex)} relative focus-within:ring-2 focus-within:ring-inset focus-within:ring-sky-500`}
                    >
                      {/* Native dropdowns can't wrap, so the two-line label
                          sits under a transparent select, like Template. */}
                      <div className="flex h-11 items-start gap-0.5 px-1 py-1">
                        <span
                          className={`line-clamp-2 min-w-0 flex-1 break-words text-2xs leading-[1.25] ${steps ? "text-slate-900" : "text-slate-400"}`}
                        >
                          {label || "None"}
                        </span>
                        <span aria-hidden="true" className="mt-0.5 text-4xs text-slate-400">
                          ▼
                        </span>
                      </div>
                      <select
                        value={steps ?? ""}
                        aria-label={`Steps on structure ${rowIndex + 1}`}
                        title={
                          label
                            ? `Steps: ${label}`
                            : "Where the steps go on this structure"
                        }
                        style={{ opacity: 0 }}
                        onChange={(event) => setSteps(rowIndex, event.target.value)}
                        className="absolute inset-0 h-full w-full cursor-pointer focus:outline-none"
                      >
                        <option value="">None</option>
                        {RECT_STEPS_POSITION_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            )}
            {prices ? (
              <>
                <tr data-quick-build-price-row="structure">
                  <th scope="row" className={`${labelCellClassName} h-8`}>
                    Price $
                  </th>
                  {rows.map((row, rowIndex) => {
                    const rowPrices = summaries[rowIndex].prices;
                    const amount = rowPrices?.structure ?? null;
                    const unpriced = rowPrices?.structureUnpriced ?? false;
                    return (
                      <td
                        key={row.id}
                        onClick={() => onActiveRowChange?.(row.id)}
                        title={
                          amount != null
                            ? `${formatOneOffPrice(amount)} for the structure, without its casting`
                            : unpriced
                              ? "The price list has no price for this structure"
                              : "Shows once the structure calculates"
                        }
                        className={`${structureCellClass(rowIndex)} h-8 overflow-hidden whitespace-nowrap px-1 text-2xs font-semibold tabular-nums ${
                          unpriced ? "text-amber-700" : "text-slate-900"
                        }`}
                      >
                        {amount != null
                          ? formatOneOffPrice(amount).slice(1)
                          : unpriced
                            ? "No price"
                            : "—"}
                      </td>
                    );
                  })}
                </tr>
                <tr data-quick-build-price-row="casting">
                  <th scope="row" className={`${labelCellClassName} h-8`}>
                    Casting $
                  </th>
                  {rows.map((row, rowIndex) => {
                    const rowPrices = summaries[rowIndex].prices;
                    const amount = rowPrices?.casting ?? null;
                    const unpriced = rowPrices?.castingUnpriced ?? false;
                    const byOthers = rowPrices?.castingByOthers ?? false;
                    return (
                      <td
                        key={row.id}
                        onClick={() => onActiveRowChange?.(row.id)}
                        title={
                          byOthers
                            ? "Casting by others: not on the quote"
                            : amount != null
                              ? (rowPrices?.castingCount ?? 1) > 1
                                ? `${formatOneOffPrice(amount)} list price for the ${rowPrices?.castingCount} castings we supply`
                                : `${formatOneOffPrice(amount)} list price for the casting`
                              : unpriced
                                ? "The price list has no price for a casting on this structure"
                                : "Pick a casting"
                        }
                        className={`${structureCellClass(rowIndex)} h-8 overflow-hidden whitespace-nowrap px-1 text-2xs font-semibold tabular-nums ${
                          unpriced ? "text-amber-700" : "text-slate-900"
                        }`}
                      >
                        {byOthers
                          ? "Others"
                          : amount != null
                            ? formatOneOffPrice(amount).slice(1)
                            : unpriced
                              ? "No price"
                              : "—"}
                      </td>
                    );
                  })}
                </tr>
              </>
            ) : null}
            <tr>
              <th scope="row" className={`${labelCellClassName} h-8`}>
                Status
              </th>
              {rows.map((row, rowIndex) => {
                const { statusText, tone } = summaries[rowIndex];
                const dot =
                  tone === "ok"
                    ? "bg-emerald-500"
                    : tone === "warn"
                      ? "bg-amber-500"
                      : tone === "error"
                        ? "bg-red-500"
                        : "bg-slate-300";
                const text =
                  tone === "ok"
                    ? "text-emerald-700"
                    : tone === "warn"
                      ? "text-amber-700"
                      : tone === "error"
                        ? "text-red-600"
                        : "text-slate-500";
                return (
                  <td
                    key={row.id}
                    onClick={() => onActiveRowChange?.(row.id)}
                    title={statusText}
                    className={`${structureCellClass(rowIndex)} h-8 px-1 ${text}`}
                  >
                    <span className="flex items-center gap-1 overflow-hidden">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
                      <span className="truncate text-2xs font-semibold">
                        {statusText || "—"}
                      </span>
                    </span>
                  </td>
                );
              })}
            </tr>
            {editMode ? null : (
              <tr>
                <th scope="row" className={`${labelCellClassName} h-8`} />
                {rows.map((row, rowIndex) => (
                  <td
                    key={row.id}
                    className={`${structureCellClass(rowIndex)} h-8 whitespace-nowrap px-1`}
                  >
                    <button
                      type="button"
                      onClick={() => duplicateRow(rowIndex)}
                      title="Copy this structure to a new column"
                      className="mr-1.5 text-2xs font-semibold text-slate-500 hover:text-slate-900"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeRow(rowIndex)}
                      data-quick-build-remove-structure={row.structureNumber}
                      aria-label={`Remove ${row.structureNumber.trim() || `structure ${rowIndex + 1}`}`}
                      title="Remove this structure"
                      className="text-2xs font-semibold text-red-600 hover:text-red-800"
                    >
                      ✕
                    </button>
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {prices && priceTotals ? (
        <div
          data-quick-build-price-total
          className="inline-flex max-w-full flex-wrap items-baseline gap-x-4 gap-y-1 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
        >
          <span>
            Structures{" "}
            <span className="font-semibold tabular-nums text-slate-900">
              {formatOneOffPrice(priceTotals.structures)}
            </span>
          </span>
          <span>
            Castings{" "}
            <span className="font-semibold tabular-nums text-slate-900">
              {formatOneOffPrice(priceTotals.castings)}
            </span>
          </span>
          <span className="text-sm font-semibold text-slate-900">
            Total{" "}
            <span className="tabular-nums">
              {formatOneOffPrice(priceTotals.total)}
            </span>
          </span>
          <span className="text-2xs text-slate-500">
            {priceTotals.waiting > 0
              ? `${priceTotals.counted} of ${rows.length} structures counted, the rest do not calculate yet. `
              : ""}
            {priceTotals.unpriced > 0
              ? `${priceTotals.unpriced} with no price on the list. `
              : ""}
            List prices
            {prices.priceListName ? ` from ${prices.priceListName}` : ""}, before
            any discount on the quote.
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {editMode ? null : (
          <button
            type="button"
            onClick={addRow}
            disabled={rows.length >= ONE_OFF_MAX_ROWS}
            className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-2xs font-semibold text-slate-600 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-40"
          >
            + Add structure
          </button>
        )}
        <button
          type="button"
          data-quick-build-add-casting-row
          onClick={() => setAddedCastingSlots(extraCastingSlots + 1)}
          disabled={extraCastingSlots >= MAX_STRUCTURE_CASTINGS - 1}
          title="Adds a row for one more casting on a structure, like the second casting of a grease trap"
          className="rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-2xs font-semibold text-slate-600 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-40"
        >
          + Casting row
        </button>
      </div>
    </div>
  );
}
