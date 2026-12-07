import type { Prisma as PrismaTypes } from "@/app/generated/prisma/client";
import {
  computeQuoteTotalsFromLines,
  mapLineItemForCreate,
  toQuoteDecimal,
} from "@/lib/quote-copy";
import { promoteJobStatus } from "@/lib/job-status-workflow";
import {
  findAncestorLineWithStructure,
  linkJobStructuresFromQuoteInTransaction,
  STRUCTURE_LINE_TYPES,
} from "@/lib/job-structure-workflow";
import { generateRevisionQuoteNumber } from "@/lib/quote-number";

type TransactionClient = PrismaTypes.TransactionClient;

const REVISABLE_STATUSES = new Set(["SENT", "WON"]);

const OPERATIONAL_JOB_MISMATCH_ERROR =
  "A revision of a won quote must stay linked to the same job as the current award.";

export async function lockQuoteForUpdate(
  tx: TransactionClient,
  quoteId: string,
): Promise<void> {
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Quote" WHERE "id" = ${quoteId} FOR UPDATE
  `;
}

export async function assertRevisionKeepsOperationalJob(
  tx: TransactionClient,
  quoteId: string,
  originalQuoteId: string | null,
  candidateJobId: string | null,
): Promise<void> {
  if (!originalQuoteId) {
    return;
  }

  const currentWon = await tx.quote.findFirst({
    where: {
      id: { not: quoteId },
      status: "WON",
      OR: [{ id: originalQuoteId }, { originalQuoteId }],
    },
    select: { jobId: true },
  });
  if (currentWon && currentWon.jobId !== candidateJobId) {
    throw new Error(OPERATIONAL_JOB_MISMATCH_ERROR);
  }
}

/**
 * Bid-list bookkeeping when a contractor's quote is won outside the bid panel
 * ("Mark Won", or saving the edit form as Won). Only one contractor can win a
 * bid job: reject the win when another contractor's quote family already won
 * it, otherwise record the winning bidder and mark the other contractors'
 * open quotes Lost-BC, as awardJob does. Quotes that aren't bidder quotes
 * (scopes, master quotes) are untouched — a job can hold several won scopes.
 */
export async function recordBidderWinInTransaction(
  tx: TransactionClient,
  quoteId: string,
): Promise<void> {
  const quote = await tx.quote.findUnique({
    where: { id: quoteId },
    select: { jobId: true, jobBidderId: true, originalQuoteId: true },
  });
  if (!quote?.jobId || !quote.jobBidderId) {
    return;
  }
  const jobId = quote.jobId;

  // Serialize competing wins on the same job (two contractors' quotes marked
  // won at once each lock only their own quote row).
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Job" WHERE "id" = ${jobId} FOR UPDATE
  `;

  const rootId = quote.originalQuoteId ?? quoteId;
  const family = await tx.quote.findMany({
    where: { OR: [{ id: rootId }, { originalQuoteId: rootId }] },
    select: { id: true },
  });
  const familyIds = family.map((member) => member.id);

  const otherWinner = await tx.quote.findFirst({
    where: {
      jobId,
      jobBidderId: { not: null },
      status: "WON",
      id: { notIn: familyIds },
    },
    select: { quoteNumber: true, customerName: true },
  });
  if (otherWinner) {
    throw new Error(
      `This job was already awarded to ${otherWinner.customerName} (${otherWinner.quoteNumber}). Only one contractor's quote can be won on a bid job.`,
    );
  }

  await tx.jobBidder.updateMany({
    where: { jobId, id: { not: quote.jobBidderId } },
    data: { isWinner: false },
  });
  await tx.jobBidder.update({
    where: { id: quote.jobBidderId },
    data: { isWinner: true },
  });
  await tx.quote.updateMany({
    where: {
      jobId,
      jobBidderId: { not: null },
      id: { notIn: familyIds },
      status: { in: ["DRAFT", "IN_REVIEW", "SENT", "REVISED"] },
    },
    data: { status: "LOST_BC" },
  });
}

