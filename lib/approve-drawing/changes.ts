import { Prisma, type PrismaClient } from "@/app/generated/prisma/client";
import type {
  DrawingRevisionPlan,
  DrawingStructureChange,
} from "@/lib/approve-drawing/plan";
import { computeQuoteTotalsFromLines } from "@/lib/quote-copy";
import {
  markQuoteWonInTransaction,
  reviseQuoteInTransaction,
} from "@/lib/quote-revision";
import { plainTextToRichText } from "@/lib/rich-text";

/**
 * "Changed" on Approve Drawing, for structures that are on a won quote: the
 * new description and price go on a new revision of that quote, which is
 * marked won straight away. One revision per quote, however many of its
 * structures changed. The earlier revision moves to Revised and keeps the
 * old words and price in Revision History.
 */

export type QuoteRevisionMade = {
  quoteId: string;
  /** "Q-26-014-R1" */
  quoteNumber: string;
  /** The quote it replaced, now Revised. */
  replacedQuoteId: string;
  jobId: string | null;
};

export type StructureChangeForQuote = {
  structureId: string;
  change: DrawingStructureChange;
};

function isUniqueConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

async function reviseAndWin(
  tx: Prisma.TransactionClient,
  revision: DrawingRevisionPlan,
  changes: StructureChangeForQuote[],
): Promise<QuoteRevisionMade> {
  const newQuoteId = await reviseQuoteInTransaction(tx, revision.quoteId);
  const quote = await tx.quote.findUniqueOrThrow({
    where: { id: newQuoteId },
    select: {
      quoteNumber: true,
      taxRate: true,
      discountAmount: true,
      lineItems: { orderBy: [{ sortOrder: "asc" }, { lineNumber: "asc" }] },
    },
  });

  for (const { change } of changes) {
    // The revision's lines are copies that point back at the lines they
    // came from.
    const line = quote.lineItems.find(
      (entry) => entry.previousLineItemId === change.quoteLineId,
    );
    if (!line) {
      throw new Error(
        "The quote changed a moment ago and a structure's line is no longer on it. Refresh and try again.",
      );
    }
    if (change.description != null) {
      line.description = plainTextToRichText(change.description);
    }
    if (change.price != null && change.unitPrice != null) {
      const discounted =
        line.listPrice != null && (line.discountPercent?.toNumber() ?? 0) > 0;
      if (discounted) {
        // The typed price is the list price; the awarded percent stays.
        line.listPrice = new Prisma.Decimal(change.price);
      }
      line.unitPrice = new Prisma.Decimal(change.unitPrice);
    }
  }

  const { computed, lineTotals, totalWeight, totalYards, deliveryAmount } =
    computeQuoteTotalsFromLines(quote.lineItems, quote.taxRate, quote.discountAmount);
  const changedLineIds = new Set(
    changes.map(({ change }) => change.quoteLineId).filter(Boolean),
  );
  for (const [index, line] of quote.lineItems.entries()) {
    if (!line.previousLineItemId || !changedLineIds.has(line.previousLineItemId)) {
      continue;
    }
    await tx.quoteLineItem.update({
      where: { id: line.id },
      data: {
        description: line.description,
        unitPrice: line.unitPrice,
        listPrice: line.listPrice,
        total: lineTotals[index]!,
      },
    });
  }
  await tx.quote.update({
    where: { id: newQuoteId },
    data: {
      subtotal: computed.subtotal,
      deliveryAmount,
      taxableAmount: computed.taxableAmount,
      salesTax: computed.salesTax,
      total: computed.total,
      totalWeight,
      totalYards,
    },
  });

  // The structure says the same thing as its quote line.
  for (const { structureId, change } of changes) {
    if (change.description != null) {
      await tx.jobStructure.update({
        where: { id: structureId },
        data: { description: change.description },
      });
    }
  }

  const won = await markQuoteWonInTransaction(tx, newQuoteId);
  return {
    quoteId: newQuoteId,
    quoteNumber: quote.quoteNumber,
    replacedQuoteId: revision.quoteId,
    jobId: won.jobId,
  };
}

/**
 * Makes the revision with every changed structure of one quote on it, and
 * marks it won. All of it lands together or not at all.
 */
export async function applyQuoteRevision(
  client: PrismaClient,
  revision: DrawingRevisionPlan,
  changes: StructureChangeForQuote[],
): Promise<QuoteRevisionMade> {
  // A commit elsewhere can take the same revision number mid-transaction;
  // running it again numbers the revision against what is there now.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await client.$transaction((tx) => reviseAndWin(tx, revision, changes));
    } catch (error) {
      if (isUniqueConflict(error) && attempt < 2) {
        continue;
      }
      throw error;
    }
  }
}
