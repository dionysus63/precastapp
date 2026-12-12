import "server-only";

import { listStockProductsForTicket } from "@/app/delivery-tickets/actions";
import {
  buildBookChapters,
  productsOutsideBook,
  type BookChapter,
  type BookProductInput,
} from "@/lib/barcode-book/book";
import { getAppSettings } from "@/lib/app-settings";
import { getDefaultPriceList } from "@/lib/price-list-service";
import { withDatabaseRetry } from "@/lib/prisma";
import { loadProductGroupSnapshots } from "@/lib/product-groups/product-groups-data";

export type BarcodeBookData = {
  companyName: string;
  priceListName: string | null;
  /** Every group that has products, in saved order. */
  chapters: BookChapter[];
  /** Products that can go on a ticket but are in no group. */
  outsideBook: BookProductInput[];
};

/**
 * Everything the barcode book prints, read fresh: the groups as set on
 * Settings → Product Groups and the products a walk-in ticket can take, with
 * their list price on the default price list (Nick, 2026-12-12: the book
 * shows the list price). Needs the same permission as the walk-in ticket.
 */
export async function loadBarcodeBookData(): Promise<BarcodeBookData> {
  const [ticketProducts, groups, priceList, settings] = await Promise.all([
    listStockProductsForTicket(),
    withDatabaseRetry((client) => loadProductGroupSnapshots(client)),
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
    chapters: buildBookChapters(groups, products),
    outsideBook: productsOutsideBook(groups, products),
  };
}
