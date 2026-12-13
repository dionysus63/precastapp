// The job's one Quick Build: the grid of structures still being worked on,
// kept on the job (`JobQuickBuild.stateJson`) instead of in drafts "saved for
// later". A structure stays in it until its drill sheet is made.
//
// The stored JSON is the same shape a draft used (`OneOffDraftState`), with
// the job always the one the record belongs to, so a draft saved before this
// existed can be poured into a job's Quick Build as it is.
//
// Safe to import from both server and client modules.

import {
  ONE_OFF_DRAFT_VERSION,
  type OneOffDraftState,
} from "@/lib/quotes/one-off-draft";
import {
  ONE_OFF_MAX_ROWS,
  createEmptySetup,
  resizeRowOpenings,
  type OneOffRow,
  type OneOffRowResult,
  type OneOffSection,
  type OneOffSetup,
  type OneOffShape,
  type OneOffShapeChoice,
} from "@/lib/quotes/one-off-drill-sheets";

/** The job's Quick Build as it was last saved. */
export type JobQuickBuildSaved = {
  state: OneOffDraftState;
  savedBy: string | null;
  /** ISO timestamp of the last save; sent back so two people can't overwrite each other. */
  savedAt: string;
};

export type JobQuickBuildSaveResult = {
  /** Null when the save left nothing to keep and the record was removed. */
  savedAt: string | null;
  savedBy: string | null;
};

/** The state a job's Quick Build is stored as. */
export function jobQuickBuildState(
  jobId: string,
  shapeChoice: OneOffShapeChoice | null,
  circular: OneOffSection,
  rect: OneOffSection,
): OneOffDraftState {
  return {
    version: ONE_OFF_DRAFT_VERSION,
    job: { mode: "existing", jobId },
    jobConfirmed: true,
    shapeChoice,
    circular,
    rect,
  };
}

/** Whether there is anything worth keeping: a shape picked or rows built. */
export function isQuickBuildStarted(state: {
  shapeChoice: OneOffShapeChoice | null;
  circular: OneOffSection;
  rect: OneOffSection;
}): boolean {
  return (
    state.shapeChoice != null ||
    state.circular.rows != null ||
    state.rect.rows != null
  );
}

/**
 * Whether a structure has enough typed to go on a quote: it calculates in
 * full (rim and inverts), or it is priced from a depth and a pipe count. It
 * also needs its number, which is what ties it to its quote line.
 */
export function rowIsQuotable(
  row: OneOffRow,
  result: OneOffRowResult | null | undefined,
): boolean {
  return (
    row.structureNumber.trim() !== "" &&
    result != null &&
    (result.ready || result.estimate === true)
  );
}

/**
 * A shape choice widened by the shapes named in `add`. The job's grid shows
 * a shape it has drill sheets of whether or not the shape was picked, so a
 * new structure typed beside those sheets has to count as picked.
 */
export function withShapes(
  choice: OneOffShapeChoice | null,
  add: Record<OneOffShape, boolean>,
): OneOffShapeChoice | null {
  const circular = add.CIRCULAR || usesShape(choice, "CIRCULAR");
  const rect = add.RECTANGULAR || usesShape(choice, "RECTANGULAR");
  return circular && rect
    ? "BOTH"
    : circular
      ? "CIRCULAR"
      : rect
        ? "RECTANGULAR"
        : null;
}

