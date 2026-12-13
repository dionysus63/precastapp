import Link from "next/link";
import { AppPermission } from "@/app/generated/prisma/client";
import { OneOffAllSheetsButton } from "@/components/quotes/one-off/one-off-all-sheets-button";
import { OneOffDrillSheets } from "@/components/quotes/one-off/one-off-drill-sheets";
import { OneOffEditSheets } from "@/components/quotes/one-off/one-off-edit-sheets";
import { TabBar, TabLink } from "@/components/ui/tabs";
import { hasPermission, type AuthUser } from "@/lib/auth/permissions";
import { OneOffDraftsCard } from "@/components/quotes/one-off/one-off-drafts-card";
import { startFromLastSheet } from "@/lib/quotes/job-quick-build";
import { loadJobQuickBuild } from "@/lib/quotes/job-quick-build-load";
import { countDraftRows } from "@/lib/quotes/one-off-draft";
import { loadOneOffDraftSummaries } from "@/lib/quotes/one-off-draft-load";
import { loadOneOffEditData } from "@/lib/quotes/one-off-edit";
import { loadOneOffJobDetails } from "@/lib/quotes/one-off-job";
import {
  draftTemplateIds,
  jobTemplateIds,
  loadOneOffOptions,
} from "@/lib/quotes/one-off-page-data";
import {
  canSeeQuotePrices,
  loadOneOffPrices,
} from "@/lib/quotes/one-off-prices-load";
import { joinNames } from "@/lib/quotes/quote-from-sheets";
import {
  summarizeSheetsForQuote,
  type SheetsForQuoteSummary,
} from "@/lib/quotes/quote-from-sheets-load";
import {
  jobQuickBuildLinks,
  jobQuickBuildView,
  quickBuildAddShape,
  quickBuildPageLinks,
  quoteFromSheetsHref,
} from "@/lib/quotes/quick-build-links";

/** The Quick Build tab's own query string, as the job page received it. */
export type JobQuickBuildParams = {
  view?: string;
  sheets?: string;
  /** Saved Sheets → "+ Add structure": the shape to start one more of. */
  add?: string;
};

/**
 * Job page → Quick Build: the job's one Quick Build (setup strip, sideways
 * grid and live PDF). Its structures are kept on the job until their drill
 * sheets are made. "Saved Sheets" flips to the edit grids for the drill
 * sheets the job already has, and is where the tab opens when the grid is
 * empty and the job has some. From there "Create Quote" starts a quote from
 * those sheets.
 */
