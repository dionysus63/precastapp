"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  createOneOffDrillSheets,
  type OneOffCreatedSheet,
  type OneOffCreateInput,
  type OneOffCreateResult,
} from "@/app/quotes/one-off-actions";
import { saveOneOffDraft, deleteOneOffDraft } from "@/app/quotes/one-off-draft-actions";
import {
  OneOffDraftBar,
  type OneOffDraftRecord,
} from "@/components/quotes/one-off/one-off-draft-bar";
import { OneOffDraftsCard } from "@/components/quotes/one-off/one-off-drafts-card";
import { OneOffGrid, OneOffGridHint } from "@/components/quotes/one-off/one-off-grid";
import { OneOffLeaveDialog } from "@/components/quotes/one-off/one-off-leave-dialog";
import {
  OneOffJobStep,
  describeJobChoice,
  isJobChoiceComplete,
  type OneOffJobChoice,
} from "@/components/quotes/one-off/one-off-job-step";
import { OneOffResults } from "@/components/quotes/one-off/one-off-results";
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
  jobQuickBuildLinks,
  quickBuildLinksFor,
  type QuickBuildMount,
} from "@/lib/quotes/quick-build-links";
import {
  defaultDraftName,
  describeDraftJob,
  serializeOneOffDraftState,
  type OneOffDraftJob,
  type OneOffDraftState,
  type OneOffJobDetails,
  type OneOffDraftSummary,
  type OneOffResumedDraft,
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
  type OneOffSection,
  type OneOffShape,
  type OneOffShapeChoice,
} from "@/lib/quotes/one-off-drill-sheets";
import {
  addOneOffPriceTotals,
  formatOneOffPrice,
  oneOffPriceTotals,
  type OneOffPrices,
} from "@/lib/quotes/one-off-prices";
import { selectedClassName, selectedMutedTextClassName } from "@/lib/selected-styles";

