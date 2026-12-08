"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { createJobStructureFromQuoteConfig } from "@/lib/drill-sheet-persistence";
import { createRectJobStructureFromQuoteConfig } from "@/lib/rect-sheet-persistence";
import { prisma } from "@/lib/prisma";
import { returnActionError } from "@/lib/server/action-errors";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";
import { parseStructureConfigJson } from "@/lib/quotes/structure-workbook";
import { parseRectStructureConfigJson } from "@/lib/quotes/rect-structure-workbook";

/** Errors come back as `{ error }` (see returnActionError). */
export async function createDrillSheetsFromQuote(quoteId: string) {
  await requirePermission(AppPermission.STRUCTURES_MANAGE);
  return returnActionError(() => createDrillSheetsFromQuoteOrThrow(quoteId));
}

async function createDrillSheetsFromQuoteOrThrow(quoteId: string) {
  const quote = await prisma.quote.findUnique({
    where: { id: quoteId },
    include: {
      lineItems: {
        where: { lineType: "CONFIGURABLE_STRUCTURE" },
        orderBy: [{ sortOrder: "asc" }, { lineNumber: "asc" }],
        include: {
          jobStructure: {
            select: { id: true, structureTemplateId: true },
          },
        },
      },
    },
  });

  if (!quote) {
    throw new Error("Quote not found.");
  }

  let created = 0;
  let linked = 0;

  for (const line of quote.lineItems) {
    // Already a real drill sheet — nothing to do.
    if (line.jobStructure?.structureTemplateId) {
      continue;
    }

    // The job may already have this structure's sheet: built in Quick Build
    // before the quote, then put on the quote from there. Link that sheet
    // (as winning the quote would) instead of making a second one.
    const itemCode = line.itemCode.trim();
    if (!line.jobStructure && quote.jobId && itemCode) {
      const existing = await prisma.jobStructure.findFirst({
        where: {
          jobId: quote.jobId,
          quoteId: null,
          structureNumber: { equals: itemCode, mode: "insensitive" },
          structureTemplateId: { not: null },
          calc: { isNot: null },
          quoteLineItems: { none: {} },
        },
        select: { id: true },
      });
      if (existing) {
        await prisma.$transaction([
          prisma.jobStructure.update({
            where: { id: existing.id },
            data: { quoteId: quote.id, quantity: line.quantity },
          }),
          prisma.quoteLineItem.update({
            where: { id: line.id },
            data: { jobStructureId: existing.id },
          }),
        ]);
        linked += 1;
        continue;
      }
    }

    // Still in the job's Quick Build grid: its drill sheet is made there,
    // from the grid's own numbers, and handed to this line's structure.
    if (line.statusNote === IN_QUICK_BUILD_NOTE) {
      continue;
    }

    const config = parseStructureConfigJson(line.structureConfigJson);
    const rectConfig = config
      ? null
      : parseRectStructureConfigJson(line.structureConfigJson);
    if (
      (!config || config.detailLevel !== "DRILL_SHEET") &&
      (!rectConfig || rectConfig.detailLevel !== "FULL")
    ) {
      continue;
    }

    // Won-quote linking may have created a placeholder structure for this
    // line; upgrade it in place so status, documents, and delivery links
    // are preserved instead of creating a duplicate.
    const createOptions = {
      quoteId: quote.id,
      jobId: quote.jobId,
      structureNumber: line.itemCode,
      quantity: Number(line.quantity),
      contractorName: quote.customerName,
      projectName: quote.projectName,
      upgradeJobStructureId: line.jobStructure?.id ?? null,
    };
    const jobStructureId = rectConfig
      ? await createRectJobStructureFromQuoteConfig(rectConfig, createOptions)
      : await createJobStructureFromQuoteConfig(config!, createOptions);

    if (!line.jobStructureId) {
      await prisma.quoteLineItem.update({
        where: { id: line.id },
        data: { jobStructureId },
      });
    }

    created += 1;
  }

  revalidatePath(`/quotes/${quoteId}`);
  revalidatePath(`/quotes/${quoteId}/edit`);
  revalidatePath("/drill-sheets");
  if (quote.jobId) {
    revalidatePath(`/jobs/${quote.jobId}`);
  }

  return { created, linked };
}

export type CompleteRectDrillSheetsResult = {
  created: number;
  /** Placeholders that now have a drill sheet (the grid drops these rows). */
  createdIds: string[];
  errors: string[];
};

/**
 * Bulk completion for quote-only rect placeholders: each entry carries the
 * finished workbook config for one placeholder structure, which is upgraded
 * in place (status, documents, quantity, and quote-line link preserved).
 */
export async function completeRectDrillSheets(
  quoteId: string,
  entries: {
    jobStructureId: string;
    structureNumber: string;
    config: unknown;
  }[],
): Promise<CompleteRectDrillSheetsResult> {
  await requirePermission(AppPermission.STRUCTURES_MANAGE);

  const quote = await prisma.quote.findUnique({
    where: { id: quoteId },
    select: { id: true, jobId: true, customerName: true, projectName: true },
  });
  if (!quote) {
    // Returned, not thrown: a thrown message shows only as a generic error.
    return { created: 0, createdIds: [], errors: ["Quote not found."] };
  }

  const errors: string[] = [];
  const createdIds: string[] = [];
  let created = 0;

  for (const entry of entries) {
    const label = entry.structureNumber || "Structure";
    const structure = await prisma.jobStructure.findUnique({
      where: { id: entry.jobStructureId },
      select: {
        id: true,
        quoteId: true,
        jobId: true,
        structureNumber: true,
        structureTemplateId: true,
      },
    });
    if (!structure || structure.quoteId !== quoteId) {
      errors.push(`${label}: structure was not found on this quote.`);
      continue;
    }
    if (structure.structureTemplateId) {
      errors.push(`${label}: already has a drill sheet.`);
      continue;
    }

    // Never trust the client-shaped config — reparse and regate.
    const config = parseRectStructureConfigJson(entry.config);
    if (
      !config ||
      config.detailLevel !== "FULL" ||
      config.openings.length === 0
    ) {
      errors.push(`${label}: missing full drill-sheet detail.`);
      continue;
    }

    try {
      await createRectJobStructureFromQuoteConfig(config, {
        quoteId: quote.id,
        jobId: structure.jobId,
        structureNumber:
          entry.structureNumber.trim() || structure.structureNumber,
        contractorName: quote.customerName,
        projectName: quote.projectName,
        upgradeJobStructureId: structure.id,
      });
      created += 1;
      createdIds.push(structure.id);
    } catch (error) {
      errors.push(
        `${label}: ${error instanceof Error ? error.message : "could not create the drill sheet."}`,
      );
    }
  }

  if (created > 0) {
    revalidatePath(`/quotes/${quoteId}`);
    revalidatePath("/drill-sheets");
    revalidatePath("/production");
    if (quote.jobId) {
      revalidatePath(`/jobs/${quote.jobId}`);
    }
  }

  return { created, createdIds, errors };
}
