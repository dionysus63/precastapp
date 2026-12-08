import Link from "next/link";
import { AppPermission } from "@/app/generated/prisma/client";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { OneOffAllSheetsButton } from "@/components/quotes/one-off/one-off-all-sheets-button";
import { OneOffDraftsCard } from "@/components/quotes/one-off/one-off-drafts-card";
import { OneOffEditSheets } from "@/components/quotes/one-off/one-off-edit-sheets";
import {
  QuickBuildJobPicker,
  type QuickBuildWaitingDraft,
} from "@/components/quotes/one-off/quick-build-job-picker";
import { requirePermission } from "@/lib/auth/session";
import { countDraftRows } from "@/lib/quotes/one-off-draft";
import {
  loadOneOffDraftForResume,
  loadOneOffDraftSummaries,
} from "@/lib/quotes/one-off-draft-load";
import { loadOneOffEditData } from "@/lib/quotes/one-off-edit";
import { jobTemplateIds, loadOneOffOptions } from "@/lib/quotes/one-off-page-data";
import { loadOneOffPrices } from "@/lib/quotes/one-off-prices-load";
import { quickBuildPageLinks } from "@/lib/quotes/quick-build-links";

type QuickBuildPageProps = {
  searchParams: Promise<{
    edit?: string | string[];
    sheets?: string | string[];
    draft?: string | string[];
  }>;
};

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * Sales → Quick Build. Every Quick Build belongs to a job and lives on that
 * job's Quick Build tab, so this page asks for the job (or creates it) and
 * goes there. `?draft=` brings a draft saved for later, from before each job
 * kept its own Quick Build, to be put on a job. `?edit=` is the full-width
 * editor for a job's saved sheets.
 */
export default async function QuickBuildPage({
  searchParams,
}: QuickBuildPageProps) {
  const user = await requirePermission(AppPermission.STRUCTURES_MANAGE);
  const params = await searchParams;
  const editJobId = single(params.edit);

  if (!editJobId) {
    const draftId = single(params.draft);
    const [resume, drafts] = await Promise.all([
      draftId ? loadOneOffDraftForResume(draftId) : null,
      loadOneOffDraftSummaries(),
    ]);
    const draftJob = resume?.state.job ?? null;
    const waiting: QuickBuildWaitingDraft | null = resume
      ? {
          id: resume.id,
          name: resume.name,
          rowCount: countDraftRows(resume.state),
          choice:
            draftJob?.mode === "new"
              ? {
                  mode: "new",
                  fields: draftJob.fields,
                  customerLabel: draftJob.customerLabel,
                }
              : draftJob?.mode === "existing" && resume.job
                ? { mode: "existing", job: resume.job }
                : null,
          jobMissing: resume.jobMissing,
        }
      : null;
    return (
      <DashboardShell title="Quick Build">
        <div className="space-y-4">
          {draftId && !resume ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              That saved draft was not found. It may have been deleted, or
              already moved into its job&apos;s Quick Build.
            </div>
          ) : null}
          <QuickBuildJobPicker
            // Remount when a different draft is waiting for its job.
            key={resume?.id ?? "pick"}
            draft={waiting}
          />
          <OneOffDraftsCard
            key={`drafts:${resume?.id ?? ""}`}
            drafts={drafts.filter((draft) => draft.id !== resume?.id)}
          />
        </div>
      </DashboardShell>
    );
  }

  const [{ circularOptions, rectOptions }, prices] = await Promise.all([
    // Sheets on a since-retired template keep it available.
    loadOneOffOptions(await jobTemplateIds(editJobId)),
    loadOneOffPrices(user),
  ]);
  const sheetIds = single(params.sheets)
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const data = await loadOneOffEditData(
    editJobId,
    sheetIds,
    circularOptions.templates,
    rectOptions.templates,
    rectOptions.openingSizes,
  );

  return (
    <DashboardShell
      width="full"
      title="Quick Build — Edit Sheets"
      subtitle={
        data
          ? `${data.job.jobNumber} — ${data.job.projectName} (${data.job.customerName})`
          : "Job not found"
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-4">
        <Link
          href={quickBuildPageLinks.start}
          className="text-xs font-medium text-sky-600 hover:underline"
        >
          ← Quick Build for another job
        </Link>
        {data ? (
          <Link
            href={`/jobs/${data.job.id}?tab=quick-build`}
            className="text-xs font-medium text-sky-600 hover:underline"
          >
            Open on the job page →
          </Link>
        ) : null}
        {data ? (
          <div className="ml-auto">
            <OneOffAllSheetsButton
              jobId={data.job.id}
              jobNumber={data.job.jobNumber}
              projectName={data.job.projectName}
              sheetCount={
                sheetIds.length > 0 ? sheetIds.length : data.job.sheetCount
              }
              structureIds={sheetIds}
              unsavedNote
            />
          </div>
        ) : null}
      </div>
      {data ? (
        <OneOffEditSheets
          // Remount on a fresh load so the grids start from the saved sheets.
          key={`${editJobId}:${sheetIds.join(",")}`}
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
    </DashboardShell>
  );
}