export async function JobQuickBuildTab({
  jobId,
  params,
  user,
}: {
  jobId: string;
  params: JobQuickBuildParams;
  user: AuthUser | null;
}) {
  const canManage = user
    ? await hasPermission(user, AppPermission.STRUCTURES_MANAGE)
    : false;
  if (!canManage) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        Quick Build needs the Structures permission. Ask an admin to grant
        it under Settings → Users &amp; Access.
      </p>
    );
  }

  const job = await loadOneOffJobDetails(jobId, {
    quotedPrices: await canSeeQuotePrices(user),
  });
  if (!job) {
    return (
      <p className="text-sm text-slate-600">
        That job was not found. It may have been deleted.
      </p>
    );
  }

  const links = jobQuickBuildLinks(jobId);
  const saved = await loadJobQuickBuild(jobId);
  /** Structures in the job's grid that are not drill sheets yet. */
  const gridCount = saved ? countDraftRows(saved.state) : 0;
  const editing =
    jobQuickBuildView({
      view: params.view,
      gridCount,
      sheetCount: job.sheetCount,
    }) === "edit";
  const sheetIds = editing
    ? (params.sheets ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    : [];

  // Sheets being edited, or the grid's rows, on a since-retired template
  // keep it available in the pickers.
  const usedTemplateIds = editing
    ? await jobTemplateIds(jobId)
    : saved
      ? draftTemplateIds(saved.state)
      : [];
  const [{ circularOptions, rectOptions }, prices, drafts, quoteSummary] =
    await Promise.all([
      loadOneOffOptions(usedTemplateIds),
      loadOneOffPrices(user),
      // Saved "for later" before each job kept its own Quick Build.
      loadOneOffDraftSummaries({ jobId }),
      editing && user && (await hasPermission(user, AppPermission.QUOTES_MANAGE))
        ? summarizeSheetsForQuote(jobId, sheetIds.length > 0 ? sheetIds : null)
        : null,
    ]);

  const header = (
    <TabBar
      label="Quick Build view"
      trailing={
        <>
          <span className="text-xs text-slate-500">
            {editing
              ? "Change cells on the saved drill sheets; only changed rows are saved."
              : `Structures stay in this grid, saved on ${job.jobNumber}, until their drill sheets are made.`}
            {editing && gridCount === 0 && drafts.length > 0 ? (
              <>
                {" "}
                <Link href={links.start} className="font-medium text-sky-600 hover:underline">
                  {drafts.length === 1
                    ? "1 draft saved for later before"
                    : `${drafts.length} drafts saved for later before`}
                </Link>
              </>
            ) : null}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {editing ? (
              <OneOffAllSheetsButton
                jobId={jobId}
                jobNumber={job.jobNumber}
                projectName={job.projectName}
                sheetCount={sheetIds.length > 0 ? sheetIds.length : job.sheetCount}
                structureIds={sheetIds}
                unsavedNote
              />
            ) : null}
            {quoteSummary ? (
              <CreateQuoteFromSheets
                href={quoteFromSheetsHref(jobId, sheetIds)}
                summary={quoteSummary}
              />
            ) : null}
            {editing ? (
              <Link
                href={quickBuildPageLinks.edit(jobId)}
                className="text-xs font-medium text-sky-600 hover:underline"
              >
                Open full Quick Build page →
              </Link>
            ) : null}
          </div>
        </>
      }
    >
      <TabLink
        href={links.start}
        active={!editing}
        count={gridCount > 0 ? gridCount : undefined}
      >
        Quick Build
      </TabLink>
      {job.sheetCount > 0 ? (
        <TabLink href={links.edit(jobId)} active={editing} count={job.sheetCount}>
          Saved Sheets
        </TabLink>
      ) : null}
    </TabBar>
  );

  if (editing) {
    const data = await loadOneOffEditData(
      jobId,
      sheetIds,
      circularOptions.templates,
      rectOptions.templates,
      rectOptions.openingSizes,
    );
    return (
      <div className="space-y-4">
        {header}
        {sheetIds.length > 0 ? (
          <p className="text-xs text-slate-500">
            Showing only the sheets just created.{" "}
            <Link href={links.edit(jobId)} className="font-semibold text-sky-600 hover:underline">
              Show every saved sheet
            </Link>
          </p>
        ) : null}
        {data ? (
          <OneOffEditSheets
            // Remount on a fresh load so the grids start from the saved sheets.
            key={`${jobId}:${sheetIds.join(",")}`}
            data={data}
            circularOptions={circularOptions}
            rectOptions={rectOptions}
            prices={prices}
          />
        ) : (
          <p className="text-sm text-slate-600">
            That job was not found. It may have been deleted.
          </p>
        )}
      </div>
    );
  }

  // Saved Sheets → "+ Add structure": the grid opens with one more
  // structure. A grid with no rows starts it from the job's last saved
  // sheet of that shape.
  const addShape = quickBuildAddShape(params.add);
  let addOnOpen: React.ComponentProps<typeof OneOffDrillSheets>["addOnOpen"] =
    null;
  if (addShape) {
    const sheets = await loadOneOffEditData(
      jobId,
      [],
      circularOptions.templates,
      rectOptions.templates,
      rectOptions.openingSizes,
    );
    const circularShape = addShape === "CIRCULAR";
    addOnOpen = {
      shape: addShape,
      start: startFromLastSheet(
        addShape,
        (circularShape ? sheets?.circular : sheets?.rect)?.map(
          (sheet) => sheet.row,
        ) ?? [],
        (circularShape ? circularOptions : rectOptions).templates.map(
          (template) => template.id,
        ),
      ),
    };
  }

  return (
    <div className="space-y-4">
      {header}
      <OneOffDraftsCard drafts={drafts} />
      <OneOffDrillSheets
        // One grid per job. Not keyed on the save time: a save refreshes this
        // tab's data, and a remount would throw away Undo and the notes.
        key={jobId}
        circularOptions={circularOptions}
        rectOptions={rectOptions}
        job={job}
        saved={saved}
        prices={prices}
        addOnOpen={addOnOpen}
      />
    </div>
  );
}

/**
 * Saved Sheets → "Create Quote": opens the New Quote form filled with the
 * saved structures and their castings. A sheet one of the job's quotes
 * already has is left out, so the same structure is not quoted twice.
 */
function CreateQuoteFromSheets({
  href,
  summary,
}: {
  href: string;
  summary: SheetsForQuoteSummary;
}) {
  const { quotableCount, leftOut } = summary;
  const quotes = new Map<string, { id: string; quoteNumber: string }>();
  for (const sheet of leftOut) {
    quotes.set(sheet.quote.id, sheet.quote);
  }
  const onQuotes = [...quotes.values()];

  if (quotableCount === 0) {
    if (onQuotes.length === 0) {
      return null;
    }
    return (
      <span className="text-xs text-slate-500">
        {leftOut.length === 1 ? "This sheet is" : "These sheets are"} already on quote{" "}
        {onQuotes.map((quote, index) => (
          <span key={quote.id}>
            {index > 0 ? ", " : ""}
            <Link
              href={`/quotes/${quote.id}`}
              className="font-semibold text-sky-600 hover:underline"
            >
              {quote.quoteNumber}
            </Link>
          </span>
        ))}
      </span>
    );
  }

  const title = [
    `Opens a new quote for this job with ${quotableCount === 1 ? "this structure" : `these ${quotableCount} structures`} and ${quotableCount === 1 ? "its casting" : "their castings"} already on it, priced from the price list. Nothing is saved until you save the quote.`,
    leftOut.length > 0
      ? `Left out, already on quote ${joinNames(onQuotes.map((quote) => quote.quoteNumber))}: ${joinNames(leftOut.map((sheet) => sheet.structureNumber))}.`
      : "",
    "Changes you haven't saved yet are not in the quote.",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Link
      href={href}
      title={title}
      className="rounded-lg btn-plain px-3 py-1.5 text-xs font-semibold"
    >
      {leftOut.length > 0
        ? `Create Quote (${quotableCount} not quoted yet)`
        : "Create Quote"}
    </Link>
  );
}
