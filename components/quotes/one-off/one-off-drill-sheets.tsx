"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { saveJobQuickBuild } from "@/app/quotes/job-quick-build-actions";
import {
  createOneOffDrillSheets,
  type OneOffCreatedSheet,
  type OneOffCreateInput,
} from "@/app/quotes/one-off-actions";
import { OneOffGrid, OneOffGridHint } from "@/components/quotes/one-off/one-off-grid";
import { BehindSheetsNotice } from "@/components/quotes/one-off/behind-sheets-notice";
import { OneOffJobSaveBar } from "@/components/quotes/one-off/one-off-job-save-bar";
import { OneOffLeaveDialog } from "@/components/quotes/one-off/one-off-leave-dialog";
import { OneOffSetupPanel } from "@/components/quotes/one-off/one-off-setup-panel";
import {
  mergeChangedSheets,
  saveMergedSheets,
  toSheetBaseline,
} from "@/components/quotes/one-off/saved-sheets-save";
import {
  OneOffSheetPreview,
  oneOffPreviewPaneClassName,
  oneOffSplitClassName,
} from "@/components/quotes/one-off/one-off-sheet-preview";
import { describeActionFailure, isActionError } from "@/lib/action-result";
import { localTodayInput } from "@/lib/date-only";
import { useLeaveGuard } from "@/lib/hooks/use-leave-guard";
import { useUnsavedChangesWarning } from "@/lib/hooks/use-unsaved-changes-warning";
import { navigateAfterAction } from "@/lib/reload-after-action";
import {
  awaitingNumberKey,
  awaitingSheetsSentences,
  awaitingSheetsStatus,
} from "@/lib/quotes/awaiting-sheets";
import {
  isQuickBuildStarted,
  jobQuickBuildState,
  rowIsQuotable,
  startFromLastSheet,
  withShapes,
  withoutCreatedStructures,
  type JobQuickBuildSaved,
} from "@/lib/quotes/job-quick-build";
import type { OneOffEditData } from "@/lib/quotes/one-off-edit";
import {
  jobQuickBuildLinks,
  quoteFromQuickBuildHref,
} from "@/lib/quotes/quick-build-links";
import {
  serializeOneOffDraftState,
  type OneOffDraftState,
  type OneOffJobDetails,
} from "@/lib/quotes/one-off-draft";
import {
  buildRowsFromSetup,
  circularPipeTypeChoices,
  computeCircularOneOffRow,
  computeRectOneOffRow,
  createEmptySection,
  findDuplicateStructureNumbers,
  isRowChanged,
  missingSetupFields,
  withTemplateDiameter,
  nextFreeStructureNumber,
  openingCountForRows,
  rectPipeTypeChoices,
  resizeRowOpenings,
  rowMakesSheet,
  type OneOffCircularOptions,
  type OneOffRectOptions,
  type OneOffRow,
  type OneOffRowResult,
  type OneOffSection,
  type OneOffShape,
  type OneOffShapeChoice,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  addOneOffPriceTotals,
  formatOneOffPrice,
  oneOffPriceTotals,
  type OneOffPrices,
  type QuotedPrice,
} from "@/lib/quotes/one-off-prices";
import { selectedClassName, selectedMutedTextClassName } from "@/lib/selected-styles";

type OneOffDrillSheetsProps = {
  circularOptions: OneOffCircularOptions;
  rectOptions: OneOffRectOptions;
  /** The job every structure here belongs to. */
  job: OneOffJobDetails;
  /**
   * The job's own Quick Build as it was last saved, on the job's Quick Build
   * tab: the grids open with it and are saved back to the job. Not used on
   * top of the quote form.
   */
  saved?: JobQuickBuildSaved | null;
  /**
   * The drill sheets the job already has, on the job's Quick Build tab: they
   * stand in the same grids, left of the structures that are not drill
   * sheets yet, and a change to one is saved on the sheet. Not used on top
   * of the quote form.
   */
  sheets?: OneOffEditData | null;
  /**
   * Set when the screen is open on top of the quote form (its Quick Build
   * button): the sheets are saved on the job and then put on that quote, and
   * the page never leaves the quote. Nothing is kept in the job's Quick
   * Build from there.
   */
  forQuote?: OneOffForQuote | null;
  /**
   * Set for an account that may see quote prices: the grids show each
   * structure's price, its casting's price and the totals.
   */
  prices?: OneOffPrices | null;
  /**
   * Rows the screen opens with, already built (an old workbook structure
   * line of the quote, opened in Quick Build). Read once, when it mounts.
   */
  initial?: OneOffInitialGrids | null;
};

/** The grids a Quick Build screen can open with instead of an empty setup. */
export type OneOffInitialGrids = {
  shapeChoice: OneOffShapeChoice;
  circular: OneOffSection;
  rect: OneOffSection;
};

export type OneOffForQuote = {
  /** Where the Save and Add to Quote button is drawn (the bar on top). */
  actionsSlot: HTMLElement | null;
  /**
   * Sheets were saved on the job: put them on the quote. `complete` is false
   * when some rows could not be saved and stay in the grid to be fixed.
   */
  onSheetsSaved: (
    sheets: OneOffCreatedSheet[],
    complete: boolean,
  ) => void | Promise<void>;
  /** Whether rows are typed that would be lost by going back. */
  onUnsavedChange?: (unsaved: boolean) => void;
};

/**
 * A section with nothing typed. Start # is left blank so the rows are
 * numbered after the structures the job already has (the box shows that
 * number as its hint); a typed Start # still wins.
 */
function emptySection(shape: OneOffShape): OneOffSection {
  const section = createEmptySection(shape);
  return { ...section, setup: { ...section.setup, startNumber: "" } };
}

function numberKey(value: string): string {
  return value.trim().toLowerCase();
}

/** The same structures in the same order (each one the very same object). */
function sameRows(a: OneOffRow[], b: OneOffRow[]): boolean {
  return a.length === b.length && a.every((row, index) => row === b[index]);
}

/**
 * How a shape's grid opens when the job has drill sheets of that shape: one
 * opening count for the sheets and the structures not yet sheets.
 */
function openWithSheets(
  section: OneOffSection,
  sheetRows: OneOffRow[],
): { section: OneOffSection; sheetRows: OneOffRow[] } {
  if (sheetRows.length === 0) {
    return { section, sheetRows };
  }
  const openingCount = Math.max(
    section.openingCount,
    openingCountForRows(sheetRows),
  );
  return {
    section:
      openingCount === section.openingCount
        ? section
        : {
            ...section,
            openingCount,
            rows: section.rows
              ? resizeRowOpenings(section.rows, openingCount)
              : null,
          },
    sheetRows: resizeRowOpenings(sheetRows, openingCount),
  };
}

/** What a save of the changed drill sheets did. */
type SheetSaveReport = {
  saved: number;
  notSaved: number;
  /** A save that was refused as a whole. */
  error: string | null;
};

function sheetsText(count: number): string {
  return `${count} drill sheet${count === 1 ? "" : "s"}`;
}

/** What to tell about drill sheet changes that were not saved; null if none. */
function sheetProblemText(report: SheetSaveReport): string | null {
  if (report.error) {
    return `The drill sheet changes were not saved: ${report.error}`;
  }
  if (report.notSaved > 0) {
    return `${report.notSaved === 1 ? "1 changed drill sheet was" : `${report.notSaved} changed drill sheets were`} not saved (see Status in the grid).`;
  }
  return null;
}

