"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { withDatabaseRetry } from "@/lib/prisma";
import { QUICK_BUILD_PATH } from "@/lib/quotes/quick-build-links";
import { returnActionError } from "@/lib/server/action-errors";

/**
 * Throws away a draft saved for later before each job kept its own Quick
 * Build. No new drafts are made; opening one moves it into a job's Quick
 * Build (`openJobQuickBuild`).
 */
export async function deleteOneOffDraft(draftId: string) {
  return returnActionError(async (): Promise<{ deleted: boolean }> => {
    await requirePermission(AppPermission.STRUCTURES_MANAGE);
    const id = String(draftId ?? "").trim();
    if (!id) {
      throw new Error("That draft was not found.");
    }
    const result = await withDatabaseRetry((client) =>
      client.oneOffDraft.deleteMany({ where: { id } }),
    );
    revalidatePath(QUICK_BUILD_PATH);
    return { deleted: result.count > 0 };
  });
}
