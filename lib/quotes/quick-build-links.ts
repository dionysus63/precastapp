// Links into Quick Build (the drill-sheet grid once called One-Off). Every
// Quick Build belongs to a job and lives on that job's Quick Build tab; the
// page under Sales picks (or creates) the job and still hosts the full-width
// editor for a job's saved sheets. Every link is built here.
//
// Safe to import from both server and client modules.

export const QUICK_BUILD_PATH = "/quotes/quick-build";

/** The two views of a job's Quick Build tab. */
export type JobQuickBuildView = "new" | "edit";

/**
 * Which view a job's Quick Build tab opens on. An explicit `view` wins.
 * Otherwise a job with structures still in its Quick Build grid opens on the
 * grid, a job with only saved sheets opens on those, and a job with neither
 * opens on the (empty) grid.
 */
export function jobQuickBuildView(input: {
  view?: string | null;
  /** Structures in the job's Quick Build grid, not drill sheets yet. */
  gridCount?: number;
  sheetCount: number;
}): JobQuickBuildView {
  const view = input.view?.trim();
  if (view === "edit" || view === "new") {
    return view;
  }
  if ((input.gridCount ?? 0) > 0) {
    return "new";
  }
  return input.sheetCount > 0 ? "edit" : "new";
}

function withQuery(base: string, query: Record<string, string | null | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) {
      params.set(key, value);
    }
  }
  const search = params.toString();
  if (!search) {
    return base;
  }
  return `${base}${base.includes("?") ? "&" : "?"}${search}`;
}

/** Where a job's Quick Build links go. */
export type QuickBuildLinks = {
  /** The job's Quick Build grid. */
  start: string;
  /** The job's saved sheets, optionally only the given ones. */
  edit: (jobId: string, sheetIds?: string[]) => string;
};

/** Links for the standalone Quick Build page under Sales. */
export const quickBuildPageLinks = {
  /** The page itself: pick or create the job. */
  start: QUICK_BUILD_PATH,
  /**
   * The page with a draft saved for later (from before each job had its
   * own Quick Build) waiting for its job.
   */
  draft: (draftId: string) => withQuery(QUICK_BUILD_PATH, { draft: draftId }),
  /** The full-width editor for a job's saved sheets. */
  edit: (jobId: string, sheetIds?: string[]) =>
    withQuery(QUICK_BUILD_PATH, {
      edit: jobId,
      sheets: sheetIds?.length ? sheetIds.join(",") : null,
    }),
};

/** Links for the Quick Build tab on a job's page. */
export function jobQuickBuildLinks(jobId: string): QuickBuildLinks {
  const base = `/jobs/${jobId}?tab=quick-build`;
  return {
    // Says "new" outright: the bare tab opens on the saved sheets when the
    // grid is empty and the job has some.
    start: withQuery(base, { view: "new" }),
    edit: (_jobId, sheetIds) =>
      withQuery(base, {
        view: "edit",
        sheets: sheetIds?.length ? sheetIds.join(",") : null,
      }),
  };
}

/** The shapes "+ Add structure" on Saved Sheets can start, as the link says them. */
const ADD_SHAPE_PARAMS = { CIRCULAR: "circular", RECTANGULAR: "rect" } as const;

/**
 * Saved Sheets → "+ Add structure": the job's Quick Build grid with one more
 * structure of that shape already started (see withAddedStructure).
 */
export function jobQuickBuildAddHref(
  jobId: string,
  shape: "CIRCULAR" | "RECTANGULAR",
): string {
  return withQuery(`/jobs/${jobId}?tab=quick-build`, {
    view: "new",
    add: ADD_SHAPE_PARAMS[shape],
  });
}

/** The shape an `add` query value asks for; null for anything else. */
export function quickBuildAddShape(
  value: string | null | undefined,
): "CIRCULAR" | "RECTANGULAR" | null {
  const wanted = value?.trim().toLowerCase();
  if (wanted === ADD_SHAPE_PARAMS.CIRCULAR) {
    return "CIRCULAR";
  }
  return wanted === ADD_SHAPE_PARAMS.RECTANGULAR ? "RECTANGULAR" : null;
}

/**
 * The New Quote page, filled from a job's saved Quick Build sheets (the
 * structures, then their castings). `sheetIds` narrows it to those sheets.
 */
export function quoteFromSheetsHref(jobId: string, sheetIds?: string[]): string {
  return withQuery("/quotes/new", {
    jobId,
    fromSheets: sheetIds?.length ? sheetIds.join(",") : "all",
  });
}

/**
 * The New Quote page, filled from everything the job's Quick Build has for
 * a quote: its saved drill sheets and the structures marked For Quote in its
 * grid (the structures, then their castings). The Start Quote link beside
 * Ready for Quote.
 */
export function quoteFromQuickBuildHref(jobId: string): string {
  return withQuery("/quotes/new", { jobId, fromQuickBuild: "all" });
}
