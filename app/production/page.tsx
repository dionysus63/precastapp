import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  ProductionBoard,
  type ProductionQueueItem,
} from "@/components/production/production-board";
import {
  APPROVED_DRAWING_INCLUDE,
  approvedDrawingInfo,
  type ApprovedDrawingSource,
} from "@/lib/approve-drawing/current";
import { formatDateShort } from "@/lib/format";
import { resolveCreateDrillSheetHref } from "@/lib/needs-drill-sheet";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";
import Link from "next/link";
import {
  hiddenOnQuotingJobsWhere,
  needsDrillSheetWhere,
  notSubmittedQueueWheres,
} from "@/lib/production-queues";
import { parseRectStructureConfigJson } from "@/lib/quotes/rect-structure-workbook";
import { withDatabaseRetry } from "@/lib/prisma";

function mapStructure(row: {
  id: string;
  structureNumber: string | null;
  description: string | null;
  status: string;
  needsSubmittal: boolean;
  usedGeneratedSubmittalForApproval: boolean;
  madeDate: Date | null;
  productionDate: Date | null;
  submittedDate: Date | null;
  quantity: { toString(): string } | null;
  unit: string | null;
  structureTemplateId: string | null;
  job: {
    id: string;
    jobNumber: string;
    projectName: string;
    customerName: string;
  } | null;
  quote: { quoteNumber: string } | null;
  product: { productCode: string; name: string } | null;
  calc?: ApprovedDrawingSource["calc"];
  approvedDrawings?: ApprovedDrawingSource["approvedDrawings"];
}): ProductionQueueItem {
  return {
    id: row.id,
    structureNumber: row.structureNumber,
    description: row.description,
    status: row.status,
    quantity: row.quantity?.toString() ?? null,
    unit: row.unit,
    jobId: row.job?.id ?? null,
    jobNumber: row.job?.jobNumber ?? null,
    projectName: row.job?.projectName ?? null,
    customerName: row.job?.customerName ?? null,
    quoteNumber: row.quote?.quoteNumber ?? null,
    productCode: row.product?.productCode ?? null,
    productName: row.product?.name ?? null,
    needsSubmittal: row.needsSubmittal,
    usedGeneratedSubmittalForApproval: row.usedGeneratedSubmittalForApproval,
    madeDate: row.madeDate ? formatDateShort(row.madeDate) : null,
    productionDate: row.productionDate
      ? formatDateShort(row.productionDate)
      : null,
    submittedDate: row.submittedDate
      ? formatDateShort(row.submittedDate)
      : null,
    drillSheetId: row.structureTemplateId ? row.id : null,
    approvedDrawing: approvedDrawingInfo(row),
  };
}

const QUEUE_LIMIT = 250;

const structureInclude = {
  job: {
    select: {
      id: true,
      jobNumber: true,
      projectName: true,
      customerName: true,
    },
  },
  quote: { select: { id: true, quoteNumber: true } },
  product: { select: { productCode: true, name: true } },
  ...APPROVED_DRAWING_INCLUDE,
} as const;

