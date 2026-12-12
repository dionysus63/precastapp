"use client";

import { SectionCard } from "@/components/dashboard/section-card";
import { formatUsd } from "@/lib/format";
import { productPriceFor } from "./editor-utils";
import type { ProductOption } from "./types";
import type { WalkInProductFilter } from "./use-walk-in-product-filter";
import { selectedClassName, selectedFillClassName, selectedMutedTextClassName } from "@/lib/selected-styles";
import {
  tableActionButtonClassName,
  tableBodyClassName,
  tableCellClassName,
  tableClassName,
  tableHeaderCellWrapClassName,
} from "@/lib/table-styles";

type WalkInProductPickerProps = {
  products: ProductOption[];
  filter: WalkInProductFilter;
  walkInQtyByProductId: Map<string, number>;
  onAddProduct: (productId: string) => void;
};

// Seven columns share half the screen, so the cells keep a little less
// padding than other grids (as the job ticket's line table does).
const headerCellClassName = `${tableHeaderCellWrapClassName} !px-1.5`;
const cellClassName = `${tableCellClassName} !px-1.5`;
/** A column only as wide as what is in it; its heading may wrap. */
const fittedHeaderClassName = `${headerCellClassName} w-px`;
// leading-5 puts the smaller text on the description's first line.
const fittedCellClassName = `${cellClassName} w-px whitespace-nowrap leading-5`;

/** Walk-in "Products" card: search, category / group chips and the product
 * grid (description first, pickup price and list price under their own
 * headings). A row adds one of its product to the ticket. */
