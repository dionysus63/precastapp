// Links into Quick Build (the drill-sheet grid once called One-Off). Every
// Quick Build belongs to a job and lives on that job's Quick Build tab, in
// one grid with the job's drill sheets; the page under Sales picks (or
// creates) the job and still hosts an editor for only a job's saved sheets.
// Every link is built here.
//
// Safe to import from both server and client modules.

export const QUICK_BUILD_PATH = "/quotes/quick-build";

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

/**
 * Links for the Quick Build tab on a job's page: the one grid with the job's
 * drill sheets and the structures that are not drill sheets yet.
 */
export function jobQuickBuildLinks(jobId: string): { start: string } {
  return { start: `/jobs/${jobId}?tab=quick-build` };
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
