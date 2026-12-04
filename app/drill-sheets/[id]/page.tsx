import { castingNameForSheet } from "@/lib/casting-by-others";
import { loadMoldSheetSettings } from "@/lib/mold-sheet-settings-load";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { DrillSheetPreview } from "@/components/drill-sheets/drill-sheet-preview";
import { DeleteDrillSheetButton } from "@/components/drill-sheets/delete-drill-sheet-button";
import {
  DrillSheetJobNav,
  type JobSheetNavEntry,
} from "@/components/drill-sheets/drill-sheet-job-nav";
import { DrillSheetPdfButton } from "@/components/drill-sheets/drill-sheet-pdf-button";
import { RectSheetDetailView } from "@/components/drill-sheets/rect-sheet-detail-view";
import {
  buildDrillSheetDetail,
  drillSheetDetailInclude,
} from "@/lib/drill-sheet-detail";
import {
  buildRectSheetFormValues,
  rectPayloadFromFormValues,
  rectSheetDetailInclude,
} from "@/lib/rect-sheet-detail";
import { loadAndComputeRectSheet } from "@/lib/rect-sheet-persistence";
import { getPriceListIdForStructure } from "@/lib/structure-pricing";
import {
  approvedDrawingDownloadUrl,
  loadApprovedDrawingInfo,
  type ApprovedDrawingInfo,
} from "@/lib/approve-drawing/current";
import { formatSheetDate } from "@/lib/date-only";
import { prisma } from "@/lib/prisma";

import { BackButton } from "@/components/dashboard/back-button";
type DrillSheetDetailPageProps = {
  params: Promise<{ id: string }>;
};

