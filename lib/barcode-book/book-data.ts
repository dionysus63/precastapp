import "server-only";

import { listStockProductsForTicket } from "@/app/delivery-tickets/actions";
import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  buildBookChapters,
  productsOutsideBook,
  type BookChapter,
  type BookGroupInput,
  type BookProductInput,
} from "@/lib/barcode-book/book";
import { getAppSettings } from "@/lib/app-settings";
import { getDefaultPriceList } from "@/lib/price-list-service";
import { withDatabaseRetry } from "@/lib/prisma";

export type BarcodeBookData = {
  companyName: string;
  priceListName: string | null;
  /** The pages print no product code; the price takes its place. */
  hideCodes: boolean;
  /** Every group and sub-group, as loaded (`loadBookGroups`). */
  groups: BookGroupInput[];
  /** Every group that has products, in saved order. */
  chapters: BookChapter[];
  /** Products that can go on a ticket but are in no group. */
  outsideBook: BookProductInput[];
};

/**
 * Every product group in saved order (sort number, then name) with its
 * products in group order and what the book keeps about each: its place in
 * the chapter and whether it starts a new page.
 */
export async function loadBookGroups(
  client: PrismaClient,
): Promise<BookGroupInput[]> {
  return client.productGroup.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      parentId: true,
      members: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          productId: true,
          bookSortOrder: true,
          bookPageBreak: true,
        },
      },
    },
  });
}

/**
 * Whether the book leaves the product codes off its pages. Read fresh, not
 * from the cached app settings: the Arrange tab's tick shows at once.
 */
export async function loadBookHideCodes(client: PrismaClient): Promise<boolean> {
  const row = await client.appSettings.findUnique({
    where: { id: "default" },
    select: { barcodeBookHideCodes: true },
  });
  return row?.barcodeBookHideCodes ?? false;
}

/**
 * Everything the barcode book prints, read fresh: the groups as set on
 * Settings → Product Groups, each chapter in the order set on the Arrange
 * tab, and the products a walk-in ticket can take, with
 * their list price on the default price list (Nick, 2026-12-12: the book
 * shows the list price). Needs the same permission as the walk-in ticket.
 */
export async function loadBarcodeBookData(): Promise<BarcodeBookData> {
  const [ticketProducts, groups, hideCodes, priceList, settings] =
    await Promise.all([
      listStockProductsForTicket(),
      withDatabaseRetry(loadBookGroups),
      withDatabaseRetry(loadBookHideCodes),
      withDatabaseRetry((client) => getDefaultPriceList(client)),
      getAppSettings(),
    ]);
  const products: BookProductInput[] = ticketProducts.map((product) => ({
    id: product.id,
    productCode: product.productCode,
    name: product.name,
    unit: product.unit,
    listPrice: product.unitPrice ?? null,
  }));
  return {
    companyName: settings.companyName,
    priceListName: priceList?.name ?? null,
    hideCodes,
    groups,
    chapters: buildBookChapters(groups, products),
    outsideBook: productsOutsideBook(groups, products),
  };
}