export function WalkInProductPicker({
  products,
  filter,
  walkInQtyByProductId,
  onAddProduct,
}: WalkInProductPickerProps) {
  const {
    walkInSearch,
    setWalkInSearch,
    walkInPickerMode,
    walkInGroupId,
    walkInSubgroupId,
    setWalkInSubgroupId,
    walkInCategoryId,
    walkInSubcategoryId,
    setWalkInSubcategoryId,
    walkInCategories,
    walkInSubcategories,
    topLevelGroups,
    subgroupsByParent,
    productCountByGroupId,
    countForGroup,
    walkInFiltered,
    walkInResults,
    selectWalkInCategory,
    selectWalkInPickerMode,
    selectWalkInGroup,
  } = filter;

  // Stock is only kept for some products; without any, the column is left out.
  const showsStock = walkInResults.some(
    (product) => product.currentStock != null,
  );

  return (
    <SectionCard title="Products">
      {products.length === 0 ? (
        <p className="text-xs text-slate-500">
          No active products are available to add.
        </p>
      ) : (
        <div className="space-y-3">
          <input
            type="search"
            value={walkInSearch}
            onChange={(event) => setWalkInSearch(event.target.value)}
            placeholder={
              walkInCategoryId === "all"
                ? "Search all products by code or name…"
                : "Search within this category…"
            }
            className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 shadow-sm placeholder:text-slate-400"
          />
          {topLevelGroups.length > 0 ? (
            <div
              role="group"
              aria-label="Filter products by"
              className="inline-flex overflow-hidden rounded-md border border-slate-200 text-2xs font-medium"
            >
              <button
                type="button"
                aria-pressed={walkInPickerMode === "categories"}
                onClick={() => selectWalkInPickerMode("categories")}
                className={
                  walkInPickerMode === "categories"
                    ? `${selectedFillClassName} px-2.5 py-1`
                    : "px-2.5 py-1 text-slate-600 hover:bg-slate-50"
                }
              >
                Categories
              </button>
              <button
                type="button"
                aria-pressed={walkInPickerMode === "groups"}
                onClick={() => selectWalkInPickerMode("groups")}
                className={
                  walkInPickerMode === "groups"
                    ? `${selectedFillClassName} px-2.5 py-1`
                    : "border-l border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50"
                }
              >
                Groups
              </button>
            </div>
          ) : null}
          {walkInPickerMode === "groups" ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => selectWalkInGroup(null)}
                  className={`rounded-full border px-2.5 py-1 text-2xs font-medium ${
                    walkInGroupId == null
                      ? selectedClassName
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  All{" "}
                  <span
                    className={
                      walkInGroupId == null
                        ? selectedMutedTextClassName
                        : "text-slate-400"
                    }
                  >
                    {products.length}
                  </span>
                </button>
                {topLevelGroups.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => selectWalkInGroup(group.id)}
                    className={`rounded-full border px-2.5 py-1 text-2xs font-medium ${
                      walkInGroupId === group.id
                        ? selectedClassName
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {group.name}{" "}
                    <span
                      className={
                        walkInGroupId === group.id
                          ? selectedMutedTextClassName
                          : "text-slate-400"
                      }
                    >
                      {countForGroup(group.id)}
                    </span>
                  </button>
                ))}
              </div>
              {walkInGroupId &&
              (subgroupsByParent.get(walkInGroupId) ?? []).length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-2xs text-slate-400">
                    Sub-group:
                  </span>
                  <button
                    type="button"
                    onClick={() => setWalkInSubgroupId(null)}
                    className={`rounded-md border px-2 py-0.5 text-2xs font-medium ${
                      walkInSubgroupId == null
                        ? selectedClassName
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    All
                  </button>
                  {(subgroupsByParent.get(walkInGroupId) ?? []).map(
                    (subgroup) => (
                      <button
                        key={subgroup.id}
                        type="button"
                        onClick={() => setWalkInSubgroupId(subgroup.id)}
                        className={`rounded-md border px-2 py-0.5 text-2xs font-medium ${
                          walkInSubgroupId === subgroup.id
                            ? selectedClassName
                            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                        }`}
                      >
                        {subgroup.name}{" "}
                        <span className="text-slate-400">
                          {productCountByGroupId.get(subgroup.id) ?? 0}
                        </span>
                      </button>
                    ),
                  )}
                </div>
              ) : null}
            </>
          ) : null}
          {walkInPickerMode === "categories" ? (
          <>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => selectWalkInCategory("all")}
              className={`rounded-full border px-2.5 py-1 text-2xs font-medium ${
                walkInCategoryId === "all"
                  ? selectedClassName
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              All{" "}
              <span
                className={
                  walkInCategoryId === "all"
                    ? selectedMutedTextClassName
                    : "text-slate-400"
                }
              >
                {products.length}
              </span>
            </button>
            {walkInCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => selectWalkInCategory(category.id)}
                className={`rounded-full border px-2.5 py-1 text-2xs font-medium ${
                  walkInCategoryId === category.id
                    ? selectedClassName
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {category.name}{" "}
                <span
                  className={
                    walkInCategoryId === category.id
                      ? selectedMutedTextClassName
                      : "text-slate-400"
                  }
                >
                  {category.count}
                </span>
              </button>
            ))}
          </div>
          {walkInSubcategories.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-2xs text-slate-400">
                Subcategory:
              </span>
              <button
                type="button"
                onClick={() => setWalkInSubcategoryId(null)}
                className={`rounded-md border px-2 py-0.5 text-2xs font-medium ${
                  walkInSubcategoryId == null
                    ? selectedClassName
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                }`}
              >
                All
              </button>
              {walkInSubcategories.map((subcategory) => (
                <button
                  key={subcategory.id}
                  type="button"
                  onClick={() => setWalkInSubcategoryId(subcategory.id)}
                  className={`rounded-md border px-2 py-0.5 text-2xs font-medium ${
                    walkInSubcategoryId === subcategory.id
                      ? selectedClassName
                      : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                  }`}
                >
                  {subcategory.name}{" "}
                  <span className="text-slate-400">{subcategory.count}</span>
                </button>
              ))}
            </div>
          ) : null}
          </>
          ) : null}
          {walkInResults.length > 0 ? (
            <>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className={`${tableClassName} w-full`}>
                  <thead>
                    <tr>
                      <th scope="col" className={fittedHeaderClassName}>
                        <span className="sr-only">Add</span>
                      </th>
                      <th scope="col" className={headerCellClassName}>
                        Description
                      </th>
                      <th scope="col" className={fittedHeaderClassName}>
                        Code
                      </th>
                      <th scope="col" className={fittedHeaderClassName}>
                        Pickup price
                      </th>
                      <th scope="col" className={fittedHeaderClassName}>
                        List price
                      </th>
                      {showsStock ? (
                        <th scope="col" className={fittedHeaderClassName}>
                          In stock
                        </th>
                      ) : null}
                      <th scope="col" className={fittedHeaderClassName}>
                        On ticket
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClassName}>
                    {walkInResults.map((product) => {
                      const onTicket =
                        walkInQtyByProductId.get(product.id) ?? 0;
                      const pickupEach = productPriceFor(product, true);
                      return (
                        // The whole row adds one, as the whole tile did; the
                        // Add button is the same action for the keyboard.
                        <tr
                          key={product.id}
                          onClick={() => onAddProduct(product.id)}
                          className={`cursor-pointer align-top ${
                            onTicket > 0
                              ? "bg-emerald-50 hover:bg-emerald-100/70"
                              : "hover:bg-slate-50"
                          }`}
                        >
                          <td className={fittedCellClassName}>
                            <button
                              type="button"
                              aria-label={`Add ${product.name}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                onAddProduct(product.id);
                              }}
                              className={tableActionButtonClassName}
                            >
                              Add
                            </button>
                          </td>
                          {/* The description leads, as on the ticket and in
                              the book; it wraps instead of being cut off. */}
                          <th
                            scope="row"
                            className={`${cellClassName} min-w-[7rem] text-left text-sm font-semibold text-slate-900`}
                          >
                            {product.name}
                          </th>
                          <td
                            className={`${fittedCellClassName} text-slate-600`}
                          >
                            {product.productCode}
                          </td>
                          <td
                            className={`${fittedCellClassName} text-sm font-bold text-slate-900`}
                          >
                            {pickupEach != null ? (
                              formatUsd(pickupEach)
                            ) : (
                              <span className="text-xs font-semibold text-amber-700">
                                No price
                              </span>
                            )}
                          </td>
                          <td
                            className={`${fittedCellClassName} text-slate-600`}
                          >
                            {product.unitPrice != null
                              ? formatUsd(product.unitPrice)
                              : ""}
                          </td>
                          {showsStock ? (
                            <td
                              className={`${fittedCellClassName} text-slate-600`}
                            >
                              {product.currentStock ?? ""}
                            </td>
                          ) : null}
                          <td
                            className={`${fittedCellClassName} text-sm font-bold text-emerald-800`}
                          >
                            {onTicket > 0 ? onTicket : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {walkInFiltered.length > walkInResults.length ? (
                <p className="text-2xs text-slate-400">
                  Showing {walkInResults.length} of {walkInFiltered.length} —
                  refine with search or a subcategory.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              No products match this filter.
            </p>
          )}
        </div>
      )}

    </SectionCard>
  );
}