/** The job's viewable sheets in natural structure-number order. */
async function loadJobSheetNav(
  jobId: string | null,
): Promise<JobSheetNavEntry[]> {
  if (!jobId) {
    return [];
  }
  const rows = await prisma.jobStructure.findMany({
    // Placeholder structures without a calc row have no sheet to view.
    where: { jobId, calc: { isNot: null } },
    select: { id: true, structureNumber: true },
  });
  return rows
    .map((row) => ({
      id: row.id,
      structureNumber: row.structureNumber ?? "",
    }))
    .sort((a, b) =>
      a.structureNumber.localeCompare(b.structureNumber, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    );
}

const headerButtonClassName =
  "rounded-lg btn-plain px-3 py-1.5 text-2xs font-semibold";

/**
 * The signed copy filed by Approve Drawing, in front of the sheet's own
 * buttons: from approval on it is the drawing the shop works from.
 */
function ApprovedDrawingHeaderLink({
  approved,
}: {
  approved: ApprovedDrawingInfo | null;
}) {
  if (!approved) {
    return null;
  }
  return (
    <>
      {approved.changedNote ? (
        <span className="text-2xs font-medium text-amber-700">
          {approved.changedNote}
        </span>
      ) : null}
      <a
        href={approvedDrawingDownloadUrl(approved.fileId)}
        target="_blank"
        rel="noopener noreferrer"
        title={`The signed copy, approved ${approved.approvedOn}`}
        className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-2xs font-semibold text-sky-800 hover:bg-sky-100"
      >
        Approved Drawing
      </a>
    </>
  );
}

export default async function DrillSheetDetailPage({
  params,
}: DrillSheetDetailPageProps) {
  const { id } = await params;

  const shapeRow = await prisma.jobStructure.findUnique({
    where: { id },
    select: { structureTemplate: { select: { shape: true } } },
  });
  if (!shapeRow) {
    notFound();
  }

  if (shapeRow.structureTemplate?.shape === "RECTANGULAR") {
    return <RectSheetDetail id={id} />;
  }

  const sheet = await prisma.jobStructure.findUnique({
    where: { id },
    include: drillSheetDetailInclude,
  });

  if (!sheet) {
    notFound();
  }

  const detail = buildDrillSheetDetail(sheet, await loadMoldSheetSettings());
  if (!detail) {
    notFound();
  }

  const { meta, result } = detail;
  const [navEntries, approvedDrawing] = await Promise.all([
    loadJobSheetNav(sheet.jobId),
    loadApprovedDrawingInfo(prisma, id),
  ]);

  return (
    <DashboardShell
      title={`Drill Sheet — ${sheet.structureNumber ?? "Untitled"}`}
      subtitle={sheet.structureTemplate?.name ?? "Circular manhole"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <BackButton href="/drill-sheets" label="Back to Workbook" />
          <DrillSheetJobNav entries={navEntries} currentId={sheet.id} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ApprovedDrawingHeaderLink approved={approvedDrawing} />
          <Link
            href={`/drill-sheets/${sheet.id}/edit`}
            className={headerButtonClassName}
          >
            Edit
          </Link>
          <Link
            href={`/drill-sheets/${sheet.id}/preview`}
            className={headerButtonClassName}
          >
            Preview/Print
          </Link>
          <a
            href={`/api/drill-sheets/${sheet.id}/preview`}
            target="_blank"
            rel="noopener noreferrer"
            className={headerButtonClassName}
          >
            View PDF
          </a>
          <DrillSheetPdfButton drillSheetId={sheet.id} />
          <DeleteDrillSheetButton drillSheetId={sheet.id} />
        </div>
      </div>

      <div className="mt-4">
        <p className="mb-3 text-xs text-slate-500">
          Live calculation preview below. Open{" "}
          <Link
            href={`/drill-sheets/${sheet.id}/preview`}
            className="font-medium text-slate-700 hover:text-slate-900"
          >
            Preview/Print
          </Link>{" "}
          to see your uploaded fillable PDF template.
        </p>
        <DrillSheetPreview meta={meta} result={result} />
      </div>
    </DashboardShell>
  );
}

async function RectSheetDetail({ id }: { id: string }) {
  const sheet = await prisma.jobStructure.findUnique({
    where: { id },
    include: rectSheetDetailInclude,
  });
  if (!sheet || !sheet.structureTemplateId) {
    notFound();
  }

  // Recompute through the exact pipeline the save actions use so the detail
  // view always matches the stored inputs (and picks up catalog fixes).
  // Priced from the structure's quote list, like the save and edit paths —
  // not the default list, which showed a different price than was quoted.
  const formValues = buildRectSheetFormValues(sheet);
  const { result, casting } = await loadAndComputeRectSheet(
    rectPayloadFromFormValues(formValues),
    { priceListId: await getPriceListIdForStructure(id) },
  );
  const [navEntries, approvedDrawing] = await Promise.all([
    loadJobSheetNav(sheet.jobId),
    loadApprovedDrawingInfo(prisma, id),
  ]);

  return (
    <DashboardShell
      title={`Rect Sheet — ${sheet.structureNumber ?? "Untitled"}`}
      subtitle={sheet.structureTemplate?.name ?? "Rectangular structure"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <BackButton href="/drill-sheets" label="Back to Workbook" />
          <DrillSheetJobNav entries={navEntries} currentId={sheet.id} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ApprovedDrawingHeaderLink approved={approvedDrawing} />
          <Link
            href={`/drill-sheets/rect/${sheet.id}/edit`}
            className={headerButtonClassName}
          >
            Edit
          </Link>
          <a
            href={`/api/drill-sheets/${sheet.id}/preview`}
            target="_blank"
            rel="noopener noreferrer"
            className={headerButtonClassName}
          >
            View PDF
          </a>
          <DrillSheetPdfButton drillSheetId={sheet.id} />
          <DeleteDrillSheetButton drillSheetId={sheet.id} />
        </div>
      </div>

      <div className="mt-4">
        <RectSheetDetailView
          result={result}
          meta={{
            structureNumber: sheet.structureNumber ?? "",
            contractor: sheet.calc?.contractorName ?? "",
            project: sheet.calc?.projectName ?? "",
            templateName: sheet.structureTemplate?.name ?? "",
            castingName:
              castingNameForSheet(
                casting?.name,
                formValues.castingByOthers,
                sheet.castings.slice(1).map((extra) => ({
                  name: extra.castingDescription,
                  byOthers: extra.byOthers,
                })),
              ) || null,
          }}
          agencyStandard={sheet.structureTemplate?.agencyStandard ?? null}
          dateText={
            sheet.calc?.sheetDate ? formatSheetDate(sheet.calc.sheetDate) : ""
          }
        />
      </div>
    </DashboardShell>
  );
}
