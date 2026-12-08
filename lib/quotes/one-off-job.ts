import "server-only";

import { withDatabaseRetry } from "@/lib/prisma";
import {
  awaitingSheets,
  withoutQuotedPrices,
  type AwaitingSheetSource,
} from "@/lib/quotes/awaiting-sheets";
import type { OneOffJobDetails } from "@/lib/quotes/one-off-draft";

/** What a job structure needs selected to tell whether it waits for a sheet. */
export const awaitingSheetSelect = {
  id: true,
  structureNumber: true,
  structureTemplateId: true,
  calc: { select: { id: true } },
  quoteLineItems: {
    orderBy: { lineNumber: "asc" },
    select: {
      lineType: true,
      statusNote: true,
      unitPrice: true,
      listPrice: true,
      structureConfigJson: true,
      quote: { select: { id: true, quoteNumber: true } },
    },
  },
} as const;

type AwaitingSheetRecord = {
  id: string;
  structureNumber: string | null;
  structureTemplateId: string | null;
  calc: { id: string } | null;
  quoteLineItems: {
    lineType: string;
    statusNote: string | null;
    unitPrice: unknown;
    listPrice: unknown;
    structureConfigJson: unknown;
    quote: { id: string; quoteNumber: string };
  }[];
};

/** A job structure read with `awaitingSheetSelect`, for the pure rules. */
export function awaitingSheetSource(
  structure: AwaitingSheetRecord,
): AwaitingSheetSource {
  return {
    id: structure.id,
    structureNumber: structure.structureNumber,
    structureTemplateId: structure.structureTemplateId,
    hasCalc: structure.calc != null,
    quoteLines: structure.quoteLineItems.map((line) => ({
      lineType: line.lineType,
      statusNote: line.statusNote,
      unitPrice: line.unitPrice == null ? null : Number(line.unitPrice),
      listPrice: line.listPrice == null ? null : Number(line.listPrice),
      structureConfigJson: line.structureConfigJson,
      quoteId: line.quote.id,
      quoteNumber: line.quote.quoteNumber,
    })),
  };
}

/**
 * A job as the One-Off page's job step shows it, with the structure numbers
 * already taken on it. Shared by the job picker and by resuming a draft, so
 * both see the same (fresh) numbers.
 *
 * `quotedPrices` is for an account that may see quote prices: the won
 * quote's price then comes with each structure waiting for its drill sheet.
 */
export async function loadOneOffJobDetails(
  jobId: string,
  options: { quotedPrices?: boolean } = {},
): Promise<OneOffJobDetails | null> {
  const job = await withDatabaseRetry((client) =>
    client.job.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        jobNumber: true,
        customerName: true,
        projectName: true,
        projectAddress: true,
        city: true,
        state: true,
        zip: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        jobStructures: {
          orderBy: { createdAt: "asc" },
          select: awaitingSheetSelect,
        },
      },
    }),
  );
  if (!job) {
    return null;
  }

  const { jobStructures, ...details } = job;
  const waiting = awaitingSheets(jobStructures.map(awaitingSheetSource));
  return {
    ...details,
    structureNumbers: jobStructures
      .map((structure) => structure.structureNumber ?? "")
      .filter(Boolean),
    sheetCount: jobStructures.filter((structure) => structure.calc != null)
      .length,
    awaitingSheets: options.quotedPrices ? waiting : withoutQuotedPrices(waiting),
  };
}
