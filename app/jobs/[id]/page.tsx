import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  JobDetailContent,
  JobDetailTabSkeleton,
} from "@/components/jobs/job-detail-content";
import type { JobDetailTab } from "@/components/jobs/job-utils";
import { mapJobToDetailView } from "@/lib/job-detail-mapper";
import { getFavoriteJobIdsForUser } from "@/lib/job-favorites";
import { getCurrentUser } from "@/lib/auth/session";
import { withDatabaseRetry } from "@/lib/prisma";
import { JobTabContent } from "./job-tab-content";

type JobDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    tab?: string;
    category?: string;
    folderError?: string;
    /** Quick Build tab: "edit" shows the job's saved sheets. */
    view?: string;
    /** Quick Build tab, edit view: only these sheet ids. */
    sheets?: string;
    /** Quick Build tab, grid: opens with one more structure of this shape. */
    add?: string;
  }>;
};

const VALID_TABS: JobDetailTab[] = [
  "overview",
  "bidding",
  "quotes",
  "quick-build",
  "deliveries",
  "progress",
  "production",
  "invoices",
  "construction-plans",
  "purchase-orders",
  "tax-exempt-cert",
  "files",
];

function resolveTab(tab?: string): JobDetailTab {
  return VALID_TABS.includes(tab as JobDetailTab)
    ? (tab as JobDetailTab)
    : "overview";
}

export default async function JobDetailPage({
  params,
  searchParams,
}: JobDetailPageProps) {
  const { id } = await params;
  const { tab, category, folderError, view, sheets, add } = await searchParams;

  const activeTab = resolveTab(tab);
  const user = await getCurrentUser();

  // Lightweight always-on load: base job row, relation counts for the tab
  // badges, and the skinny relation slices the header needs (PO, bidding).
  // Full relations load per tab inside JobTabContent.
  const [job, favoriteJobIds] = await Promise.all([
    withDatabaseRetry((prisma) =>
      prisma.job.findUnique({
        where: { id },
        include: {
          _count: {
            select: {
              quotes: true,
              bidders: true,
              deliveryTickets: true,
              jobStructures: true,
              invoices: true,
            },
          },
          quotes: {
            select: {
              id: true,
              status: true,
              customerPO: true,
              updatedAt: true,
            },
          },
          bidders: {
            select: {
              isWinner: true,
              customer: { select: { name: true } },
              quotes: {
                orderBy: { updatedAt: "desc" },
                take: 1,
                select: { sentAt: true },
              },
            },
          },
          createdBy: { select: { displayName: true } },
        },
      }),
    ),
    user ? getFavoriteJobIdsForUser(user.id) : Promise.resolve([]),
  ]);

  if (!job) {
    notFound();
  }

  const detail = mapJobToDetailView(job);

  return (
    <DashboardShell
      // Quick Build puts a live sheet preview beside its grid, so that tab
      // uses the whole window like the standalone Quick Build page.
      width={activeTab === "quick-build" ? "full" : "standard"}
      title={`${detail.jobNumber} — ${detail.projectName}`}
    >
      {folderError && !detail.folderPath ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The job was saved, but its folder could not be created. Use the
          &ldquo;Create Folder&rdquo; button below to retry.
        </div>
      ) : null}
      <JobDetailContent
        detail={detail}
        activeTab={activeTab}
        isFavorited={favoriteJobIds.includes(id)}
      >
        <Suspense
          key={`${activeTab}:${category ?? ""}:${view ?? ""}:${sheets ?? ""}`}
          fallback={<JobDetailTabSkeleton />}
        >
          <JobTabContent
            jobId={id}
            activeTab={activeTab}
            category={category}
            quickBuild={{ view, sheets, add }}
            detail={detail}
            user={user}
          />
        </Suspense>
      </JobDetailContent>
    </DashboardShell>
  );
}
