import { SettingsShell } from "@/components/settings/settings-shell";
import {
  ProductGroupsEditor,
  type ProductGroupsEditorProduct,
} from "@/components/settings/product-groups-editor";
import { withDatabaseRetry } from "@/lib/prisma";
import {
  getDefaultPriceListId,
  getProductPricesForList,
} from "@/lib/price-list-service";
import { loadProductGroupSnapshots } from "@/lib/product-groups/product-groups-data";

export default async function ProductGroupsPage() {
  const { groups, products } = await withDatabaseRetry(async (prisma) => {
    const [groups, rows, priceListId] = await Promise.all([
      loadProductGroupSnapshots(prisma),
      // Active products can be added. One that is no longer active but still
      // sits in a group is listed there, so it can be taken out.
      prisma.product.findMany({
        where: {
          OR: [{ status: "ACTIVE" }, { groupMemberships: { some: {} } }],
        },
        select: {
          id: true,
          productCode: true,
          name: true,
          status: true,
          productCategory: { select: { name: true } },
        },
      }),
      getDefaultPriceListId(prisma),
    ]);
    const prices = await getProductPricesForList(
      rows.map((row) => row.id),
      priceListId,
      prisma,
    );
    const products: ProductGroupsEditorProduct[] = rows.map((row) => ({
      id: row.id,
      productCode: row.productCode,
      name: row.name,
      categoryName: row.productCategory.name,
      listPrice: prices.has(row.id) ? Number(prices.get(row.id)) : null,
      active: row.status === "ACTIVE",
    }));
    return { groups, products };
  });

  return (
    <SettingsShell title="Product Groups">
      <ProductGroupsEditor initialGroups={groups} products={products} />
    </SettingsShell>
  );
}
