import "server-only";

import { AppPermission } from "@/app/generated/prisma/client";
import { hasPermission, type AuthUser } from "@/lib/auth/permissions";
import { getDefaultPriceList } from "@/lib/price-list-service";
import { withDatabaseRetry } from "@/lib/prisma";
import type { OneOffPrices } from "@/lib/quotes/one-off-prices";

/** Whether the account may see quote prices in the Quick Build grids. */
export async function canSeeQuotePrices(user: AuthUser | null): Promise<boolean> {
  if (!user) {
    return false;
  }
  const [canView, canManage] = await Promise.all([
    hasPermission(user, AppPermission.QUOTES_VIEW),
    hasPermission(user, AppPermission.QUOTES_MANAGE),
  ]);
  return canView || canManage;
}

/**
 * The prices the Quick Build grids show, read from `priceListId` (the
 * default list when null). Null for an account that may not see quotes, so
 * a yard account gets the grid without prices.
 */
export async function loadOneOffPrices(
  user: AuthUser | null,
  priceListId: string | null = null,
): Promise<OneOffPrices | null> {
  if (!(await canSeeQuotePrices(user))) {
    return null;
  }

  return withDatabaseRetry(async (client) => {
    // The same list the structure prices come from (see loadStructurePricing).
    const list =
      (priceListId
        ? await client.priceList.findUnique({
            where: { id: priceListId },
            select: { id: true, name: true },
          })
        : null) ?? (await getDefaultPriceList(client));
    if (!list) {
      return { priceListName: "", castingPrices: {} };
    }
    const items = await client.priceListItem.findMany({
      where: { priceListId: list.id, product: { isCasting: true } },
      select: { productId: true, unitPrice: true },
    });
    const castingPrices: Record<string, number> = {};
    for (const item of items) {
      castingPrices[item.productId] = Number(item.unitPrice);
    }
    return { priceListName: list.name, castingPrices };
  });
}