export default async function ProductionPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; quoting?: string }>;
}) {
  const { tab, quoting } = await searchParams;
  // Structures on jobs still in Quoting are bids: off the board unless asked.
  const showQuoting = quoting === "show";

  // Each queue loads at most QUEUE_LIMIT rows to keep the board fast; the
  // counts below are the true totals, so the board can say when a queue is
  // showing only part of its rows instead of silently dropping them.
  const approvedWhere = { status: "APPROVED" } as const;
  const inProductionWhere = { status: "IN_PRODUCTION" } as const;
  const readyToShipWhere = { status: "MADE" } as const;
  const awaitingWhere = { status: "SUBMITTED" } as const;
  const {
    needsSubmittal: needsSubmittalWhere,
    skippableApproval: skippableApprovalWhere,
  } = notSubmittedQueueWheres(showQuoting);
  const needsDrillSheetQueueWhere = {
    status: "NOT_SUBMITTED",
    ...needsDrillSheetWhere,
  } as const;

  const [
    approvedQueue,
    inProductionQueue,
    readyToShip,
    awaiting,
    needsSubmittal,
    skippableApproval,
    needsDrillSheet,
    totals,
  ] = await Promise.all([
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: approvedWhere,
        orderBy: [{ approvedDate: "asc" }, { createdAt: "asc" }],
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: inProductionWhere,
        orderBy: [{ productionDate: "asc" }, { createdAt: "asc" }],
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: readyToShipWhere,
        orderBy: [{ madeDate: "asc" }, { createdAt: "asc" }],
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: awaitingWhere,
        orderBy: { submittedDate: "desc" },
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: needsSubmittalWhere,
        orderBy: { createdAt: "desc" },
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: skippableApprovalWhere,
        orderBy: { createdAt: "desc" },
        take: QUEUE_LIMIT,
        include: structureInclude,
      }),
    ),
    withDatabaseRetry((prisma) =>
      prisma.jobStructure.findMany({
        where: needsDrillSheetQueueWhere,
        orderBy: { createdAt: "desc" },
        take: QUEUE_LIMIT,
        include: {
          ...structureInclude,
          quoteLineItems: {
            select: { structureConfigJson: true, statusNote: true },
            take: 1,
          },
        },
      }),
    ),
    // One connection for all seven counts.
    withDatabaseRetry((prisma) =>
      prisma.$transaction([
        prisma.jobStructure.count({ where: approvedWhere }),
        prisma.jobStructure.count({ where: inProductionWhere }),
        prisma.jobStructure.count({ where: readyToShipWhere }),
        prisma.jobStructure.count({ where: needsSubmittalWhere }),
        prisma.jobStructure.count({ where: needsDrillSheetQueueWhere }),
        prisma.jobStructure.count({ where: awaitingWhere }),
        prisma.jobStructure.count({ where: skippableApprovalWhere }),
        prisma.jobStructure.count({ where: hiddenOnQuotingJobsWhere }),
      ]),
    ),
  ]);
  const [
    approvedTotal,
    inProductionTotal,
    readyToShipTotal,
    needsSubmittalTotal,
    needsDrillSheetTotal,
    awaitingTotal,
    skippableApprovalTotal,
    onQuotingJobsTotal,
  ] = totals;
  const tabQuery = tab ? `tab=${encodeURIComponent(tab)}` : "";

  const awaitingApproval: ProductionQueueItem[] = [
    ...awaiting.map(mapStructure),
    ...skippableApproval.map((row) => ({
      ...mapStructure(row),
      noSubmittalRequired: true,
    })),
  ];

  const needsDrillSheetItems: ProductionQueueItem[] = needsDrillSheet.map(
    (row) => {
      const configJson = row.quoteLineItems[0]?.structureConfigJson ?? null;
      const statusNote = row.quoteLineItems[0]?.statusNote ?? null;
      // A structure still in the job's Quick Build grid is finished there.
      const isRect =
        statusNote !== IN_QUICK_BUILD_NOTE &&
        parseRectStructureConfigJson(configJson) != null;
      return {
        ...mapStructure(row),
        createDrillSheetHref: resolveCreateDrillSheetHref(
          row.id,
          row.quote?.id ?? null,
          configJson,
          { jobId: row.jobId, statusNote },
        ),
        // Rect placeholders can also be completed in bulk per quote.
        completeWorkbookHref:
          isRect && row.quote?.id
            ? `/quotes/${row.quote.id}/complete-drill-sheets`
            : null,
      };
    },
  );

  return (
    <DashboardShell
      title="Production"
    >
      {onQuotingJobsTotal > 0 ? (
        <p
          className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
          data-quoting-structures-note
        >
          {showQuoting
            ? `Showing ${onQuotingJobsTotal} structure${onQuotingJobsTotal === 1 ? "" : "s"} on jobs still in Quoting.`
            : `${onQuotingJobsTotal} structure${onQuotingJobsTotal === 1 ? "" : "s"} on jobs still in Quoting ${onQuotingJobsTotal === 1 ? "is" : "are"} not shown. ${onQuotingJobsTotal === 1 ? "It shows" : "They show"} here once a quote for the job is marked Won.`}{" "}
          <Link
            href={
              showQuoting
                ? `/production${tabQuery ? `?${tabQuery}` : ""}`
                : `/production?${tabQuery ? `${tabQuery}&` : ""}quoting=show`
            }
            className="font-semibold text-sky-600 hover:underline"
          >
            {showQuoting ? "Hide them" : "Show them"}
          </Link>
        </p>
      ) : null}
      <ProductionBoard
        approved={approvedQueue.map(mapStructure)}
        inProduction={inProductionQueue.map(mapStructure)}
        readyToShip={readyToShip.map(mapStructure)}
        needsSubmittal={needsSubmittal.map(mapStructure)}
        needsDrillSheet={needsDrillSheetItems}
        awaitingApproval={awaitingApproval}
        totals={{
          approved: approvedTotal,
          "in-production": inProductionTotal,
          "ready-to-ship": readyToShipTotal,
          "needs-submittal": needsSubmittalTotal,
          "needs-drill-sheet": needsDrillSheetTotal,
          "awaiting-approval": awaitingTotal + skippableApprovalTotal,
        }}
        initialTab={tab}
      />
    </DashboardShell>
  );
}
