// A structure line that came from one of the old workbooks, opened in Quick
// Build. The workbook buttons are gone from the quote page, so this is how
// such a structure is changed: its numbers fill a Quick Build row, and
// saving that row puts a drill sheet on the job and a Quick Build line in
// the old line's place.
//
// Pure, so the rules are unit-testable.

import {
  ONE_OFF_MAX_OPENINGS,
  ONE_OFF_MAX_ROWS,
  createEmptySection,
  createOpeningCell,
  nextFreeStructureNumber,
  openingCountForRows,
  specialFromSavedOpening,
  wallRunInchesFor,
  type OneOffOpeningCell,
  type OneOffRectOptions,
  type OneOffRow,
  type OneOffSection,
  type OneOffShape,
} from "@/lib/quotes/one-off-drill-sheets";
import { joinNames } from "@/lib/quotes/quote-from-sheets";
import type { RectQuoteStructureConfig } from "@/lib/quotes/rect-structure-workbook";
import { isSavedSheetLine } from "@/lib/quotes/saved-sheet-line";
import {
  createRowId,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

/**
 * A structure line built in the Circular or Rectangular Workbook: it carries
 * the workbook's numbers and has no drill sheet on the job.
 */
export function isWorkbookStructureLine(line: EditableQuoteLineItem): boolean {
  return (
    line.type === "CONFIGURABLE_STRUCTURE" &&
    !isSavedSheetLine(line) &&
    (line.structureConfig != null || line.rectStructureConfig != null)
  );
}

export type WorkbookLineSeed = {
  /** The quote line the rows were made from. */
  lineId: string;
  /** That line's structure number, as typed on it. */
  structureNumber: string;
  shape: OneOffShape;
  /** The grids as Quick Build opens with them; one of them has the rows. */
  circular: OneOffSection;
  rect: OneOffSection;
  /** The structure numbers of the rows, in order. */
  rowNumbers: string[];
  /** What has to be typed or checked before saving, in plain words. */
  notes: string[];
};

type Penetration = { pipeMaterial: string; pipeSizeInches: number; qty: number };

function elevation(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "";
}

function feet(value: number): string {
  return Number.isFinite(value) && value > 0 ? String(value) : "";
}

function wholeQty(line: EditableQuoteLineItem): number {
  const parsed = Math.floor(Number(line.qty));
  return Number.isFinite(parsed) && parsed > 1
    ? Math.min(parsed, ONE_OFF_MAX_ROWS)
    : 1;
}

/** "MH-" from "MH-12"; a number with no digits at its end gets a dash. */
function numberPrefix(structureNumber: string): string {
  const match = /^(.*?)(\d+)$/.exec(structureNumber);
  if (match) {
    return match[1];
  }
  return structureNumber ? `${structureNumber}-` : "";
}

/**
 * The numbers of the rows: the line keeps its own, and the others of a line
 * that stood for several alike take the next free numbers after it.
 */
function rowNumbers(
  structureNumber: string,
  count: number,
  takenNumbers: string[],
): string[] {
  const numbers = [structureNumber];
  const prefix = numberPrefix(structureNumber);
  while (numbers.length < count) {
    const next = nextFreeStructureNumber(prefix, [...takenNumbers, ...numbers]);
    numbers.push(`${prefix}${next}`);
  }
  return numbers;
}

/** One inlet per pipe of a structure priced from pipe counts, inverts blank. */
function cellsFromPenetrations(
  penetrations: Penetration[],
): OneOffOpeningCell[] {
  const cells: OneOffOpeningCell[] = [];
  for (const penetration of penetrations) {
    const count = Math.max(1, Math.floor(penetration.qty));
    for (let index = 0; index < count; index += 1) {
      if (cells.length >= ONE_OFF_MAX_OPENINGS) {
        return cells;
      }
      cells.push(
        createOpeningCell(
          cells.length,
          penetration.pipeMaterial.trim(),
          String(penetration.pipeSizeInches),
        ),
      );
    }
  }
  return cells;
}

function pipeCount(penetrations: Penetration[]): number {
  return penetrations.reduce(
    (total, penetration) => total + Math.max(1, Math.floor(penetration.qty)),
    0,
  );
}

function pipesInWords(penetrations: Penetration[]): string {
  return joinNames(
    penetrations.map(
      (penetration) =>
        `${Math.max(1, Math.floor(penetration.qty))} × ${penetration.pipeSizeInches}" ${penetration.pipeMaterial.trim()}`.trim(),
    ),
  );
}

/** The note for a structure the workbook priced without each pipe's invert. */
function quoteOnlyNote(
  structureNumber: string,
  config: { rimElevation: number; lowInvertElevation: number },
  penetrations: Penetration[],
): string {
  const label = structureNumber || "This structure";
  const pipes = penetrations.length > 0 ? pipesInWords(penetrations) : "";
  const from = `rim ${elevation(config.rimElevation)}, low invert ${elevation(config.lowInvertElevation)}${pipes ? ` and ${pipes}` : ""}`;
  const tooMany =
    pipeCount(penetrations) > ONE_OFF_MAX_OPENINGS
      ? ` Quick Build takes ${ONE_OFF_MAX_OPENINGS} pipes on a structure, so only the first ${ONE_OFF_MAX_OPENINGS} are here.`
      : "";
  return `${label} was priced from ${from}. Type each pipe's invert to finish it: a pipe with no invert is left off.${tooMany}`;
}

function firstPipe(cells: OneOffOpeningCell[]): {
  pipeType: string;
  pipeSize: string;
} {
  const cell = cells.find((entry) => entry.pipeType !== "");
  return { pipeType: cell?.pipeType ?? "", pipeSize: cell?.pipeSize ?? "" };
}

function castingFields(
  config: QuoteStructureConfig | RectQuoteStructureConfig,
): Pick<OneOffRow, "castingProductId" | "castingByOthers" | "extraCastings"> {
  return {
    castingProductId: config.castingProductId ?? "",
    ...(config.castingByOthers ? { castingByOthers: true } : {}),
    ...((config.extraCastings?.length ?? 0) > 0
      ? { extraCastings: config.extraCastings }
      : {}),
  };
}

function circularRow(
  config: QuoteStructureConfig,
  structureNumber: string,
): { row: OneOffRow; quoteOnly: boolean; penetrations: Penetration[] } {
  const detailed = (config.openings ?? []).slice(0, ONE_OFF_MAX_OPENINGS);
  const quoteOnly = config.detailLevel !== "DRILL_SHEET" || detailed.length === 0;
  const penetrations: Penetration[] =
    (config.penetrations?.length ?? 0) > 0
      ? (config.penetrations ?? [])
      : config.pipeMaterial && config.pipeSizeInches
        ? [
            {
              pipeMaterial: config.pipeMaterial,
              pipeSizeInches: config.pipeSizeInches,
              qty: Math.max(1, config.bootCount || 1),
            },
          ]
        : [];
  const openings = quoteOnly
    ? cellsFromPenetrations(penetrations)
    : detailed.map((opening, index) => ({
        ...createOpeningCell(index),
        invert: elevation(opening.invertElevation),
        pipeType: (opening.pipeMaterial ?? config.pipeMaterial ?? "").trim(),
        pipeSize: String(opening.pipeSizeInches ?? config.pipeSizeInches ?? ""),
        angle:
          opening.angleDegrees != null
            ? String(opening.angleDegrees)
            : createOpeningCell(index).angle,
      }));
  const pipe = firstPipe(openings);
  return {
    quoteOnly,
    penetrations,
    row: {
      id: createRowId(),
      structureNumber,
      templateId: config.templateId,
      diameterFeet: feet(config.diameterFeet),
      ...castingFields(config),
      pipeType: pipe.pipeType || (config.pipeMaterial ?? "").trim(),
      pipeSize:
        pipe.pipeSize ||
        (config.pipeSizeInches != null ? String(config.pipeSizeInches) : ""),
      rimElevation: elevation(config.rimElevation),
      openings,
      ...(config.wallHeightAdjustInches
        ? { wallHeightAdjustInches: config.wallHeightAdjustInches }
        : {}),
    },
  };
}

function rectRow(
  config: RectQuoteStructureConfig,
  structureNumber: string,
  openingSizes: OneOffRectOptions["openingSizes"],
): { row: OneOffRow; quoteOnly: boolean; penetrations: Penetration[] } {
  const insideLengthFeet = feet(config.insideLengthFeet);
  const insideWidthFeet = feet(config.insideWidthFeet);
  const detailed = config.openings.slice(0, ONE_OFF_MAX_OPENINGS);
  const quoteOnly = config.detailLevel !== "FULL" || detailed.length === 0;
  const penetrations = config.penetrations ?? [];
  const openings = quoteOnly
    ? cellsFromPenetrations(penetrations)
    : detailed.map((opening, index) => {
        const pipeMaterial = (opening.pipeMaterial ?? "").trim();
        const pipeSizeInches =
          opening.pipeSizeInches != null ? String(opening.pipeSizeInches) : "";
        return {
          ...createOpeningCell(index),
          invert: elevation(opening.invertElevation),
          pipeType: pipeMaterial,
          pipeSize: pipeSizeInches,
          wall: opening.wall,
          ...specialFromSavedOpening(
            {
              pipeMaterial,
              pipeSizeInches,
              placement: opening.placement ?? "CENTERED",
              offsetInches:
                opening.offsetInches != null ? String(opening.offsetInches) : "",
              widthOverrideInches:
                opening.widthOverrideInches != null
                  ? String(opening.widthOverrideInches)
                  : "",
            },
            opening.wall,
            openingSizes,
            wallRunInchesFor(opening.wall, insideLengthFeet, insideWidthFeet),
          ),
        };
      });
  const pipe = firstPipe(openings);
  return {
    quoteOnly,
    penetrations,
    row: {
      id: createRowId(),
      structureNumber,
      templateId: config.templateId,
      diameterFeet: "",
      ...castingFields(config),
      pipeType: pipe.pipeType,
      pipeSize: pipe.pipeSize,
      rimElevation: elevation(config.rimElevation),
      openings,
      ...(config.wallHeightAdjustInches
        ? { wallHeightAdjustInches: config.wallHeightAdjustInches }
        : {}),
      ...(config.stepsPosition ? { stepsPosition: config.stepsPosition } : {}),
      // The size quoted, not the template's first size.
      ...(insideLengthFeet && insideWidthFeet
        ? { insideLengthFeet, insideWidthFeet }
        : {}),
    },
  };
}

function padOpenings(row: OneOffRow, openingCount: number): OneOffRow {
  return {
    ...row,
    openings: Array.from(
      { length: openingCount },
      (_, index) =>
        row.openings[index] ??
        createOpeningCell(index, row.pipeType, row.pipeSize),
    ),
  };
}

/**
 * The Quick Build grids for one old workbook line: one row per structure the
 * line stood for, filled with everything the workbook knew. Null when the
 * line is not a workbook structure.
 */
export function quickBuildSeedForLine(
  line: EditableQuoteLineItem,
  options: {
    /** Structure numbers already used on the job and on the quote. */
    takenNumbers: string[];
    rectOpeningSizes: OneOffRectOptions["openingSizes"];
  },
): WorkbookLineSeed | null {
  if (!isWorkbookStructureLine(line)) {
    return null;
  }
  const structureNumber = line.item.trim();
  const count = wholeQty(line);
  const numbers = rowNumbers(structureNumber, count, options.takenNumbers);
  const shape: OneOffShape = line.rectStructureConfig
    ? "RECTANGULAR"
    : "CIRCULAR";

  const built = numbers.map((number) =>
    line.rectStructureConfig
      ? rectRow(line.rectStructureConfig, number, options.rectOpeningSizes)
      : circularRow(line.structureConfig as QuoteStructureConfig, number),
  );
  const openingCount = openingCountForRows(built.map((entry) => entry.row));
  const rows = built.map((entry) => padOpenings(entry.row, openingCount));
  const first = rows[0];

  const section: OneOffSection = {
    setup: {
      ...createEmptySection(shape).setup,
      templateId: first.templateId,
      diameterFeet: first.diameterFeet,
      castingProductId: first.castingProductId,
      ...(first.extraCastings ? { extraCastings: first.extraCastings } : {}),
      pipeType: first.pipeType,
      pipeSize: first.pipeSize,
      quantity: String(rows.length),
      prefix: numberPrefix(structureNumber),
      startNumber: "",
    },
    rows,
    openingCount,
  };
  const emptyOther = (other: OneOffShape): OneOffSection => {
    const empty = createEmptySection(other);
    return { ...empty, setup: { ...empty.setup, startNumber: "" } };
  };

  const notes: string[] = [];
  if (built[0].quoteOnly) {
    notes.push(
      quoteOnlyNote(
        count > 1 ? "Each one" : structureNumber,
        (line.rectStructureConfig ?? line.structureConfig) as {
          rimElevation: number;
          lowInvertElevation: number;
        },
        built[0].penetrations,
      ),
    );
  }
  if (count > 1) {
    notes.push(
      `This line stood for ${count} alike. Quick Build has one row for each, so they are numbered ${joinNames(numbers)}: change a number here if it is not the one you want.`,
    );
  }

  return {
    lineId: line.id,
    structureNumber,
    shape,
    circular: shape === "CIRCULAR" ? section : emptyOther("CIRCULAR"),
    rect: shape === "RECTANGULAR" ? section : emptyOther("RECTANGULAR"),
    rowNumbers: numbers,
    notes,
  };
}
