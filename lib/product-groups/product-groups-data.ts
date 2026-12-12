import type { PrismaClient } from "@/app/generated/prisma/client";
import type { ProductGroupSnapshot } from "@/lib/product-groups/group-editing";

/**
 * Every product group with its products in the order set on the group. The
 * Product Groups page shows this, and each of its saves returns it, so the
 * page never has to reload to show what the database holds.
 *
 * Groups come in saved order (sort number, then name), the same order the
 * walk-in ticket picker lists them in.
 */
export async function loadProductGroupSnapshots(
  client: PrismaClient,
): Promise<ProductGroupSnapshot[]> {
  const groups = await client.productGroup.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      parentId: true,
      members: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { productId: true },
      },
    },
  });
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    parentId: group.parentId,
    productIds: group.members.map((member) => member.productId),
  }));
}
