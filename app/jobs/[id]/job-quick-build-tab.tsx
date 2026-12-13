import Link from "next/link";
import { AppPermission } from "@/app/generated/prisma/client";
import { OneOffAllSheetsButton } from "@/components/quotes/one-off/one-off-all-sheets-button";
import { OneOffDrillSheets } from "@/components/quotes/one-off/one-off-drill-sheets";
import { hasPermission, type AuthUser } from "@/lib/auth/permissions";
import { OneOffDraftsCard } from "@/components/quotes/one-off/one-off-drafts-card";
import { loadJobQuickBuild } from "@/lib/quotes/job-quick-build-load";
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
import { quoteFromQuickBuildHref } from "@/lib/quotes/quick-build-links";

/**
 * Job page → Quick Build: every structure of the job in one grid per shape
 * (setup strip, sideways grid and live PDF). The drill sheets the job
 * already has stand on the left and can be changed there; the structures
 * that are not drill sheets yet stand on the right, kept on the job until
 * their sheets are made. "Create Quote" starts a quote from the sheets and
 * the structures marked for a quote.
 */
export async function JobQuickBuildTab({
  jobId,
  user,
}: {
  jobId: string;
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

  const saved = await loadJobQuickBuild(jobId);
  const hasSheets = job.sheetCount > 0;

  // The job's drill sheets, or the grid's rows, on a since-retired template
  // keep it available in the pickers.
  const usedTemplateIds = [
    ...new Set([
      ...(hasSheets ? await jobTemplateIds(jobId) : []),
      ...(saved ? draftTemplateIds(saved.state) : []),
    ]),
  ];
  const [{ circularOptions, rectOptions }, prices, drafts, quoteSummary] =
    await Promise.all([
      loadOneOffOptions(usedTemplateIds),
      loadOneOffPrices(user),
      // Saved "for later" before each job kept its own Quick Build.
      loadOneOffDraftSummaries({ jobId }),
      hasSheets && user && (await hasPermission(user, AppPermission.QUOTES_MANAGE))
        ? summarizeSheetsForQuote(jobId, null)
        : null,
    ]);
  // The drill sheets the job already has, as rows of the same grids.
  const sheets = hasSheets
    ? await loadOneOffEditData(
        jobId,
        null,
        circularOptions.templates,
        rectOptions.templates,
        rectOptions.openingSizes,
      )
    : null;

  return (
    <div className="space-y-4">
      <div
        data-quick-build-header
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <p className="min-w-0 flex-1 text-xs text-slate-500">
          {hasSheets
            ? `Every structure of ${job.jobNumber} in one grid: its drill sheets on the left, and on the right, in blue, the structures that are not drill sheets yet.`
            : `Structures stay in this grid, saved on ${job.jobNumber}, until their drill sheets are made.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {hasSheets ? (
            <OneOffAllSheetsButton
              jobId={jobId}
              jobNumber={job.jobNumber}
              projectName={job.projectName}
              sheetCount={job.sheetCount}
              structureIds={[]}
              unsavedNote
            />
          ) : null}
          {quoteSummary ? (
            <CreateQuoteFromSheets
              href={quoteFromQuickBuildHref(jobId)}
              summary={quoteSummary}
            />
          ) : null}
        </div>
      </div>
      <OneOffDraftsCard drafts={drafts} />
      <OneOffDrillSheets
        // One grid per job. Not keyed on the save time: a save refreshes this
        // tab's data, and a remount would throw away Undo and the notes.
        key={jobId}
        circularOptions={circularOptions}
        rectOptions={rectOptions}
        job={job}
        saved={saved}
        sheets={sheets}
        prices={prices}
      />
    </div>
  );
}

/**
 * "Create Quote": opens the New Quote form filled with the job's drill
 * sheets, the structures marked For Quote in the grid, and their castings.
 * A sheet one of the job's quotes already has is left out, so the same
 * structure is not quoted twice.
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
    `Opens a new quote for this job with ${quotableCount === 1 ? "its drill sheet" : `its ${quotableCount} drill sheets`}, the structures marked For Quote in the grid, and their castings already on it, priced from the price list. Nothing is saved until you save the quote.`,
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