function numberKey(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Takes the structures whose drill sheets were just made out of the grids.
 * A grid left with no structures goes back to not built.
 */
export function withoutCreatedStructures(
  section: OneOffSection,
  createdNumbers: string[],
): OneOffSection {
  if (!section.rows) {
    return section;
  }
  const created = new Set(createdNumbers.map(numberKey));
  const rows = section.rows.filter(
    (row) => !created.has(numberKey(row.structureNumber)),
  );
  return { ...section, rows: rows.length > 0 ? rows : null };
}

function usesShape(
  choice: OneOffShapeChoice | null,
  shape: "CIRCULAR" | "RECTANGULAR",
): boolean {
  return choice === shape || choice === "BOTH";
}

function mergeSection(
  base: OneOffSection,
  added: OneOffSection,
  newId: () => string,
): OneOffSection {
  if (!added.rows || added.rows.length === 0) {
    return base;
  }
  if (!base.rows || base.rows.length === 0) {
    // Nothing built here yet: the draft's grid comes over whole, with what
    // it was built from.
    return added;
  }
  const openingCount = Math.max(base.openingCount, added.openingCount);
  const taken = new Set(base.rows.map((row) => row.id));
  const incoming = added.rows.map((row) => {
    if (!taken.has(row.id)) {
      taken.add(row.id);
      return row;
    }
    const id = newId();
    taken.add(id);
    return { ...row, id };
  });
  return {
    setup: base.setup,
    openingCount,
    rows: resizeRowOpenings(
      [...base.rows, ...incoming].slice(0, ONE_OFF_MAX_ROWS),
      openingCount,
    ),
  };
}

/**
 * Pours a draft saved for later into a job's Quick Build. With nothing on
 * the job yet the draft's grids are taken as they are; otherwise its
 * structures are added after the ones already there. Rows of a shape the
 * draft was not using are left behind, as they were never going to be made.
 */
export function mergeDraftIntoQuickBuild(
  jobId: string,
  base: OneOffDraftState | null,
  draft: OneOffDraftState,
  newId: () => string,
): OneOffDraftState {
  const draftCircular = usesShape(draft.shapeChoice, "CIRCULAR");
  const draftRect = usesShape(draft.shapeChoice, "RECTANGULAR");
  if (!base || !isQuickBuildStarted(base)) {
    return jobQuickBuildState(jobId, draft.shapeChoice, draft.circular, draft.rect);
  }
  const circular = draftCircular
    ? mergeSection(base.circular, draft.circular, newId)
    : base.circular;
  const rect = draftRect
    ? mergeSection(base.rect, draft.rect, newId)
    : base.rect;
  const wantsCircular =
    usesShape(base.shapeChoice, "CIRCULAR") ||
    (draftCircular && (draft.circular.rows?.length ?? 0) > 0);
  const wantsRect =
    usesShape(base.shapeChoice, "RECTANGULAR") ||
    (draftRect && (draft.rect.rows?.length ?? 0) > 0);
  const shapeChoice: OneOffShapeChoice | null =
    wantsCircular && wantsRect
      ? "BOTH"
      : wantsCircular
        ? "CIRCULAR"
        : wantsRect
          ? "RECTANGULAR"
          : (base.shapeChoice ?? draft.shapeChoice);
  return jobQuickBuildState(jobId, shapeChoice, circular, rect);
}

/**
 * What "+ Add structure" starts a structure from when the job's grid has
 * drill sheets of the shape but no structure of its own yet.
 */
export type QuickBuildStart = {
  /** Template, casting, pipe and number prefix of the sheet it copies. */
  setup: OneOffSetup;
  /** The saved sheet those came from. */
  fromNumber: string;
};

const numberOrder = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/** "MH-12" → "MH-"; a number with no digits at its end has no prefix. */
function numberPrefix(structureNumber: string): string | null {
  const match = /^(.*?)\d+$/.exec(structureNumber.trim());
  return match ? match[1] : null;
}

/**
 * The setup a new structure of a job starts from when the job already has
 * saved drill sheets of that shape: the template, casting and pipe of the
 * last one in number order (MH-10 after MH-2), numbered with its prefix.
 * `sheetRows` are the saved sheets as grid rows. A sheet on a template that
 * is no longer offered (`templateIds`) is passed over. Null with no sheet
 * to go by.
 */
export function startFromLastSheet(
  shape: OneOffShape,
  sheetRows: OneOffRow[],
  templateIds: string[],
): QuickBuildStart | null {
  const offered = new Set(templateIds);
  const last = sheetRows
    .filter((row) => row.templateId && offered.has(row.templateId))
    .sort((a, b) => numberOrder.compare(a.structureNumber, b.structureNumber))
    .at(-1);
  if (!last) {
    return null;
  }
  const empty = createEmptySetup(shape);
  return {
    setup: {
      ...empty,
      templateId: last.templateId,
      diameterFeet: shape === "CIRCULAR" ? last.diameterFeet : "",
      castingProductId: last.castingProductId,
      ...((last.extraCastings?.length ?? 0) > 0
        ? { extraCastings: last.extraCastings }
        : {}),
      pipeType: last.pipeType,
      pipeSize: last.pipeSize,
      quantity: "1",
      prefix: numberPrefix(last.structureNumber) ?? empty.prefix,
      startNumber: "",
    },
    fromNumber: last.structureNumber.trim(),
  };
}