type OneOffDrillSheetsProps = {
  circularOptions: OneOffCircularOptions;
  rectOptions: OneOffRectOptions;
  /** Grids saved to finish later, listed before a new Quick Build starts. */
  drafts: OneOffDraftSummary[];
  /** A saved draft to pick up where it left off. */
  resume: OneOffResumedDraft | null;
  /** Where this screen is mounted, so its own links point back here. */
  mount: QuickBuildMount;
  /**
   * On a job's Quick Build tab the job is already known: the job step is
   * skipped and every sheet is created for this job.
   */
  fixedJob?: OneOffJobDetails | null;
  /**
   * Set when the screen is open on top of the quote form (its Quick Build
   * button): the sheets are saved on the job and then put on that quote, and
   * the page never leaves the quote. Needs `fixedJob`. Saving for later is
   * left to the job's own Quick Build tab.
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

/** The job step as a draft stores it: an existing job by id only. */
function toDraftJob(choice: OneOffJobChoice | null): OneOffDraftJob | null {
  if (!choice) {
    return null;
  }
  if (choice.mode === "existing") {
    return choice.job ? { mode: "existing", jobId: choice.job.id } : null;
  }
  return { mode: "new", fields: choice.fields, customerLabel: choice.customerLabel };
}

/** The job step as the page shows it, with the resumed job reloaded. */
function fromResumedJob(resume: OneOffResumedDraft): OneOffJobChoice | null {
  const job = resume.state.job;
  if (!job) {
    return null;
  }
  if (job.mode === "existing") {
    return { mode: "existing", job: resume.job };
  }
  return { mode: "new", fields: job.fields, customerLabel: job.customerLabel };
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
 * Quick Build (Quotes → Quick Build, or a job's Quick Build tab): pick the
 * job, pick circular/rectangular/both, fill the spreadsheet-style grids,
 * then create every drill sheet in one go.
 */
export function OneOffDrillSheets({
  circularOptions,
  rectOptions,
  drafts,
  resume,
  mount,
  fixedJob = null,
  forQuote = null,
  prices = null,
  initial = null,
}: OneOffDrillSheetsProps) {
  const links = useMemo(() => quickBuildLinksFor(mount), [mount]);
  // With a fixed job (the job tab) the job step never shows and a resumed
  // draft's job is ignored: whatever it said, the sheets go on this job.
  const fixedChoice: OneOffJobChoice | null = fixedJob
    ? { mode: "existing", job: fixedJob }
    : null;
  const [jobChoice, setJobChoice] = useState<OneOffJobChoice | null>(() =>
    fixedChoice ?? (resume ? fromResumedJob(resume) : null),
  );
  const [jobConfirmed, setJobConfirmed] = useState(
    () =>
      fixedJob != null ||
      (resume != null && resume.state.jobConfirmed && !resume.jobMissing),
  );
  const [shapeChoice, setShapeChoice] = useState<OneOffShapeChoice | null>(
    () => resume?.state.shapeChoice ?? initial?.shapeChoice ?? null,
  );
  const [circular, setCircular] = useState<OneOffSection>(
    () => resume?.state.circular ?? initial?.circular ?? emptySection("CIRCULAR"),
  );
  const [rect, setRect] = useState<OneOffSection>(
    () => resume?.state.rect ?? initial?.rect ?? emptySection("RECTANGULAR"),
  );
  /** Per grid, the row whose sheet the preview beside the setup shows. */
  /** The build/rebuild panel is open until rows exist, then folds away. */
  const [setupOpen, setSetupOpen] = useState<Record<OneOffShape, boolean>>(
    () => ({
      CIRCULAR: (resume?.state.circular ?? initial?.circular)?.rows == null,
      RECTANGULAR: (resume?.state.rect ?? initial?.rect)?.rows == null,
    }),
  );
  const [activeRowIds, setActiveRowIds] = useState<
    Record<OneOffShape, string | null>
  >({ CIRCULAR: null, RECTANGULAR: null });
  const [result, setResult] = useState<OneOffCreateResult | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, startCreating] = useTransition();
  /** The sheets were created and the page is on its way to the job. */
  const [leavingForJob, setLeavingForJob] = useState(false);

  // Saving for later: the draft this page works on, its name, and the
  // snapshot last written so "Save Changes" knows when there is anything new.
  const [draft, setDraft] = useState<OneOffDraftRecord | null>(() =>
    resume
      ? {
          id: resume.id,
          name: resume.name,
          savedBy: resume.savedBy,
          savedAt: resume.savedAt,
        }
      : null,
  );
  const [draftName, setDraftName] = useState(() => resume?.name ?? "");
  const [draftError, setDraftError] = useState<string | null>(null);
  const [savingDraft, startSavingDraft] = useTransition();
  const draftState = useMemo<OneOffDraftState>(
    () => ({
      version: 1,
      job: toDraftJob(jobChoice),
      jobConfirmed,
      shapeChoice,
      circular,
      rect,
    }),
    [circular, jobChoice, jobConfirmed, rect, shapeChoice],
  );
  const draftSnapshot = useMemo(
    () => serializeOneOffDraftState(draftState),
    [draftState],
  );
  const [lastSavedSnapshot, setLastSavedSnapshot] = useState<string | null>(
    () => (resume ? serializeOneOffDraftState(resume.state) : null),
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

  const jobNumbers = useMemo(
    () =>
      jobChoice?.mode === "existing" && jobChoice.job
        ? jobChoice.job.structureNumbers
        : [],
    [jobChoice],
  );
  /** Contractor and project as the sheet header will print them. */
  const sheetHeader =
    jobChoice?.mode === "existing"
      ? {
          contractor: jobChoice.job?.customerName ?? "",
          project: jobChoice.job?.projectName ?? "",
        }
      : jobChoice?.mode === "new"
        ? {
            contractor: jobChoice.customerLabel || jobChoice.fields.customerName,
            project: jobChoice.fields.projectName,
          }
        : { contractor: "", project: "" };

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

  /** Numbers used twice in the grids, or already on the existing job. */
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
    for (const number of gridNumbers) {
      const key = number.trim().toLowerCase();
      if (key && onJob.has(key)) {
        keys.add(key);
      }
    }
    return keys;
  }, [circularRows, jobNumbers, rectRows]);

  // On a job tab the job is given, so only a shape or rows count as a start.
  const started =
    (!fixedJob && jobChoice != null) ||
    shapeChoice != null ||
    circular.rows != null ||
    rect.rows != null;
  const draftDirty =
    lastSavedSnapshot == null ? started : draftSnapshot !== lastSavedSnapshot;
  const isDirty = result == null && draftDirty;
  useUnsavedChangesWarning(
    isDirty,
    draft
      ? "You have changes since this draft was last saved. Leave and discard them?"
      : "This Quick Build isn't saved. Leave without saving it for later?",
  );
  // In-app links (sidebar, job tabs, back pills) skip beforeunload, so they
  // open a dialog that can save the draft first.
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  // On top of the quote form nothing behind this screen can be clicked, and
  // going back is the bar's own button, which asks first.
  useLeaveGuard(isDirty && leaveHref == null && !forQuote, setLeaveHref);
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
  const circularBuilt = !usesCircular || circular.rows != null;
  const rectBuilt = !usesRect || rect.rows != null;
  const allBuilt = circularBuilt && rectBuilt;
  /** Some grid exists, so the Create bar shows (and says what's still missing). */
  const anyBuilt =
    (usesCircular && circular.rows != null) || (usesRect && rect.rows != null);
  const canCreate =
    allBuilt &&
    totalRows > 0 &&
    readyCount === totalRows &&
    duplicateNumbers.size === 0 &&
    isJobChoiceComplete(jobChoice);

  function handleCreate() {
    if (!jobChoice || !canCreate) {
      return;
    }
    const job: OneOffCreateInput["job"] =
      jobChoice.mode === "existing"
        ? { mode: "existing", jobId: jobChoice.job!.id }
        : { mode: "new", ...jobChoice.fields };
    const sheets: OneOffCreateInput["sheets"] = [
      ...circularRows.map((row, index) => ({
        shape: "CIRCULAR" as const,
        structureNumber: row.structureNumber,
        config: circularResults[index].config,
      })),
      ...rectRows.map((row, index) => ({
        shape: "RECTANGULAR" as const,
        structureNumber: row.structureNumber,
        config: rectResults[index].config,
      })),
    ];

    setCreateError(null);
    startCreating(async () => {
      try {
        const response = await createOneOffDrillSheets({
          job,
          sheets,
          draftId: draft?.id ?? null,
        });
        if (isActionError(response)) {
          setCreateError(response.error);
          return;
        }
        // The server removed the draft along with creating the sheets.
        setDraft(null);
        setLastSavedSnapshot(null);
        if (forQuote) {
          const complete = response.errors.length === 0;
          if (!complete) {
            // The saved rows leave the grid (they are on the job now, so
            // their numbers are taken); the rest stay to be fixed.
            const saved = new Set(
              response.sheets.map((sheet) => numberKey(sheet.structureNumber)),
            );
            const keep = (section: OneOffSection): OneOffSection => ({
              ...section,
              rows:
                section.rows?.filter(
                  (row) => !saved.has(numberKey(row.structureNumber)),
                ) ?? null,
            });
            setCircular(keep);
            setRect(keep);
            setJobChoice((current) =>
              current?.mode === "existing" && current.job
                ? {
                    ...current,
                    job: {
                      ...current.job,
                      structureNumbers: [
                        ...current.job.structureNumbers,
                        ...response.sheets.map((sheet) => sheet.structureNumber),
                      ],
                    },
                  }
                : current,
            );
            const count = response.sheets.length;
            setCreateError(
              `${count === 0 ? "No drill sheet was saved." : `${count} drill sheet${count === 1 ? " was" : "s were"} saved and put on the quote.`} Not saved: ${response.errors.join(" ")}`,
            );
          }
          if (response.sheets.length > 0) {
            await forQuote.onSheetsSaved(response.sheets, complete);
          }
          return;
        }
        if (response.sheets.length > 0 && response.errors.length === 0) {
          // Every sheet was made: go straight to the job's Quick Build tab,
          // Saved Sheets view, where the PDFs can be dragged out (all in one
          // file, or one sheet at a time) and the sheets edited.
          const count = response.sheets.length;
          const created = `Created ${count} drill sheet${count === 1 ? "" : "s"} on ${
            response.jobCreated ? "new job " : "job "
          }${response.jobNumber} — ${response.projectName}.`;
          const folderMissing = response.jobCreated && !response.folderCreated;
          setLeavingForJob(true);
          navigateAfterAction(
            jobQuickBuildLinks(response.jobId).edit(response.jobId),
            folderMissing
              ? {
                  type: "warning",
                  text: `${created} The job's folders couldn't be created on the file share. Use Create Folder on the job page to try again.`,
                }
              : { type: "success", text: created },
          );
          return;
        }
        // Some rows failed: stay here and show what was and wasn't made.
        setResult(response);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (error) {
        setCreateError(
          describeActionFailure(error, "Could not create the drill sheets."),
        );
      }
    });
  }

  function startOver() {
    setJobChoice(fixedChoice);
    setJobConfirmed(fixedChoice != null);
    setShapeChoice(null);
    setCircular(emptySection("CIRCULAR"));
    setRect(emptySection("RECTANGULAR"));
    setResult(null);
    setCreateError(null);
    setDraft(null);
    setDraftName("");
    setDraftError(null);
    setLastSavedSnapshot(null);
    if (resume) {
      // Drop ?draft= so the page starts fresh instead of reopening the draft
      // (a full navigation: the client router is unreliable on the LAN).
      navigateAfterAction(links.start);
    }
  }

  /**
   * Saves the draft. With `afterHref` (the leave dialog), the page then goes
   * there instead of staying.
   */
  function handleSaveDraft(afterHref?: string) {
    if (!started) {
      setDraftError("Pick a job or build a grid before saving.");
      setLeaveHref(null);
      return;
    }
    const snapshot = draftSnapshot;
    const name =
      draftName.trim() ||
      defaultDraftName(
        describeDraftJob(
          draftState.job,
          jobChoice?.mode === "existing" ? jobChoice.job : null,
        ),
      );
    setDraftError(null);
    startSavingDraft(async () => {
      try {
        const response = await saveOneOffDraft({
          id: draft?.id ?? null,
          name,
          state: draftState,
        });
        if (isActionError(response)) {
          setDraftError(response.error);
          setLeaveHref(null);
          return;
        }
        if (afterHref) {
          navigateAfterAction(afterHref, {
            type: "success",
            text: `Saved "${response.name}" to finish later.`,
          });
          return;
        }
        if (!draft) {
          // First save: reopen the page on the draft's own URL so a reload
          // (or the back button) lands on it. A full navigation, because the
          // client router can't be trusted to sync the URL on the LAN.
          navigateAfterAction(links.draft(response.id), {
            type: "success",
            text: `Saved "${response.name}" to finish later.`,
          });
          return;
        }
        setDraft(response);
        setDraftName(response.name);
        setLastSavedSnapshot(snapshot);
      } catch (error) {
        setDraftError(describeActionFailure(error, "Could not save the draft."));
        setLeaveHref(null);
      }
    });
  }

  function handleDiscardDraft() {
    if (!draft) {
      return;
    }
    if (!window.confirm(`Delete the draft "${draft.name}" and clear this page?`)) {
      return;
    }
    const draftId = draft.id;
    setDraftError(null);
    startSavingDraft(async () => {
      try {
        const response = await deleteOneOffDraft(draftId);
        if (isActionError(response)) {
          setDraftError(response.error);
          return;
        }
        navigateAfterAction(links.start, {
          type: "info",
          text: `Draft "${draft.name}" deleted.`,
        });
      } catch (error) {
        setDraftError(describeActionFailure(error, "Could not delete the draft."));
      }
    });
  }

  if (result) {
    return (
      <OneOffResults
        result={result}
        onStartOver={startOver}
        editHref={(jobId, sheetIds) => links.edit(jobId, sheetIds)}
      />
    );
  }

  const jobComplete = isJobChoiceComplete(jobChoice);
  // Steps are numbered from 1; the job step is left out on a job's tab.
  const shapeStepNumber = fixedJob ? 1 : 2;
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
                    circularOptions={circularOptions}
                    rectOptions={rectOptions}
                    prices={prices}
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
                    jobId={
                      jobChoice?.mode === "existing"
                        ? (jobChoice.job?.id ?? null)
                        : null
                    }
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

  const createStatus = !anyBuilt
    ? "Pick a structure type and build the rows."
    : !allBuilt
      ? `Build the ${circularBuilt ? "rectangular" : "circular"} rows too, or pick just ${circularBuilt ? "Circular" : "Rectangular"} under Structure Type.`
      : totalRows === 0
        ? "Add at least one row."
        : duplicateNumbers.size > 0
          ? "Fix the structure numbers marked in red."
          : readyCount < totalRows
            ? estimateCount === totalRows - readyCount
              ? `${estimateCount} ${estimateCount === 1 ? "structure is" : "structures are"} priced from a depth. Type ${estimateCount === 1 ? "its" : "their"} rim and inverts to make ${estimateCount === 1 ? "its drill sheet" : "the drill sheets"}.`
              : `${totalRows - readyCount} row${totalRows - readyCount === 1 ? " is" : "s are"} not ready yet (see Status).`
            : jobChoice?.mode === "new"
              ? "A new job is created along with the sheets."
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
  const createBar = (
    <>
      <button
        type="button"
        onClick={handleCreate}
        disabled={!canCreate || creating || leavingForJob}
        data-quick-build-create
        className={
          forQuote
            ? "inline-flex items-center justify-center rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            : "inline-flex items-center justify-center rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
        }
      >
        {forQuote
          ? creating
            ? "Saving…"
            : `Save and Add to Quote${totalRows > 0 ? ` (${totalRows})` : ""}`
          : creating
            ? "Creating…"
            : `Create Drill Sheets${totalRows > 0 ? ` (${totalRows})` : ""}`}
      </button>
      <span className="text-xs text-slate-500">{createStatus}</span>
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
      {!resume && !started && !forQuote ? (
        <OneOffDraftsCard drafts={drafts} resumeHref={links.draft} />
      ) : null}

      {resume?.jobMissing ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          The job this draft was for no longer exists. Pick another job (or a
          new one) and your rows are kept.
        </div>
      ) : null}

      {(started || draft) && !forQuote ? (
        <OneOffDraftBar
          draft={draft}
          name={draftName}
          onNameChange={setDraftName}
          dirty={draftDirty}
          saving={savingDraft}
          error={draftError}
          onSave={() => handleSaveDraft()}
          onDiscard={handleDiscardDraft}
        />
      ) : null}

      {leaveHref ? (
        <OneOffLeaveDialog
          title="Save this Quick Build before leaving?"
          message={
            draft
              ? `"${draft.name}" has changes since it was last saved. Save them to finish later, or leave and lose them.`
              : "These rows aren't saved yet. Save them for later, or leave and lose them."
          }
          saveLabel={draft ? "Save and Leave" : "Save for Later and Leave"}
          saving={savingDraft}
          onSave={() => handleSaveDraft(leaveHref)}
          onDiscard={() => navigateAfterAction(leaveHref)}
          onStay={() => setLeaveHref(null)}
        />
      ) : null}

      {fixedJob ? null : (
        <StepCard
          number={1}
          title="Job"
          open={!jobConfirmed}
          summary={jobChoice && jobComplete ? describeJobChoice(jobChoice) : undefined}
          onEdit={() => setJobConfirmed(false)}
        >
          <div className="space-y-4">
            <OneOffJobStep
              choice={jobChoice}
              onChange={setJobChoice}
              editHref={(jobId) => links.edit(jobId)}
            />
            {jobChoice ? (
              <button
                type="button"
                disabled={!jobComplete}
                onClick={() => setJobConfirmed(true)}
                className="inline-flex items-center justify-center rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue
              </button>
            ) : null}
          </div>
        </StepCard>
      )}

      {jobConfirmed ? (
        <StepCard
          number={shapeStepNumber}
          title="Structure Type"
          open
        >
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
      ) : null}

      {jobConfirmed && usesCircular ? renderShapeSection("CIRCULAR") : null}

      {jobConfirmed && usesRect ? renderShapeSection("RECTANGULAR") : null}

      {forQuote
        ? forQuote.actionsSlot
          ? createPortal(createBar, forQuote.actionsSlot)
          : null
        : jobConfirmed && anyBuilt
          ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              {createBar}
            </div>
          )
          : null}
    </div>
  );
}
