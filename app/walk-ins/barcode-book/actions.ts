"use server";

import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import {
  forgetRemovedBarcodeBookChapter,
  markBarcodeBookRowsPrinted,
  type BarcodeBookScreen,
} from "@/lib/barcode-book/book-screen";
import { returnActionError } from "@/lib/server/action-errors";

/**
 * Both actions answer with the whole screen as it stands afterwards, so the
 * screen shows the result without a reload (in-place refreshes fail on the
 * office LAN: lib/reload-after-action.ts; an action's answer always arrives).
 * Anyone who can open Walk-Ins can print the book and mark it as printed.
 */

/** Mark as Printed: the ticked rows now match the pages in the binder. */
export async function markBarcodeBookPrinted(
  keys: string[],
): Promise<{ screen: BarcodeBookScreen; marked: number } | { error: string }> {
  return returnActionError(async () => {
    const user = await requirePermission(AppPermission.DELIVERY_VIEW);
    if (!Array.isArray(keys) || keys.some((key) => typeof key !== "string")) {
      throw new Error("Tick the inside cover or at least one chapter first.");
    }
    const result = await markBarcodeBookRowsPrinted(
      keys,
      user.displayName.trim() || null,
    );
    if (result.marked === 0) {
      throw new Error("Tick the inside cover or at least one chapter first.");
    }
    return result;
  });
}

/** The pages of a chapter that left the book are out of the binder. */
export async function forgetRemovedBarcodeBookChapterAction(
  key: string,
): Promise<{ screen: BarcodeBookScreen } | { error: string }> {
  return returnActionError(async () => {
    await requirePermission(AppPermission.DELIVERY_VIEW);
    return { screen: await forgetRemovedBarcodeBookChapter(String(key)) };
  });
}
