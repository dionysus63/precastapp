"use server";

import { AppPermission } from "@/app/generated/prisma/client";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { loadOneOffJobDetails } from "@/lib/quotes/one-off-job";
import type { OneOffJobDetails } from "@/lib/quotes/one-off-draft";
import type {
  OneOffCircularOptions,
  OneOffRectOptions,
} from "@/lib/quotes/one-off-drill-sheets";
import { loadOneOffEditData, type OneOffEditData } from "@/lib/quotes/one-off-edit";
import {
  jobTemplateIds,
  loadOneOffOptions,
} from "@/lib/quotes/one-off-page-data";
import type { OneOffPrices } from "@/lib/quotes/one-off-prices";
import { loadOneOffPrices } from "@/lib/quotes/one-off-prices-load";
import type { SavedSheetChoice } from "@/lib/quotes/quote-add-sheets";
import type { QuoteFromSheetsResult } from "@/lib/quotes/quote-from-sheets";
import {
  loadQuoteLinesFromJobSheets,
  loadSheetsForQuote,
} from "@/lib/quotes/quote-from-sheets-load";
import { returnActionError } from "@/lib/server/action-errors";

function cleanId(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.map(cleanId).filter(Boolean))]
    : [];
}

/**
 * The job's saved Quick Build sheets, for the quote form's Add Saved Sheets
 * list. `quoteId` is the quote being edited, whose own lines do not count as
 * "on another quote".
 */
export async function loadSavedSheetChoices(jobId: unknown, quoteId?: unknown) {
  return returnActionError(async (): Promise<SavedSheetChoice[]> => {
    await requirePermission(AppPermission.QUOTES_MANAGE);
    const id = cleanId(jobId);
    if (!id) {
      return [];
    }
    const sheets = await loadSheetsForQuote(id, null, cleanId(quoteId) || null);
    return sheets.map((sheet) => ({
      id: sheet.id,
      structureNumber: sheet.structureNumber?.trim() ?? "",
      shape: sheet.shape,
      templateName: sheet.templateName,
      wallHeightFeet: sheet.wallHeightFeet ?? null,
      onQuote: sheet.onQuote,
    }));
  });
}

/**
 * The quote lines for the saved sheets picked on the quote form: one line
 * per structure, then their castings, priced from the quote's price list.
 * Reads only. Every sheet asked for comes back, also one that another quote
 * of the job already has.
 */
export async function loadQuoteLinesForSheets(input: {
  jobId: unknown;
  sheetIds: unknown;
  priceListId?: unknown;
}) {
  return returnActionError(async (): Promise<QuoteFromSheetsResult> => {
    await requirePermission(AppPermission.QUOTES_MANAGE);
    const jobId = cleanId(input.jobId);
    const sheetIds = cleanIds(input.sheetIds);
    if (!jobId || sheetIds.length === 0) {
      throw new Error("Pick at least one saved sheet to add.");
    }
    return loadQuoteLinesFromJobSheets(
      jobId,
      sheetIds,
      cleanId(input.priceListId) || null,
      { includeOnQuote: true },
    );
  });
}

export type QuickBuildForQuoteData = {
  job: OneOffJobDetails;
  circularOptions: OneOffCircularOptions;
  rectOptions: OneOffRectOptions;
  /** The grid's prices, read from the quote's price list. */
  prices: OneOffPrices | null;
};

/**
 * What Quick Build needs to open on top of the quote form for the quote's
 * job: the job with the structure numbers it already uses, and the
 * templates, castings and opening sizes of both grids. Prices come from
 * the quote's price list, so the grid shows what the quote lines will.
 */
export async function loadQuickBuildForQuote(
  jobId: unknown,
  priceListId?: unknown,
) {
  return returnActionError(async (): Promise<QuickBuildForQuoteData> => {
    const user = await requirePermission(AppPermission.QUOTES_MANAGE);
    if (!(await hasPermission(user, AppPermission.STRUCTURES_MANAGE))) {
      throw new Error(
        "Quick Build needs the Structures permission. Ask an admin to grant it under Settings, Users & Access.",
      );
    }
    const job = await loadOneOffJobDetails(cleanId(jobId));
    if (!job) {
      throw new Error("That job was not found. It may have been deleted.");
    }
    const listId = cleanId(priceListId) || null;
    const [options, prices] = await Promise.all([
      loadOneOffOptions([], listId),
      loadOneOffPrices(user, listId),
    ]);
    return { job, ...options, prices };
  });
}

export type QuickBuildEditForQuoteData = {
  data: OneOffEditData;
  circularOptions: OneOffCircularOptions;
  rectOptions: OneOffRectOptions;
  /** The grid's prices, read from the quote's price list. */
  prices: OneOffPrices | null;
};

/**
 * What Quick Build's edit grids need to open on top of the quote form: the
 * saved drill sheets behind the quote's Quick Build structure lines, with
 * the templates, castings and opening sizes. Prices come from the quote's
 * price list. Reads only; saving goes through the same actions as the job's
 * Quick Build tab.
 */
export async function loadQuickBuildEditForQuote(input: {
  jobId: unknown;
  sheetIds: unknown;
  priceListId?: unknown;
}) {
  return returnActionError(async (): Promise<QuickBuildEditForQuoteData> => {
    const user = await requirePermission(AppPermission.QUOTES_MANAGE);
    if (!(await hasPermission(user, AppPermission.STRUCTURES_MANAGE))) {
      throw new Error(
        "Quick Build needs the Structures permission. Ask an admin to grant it under Settings, Users & Access.",
      );
    }
    const jobId = cleanId(input.jobId);
    const sheetIds = cleanIds(input.sheetIds);
    if (!jobId || sheetIds.length === 0) {
      throw new Error("There is no saved drill sheet to open.");
    }
    const listId = cleanId(input.priceListId) || null;
    const [options, prices] = await Promise.all([
      // Templates retired since the sheets were made stay pickable.
      loadOneOffOptions(await jobTemplateIds(jobId), listId),
      loadOneOffPrices(user, listId),
    ]);
    const data = await loadOneOffEditData(
      jobId,
      sheetIds,
      options.circularOptions.templates,
      options.rectOptions.templates,
      options.rectOptions.openingSizes,
    );
    if (!data) {
      throw new Error("That job was not found. It may have been deleted.");
    }
    return { data, ...options, prices };
  });
}