const SHAPE_CHOICES: { value: OneOffShapeChoice; title: string; description: string }[] = [
  { value: "CIRCULAR", title: "Circular", description: "Manholes and round structures" },
  { value: "RECTANGULAR", title: "Rectangular", description: "Catch basins and boxes" },
  { value: "BOTH", title: "Both", description: "Both grids on this page" },
];

function StepCard({
  number,
  title,
  summary,
  open,
  onEdit,
  children,
}: {
  number: number;
  title: string;
  /** Shown instead of the body when the step is collapsed. */
  summary?: string;
  open: boolean;
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
              open ? "bg-charcoal text-white" : "bg-emerald-100 text-emerald-800"
            }`}
          >
            {open ? number : "✓"}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            {!open && summary ? (
              <p className="truncate text-xs text-slate-500">{summary}</p>
            ) : null}
          </div>
        </div>
        {!open && onEdit ? (
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md btn-plain px-2 py-1 text-2xs font-semibold"
          >
            Change
          </button>
        ) : null}
      </div>
      {open ? <div className="p-4">{children}</div> : null}
    </section>
  );
}

/**
 * Quick Build for one job: pick circular/rectangular/both and fill the
 * spreadsheet-style grids. On the job's Quick Build tab the grids are kept on
 * the job: Ready for Quote marks the structures that price, and Create Drill
 * Sheets makes the sheets for the ones with their full rim and inverts, which
 * then leave the grid. On top of the quote form the same grids save their
 * sheets straight onto that quote.
 */
export function OneOffDrillSheets({
  circularOptions,
  rectOptions,
  job: givenJob,
  saved = null,
  sheets = null,
  forQuote = null,
  prices = null,
  initial = null,
}: OneOffDrillSheetsProps) {
  /** On the job's tab the grids are the job's own and are saved on it. */
  const keepsOnJob = forQuote == null;
  const links = useMemo(() => jobQuickBuildLinks(givenJob.id), [givenJob.id]);
  // Kept in state so the numbers taken on the job can grow as sheets are made.
  const [job, setJob] = useState(givenJob);
  const opening = keepsOnJob ? (saved?.state ?? initial) : initial;
  /** The job's drill sheets, shown in the same grids (the job's tab only). */
  const sheetData = keepsOnJob ? sheets : null;
  // Read once: how each grid opens, with its drill sheets beside the
  // structures that are not drill sheets yet.
  const [start] = useState(() => ({
    CIRCULAR: openWithSheets(
      opening?.circular ?? emptySection("CIRCULAR"),
      (sheetData?.circular ?? []).map((sheet) => sheet.row),
    ),
    RECTANGULAR: openWithSheets(
      opening?.rect ?? emptySection("RECTANGULAR"),
      (sheetData?.rect ?? []).map((sheet) => sheet.row),
    ),
  }));
  const [shapeChoice, setShapeChoice] = useState<OneOffShapeChoice | null>(
    () => opening?.shapeChoice ?? null,
  );
  const [circular, setCircular] = useState<OneOffSection>(
    () => start.CIRCULAR.section,
  );
  const [rect, setRect] = useState<OneOffSection>(
    () => start.RECTANGULAR.section,
  );
  /** The job's drill sheets as the grids show them, changes and all. */
  const [sheetRows, setSheetRows] = useState<Record<OneOffShape, OneOffRow[]>>(
    () => ({
      CIRCULAR: start.CIRCULAR.sheetRows,
      RECTANGULAR: start.RECTANGULAR.sheetRows,
    }),
  );
  /** Each drill sheet as it was loaded or last saved. */
  const [circularBaseline, setCircularBaseline] = useState(() =>
    toSheetBaseline(sheetData?.circular ?? []),
  );
  const [rectBaseline, setRectBaseline] = useState(() =>
    toSheetBaseline(sheetData?.rect ?? []),
  );
  /** Which rows of a grid are drill sheets. The set of sheets never changes
   * while the screen is open: making new ones reloads the page. */
  const [sheetIds] = useState<Record<OneOffShape, Set<string>>>(() => ({
    CIRCULAR: new Set(start.CIRCULAR.sheetRows.map((row) => row.id)),
    RECTANGULAR: new Set(start.RECTANGULAR.sheetRows.map((row) => row.id)),
  }));
  const hasSheets = {
    CIRCULAR: sheetIds.CIRCULAR.size > 0,
    RECTANGULAR: sheetIds.RECTANGULAR.size > 0,
  };
  const hasAnySheets = hasSheets.CIRCULAR || hasSheets.RECTANGULAR;
  /** Drill sheets a save turned down, by row id, shown as their status. */
  const [sheetErrors, setSheetErrors] = useState<Map<string, string>>(
    new Map(),
  );
  /** What the last save did to the drill sheets, until the next change. */
  const [sheetNote, setSheetNote] = useState<string | null>(null);
  /**
   * The rows each grid last handed back (drill sheets and new structures in
   * one list). Given back to the grid as the very same list while nothing
   * else changed them, which is what its Undo goes by.
   */
  const [gridCache, setGridCache] = useState<
    Record<OneOffShape, OneOffRow[] | null>
  >({ CIRCULAR: null, RECTANGULAR: null });
  /** The build/rebuild panel is open until rows exist, then folds away. */
  const [setupOpen, setSetupOpen] = useState<Record<OneOffShape, boolean>>(
    () => ({
      CIRCULAR:
        start.CIRCULAR.section.rows == null &&
        start.CIRCULAR.sheetRows.length === 0,
      RECTANGULAR:
        start.RECTANGULAR.section.rows == null &&
        start.RECTANGULAR.sheetRows.length === 0,
    }),
  );
  /** Per grid, the row whose sheet the preview beside the setup shows. */
  const [activeRowIds, setActiveRowIds] = useState<
    Record<OneOffShape, string | null>
  >({ CIRCULAR: null, RECTANGULAR: null });
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, startCreating] = useTransition();
  /** The sheets were created and the page is loading again with them. */
  const [leavingForJob, setLeavingForJob] = useState(false);

  // Kept on the job: when it was last saved, and the snapshot last written
  // so Save knows when there is anything new.
  const [savedMeta, setSavedMeta] = useState<{
    savedAt: string;
    savedBy: string | null;
  } | null>(() =>
    keepsOnJob && saved
      ? { savedAt: saved.savedAt, savedBy: saved.savedBy }
      : null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  /** What Ready for Quote just did, until the grid changes again. */
  const [readyNote, setReadyNote] = useState<string | null>(null);
  /**
   * The shapes the saved grid counts: the ones picked, and a shape that has
   * drill sheets as soon as a new structure stands beside them (its grid is
   * on the page whether or not the shape was picked).
   */
  function choiceWith(
    nextCircular: OneOffSection,
    nextRect: OneOffSection,
  ): OneOffShapeChoice | null {
    return withShapes(shapeChoice, {
      CIRCULAR: hasSheets.CIRCULAR && nextCircular.rows != null,
      RECTANGULAR: hasSheets.RECTANGULAR && nextRect.rows != null,
    });
  }
  const stateChoice = choiceWith(circular, rect);
  const state = useMemo<OneOffDraftState>(
    () => jobQuickBuildState(job.id, stateChoice, circular, rect),
    [circular, job.id, rect, stateChoice],
  );
  const snapshot = useMemo(() => serializeOneOffDraftState(state), [state]);
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState<string | null>(
    () =>
      keepsOnJob && saved
        ? serializeOneOffDraftState(
            jobQuickBuildState(
              givenJob.id,
              withShapes(saved.state.shapeChoice, {
                CIRCULAR:
                  start.CIRCULAR.sheetRows.length > 0 &&
                  start.CIRCULAR.section.rows != null,
                RECTANGULAR:
                  start.RECTANGULAR.sheetRows.length > 0 &&
                  start.RECTANGULAR.section.rows != null,
              }),
              start.CIRCULAR.section,
              start.RECTANGULAR.section,
            ),
          )
        : null,
  );

  const circularPipeChoices = useMemo(
    () => circularPipeTypeChoices(circularOptions.pipeOpeningSizes),
    [circularOptions.pipeOpeningSizes],
  );
  const rectPipeChoices = useMemo(
    () => rectPipeTypeChoices(rectOptions.openingSizes),
    [rectOptions.openingSizes],
  );

  // With "Both", the circular and rectangular grids sit on the page together.
  // A shape the job has drill sheets of is always on the page.
  const usesCircular =
    shapeChoice === "CIRCULAR" || shapeChoice === "BOTH" || hasSheets.CIRCULAR;
  const usesRect =
    shapeChoice === "RECTANGULAR" ||
    shapeChoice === "BOTH" ||
    hasSheets.RECTANGULAR;

  /**
   * The job's structure numbers that are not in the grids. With the job's
   * drill sheets in the grids those are only the ones the grids leave out.
   */
  const jobNumbers = sheetData ? sheetData.otherNumbers : job.structureNumbers;
  /** Structures of a won quote on the job without their drill sheets yet. */
  const awaiting = useMemo(() => job.awaitingSheets ?? [], [job.awaitingSheets]);
  /** Contractor and project as the sheet header will print them. */
  const sheetHeader = {
    contractor: job.customerName,
    project: job.projectName,
  };

  const circularRows = useMemo(
    () => (usesCircular ? (circular.rows ?? []) : []),
    [circular.rows, usesCircular],
  );
  const rectRows = useMemo(
    () => (usesRect ? (rect.rows ?? []) : []),
    [rect.rows, usesRect],
  );

  const circularResults = useMemo(
    () => circularRows.map((row) => computeCircularOneOffRow(row, circularOptions)),
    [circularOptions, circularRows],
  );
  const rectResults = useMemo(
    () => rectRows.map((row) => computeRectOneOffRow(row, rectOptions)),
    [rectOptions, rectRows],
  );

  // The job's drill sheets in the same grids. A sheet a save turned down
  // says why as its status.
  const circularSheetRows = sheetRows.CIRCULAR;
  const rectSheetRows = sheetRows.RECTANGULAR;
  const circularSheetResults = useMemo(
    () =>
      circularSheetRows.map((row) => {
        const result = computeCircularOneOffRow(row, circularOptions);
        const error = sheetErrors.get(row.id);
        return error ? { ...result, ready: false, status: error } : result;
      }),
    [circularOptions, circularSheetRows, sheetErrors],
  );
  const rectSheetResults = useMemo(
    () =>
      rectSheetRows.map((row) => {
        const result = computeRectOneOffRow(row, rectOptions);
        const error = sheetErrors.get(row.id);
        return error ? { ...result, ready: false, status: error } : result;
      }),
    [rectOptions, rectSheetRows, sheetErrors],
  );
  /** The drill sheets with a change that is not saved yet. */
  const changedSheetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of circularSheetRows) {
      const loaded = circularBaseline.get(row.id);
      if (loaded && isRowChanged(row, loaded.row)) ids.add(row.id);
    }
    for (const row of rectSheetRows) {
      const loaded = rectBaseline.get(row.id);
      if (loaded && isRowChanged(row, loaded.row)) ids.add(row.id);
    }
    return ids;
  }, [circularBaseline, circularSheetRows, rectBaseline, rectSheetRows]);
  /**
   * The drill sheets saved before a mold, template or opening size changed:
   * the grid calculates them with today's settings, the saved sheet still
   * holds the old numbers (lib/drill-sheet-saved-check.ts). Save passes them
   * over while their row is untouched, so they get a button of their own.
   */
  const behindSheets = useMemo(
    () =>
      circularSheetRows.flatMap((row) => {
        const differences = circularBaseline.get(row.id)?.behind;
        return differences?.length
          ? [{ id: row.id, structureNumber: row.structureNumber, differences }]
          : [];
      }),
    [circularBaseline, circularSheetRows],
  );
  const behindSheetIds = useMemo(
    () => new Set(behindSheets.map((sheet) => sheet.id)),
    [behindSheets],
  );
  /** The sheets the grid marks: their saved file is not what the grid shows. */
  const markedSheetIds = useMemo(
    () => new Set([...changedSheetIds, ...behindSheetIds]),
    [behindSheetIds, changedSheetIds],
  );

  /**
   * Numbers used twice in the grids, or already on the existing job. A
   * structure a won quote put on the job without its drill sheet is not a
   * clash: the grid's structure with that number is the one it waits for.
   */
  const duplicateNumbers = useMemo(() => {
    const sheetNumbers = [...circularSheetRows, ...rectSheetRows].map(
      (row) => row.structureNumber,
    );
    const gridNumbers = [...circularRows, ...rectRows].map(
      (row) => row.structureNumber,
    );
    const keys = new Set(
      findDuplicateStructureNumbers([...sheetNumbers, ...gridNumbers]).map(
        (number) => number.toLowerCase(),
      ),
    );
    const onJob = new Set(jobNumbers.map((number) => number.trim().toLowerCase()));
    // A drill sheet renumbered onto another structure of the job clashes,
    // waiting for its own sheet or not.
    for (const number of sheetNumbers) {
      const key = number.trim().toLowerCase();
      if (key && onJob.has(key)) {
        keys.add(key);
      }
    }
    for (const entry of awaiting) {
      onJob.delete(awaitingNumberKey(entry.structureNumber));
    }
    for (const number of gridNumbers) {
      const key = number.trim().toLowerCase();
      if (key && onJob.has(key)) {
        keys.add(key);
      }
    }
    return keys;
  }, [
    awaiting,
    circularRows,
    circularSheetRows,
    jobNumbers,
    rectRows,
    rectSheetRows,
  ]);

  /** Where the won quote's waiting structures stand in the grids. */
  const awaitingStatus = useMemo(
    () =>
      keepsOnJob
        ? awaitingSheetsStatus(awaiting, [
            ...circularRows.map((row, index) => ({
              structureNumber: row.structureNumber,
              ready: rowMakesSheet(circularResults[index]),
            })),
            ...rectRows.map((row, index) => ({
              structureNumber: row.structureNumber,
              ready: rowMakesSheet(rectResults[index]),
            })),
          ])
        : null,
    [awaiting, circularResults, circularRows, keepsOnJob, rectResults, rectRows],
  );
  /** The won quote's list price by structure number, for the Quoted $ row. */
  const quotedPrices = useMemo(() => {
    const byNumber: Record<string, QuotedPrice> = {};
    for (const entry of awaiting) {
      const key = awaitingNumberKey(entry.structureNumber);
      if (entry.quotedPrice != null && !(key in byNumber)) {
        byNumber[key] = {
          amount: entry.quotedPrice,
          quoteNumber: entry.quoteNumber,
        };
      }
    }
    return byNumber;
  }, [awaiting]);

  const started = isQuickBuildStarted({
    shapeChoice: stateChoice,
    circular,
    rect,
  });
  /** The grid of structures not drill sheets yet differs from what is saved. */
  const gridDirty =
    lastSavedSnapshot == null ? started : snapshot !== lastSavedSnapshot;
  const isDirty = gridDirty || changedSheetIds.size > 0;
  useUnsavedChangesWarning(
    isDirty,
    keepsOnJob
      ? "This Quick Build has changes that are not saved on the job. Leave and lose them?"
      : "These structures are not on the quote yet. Leave and lose them?",
  );
  // In-app links (sidebar, job tabs, back pills) skip beforeunload, so they
  // open a dialog that can save first.
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  // On top of the quote form nothing behind this screen can be clicked, and
  // going back is the bar's own button, which asks first.
  useLeaveGuard(isDirty && leaveHref == null && keepsOnJob, setLeaveHref);
  const reportUnsaved = forQuote?.onUnsavedChange;
  useEffect(() => {
    reportUnsaved?.(isDirty);
  }, [isDirty, reportUnsaved]);

  function takenFor(shape: OneOffShape): string[] {
    const other = shape === "CIRCULAR" ? rect.rows : circular.rows;
    return [
      ...jobNumbers,
      ...[...circularSheetRows, ...rectSheetRows, ...(other ?? [])].map(
        (row) => row.structureNumber,
      ),
    ];
  }

  /**
   * What "+ Add structure" starts from in a grid: what the new structures
   * were built from, or, with only drill sheets in the grid, the template,
   * casting and pipe of the last sheet.
   */
  function gridSetup(shape: OneOffShape): OneOffSection["setup"] {
    const section = shape === "CIRCULAR" ? circular : rect;
    if (section.rows != null || !hasSheets[shape]) {
      return section.setup;
    }
    const templates =
      shape === "CIRCULAR" ? circularOptions.templates : rectOptions.templates;
    return (
      startFromLastSheet(
        shape,
        sheetRows[shape],
        templates.map((template) => template.id),
      )?.setup ?? section.setup
    );
  }

  /**
   * The grid changed its rows: the drill sheets go back to the sheets and
   * the rest to the job's grid of structures not drill sheets yet.
   */
  function handleGridRows(shape: OneOffShape, rows: OneOffRow[]) {
    const setter = shape === "CIRCULAR" ? setCircular : setRect;
    const ids = sheetIds[shape];
    if (ids.size === 0) {
      setter((current) => ({ ...current, rows }));
      return;
    }
    const nextSheets = rows.filter((row) => ids.has(row.id));
    const nextNew = rows.filter((row) => !ids.has(row.id));
    const startSetup = gridSetup(shape);
    setSheetNote(null);
    setGridCache((current) => ({ ...current, [shape]: rows }));
    setSheetRows((current) =>
      sameRows(current[shape], nextSheets)
        ? current
        : { ...current, [shape]: nextSheets },
    );
    setter((current) => {
      if (nextNew.length === 0) {
        // Only drill sheets left: nothing of this shape to keep on the job.
        return current.rows == null ? current : { ...current, rows: null };
      }
      if (current.rows == null) {
        return { ...current, setup: startSetup, rows: nextNew };
      }
      return sameRows(current.rows, nextNew)
        ? current
        : { ...current, rows: nextNew };
    });
  }

  function suggestedStart(section: OneOffSection, shape: OneOffShape): number {
    return nextFreeStructureNumber(section.setup.prefix, takenFor(shape));
  }

  function buildSection(shape: OneOffShape) {
    const section = shape === "CIRCULAR" ? circular : rect;
    const setter = shape === "CIRCULAR" ? setCircular : setRect;
    const setup = {
      ...(shape === "CIRCULAR"
        ? withTemplateDiameter(section.setup, circularOptions.templates)
        : section.setup),
      startNumber:
        section.setup.startNumber.trim() ||
        String(suggestedStart(section, shape)),
    };
    setter({
      ...section,
      setup,
      rows: buildRowsFromSetup(setup, section.openingCount),
    });
    setSetupOpen((current) => ({ ...current, [shape]: false }));
  }

  /** One line of what the rows were built from, for the folded panel. */
  function setupSummary(section: OneOffSection, shape: OneOffShape): string {
    const { setup } = section;
    const options = shape === "CIRCULAR" ? circularOptions : rectOptions;
    const template = options.templates.find((entry) => entry.id === setup.templateId);
    const casting = options.castings.find(
      (entry) => entry.id === setup.castingProductId,
    );
    const parts = [
      template?.name,
      shape === "CIRCULAR" && setup.diameterFeet ? `${setup.diameterFeet}'` : null,
      casting?.name,
      setup.pipeType && setup.pipeSize ? `${setup.pipeType} ${setup.pipeSize}"` : null,
      section.rows ? `${section.rows.length} structure${section.rows.length === 1 ? "" : "s"}` : null,
    ].filter((part): part is string => Boolean(part));
    return parts.join(" · ");
  }

  function chooseShape(choice: OneOffShapeChoice) {
    setShapeChoice(choice);
  }

  const totalRows = circularRows.length + rectRows.length;
  const readyCount =
    circularResults.filter((entry) => entry.ready).length +
    rectResults.filter((entry) => entry.ready).length;
  /**
   * Rows whose drill sheet can be made on the job: the ready ones, and the
   * ones that will not work under their rim, which are made with that error
   * printed on the sheet so it can go to the contractor to review.
   */
  const sheetCount =
    circularResults.filter(rowMakesSheet).length +
    rectResults.filter(rowMakesSheet).length;
  const errorSheetCount = sheetCount - readyCount;
  /** Priced from a depth and a pipe count: no drill sheet to make yet. */
  const estimateCount =
    circularResults.filter((entry) => entry.estimate).length +
    rectResults.filter((entry) => entry.estimate).length;
  /** Enough typed to go on a quote, and not a number used twice. */
  function canBeQuoted(row: OneOffRow, result: OneOffRowResult | undefined) {
    return (
      rowIsQuotable(row, result) &&
      !duplicateNumbers.has(numberKey(row.structureNumber))
    );
  }
  const quotableCount =
    circularRows.filter((row, index) => canBeQuoted(row, circularResults[index]))
      .length +
    rectRows.filter((row, index) => canBeQuoted(row, rectResults[index])).length;
  // A shape with drill sheets has its grid whether or not rows were built.
  const circularBuilt =
    !usesCircular || circular.rows != null || hasSheets.CIRCULAR;
  const rectBuilt = !usesRect || rect.rows != null || hasSheets.RECTANGULAR;
  const allBuilt = circularBuilt && rectBuilt;
  /** Some grid exists, so the bar under the grids shows. */
  const anyBuilt =
    hasAnySheets ||
    (usesCircular && circular.rows != null) ||
    (usesRect && rect.rows != null);
  // On the job's tab the structures with their full rim and inverts are made
  // and the rest stay in the grid. On a quote every row has to be ready.
  const canCreate =
    allBuilt &&
    duplicateNumbers.size === 0 &&
    (keepsOnJob ? sheetCount > 0 : totalRows > 0 && readyCount === totalRows);

  /**
   * Saves the given grids on the job. Resolves to whether it worked; a
   * refusal shows beside the Save button.
   */
  async function saveOnJob(next: OneOffDraftState): Promise<boolean> {
    const response = await saveJobQuickBuild({
      jobId: job.id,
      state: next,
      expectedSavedAt: savedMeta?.savedAt ?? null,
    });
    if (isActionError(response)) {
      setSaveError(response.error);
      return false;
    }
    setSavedMeta(
      response.savedAt
        ? { savedAt: response.savedAt, savedBy: response.savedBy }
        : null,
    );
    setLastSavedSnapshot(
      response.savedAt ? serializeOneOffDraftState(next) : null,
    );
    return true;
  }

  /**
   * Saves the drill sheets that were changed in the grids. A changed sheet
   * that does not calculate, or whose number clashes, is left as it is on
   * the job and says why in its Status; the others are saved.
   */
  async function saveSheetChanges(): Promise<SheetSaveReport> {
    return saveSheets(changedSheetIds);
  }

  /** Saves the drill sheets in `ids` as the grids show them. */
  async function saveSheets(ids: Set<string>): Promise<SheetSaveReport> {
    const changed = ids.size;
    if (changed === 0) {
      return { saved: 0, notSaved: 0, error: null };
    }
    const savable = (
      rows: OneOffRow[],
      results: OneOffRowResult[],
    ): OneOffRow[] =>
      rows.filter(
        (row, index) =>
          ids.has(row.id) &&
          rowMakesSheet(results[index]) &&
          !duplicateNumbers.has(numberKey(row.structureNumber)),
      );
    // A sheet turned down last time is tried again: its status is the
    // refusal, not what the row calculates to now.
    const merged = mergeChangedSheets({
      circularRows: savable(
        circularSheetRows,
        circularSheetRows.map((row) =>
          computeCircularOneOffRow(row, circularOptions),
        ),
      ),
      rectRows: savable(
        rectSheetRows,
        rectSheetRows.map((row) => computeRectOneOffRow(row, rectOptions)),
      ),
      circularBaseline,
      rectBaseline,
      circularTemplates: circularOptions.templates,
      rectTemplates: rectOptions.templates,
      today: localTodayInput(),
    });
    const outcome = await saveMergedSheets(job.id, merged, {
      circular: circularBaseline,
      rect: rectBaseline,
    });
    setCircularBaseline(outcome.circularBaseline);
    setRectBaseline(outcome.rectBaseline);
    setSheetErrors(new Map([...merged.errors, ...outcome.failed]));
    const saved = outcome.saved.circular.length + outcome.saved.rect.length;
    return { saved, notSaved: changed - saved, error: outcome.error };
  }

  /**
   * Saves everything on the page: the changed drill sheets, and the grid of
   * structures not drill sheets yet on the job. What can be saved is saved,
   * and the rest is named beside the Save button. With `afterHref` (the
   * leave dialog), the page then goes there if nothing was left unsaved.
   */
  function handleSave(afterHref?: string) {
    setSaveError(null);
    setSheetNote(null);
    startSaving(async () => {
      try {
        const report = await saveSheetChanges();
        const sheetProblem = sheetProblemText(report);
        if (report.saved > 0) {
          setSheetNote(`Saved ${sheetsText(report.saved)}.`);
        }
        // saveOnJob shows its own refusal; the sheets' trouble is added to it.
        const gridSaved = gridDirty ? await saveOnJob(state) : true;
        if (sheetProblem) {
          setSaveError((current) =>
            current ? `${sheetProblem} ${current}` : sheetProblem,
          );
        }
        if (!gridSaved || sheetProblem) {
          setLeaveHref(null);
          return;
        }
        if (afterHref) {
          navigateAfterAction(afterHref, {
            type: "success",
            text: gridDirty
              ? `Quick Build saved on ${job.jobNumber}.`
              : `Saved ${sheetsText(report.saved)} on ${job.jobNumber}.`,
          });
        }
      } catch (error) {
        setSaveError(
          describeActionFailure(error, "Could not save the Quick Build."),
        );
        setLeaveHref(null);
      }
    });
  }

  /**
   * Saves the drill sheets that are out of date again, so the saved sheets
   * (and their PDFs) hold what the grid calculates today. A change typed on
   * one of them is saved with it.
   */
  function handleUpdateBehind() {
    setSaveError(null);
    setSheetNote(null);
    startSaving(async () => {
      try {
        const report = await saveSheets(behindSheetIds);
        if (report.saved > 0) {
          setSheetNote(
            `Updated ${report.saved === 1 ? "1 saved drill sheet" : `${report.saved} saved drill sheets`}.`,
          );
        }
        if (report.error) {
          setSaveError(`The drill sheets were not updated: ${report.error}`);
        } else if (report.notSaved > 0) {
          setSaveError(
            `${report.notSaved === 1 ? "1 drill sheet was" : `${report.notSaved} drill sheets were`} not updated (see Status in the grid).`,
          );
        }
      } catch (error) {
        setSaveError(
          describeActionFailure(error, "Could not update the drill sheets."),
        );
      }
    });
  }

  /**
   * Ready for Quote: marks every structure that prices and saves the grids
   * on the job. No drill sheet is made.
   */
  function handleReadyForQuote() {
    if (quotableCount === 0 || duplicateNumbers.size > 0) {
      return;
    }
    const mark = (
      section: OneOffSection,
      used: boolean,
      results: OneOffRowResult[],
    ): OneOffSection => {
      if (!used || !section.rows) {
        return section;
      }
      let changed = false;
      const rows = section.rows.map((row, index) => {
        if (row.quoteReady || !canBeQuoted(row, results[index])) {
          return row;
        }
        changed = true;
        return { ...row, quoteReady: true };
      });
      return changed ? { ...section, rows } : section;
    };
    const nextCircular = mark(circular, usesCircular, circularResults);
    const nextRect = mark(rect, usesRect, rectResults);
    const count = quotableCount;
    setCircular(nextCircular);
    setRect(nextRect);
    setSaveError(null);
    setCreateError(null);
    setReadyNote(null);
    setSheetNote(null);
    startSaving(async () => {
      try {
        // Changed drill sheets are saved along with the grid.
        const report = await saveSheetChanges();
        const sheetProblem = sheetProblemText(report);
        const next = jobQuickBuildState(
          job.id,
          choiceWith(nextCircular, nextRect),
          nextCircular,
          nextRect,
        );
        if (await saveOnJob(next)) {
          setReadyNote(
            `${count} ${count === 1 ? "structure is" : "structures are"} ready for a quote and saved on ${job.jobNumber}. No drill sheets were made.${
              report.saved > 0
                ? ` The changes to ${sheetsText(report.saved)} were saved too.`
                : ""
            }`,
          );
        }
        if (sheetProblem) {
          setSaveError((current) =>
            current ? `${sheetProblem} ${current}` : sheetProblem,
          );
        }
      } catch (error) {
        setSaveError(
          describeActionFailure(error, "Could not save the Quick Build."),
        );
      }
    });
  }

  function handleCreate() {
    if (!canCreate) {
      return;
    }
    // On the job's tab only the structures with their full numbers are made.
    const sheets: OneOffCreateInput["sheets"] = [
      ...circularRows.flatMap((row, index) =>
        !keepsOnJob || rowMakesSheet(circularResults[index])
          ? [
              {
                shape: "CIRCULAR" as const,
                structureNumber: row.structureNumber,
                config: circularResults[index].config,
              },
            ]
          : [],
      ),
      ...rectRows.flatMap((row, index) =>
        !keepsOnJob || rowMakesSheet(rectResults[index])
          ? [
              {
                shape: "RECTANGULAR" as const,
                structureNumber: row.structureNumber,
                config: rectResults[index].config,
              },
            ]
          : [],
      ),
    ];

    setCreateError(null);
    setReadyNote(null);
    setSheetNote(null);
    startCreating(async () => {
      try {
        // The page loads again once the sheets are made, so changes typed on
        // the drill sheets already there have to be saved first.
        if (changedSheetIds.size > 0) {
          const report = await saveSheetChanges();
          const sheetProblem = sheetProblemText(report);
          if (sheetProblem) {
            setCreateError(
              `No drill sheet was made. ${sheetProblem} Fix ${report.notSaved === 1 ? "it" : "them"}, or take the change back with Undo, then create again.`,
            );
            return;
          }
        }
        const response = await createOneOffDrillSheets({
          job: { mode: "existing", jobId: job.id },
          sheets,
        });
        if (isActionError(response)) {
          setCreateError(response.error);
          return;
        }
        // The saved rows leave the grids (they are drill sheets on the job
        // now, so their numbers are taken); the rest stay.
        const createdNumbers = response.sheets.map(
          (sheet) => sheet.structureNumber,
        );
        const nextCircular = usesCircular
          ? withoutCreatedStructures(circular, createdNumbers)
          : circular;
        const nextRect = usesRect
          ? withoutCreatedStructures(rect, createdNumbers)
          : rect;
        const left =
          (usesCircular ? (nextCircular.rows?.length ?? 0) : 0) +
          (usesRect ? (nextRect.rows?.length ?? 0) : 0);
        const count = response.sheets.length;
        const complete = response.errors.length === 0;
        if (count > 0) {
          setCircular(nextCircular);
          setRect(nextRect);
          const createdKeys = new Set(createdNumbers.map(awaitingNumberKey));
          setJob((current) => ({
            ...current,
            // A sheet handed to a won quote's structure keeps that number.
            structureNumbers: [
              ...current.structureNumbers.filter(
                (number) => !createdKeys.has(awaitingNumberKey(number)),
              ),
              ...createdNumbers,
            ],
            sheetCount: current.sheetCount + count,
            awaitingSheets: (current.awaitingSheets ?? []).filter(
              (entry) => !createdKeys.has(awaitingNumberKey(entry.structureNumber)),
            ),
          }));
        }

        if (forQuote) {
          if (!complete) {
            setCreateError(
              `${count === 0 ? "No drill sheet was saved." : `${count} drill sheet${count === 1 ? " was" : "s were"} saved and put on the quote.`} Not saved: ${response.errors.join(" ")}`,
            );
          }
          if (count > 0) {
            await forQuote.onSheetsSaved(response.sheets, complete);
          }
          return;
        }

        // Keep what is left on the job. With nothing left in any grid the
        // job's Quick Build is cleared, so it starts fresh next time.
        let kept = true;
        if (count > 0) {
          const nothingLeft = nextCircular.rows == null && nextRect.rows == null;
          if (nothingLeft) {
            setShapeChoice(null);
            setSetupOpen({ CIRCULAR: true, RECTANGULAR: true });
          }
          kept = await saveOnJob(
            jobQuickBuildState(
              job.id,
              nothingLeft ? null : choiceWith(nextCircular, nextRect),
              nextCircular,
              nextRect,
            ),
          );
        }
        const forWonQuote = response.sheets.filter(
          (sheet) => sheet.wonQuoteNumber,
        );
        const wonQuoteNumbers = [
          ...new Set(forWonQuote.map((sheet) => sheet.wonQuoteNumber ?? "")),
        ];
        const created = `Created ${count} drill sheet${count === 1 ? "" : "s"} on job ${response.jobNumber} — ${response.projectName}.${
          forWonQuote.length > 0
            ? ` ${forWonQuote.length === count ? (count === 1 ? "It went" : "They went") : `${forWonQuote.length} went`} to the structures of won quote${wonQuoteNumbers.length === 1 ? "" : "s"} ${wonQuoteNumbers.join(", ")}.`
            : ""
        }`;
        if (count > 0 && kept) {
          // Load the tab again: the new drill sheets come back in the same
          // grid, left of the line, where their PDFs can be dragged out and
          // the sheets changed.
          setLeavingForJob(true);
          const stillNew =
            left > 0
              ? ` ${left} ${left === 1 ? "structure is" : "structures are"} not ${left === 1 ? "a drill sheet" : "drill sheets"} yet.`
              : "";
          navigateAfterAction(
            links.start,
            complete
              ? { type: "success", text: `${created}${stillNew}` }
              : {
                  type: "warning",
                  text: `${created} Not created: ${response.errors.join(" ")}`,
                },
          );
          return;
        }
        if (count === 0) {
          setCreateError(
            `No drill sheet was created. Not created: ${response.errors.join(" ")}`,
          );
        } else {
          setCreateError(
            `${created}${complete ? "" : ` Not created: ${response.errors.join(" ")}`} The grid could not be saved on the job afterwards (see the note beside Save). Load the page again to see the new drill sheets in the grid.`,
          );
        }
      } catch (error) {
        setCreateError(
          describeActionFailure(error, "Could not create the drill sheets."),
        );
      }
    });
  }

  /** The Structure Type that is lit: what is on the page. */
  const shownChoice: OneOffShapeChoice | null =
    usesCircular && usesRect
      ? "BOTH"
      : usesCircular
        ? "CIRCULAR"
        : usesRect
          ? "RECTANGULAR"
          : null;

  // Steps are numbered from 1: the structure type, then a grid per shape.
  const shapeStepNumber = 1;
  let stepNumber = shapeStepNumber + 1;

  function renderShapeSection(shape: OneOffShape) {
    const section = shape === "CIRCULAR" ? circular : rect;
    const setter = shape === "CIRCULAR" ? setCircular : setRect;
    const pipeChoices = shape === "CIRCULAR" ? circularPipeChoices : rectPipeChoices;
    const newResults = shape === "CIRCULAR" ? circularResults : rectResults;
    const label = shape === "CIRCULAR" ? "Circular" : "Rectangular";
    const sectionReady = newResults.filter((entry) => entry.ready).length;
    const number = stepNumber;
    stepNumber += 1;

    // The job's drill sheets of this shape come first, then the structures
    // that are not drill sheets yet. The grid gets back the list it last
    // made while nothing else has changed it, so its Undo still holds.
    const sheetsHere = sheetRows[shape];
    const sheetResults =
      shape === "CIRCULAR" ? circularSheetResults : rectSheetResults;
    const newRows = section.rows ?? [];
    const joined = [...sheetsHere, ...newRows];
    const cached = gridCache[shape];
    const rows =
      sheetsHere.length === 0
        ? newRows
        : cached && sameRows(cached, joined)
          ? cached
          : joined;
    const results =
      sheetsHere.length === 0 ? newResults : [...sheetResults, ...newResults];
    const changedHere = sheetsHere.filter((row) =>
      changedSheetIds.has(row.id),
    ).length;
    // A sheet with a change typed on it counts as changed, not as behind.
    const behindHere = sheetsHere.filter(
      (row) => behindSheetIds.has(row.id) && !changedSheetIds.has(row.id),
    ).length;
    const showGrid = section.rows != null || sheetsHere.length > 0;

    // The preview follows the row last clicked, else the first row.
    const activeIndex = Math.max(
      0,
      rows.findIndex((row) => row.id === activeRowIds[shape]),
    );
    const activeRow = rows[activeIndex] ?? null;

    return (
      <StepCard
        key={shape}
        number={number}
        title={`${label} Drill Sheets`}
        open
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70">
            <button
              type="button"
              onClick={() =>
                setSetupOpen((current) => ({ ...current, [shape]: !current[shape] }))
              }
              aria-expanded={setupOpen[shape]}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left"
            >
              <span
                aria-hidden="true"
                className={`text-slate-500 transition-transform ${setupOpen[shape] ? "rotate-90" : ""}`}
              >
                ▸
              </span>
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Build / Rebuild Rows
              </span>
              {!setupOpen[shape] ? (
                <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
                  {section.rows == null && sheetsHere.length > 0
                    ? "For several new structures at once. One at a time: + Add structure under the grid."
                    : setupSummary(section, shape) || "Nothing picked yet"}
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate text-2xs text-slate-400">
                  {section.rows != null
                    ? sheetsHere.length > 0
                      ? "Rebuilds the new structures only. The drill sheets already made are not touched."
                      : "Folds away once the rows are built. Open it to rebuild."
                    : sheetsHere.length > 0
                      ? "Builds several new structures at once, after the drill sheets already made."
                      : "Pick what every structure starts from, then build the rows."}
                </span>
              )}
            </button>
            {setupOpen[shape] ? (
              <div className="border-t border-slate-200 px-4 py-4">
                <OneOffSetupPanel
                  shape={shape}
                  setup={section.setup}
                  pipeChoices={pipeChoices}
                  circularOptions={circularOptions}
                  rectOptions={rectOptions}
                  suggestedStart={suggestedStart(section, shape)}
                  missing={missingSetupFields(
                    shape,
                    shape === "CIRCULAR"
                      ? withTemplateDiameter(
                          section.setup,
                          circularOptions.templates,
                        )
                      : section.setup,
                  )}
                  hasRows={section.rows != null}
                  onChange={(setup) => setter({ ...section, setup })}
                  onBuild={() => buildSection(shape)}
                />
              </div>
            ) : null}
          </div>

          {showGrid ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {label} grid
                </h4>
                {sheetsHere.length > 0 ? (
                  <div
                    data-quick-build-legend
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-slate-600"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-3 w-3 rounded-sm border border-slate-400 bg-white" />
                      {sheetsHere.length === 1
                        ? "1 drill sheet made"
                        : `${sheetsHere.length} drill sheets made`}
                    </span>
                    {newRows.length > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-3 w-3 rounded-sm border border-sky-400 bg-sky-100" />
                        {newRows.length} not{" "}
                        {newRows.length === 1 ? "a drill sheet" : "drill sheets"}{" "}
                        yet, right of the heavy line ({sectionReady} ready)
                      </span>
                    ) : null}
                    {changedHere > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-3 w-3 rounded-sm border border-amber-400 bg-amber-100" />
                        {changedHere === 1
                          ? "1 drill sheet changed, not saved"
                          : `${changedHere} drill sheets changed, not saved`}
                      </span>
                    ) : null}
                    {behindHere > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-3 w-3 rounded-sm border border-amber-400 bg-amber-100" />
                        {behindHere === 1
                          ? "1 saved sheet out of date"
                          : `${behindHere} saved sheets out of date`}
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <span className="text-2xs text-slate-500">
                    {sectionReady} of {newRows.length} ready
                  </span>
                )}
              </div>
              <OneOffGridHint withSheets={sheetsHere.length > 0} />
              <div className={oneOffSplitClassName(shape)}>
                <div className="min-w-0">
                  <OneOffGrid
                    shape={shape}
                    rows={rows}
                    results={results}
                    openingCount={section.openingCount}
                    setup={gridSetup(shape)}
                    pipeChoices={pipeChoices}
                    takenNumbers={takenFor(shape)}
                    duplicateNumbers={duplicateNumbers}
                    quotedPrices={quotedPrices}
                    circularOptions={circularOptions}
                    rectOptions={rectOptions}
                    prices={prices}
                    quoteMarks={keepsOnJob}
                    sheetRowIds={
                      sheetsHere.length > 0 ? sheetIds[shape] : undefined
                    }
                    changedRowIds={
                      sheetsHere.length > 0 ? markedSheetIds : undefined
                    }
                    activeRowId={activeRow?.id ?? null}
                    onActiveRowChange={(rowId) =>
                      setActiveRowIds((current) =>
                        current[shape] === rowId ? current : { ...current, [shape]: rowId },
                      )
                    }
                    onRowsChange={(next) => handleGridRows(shape, next)}
                    onOpeningCountChange={(openingCount) =>
                      setter((current) => ({ ...current, openingCount }))
                    }
                  />
                </div>
                <div className={oneOffPreviewPaneClassName}>
                  <OneOffSheetPreview
                    shape={shape}
                    row={activeRow}
                    result={activeRow ? (results[activeIndex] ?? null) : null}
                    rowCount={rows.length}
                    contractor={sheetHeader.contractor}
                    project={sheetHeader.project}
                    jobId={job.id}
                    openingCount={section.openingCount}
                    savedSheetId={
                      activeRow && sheetIds[shape].has(activeRow.id)
                        ? activeRow.id
                        : null
                    }
                    savedFileNote={
                      !activeRow || !sheetIds[shape].has(activeRow.id)
                        ? null
                        : changedSheetIds.has(activeRow.id)
                          ? "Not saved yet: the PDF file is the sheet as last saved."
                          : behindSheetIds.has(activeRow.id)
                            ? "The saved sheet is out of date: the PDF file still has the old numbers."
                            : null
                    }
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </StepCard>
    );
  }

  const notReady = totalRows - readyCount;
  // On the job's tab: the rows that stay in the grid, and a word about the
  // sheets that are made with their error on them.
  const notMade = totalRows - sheetCount;
  const errorSheetNote =
    errorSheetCount === 0
      ? ""
      : ` ${errorSheetCount === 1 ? (sheetCount === 1 ? "It" : "1") : errorSheetCount === sheetCount ? (sheetCount === 2 ? "Both" : `All ${sheetCount}`) : errorSheetCount} will not work as typed, and ${errorSheetCount === 1 ? "its drill sheet is" : "their drill sheets are"} made with the error printed on ${errorSheetCount === 1 ? "it" : "them"}, to send for review.`;
  const createStatus = !anyBuilt
    ? "Pick a structure type and build the rows."
    : !allBuilt
      ? `Build the ${circularBuilt ? "rectangular" : "circular"} rows too, or pick just ${circularBuilt ? "Circular" : "Rectangular"} under Structure Type.`
      : totalRows === 0
        ? hasAnySheets
          ? "Every structure here is a drill sheet. + Add structure under a grid starts a new one."
          : "Add at least one row."
        : duplicateNumbers.size > 0
          ? "Fix the structure numbers marked in red."
          : keepsOnJob
            ? notMade === 0
              ? `${totalRows === 1 ? "The structure has" : `All ${totalRows} have`} the full rim and inverts for a drill sheet.${errorSheetNote}`
              : `${sheetCount} of ${totalRows} ${sheetCount === 1 ? "has" : "have"} the full rim and inverts for a drill sheet.${
                  sheetCount > 0
                    ? ` The other ${notMade === 1 ? "one stays" : `${notMade} stay`} ${hasAnySheets ? "right of the line" : "here"} until ${notMade === 1 ? "its" : "their"} numbers are typed.`
                    : ""
                }${errorSheetNote}`
            : notReady > 0
              ? estimateCount === notReady
                ? `${estimateCount} ${estimateCount === 1 ? "structure is" : "structures are"} priced from a depth. Type ${estimateCount === 1 ? "its" : "their"} rim and inverts to make ${estimateCount === 1 ? "its drill sheet" : "the drill sheets"}.`
                : `${notReady} row${notReady === 1 ? " is" : "s are"} not ready yet (see Status).`
              : "Every row is ready.";
  // Both grids added up. Each grid shows its own total underneath, so this
  // only shows where that is not enough: with both grids on the page, and in
  // the bar on top of the quote, which stays in view.
  const allPriceTotals = prices
    ? addOneOffPriceTotals(
        oneOffPriceTotals(
          [...circularSheetRows, ...circularRows],
          [...circularSheetResults, ...circularResults],
          prices,
        ),
        oneOffPriceTotals(
          [...rectSheetRows, ...rectRows],
          [...rectSheetResults, ...rectResults],
          prices,
        ),
      )
    : null;
  const showAllPriceTotal =
    allPriceTotals != null &&
    allPriceTotals.counted > 0 &&
    (forQuote != null || (usesCircular && usesRect));
  const busy = creating || saving || leavingForJob;
  const createCount = keepsOnJob ? sheetCount : totalRows;
  const createBar = (
    <>
      {keepsOnJob ? (
        <button
          type="button"
          onClick={handleReadyForQuote}
          disabled={quotableCount === 0 || duplicateNumbers.size > 0 || busy}
          data-quick-build-ready-for-quote
          title="Marks every structure that has enough typed to be priced as ready for a quote, and saves the grid on the job. No drill sheets are made."
          className="inline-flex items-center justify-center rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving && !creating
            ? "Saving…"
            : `Ready for Quote${quotableCount > 0 ? ` (${quotableCount})` : ""}`}
        </button>
      ) : null}
      <button
        type="button"
        onClick={handleCreate}
        disabled={!canCreate || busy}
        data-quick-build-create
        title={
          keepsOnJob
            ? "Makes the drill sheets for the structures with their full rim and inverts. Their columns then stand with the drill sheets, left of the heavy line; the rest stay where they are."
            : undefined
        }
        className={
          forQuote
            ? "inline-flex items-center justify-center rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            : "inline-flex items-center justify-center rounded-lg btn-plain px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        }
      >
        {forQuote
          ? creating
            ? "Saving…"
            : `Save and Add to Quote${totalRows > 0 ? ` (${totalRows})` : ""}`
          : creating
            ? "Creating…"
            : `Create Drill Sheets${createCount > 0 ? ` (${createCount})` : ""}`}
      </button>
      <span data-quick-build-create-status className="text-xs text-slate-500">
        {createStatus}
      </span>
      {showAllPriceTotal && allPriceTotals ? (
        <span
          data-quick-build-price-total="all"
          title="Structures and castings at list price, before any discount on the quote"
          className="text-xs font-semibold text-slate-900"
        >
          Total{" "}
          <span className="tabular-nums">
            {formatOneOffPrice(allPriceTotals.total)}
          </span>
          {allPriceTotals.waiting > 0 ? (
            <span className="font-normal text-slate-500">
              {" "}
              ({allPriceTotals.counted} of{" "}
              {allPriceTotals.counted + allPriceTotals.waiting} structures)
            </span>
          ) : null}
        </span>
      ) : null}
      {createError ? (
        <p className="w-full text-xs text-red-600">{createError}</p>
      ) : null}
    </>
  );

  return (
    <div className="space-y-4">
      {keepsOnJob && (started || savedMeta || hasAnySheets) ? (
        <OneOffJobSaveBar
          jobNumber={job.jobNumber}
          saved={savedMeta}
          dirty={isDirty}
          gridDirty={gridDirty}
          sheetChanges={changedSheetIds.size}
          note={isDirty ? null : sheetNote}
          saving={saving}
          error={saveError}
          onSave={() => handleSave()}
        />
      ) : null}

      <BehindSheetsNotice
        sheets={behindSheets}
        updating={saving}
        onUpdate={handleUpdateBehind}
      />

      {leaveHref ? (
        <OneOffLeaveDialog
          title="Save this Quick Build before leaving?"
          message={
            !gridDirty
              ? `${changedSheetIds.size === 1 ? "1 drill sheet has" : `${changedSheetIds.size} drill sheets have`} changes that are not saved. Save them, or leave and lose them.`
              : savedMeta
                ? `The grid has changes since it was last saved on ${job.jobNumber}. Save them, or leave and lose them.`
                : `These structures are not saved on ${job.jobNumber} yet. Save them, or leave and lose them.`
          }
          saveLabel="Save and Leave"
          saving={saving}
          onSave={() => handleSave(leaveHref)}
          onDiscard={() => navigateAfterAction(leaveHref)}
          onStay={() => setLeaveHref(null)}
        />
      ) : null}

      {awaitingStatus ? (
        <div
          data-quick-build-won-note
          className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900"
        >
          {awaitingSheetsSentences(awaitingStatus).map((sentence, index) => (
            <p
              key={sentence}
              className={index === 0 ? "font-semibold" : "mt-1"}
            >
              {sentence}
            </p>
          ))}
        </div>
      ) : null}

      <StepCard number={shapeStepNumber} title="Structure Type" open>
        <div className="grid gap-3 sm:grid-cols-3">
          {SHAPE_CHOICES.map((choice) => {
            const active = shownChoice === choice.value;
            return (
              <button
                key={choice.value}
                type="button"
                onClick={() => chooseShape(choice.value)}
                className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                  active
                    ? selectedClassName
                    : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span className="block text-sm font-semibold">{choice.title}</span>
                <span
                  className={`mt-0.5 block text-xs ${active ? selectedMutedTextClassName : "text-slate-500"}`}
                >
                  {choice.description}
                </span>
              </button>
            );
          })}
        </div>
        {hasAnySheets ? (
          <p className="mt-2 text-2xs text-slate-500">
            {hasSheets.CIRCULAR && hasSheets.RECTANGULAR
              ? "Both grids stay on the page: the job has drill sheets of both shapes."
              : `The ${hasSheets.CIRCULAR ? "circular" : "rectangular"} grid stays on the page: the job has ${hasSheets.CIRCULAR ? "circular" : "rectangular"} drill sheets.`}
          </p>
        ) : null}
        {(!usesRect && rect.rows != null) ||
        (!usesCircular && circular.rows != null) ? (
          <p className="mt-2 text-2xs text-slate-500">
            Rows already typed for the other shape are kept but won&apos;t be
            created unless you switch back.
          </p>
        ) : null}
      </StepCard>

      {usesCircular ? renderShapeSection("CIRCULAR") : null}

      {usesRect ? renderShapeSection("RECTANGULAR") : null}

      {sheetData && sheetData.notEditable.length > 0 ? (
        <details
          data-quick-build-not-shown
          className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600"
        >
          <summary className="cursor-pointer font-semibold text-slate-700">
            {sheetData.notEditable.length} structure
            {sheetData.notEditable.length === 1 ? " isn't" : "s aren't"} shown
            in the grids
          </summary>
          <ul className="mt-2 list-disc space-y-0.5 pl-5">
            {sheetData.notEditable.map((entry, index) => (
              <li key={`${entry.label}-${index}`}>
                {entry.label}: {entry.reason}
              </li>
            ))}
          </ul>
          <p className="mt-2">Open those from the job page to change them.</p>
        </details>
      ) : null}

      {forQuote ? (
        forQuote.actionsSlot ? (
          createPortal(createBar, forQuote.actionsSlot)
        ) : null
      ) : anyBuilt ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          {createBar}
        </div>
      ) : null}

      {keepsOnJob && readyNote && !isDirty ? (
        <div
          data-quick-build-ready-note
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          <p className="min-w-0 flex-1">
            {readyNote} To put them on a quote, start one here, or open a
            quote of this job and use Add from Quick Build.
          </p>
          <Link
            href={quoteFromQuickBuildHref(job.id)}
            data-quick-build-start-quote
            className="shrink-0 rounded-lg btn-main px-3 py-1.5 text-xs font-semibold"
          >
            Start Quote
          </Link>
        </div>
      ) : null}
    </div>
  );
}
