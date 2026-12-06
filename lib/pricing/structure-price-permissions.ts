import { AppPermission } from "@/app/generated/prisma/client";
import type { StructurePriceTableKey } from "@/lib/pricing/structure-price-tables";

/**
 * Who may change each structure price sheet: the permission of the screen
 * its numbers are also edited on, so the Pricing screen opens no door that
 * is closed there. Rings sit in Settings; templates (round and rectangular)
 * and opening catalogs sit under Structures.
 */
export function structurePriceTablePermission(
  table: StructurePriceTableKey,
): AppPermission {
  return table === "rings"
    ? AppPermission.SETTINGS_MANAGE
    : AppPermission.STRUCTURES_MANAGE;
}
