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
import { OneOffJobSaveBar } from "@/components/quotes/one-off/one-off-job-save-bar";
import { OneOffLeaveDialog } from "@/components/quotes/one-off/one-off-leave-dialog";
import { OneOffSetupPanel } from "@/components/quotes/one-off/one-off-setup-panel";
import {
  OneOffSheetPreview,
  oneOffPreviewPaneClassName,
  oneOffSplitClassName,
} from "@/components/quotes/one-off/one-off-sheet-preview";
import { describeActionFailure, isActionError } from "@/lib/action-result";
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
  withAddedStructure,
  withoutCreatedStructures,
  type JobQuickBuildSaved,
  type QuickBuildStart,
} from "@/lib/quotes/job-quick-build";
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
  missingSetupFields,
  withTemplateDiameter,
  nextFreeStructureNumber,
  rectPipeTypeChoices,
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
  /**
   * Saved Sheets → "+ Add structure", on the job's tab: the grids open with
   * one more structure of this shape, not saved yet. A grid with no rows
   * builds it from `start` (the job's last saved sheet of the shape). Read
   * once, when the screen mounts.
   */
  addOnOpen?: { shape: OneOffShape; start: QuickBuildStart | null } | null;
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
  forQuote = null,
  prices = null,
  initial = null,
  addOnOpen = null,
}: OneOffDrillSheetsProps) {
  /** On the job's tab the grids are the job's own and are saved on it. */
  const keepsOnJob = forQuote == null;
  const links = useMemo(() => jobQuickBuildLinks(givenJob.id), [givenJob.id]);
  // Kept in state so the numbers taken on the job can grow as sheets are made.
  const [job, setJob] = useState(givenJob);
  // What the grids open with, worked out once: the job's saved Quick Build,
  // with one more structure when the screen was asked for one.
  const [{ opening, addedOnOpen }] = useState(() => {
    const base = keepsOnJob ? (saved?.state ?? initial) : initial;
    if (!keepsOnJob || !addOnOpen) {
      return { opening: base, addedOnOpen: null };
    }
    const next = withAddedStructure(
      base,
      addOnOpen.shape,
      addOnOpen.start,
      givenJob.structureNumbers,
    );
    return {
      opening: next,
      addedOnOpen: next.added
        ? { ...next.added, shape: addOnOpen.shape, fromNumber: next.fromNumber }
        : null,
    };
  });
  const [shapeChoice, setShapeChoice] = useState<OneOffShapeChoice | null>(
    () => opening?.shapeChoice ?? null,
  );
  const [circular, setCircular] = useState<OneOffSection>(
    () => opening?.circular ?? emptySection("CIRCULAR"),
  );
  const [rect, setRect] = useState<OneOffSection>(
    () => opening?.rect ?? emptySection("RECTANGULAR"),
  );
  /** The build/rebuild panel is open until rows exist, then folds away. */
  const [setupOpen, setSetupOpen] = useState<Record<OneOffShape, boolean>>(
    () => ({
      CIRCULAR: opening?.circular.rows == null,
      RECTANGULAR: opening?.rect.rows == null,
    }),
  );
  /** Per grid, the row whose sheet the preview beside the setup shows. */
  const [activeRowIds, setActiveRowIds] = useState<
    Record<OneOffShape, string | null>
  >(() => ({
    CIRCULAR: addedOnOpen?.shape === "CIRCULAR" ? addedOnOpen.rowId : null,
    RECTANGULAR: addedOnOpen?.shape === "RECTANGULAR" ? addedOnOpen.rowId : null,
  }));
  /** The structure the screen opened with, said once until it is saved. */
  const [addedNote, setAddedNote] = useState<string | null>(() =>
    addedOnOpen
      ? `${addedOnOpen.structureNumber} was added${
          addedOnOpen.fromNumber
            ? `, with the template, casting and pipe of ${addedOnOpen.fromNumber}`
            : ""
        }. Type its rim and inverts. It is kept on ${givenJob.jobNumber} once you press Save or Ready for Quote.`
      : null,
  );
  // The link that asked for the structure is spent: a reload of this page
  // must not add another one.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("add")) {
      url.searchParams.delete("add");
      window.history.replaceState(null, "", url.toString());
    }
  }, []);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, startCreating] = useTransition();
  /** The sheets were created and the page is on its way to the saved sheets. */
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
  const state = useMemo<OneOffDraftState>(
    () => jobQuickBuildState(job.id, shapeChoice, circular, rect),
    [circular, job.id, rect, shapeChoice],
  );
  const snapshot = useMemo(() => serializeOneOffDraftState(state), [state]);
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState<string | null>(
    () =>
      keepsOnJob && saved
        ? serializeOneOffDraftState(
            jobQuickBuildState(
              givenJob.id,
              saved.state.shapeChoice,
              saved.state.circular,
              saved.state.rect,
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
  const usesCircular = shapeChoice === "CIRCULAR" || shapeChoice === "BOTH";
  const usesRect = shapeChoice === "RECTANGULAR" || shapeChoice === "BOTH";

  const jobNumbers = job.structureNumbers;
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

  /**
   * Numbers used twice in the grids, or already on the existing job. A
   * structure a won quote put on the job without its drill sheet is not a
   * clash: the grid's structure with that number is the one it waits for.
   */
  const duplicateNumbers = useMemo(() => {
    const gridNumbers = [...circularRows, ...rectRows].map(
      (row) => row.structureNumber,
    );
    const keys = new Set(
      findDuplicateStructureNumbers(gridNumbers).map((number) =>
        number.toLowerCase(),
      ),
    );
    const onJob = new Set(jobNumbers.map((number) => number.trim().toLowerCase()));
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
  }, [awaiting, circularRows, jobNumbers, rectRows]);

  /** Where the won quote's waiting structures stand in the grids. */
  const awaitingStatus = useMemo(
    () =>
      keepsOnJob
        ? awaitingSheetsStatus(awaiting, [
            ...circularRows.map((row, index) => ({
              structureNumber: row.structureNumber,
              ready: circularResults[index]?.ready === true,
            })),
            ...rectRows.map((row, index) => ({
              structureNumber: row.structureNumber,
              ready: rectResults[index]?.ready === true,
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

  const started = isQuickBuildStarted({ shapeChoice, circular, rect });
  const isDirty =
    lastSavedSnapshot == null ? started : snapshot !== lastSavedSnapshot;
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
    return [...jobNumbers, ...(other ?? []).map((row) => row.structureNumber)];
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
  const circularBuilt = !usesCircular || circular.rows != null;
  const rectBuilt = !usesRect || rect.rows != null;
  const allBuilt = circularBuilt && rectBuilt;
  /** Some grid exists, so the bar under the grids shows. */
  const anyBuilt =
    (usesCircular && circular.rows != null) || (usesRect && rect.rows != null);
  // On the job's tab the structures with their full rim and inverts are made
  // and the rest stay in the grid. On a quote every row has to be ready.
  const canCreate =
    allBuilt &&
    duplicateNumbers.size === 0 &&
    (keepsOnJob ? readyCount > 0 : totalRows > 0 && readyCount === totalRows);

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
    setAddedNote(null);
    return true;
  }

  /**
   * Saves the grids on the job. With `afterHref` (the leave dialog), the
   * page then goes there instead of staying.
   */
  function handleSave(afterHref?: string) {
    setSaveError(null);
    startSaving(async () => {
      try {
        if (!(await saveOnJob(state))) {
          setLeaveHref(null);
          return;
        }
        if (afterHref) {
          navigateAfterAction(afterHref, {
            type: "success",
            text: `Quick Build saved on ${job.jobNumber}.`,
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
    startSaving(async () => {
      try {
        const next = jobQuickBuildState(job.id, shapeChoice, nextCircular, nextRect);
        if (await saveOnJob(next)) {
          setReadyNote(
            `${count} ${count === 1 ? "structure is" : "structures are"} ready for a quote and saved on ${job.jobNumber}. No drill sheets were made.`,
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
        !keepsOnJob || circularResults[index].ready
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
        !keepsOnJob || rectResults[index].ready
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
    startCreating(async () => {
      try {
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
              nothingLeft ? null : shapeChoice,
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
        if (count > 0 && complete && kept) {
          // Go straight to the Saved Sheets view, where the PDFs can be
          // dragged out (all in one file, or one sheet at a time) and the
          // sheets edited.
          setLeavingForJob(true);
          navigateAfterAction(links.edit(response.jobId), {
            type: "success",
            text:
              left > 0
                ? `${created} ${left} ${left === 1 ? "structure is" : "structures are"} still in Quick Build.`
                : created,
          });
          return;
        }
        if (!complete) {
          setCreateError(
            `${count === 0 ? "No drill sheet was created." : `${created} They are under Saved Sheets.`} Not created: ${response.errors.join(" ")}`,
          );
        } else if (!kept) {
          setCreateError(
            `${created} They are under Saved Sheets, but the grid could not be saved on the job afterwards (see the note beside Save).`,
          );
        }
      } catch (error) {
        setCreateError(
          describeActionFailure(error, "Could not create the drill sheets."),
        );
      }
    });
  }

  // Steps are numbered from 1: the structure type, then a grid per shape.
  const shapeStepNumber = 1;
  let stepNumber = shapeStepNumber + 1;

  function renderShapeSection(shape: OneOffShape) {
    const section = shape === "CIRCULAR" ? circular : rect;
    const setter = shape === "CIRCULAR" ? setCircular : setRect;
    const pipeChoices = shape === "CIRCULAR" ? circularPipeChoices : rectPipeChoices;
    const results = shape === "CIRCULAR" ? circularResults : rectResults;
    const label = shape === "CIRCULAR" ? "Circular" : "Rectangular";
    const sectionReady = results.filter((entry) => entry.ready).length;
    const number = stepNumber;
    stepNumber += 1;

    // The preview follows the row last clicked, else the first row.
    const rows = section.rows ?? [];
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
                  {setupSummary(section, shape) || "Nothing picked yet"}
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate text-2xs text-slate-400">
                  {section.rows != null
                    ? "Folds away once the rows are built. Open it to rebuild."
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

          {section.rows != null ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {label} grid
                </h4>
                <span className="text-2xs text-slate-500">
                  {sectionReady} of {section.rows.length} ready
                </span>
              </div>
              <OneOffGridHint />
              <div className={oneOffSplitClassName(shape)}>
                <div className="min-w-0">
                  <OneOffGrid
                    shape={shape}
                    rows={section.rows}
                    results={results}
                    openingCount={section.openingCount}
                    setup={section.setup}
                    pipeChoices={pipeChoices}
                    takenNumbers={takenFor(shape)}
                    duplicateNumbers={duplicateNumbers}
                    quotedPrices={quotedPrices}
                    circularOptions={circularOptions}
                    rectOptions={rectOptions}
                    prices={prices}
                    quoteMarks={keepsOnJob}
                    activeRowId={activeRow?.id ?? null}
                    onActiveRowChange={(rowId) =>
                      setActiveRowIds((current) =>
                        current[shape] === rowId ? current : { ...current, [shape]: rowId },
                      )
                    }
                    onRowsChange={(rows) =>
                      setter((current) => ({ ...current, rows }))
                    }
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
  const createStatus = !anyBuilt
    ? "Pick a structure type and build the rows."
    : !allBuilt
      ? `Build the ${circularBuilt ? "rectangular" : "circular"} rows too, or pick just ${circularBuilt ? "Circular" : "Rectangular"} under Structure Type.`
      : totalRows === 0
        ? "Add at least one row."
        : duplicateNumbers.size > 0
          ? "Fix the structure numbers marked in red."
          : keepsOnJob
            ? notReady === 0
              ? `${totalRows === 1 ? "The structure has" : `All ${totalRows} have`} the full rim and inverts for a drill sheet.`
              : `${readyCount} of ${totalRows} ${readyCount === 1 ? "has" : "have"} the full rim and inverts for a drill sheet.${
                  readyCount > 0
                    ? ` The other ${notReady === 1 ? "one stays" : `${notReady} stay`} here until ${notReady === 1 ? "its" : "their"} numbers are typed.`
                    : ""
                }`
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
        oneOffPriceTotals(circularRows, circularResults, prices),
        oneOffPriceTotals(rectRows, rectResults, prices),
      )
    : null;
  const showAllPriceTotal =
    allPriceTotals != null &&
    allPriceTotals.counted > 0 &&
    (forQuote != null || shapeChoice === "BOTH");
  const busy = creating || saving || leavingForJob;
  const createCount = keepsOnJob ? readyCount : totalRows;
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
            ? "Makes the drill sheets for the structures with their full rim and inverts. They move to Saved Sheets; the rest stay in this grid."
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
      {keepsOnJob && (started || savedMeta) ? (
        <OneOffJobSaveBar
          jobNumber={job.jobNumber}
          saved={savedMeta}
          dirty={isDirty}
          saving={saving}
          error={saveError}
          onSave={() => handleSave()}
        />
      ) : null}

      {leaveHref ? (
        <OneOffLeaveDialog
          title="Save this Quick Build before leaving?"
          message={
            savedMeta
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

      {addedNote ? (
        <div
          data-quick-build-added-note
          className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold text-sky-900"
        >
          {addedNote}
        </div>
      ) : null}

      <StepCard number={shapeStepNumber} title="Structure Type" open>
        <div className="grid gap-3 sm:grid-cols-3">
          {SHAPE_CHOICES.map((choice) => {
            const active = shapeChoice === choice.value;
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
        {(shapeChoice === "CIRCULAR" && rect.rows != null) ||
        (shapeChoice === "RECTANGULAR" && circular.rows != null) ? (
          <p className="mt-2 text-2xs text-slate-500">
            Rows already typed for the other shape are kept but won&apos;t be
            created unless you switch back.
          </p>
        ) : null}
      </StepCard>

      {usesCircular ? renderShapeSection("CIRCULAR") : null}

      {usesRect ? renderShapeSection("RECTANGULAR") : null}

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