export async function supersedeOtherWonQuotesInFamily(
  tx: TransactionClient,
  quoteId: string,
  originalQuoteId: string | null,
): Promise<string[]> {
  const rootId = originalQuoteId ?? quoteId;
  const candidate = await tx.quote.findUnique({
    where: { id: quoteId },
    select: {
      jobId: true,
      lineItems: {
        where: { lineType: { in: STRUCTURE_LINE_TYPES } },
        select: { previousLineItemId: true },
      },
    },
  });
  if (!candidate) {
    throw new Error("Quote was not found.");
  }

  const priorWonQuotes = await tx.quote.findMany({
    where: {
      id: { not: quoteId },
      status: "WON",
      OR: [{ id: rootId }, { originalQuoteId: rootId }],
    },
    select: {
      id: true,
      jobId: true,
      lineItems: {
        where: { jobStructureId: { not: null } },
        select: { id: true },
      },
    },
  });

  if (priorWonQuotes.length === 0) {
    return [];
  }

  if (priorWonQuotes.some((quote) => quote.jobId !== candidate.jobId)) {
    throw new Error(OPERATIONAL_JOB_MISMATCH_ERROR);
  }

  // The operational structure can live several revisions back (for example,
  // R0 WON -> R1 SENT/REVISED -> R2 DRAFT). Use the same lineage walk as the
  // structure linker, and only count candidate lines the linker can adopt.
  const retainedAncestorIds = new Set<string>();
  for (const line of candidate.lineItems) {
    const ancestor = await findAncestorLineWithStructure(
      tx,
      line.previousLineItemId,
    );
    if (ancestor) {
      retainedAncestorIds.add(ancestor.lineId);
    }
  }
  const removedLinkedStructureCount = priorWonQuotes.reduce(
    (count, quote) =>
      count +
      quote.lineItems.filter((line) => !retainedAncestorIds.has(line.id)).length,
    0,
  );
  if (removedLinkedStructureCount > 0) {
    throw new Error(
      "This revision removes one or more structures already linked to production. Keep those structure lines on the revision before marking it won.",
    );
  }

  const ids = priorWonQuotes.map((quote) => quote.id);
  await tx.quote.updateMany({
    where: { id: { in: ids }, status: "WON" },
    data: { status: "REVISED" },
  });
  return ids;
}

/**
 * Marks a quote won, with everything that goes with it, inside the caller's
 * transaction: the bid list, the handoff from an earlier won revision, the
 * job structures following their lines, and the job moving to Awarded. The
 * status flip and the structure linking commit together, so a failure never
 * leaves a quote won with half its lines linked.
 */
export async function markQuoteWonInTransaction(
  tx: TransactionClient,
  quoteId: string,
): Promise<{ jobId: string | null; supersededWonQuoteIds: string[] }> {
  await lockQuoteForUpdate(tx, quoteId);

  const existing = await tx.quote.findUnique({
    where: { id: quoteId },
    select: {
      jobId: true,
      customerId: true,
      customerName: true,
      originalQuoteId: true,
      revisionNumber: true,
    },
  });
  if (!existing) {
    throw new Error("Quote was not found.");
  }

  // A superseded quote must not be won — its structure links belong to the
  // newest revision's lineage. Fall back by deleting the revision first if
  // the old version is really the one that won.
  const rootId = existing.originalQuoteId ?? quoteId;
  const newer = await tx.quote.findFirst({
    where: {
      OR: [{ id: rootId }, { originalQuoteId: rootId }],
      revisionNumber: { gt: existing.revisionNumber },
    },
    orderBy: { revisionNumber: "asc" },
    select: { quoteNumber: true },
  });
  if (newer) {
    throw new Error(
      `This quote was revised — mark ${newer.quoteNumber} as won instead, or delete that revision first to fall back to this one.`,
    );
  }

  await recordBidderWinInTransaction(tx, quoteId);

  // A won source remains the job's operational quote while this revision is
  // being prepared. Transfer that ownership only when the replacement itself
  // wins, in the same transaction as structure relinking so a failed handoff
  // rolls back both status changes.
  const supersededWonQuoteIds = await supersedeOtherWonQuotesInFamily(
    tx,
    quoteId,
    existing.originalQuoteId,
  );

  await tx.quote.update({
    where: { id: quoteId },
    data: { status: "WON" },
  });

  await linkJobStructuresFromQuoteInTransaction(tx, quoteId);

  // Workflow-driven job status: winning a quote moves the job to Awarded
  // (earlier pipeline stages only — manual choices are never overridden).
  if (existing.jobId) {
    await promoteJobStatus(tx, existing.jobId, "QUOTE_WON");
    if (existing.customerId) {
      // A job with no contractor yet adopts the winning quote's.
      await tx.job.updateMany({
        where: {
          id: existing.jobId,
          customerId: null,
          customerName: "Unassigned",
        },
        data: {
          customerId: existing.customerId,
          customerName: existing.customerName,
        },
      });
    }
  }

  return { jobId: existing.jobId, supersededWonQuoteIds };
}

export async function reviseQuoteInTransaction(
  tx: TransactionClient,
  sourceQuoteId: string,
): Promise<string> {
  // Serialize revisions of the same source without changing any business
  // fields. A second request waits here, then sees the revision created by the
  // first transaction and receives the friendly "already revised" error.
  await lockQuoteForUpdate(tx, sourceQuoteId);

  const source = await tx.quote.findUnique({
    where: { id: sourceQuoteId },
    include: {
      lineItems: { orderBy: [{ sortOrder: "asc" }, { lineNumber: "asc" }] },
    },
  });

  if (!source) {
    throw new Error("Quote was not found.");
  }

  const rootId = source.originalQuoteId ?? source.id;

  // WON sources stay operational while their replacement is only a draft.
  // Because their status no longer identifies a superseded source, reject a
  // later request against one explicitly through its revision lineage.
  const latestBeforeClaim = await tx.quote.findFirst({
    where: {
      OR: [{ id: rootId }, { originalQuoteId: rootId }],
    },
    orderBy: { revisionNumber: "desc" },
    select: { id: true, quoteNumber: true, revisionNumber: true },
  });
  if (latestBeforeClaim && latestBeforeClaim.id !== source.id) {
    throw new Error(
      `This quote was already revised. Open ${latestBeforeClaim.quoteNumber} (R${latestBeforeClaim.revisionNumber}) from Revision History.`,
    );
  }

  if (!REVISABLE_STATUSES.has(source.status)) {
    throw new Error("Only sent or won quotes can be revised.");
  }

  // SENT quotes have no downstream operational work to preserve, so their
  // source can be marked REVISED immediately. WON sources stay WON until the
  // replacement wins and supersedeOtherWonQuotesInFamily performs the handoff.
  if (source.status === "SENT") {
    await tx.quote.update({
      where: { id: sourceQuoteId },
      data: { status: "REVISED" },
    });
  }

  const family = await tx.quote.findMany({
    where: {
      OR: [{ id: rootId }, { originalQuoteId: rootId }],
    },
    select: { revisionNumber: true },
  });

  const nextRevision =
    Math.max(0, ...family.map((quote) => quote.revisionNumber)) + 1;

  const quoteNumber = await generateRevisionQuoteNumber(
    tx,
    source.quoteNumber,
    nextRevision,
  );

  // Revisions copy the source discount forward, so it must be reflected in
  // the recomputed total.
  const { computed, lineTotals, totalWeight, totalYards, deliveryAmount } =
    computeQuoteTotalsFromLines(
      source.lineItems,
      source.taxRate,
      source.discountAmount,
    );

  const newQuote = await tx.quote.create({
    data: {
      quoteNumber,
      revisionNumber: nextRevision,
      originalQuote: { connect: { id: rootId } },
      ...(source.jobId ? { job: { connect: { id: source.jobId } } } : {}),
      ...(source.jobBidderId
        ? { jobBidder: { connect: { id: source.jobBidderId } } }
        : {}),
      ...(source.customerId
        ? { customer: { connect: { id: source.customerId } } }
        : {}),
      ...(source.contactId
        ? { contact: { connect: { id: source.contactId } } }
        : {}),
      ...(source.priceListId
        ? { priceList: { connect: { id: source.priceListId } } }
        : {}),
      ...(source.masterQuoteId
        ? { masterQuote: { connect: { id: source.masterQuoteId } } }
        : {}),
      jobNumber: source.jobNumber,
      customerName: source.customerName,
      projectName: source.projectName,
      scopeLabel: source.scopeLabel,
      projectAddress: source.projectAddress,
      contactName: source.contactName,
      contactEmail: source.contactEmail,
      contactPhone: source.contactPhone,
      contactTitle: source.contactTitle,
      status: "DRAFT",
      quoteType: source.quoteType,
      estimator: source.estimator,
      quoteDate: source.quoteDate,
      bidDueDate: source.bidDueDate,
      expirationDate: source.expirationDate,
      customerPO: source.customerPO,
      subtotal: computed.subtotal,
      discountAmount: source.discountAmount,
      deliveryAmount,
      taxableAmount: computed.taxableAmount,
      taxRate: toQuoteDecimal(source.taxRate),
      salesTax: computed.salesTax,
      total: computed.total,
      totalWeight,
      totalYards,
      internalNotes: source.internalNotes,
      customerNotes: source.customerNotes,
      termsAndConditions: source.termsAndConditions,
      fob: source.fob,
      leadTime: source.leadTime,
      deliveryNotes: source.deliveryNotes,
      discountBasis: source.discountBasis,
      showDiscount: source.showDiscount,
      showStructureRimInvert: source.showStructureRimInvert,
      showStructureWallHeight: source.showStructureWallHeight,
      showStructurePipes: source.showStructurePipes,
      bootsOnOwnLines: source.bootsOnOwnLines,
      lineItems: {
        create: source.lineItems.map((line, index) =>
          mapLineItemForCreate(line, lineTotals[index], {
            previousLineItemId: line.id,
          }),
        ),
      },
    },
    select: { id: true },
  });

  // Job structures deliberately stay linked to the source quote's lines: the
  // revision is only a draft until it's won, at which point winning adopts
  // the structures across via each line's previousLineItemId lineage
  // (linkJobStructuresFromQuoteInTransaction). Moving them eagerly stranded
  // structures when a draft revision was discarded and caused duplicates
  // when the superseded original was re-won.

  return newQuote.id;
}
