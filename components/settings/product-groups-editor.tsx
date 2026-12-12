"use client";

import {
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type MouseEvent,
} from "react";
import { toast } from "sonner";
import {
  addProductsToGroupAction,
  createProductGroupAction,
  deleteProductGroupAction,
  moveProductGroupAction,
  moveProductsToGroupAction,
  removeProductsFromGroupAction,
  renameProductGroupAction,
  setProductGroupOrderAction,
  type ProductGroupsRefused,
  type ProductGroupsSaved,
} from "@/app/settings/product-groups/actions";
import { SectionCard } from "@/components/dashboard/section-card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Field, fieldBoxClassName } from "@/components/ui/field";
import { describeActionFailure } from "@/lib/action-result";
import { formatUsd } from "@/lib/format";
import {
  applySiblingOrder,
  cleanGroupName,
  compareProductCodes,
  groupPathName,
  groupsInDisplayOrder,
  idsBetween,
  isGroupNameTaken,
  moveRowsToSlot,
  moveTickedDown,
  moveTickedToBottom,
  moveTickedToTop,
  moveTickedUp,
  sameOrder,
  siblingOrderAfterMove,
  type ProductGroupSnapshot,
} from "@/lib/product-groups/group-editing";
import { selectedFillClassName } from "@/lib/selected-styles";
import {
  tableBodyClassName,
  tableCellBordersClassName,
  tableCellClassName,
  tableClassName,
  tableHeaderCellClassName,
} from "@/lib/table-styles";

export type ProductGroupsEditorProduct = {
  id: string;
  productCode: string;
  name: string;
  categoryName: string;
  /** Price on the default price list, when it has one. */
  listPrice: number | null;
  /** False for a product that is no longer sold but still sits in a group. */
  active: boolean;
};

type NameEdit = {
  mode: "group" | "sub-group" | "rename";
  value: string;
  error: string | null;
};

const NO_IDS: string[] = [];

/** The products list stops here; the search box narrows it. */
const ADD_LIST_LIMIT = 500;

const toolButtonClassName =
  "rounded-md btn-plain px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50";
const mainButtonClassName =
  "rounded-md btn-main px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const dangerButtonClassName =
  "rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 shadow-sm hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";
const toolbarClassName =
  "flex flex-wrap items-center gap-1.5 border-b border-slate-200 px-3 py-2";
const tickCellClassName = `${tableCellBordersClassName} w-8 px-2 py-1.5 text-center`;
const tickBoxClassName = "h-4 w-4 cursor-pointer accent-slate-900 align-middle";
const tickedRowClassName = "bg-sky-50";

/**
 * Settings → Product Groups: the groups on the left, the picked group's
 * products in their order in the middle, and every product on the right to
 * tick and add. Layout picked by Nick on 2026-12-12 (mockup option A).
 *
 * Every change shows at once and saves by itself. Each save answers with the
 * groups as the database holds them, which then replace what is on screen,
 * so the page never reloads (see app/settings/product-groups/actions.ts).
 */
export function ProductGroupsEditor({
  initialGroups,
  products,
}: {
  initialGroups: ProductGroupSnapshot[];
  products: ProductGroupsEditorProduct[];
}) {
  const confirm = useConfirm();
  const [groups, setGroups] = useState(initialGroups);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [tickedMembers, setTickedMembers] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [tickedProducts, setTickedProducts] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [query, setQuery] = useState("");
  const [onlyLoose, setOnlyLoose] = useState(true);
  const [nameEdit, setNameEdit] = useState<NameEdit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savesRunning, setSavesRunning] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const latestSave = useRef(0);
  const lastMemberClick = useRef<string | null>(null);
  const lastProductClick = useRef<string | null>(null);

  const displayGroups = useMemo(() => groupsInDisplayOrder(groups), [groups]);
  const picked =
    groups.find((group) => group.id === pickedId) ?? displayGroups[0] ?? null;
  const memberIds = picked?.productIds ?? NO_IDS;
  const pickedName = picked ? groupPathName(groups, picked.id) : "";

  const productById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const sortedProducts = useMemo(
    () =>
      products
        .filter((product) => product.active)
        .sort((a, b) => compareProductCodes(a.productCode, b.productCode)),
    [products],
  );
  /** Product id → the names of the groups it is in. */
  const groupNamesByProduct = useMemo(() => {
    const names = new Map<string, string[]>();
    for (const group of displayGroups) {
      const name = groupPathName(groups, group.id);
      for (const productId of group.productIds) {
        const list = names.get(productId) ?? [];
        list.push(name);
        names.set(productId, list);
      }
    }
    return names;
  }, [displayGroups, groups]);
  const looseCount = sortedProducts.filter(
    (product) => !groupNamesByProduct.has(product.id),
  ).length;

  const memberSet = useMemo(() => new Set(memberIds), [memberIds]);
  const matchingProducts = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    return sortedProducts.filter((product) => {
      if (onlyLoose && groupNamesByProduct.has(product.id)) {
        return false;
      }
      return (
        !wanted ||
        `${product.productCode} ${product.name}`.toLowerCase().includes(wanted)
      );
    });
  }, [sortedProducts, query, onlyLoose, groupNamesByProduct]);
  const shownProducts = matchingProducts.slice(0, ADD_LIST_LIMIT);
  /** Shown products that can still be added to the picked group. */
  const addableIds = shownProducts
    .filter((product) => !memberSet.has(product.id))
    .map((product) => product.id);
  const toAdd = addableIds.filter((id) => tickedProducts.has(id));
  const tickedMemberIds = memberIds.filter((id) => tickedMembers.has(id));
  const otherGroups = displayGroups.filter((group) => group.id !== picked?.id);

  // ---------------------------------------------------------------- saving

  /**
   * Shows `optimistic` at once, runs the save, then shows what the database
   * holds. Saves go to the server one at a time in the order they were made,
   * so only the answer to the newest one is put on screen; an older answer
   * would undo what the user has done since.
   */
  async function save<T extends ProductGroupsSaved>(
    optimistic: ProductGroupSnapshot[] | null,
    call: () => Promise<T | ProductGroupsRefused>,
  ): Promise<T | null> {
    const request = ++latestSave.current;
    if (optimistic) {
      setGroups(optimistic);
    }
    setError(null);
    setSavesRunning((count) => count + 1);
    try {
      const result = await call();
      const isNewest = request === latestSave.current;
      if ("error" in result) {
        setError(result.error);
        toast.error(result.error);
        if (isNewest && result.groups) {
          setGroups(result.groups);
        }
        return null;
      }
      if (isNewest) {
        setGroups(result.groups);
      }
      return result;
    } catch (caught) {
      const message = describeActionFailure(
        caught,
        "That change could not be saved. Reload the page and try again.",
      );
      setError(message);
      toast.error(message);
      return null;
    } finally {
      setSavesRunning((count) => count - 1);
    }
  }

  function withProductIds(
    groupId: string,
    productIds: string[],
  ): ProductGroupSnapshot[] {
    return groups.map((group) =>
      group.id === groupId ? { ...group, productIds } : group,
    );
  }

  // ---------------------------------------------------------------- groups

  function pickGroup(groupId: string) {
    setPickedId(groupId);
    setTickedMembers(new Set());
    setTickedProducts(new Set());
    lastMemberClick.current = null;
    lastProductClick.current = null;
    setNameEdit(null);
  }

  /** The group a new sub-group goes under: the picked group, or its parent. */
  const subGroupParentId = picked ? (picked.parentId ?? picked.id) : null;

  function nameEditParentId(mode: NameEdit["mode"]): string | null {
    if (mode === "group") {
      return null;
    }
    return mode === "sub-group" ? subGroupParentId : (picked?.parentId ?? null);
  }

  async function submitName(event: FormEvent) {
    event.preventDefault();
    if (!nameEdit) {
      return;
    }
    const name = cleanGroupName(nameEdit.value);
    if (!name) {
      setNameEdit({ ...nameEdit, error: "Type a name." });
      return;
    }
    const parentId = nameEditParentId(nameEdit.mode);
    const exceptId = nameEdit.mode === "rename" ? picked?.id : undefined;
    if (isGroupNameTaken(groups, parentId, name, exceptId)) {
      setNameEdit({
        ...nameEdit,
        error: `"${name}" is already used here. Pick another name.`,
      });
      return;
    }
    const mode = nameEdit.mode;
    setNameEdit(null);
    if (mode === "rename") {
      if (!picked || picked.name === name) {
        return;
      }
      const groupId = picked.id;
      await save(
        groups.map((group) =>
          group.id === groupId ? { ...group, name } : group,
        ),
        () => renameProductGroupAction(groupId, name),
      );
      return;
    }
    const created = await save(null, () =>
      createProductGroupAction({ name, parentId }),
    );
    if (created) {
      pickGroup(created.createdId);
    }
  }

  function moveGroup(direction: "up" | "down") {
    if (!picked) {
      return;
    }
    const siblingIds = siblingOrderAfterMove(groups, picked.id, direction);
    if (!siblingIds) {
      return;
    }
    const groupId = picked.id;
    void save(applySiblingOrder(groups, siblingIds), () =>
      moveProductGroupAction(groupId, direction),
    );
  }

  async function deleteGroup() {
    if (!picked) {
      return;
    }
    const groupId = picked.id;
    const subGroups = groups.filter((group) => group.parentId === groupId);
    const confirmed = await confirm({
      title: picked.parentId ? "Delete sub-group?" : "Delete group?",
      message: `Delete "${pickedName}"${
        subGroups.length > 0
          ? ` and its ${subGroups.length} sub-group${subGroups.length === 1 ? "" : "s"}`
          : ""
      }? The products themselves stay; they are only taken out of the group.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!confirmed) {
      return;
    }
    setPickedId(null);
    setTickedMembers(new Set());
    void save(
      groups.filter(
        (group) => group.id !== groupId && group.parentId !== groupId,
      ),
      () => deleteProductGroupAction(groupId),
    );
  }

  // ------------------------------------------------- the picked group's rows

  function saveOrder(next: string[]) {
    if (!picked || sameOrder(next, memberIds)) {
      return;
    }
    const groupId = picked.id;
    void save(withProductIds(groupId, next), () =>
      setProductGroupOrderAction(groupId, next),
    );
  }

  function sortByCode() {
    saveOrder(
      [...memberIds].sort((a, b) =>
        compareProductCodes(
          productById.get(a)?.productCode ?? "",
          productById.get(b)?.productCode ?? "",
        ),
      ),
    );
  }

  function removeTicked() {
    if (!picked || tickedMemberIds.length === 0) {
      return;
    }
    const groupId = picked.id;
    const leaving = tickedMemberIds;
    setTickedMembers(new Set());
    void save(
      withProductIds(
        groupId,
        memberIds.filter((id) => !tickedMembers.has(id)),
      ),
      () => removeProductsFromGroupAction(groupId, leaving),
    );
  }

  function moveTickedToGroup(targetId: string) {
    if (!picked || !targetId || tickedMemberIds.length === 0) {
      return;
    }
    const fromId = picked.id;
    const moving = tickedMemberIds;
    setTickedMembers(new Set());
    void save(
      groups.map((group) => {
        if (group.id === fromId) {
          return {
            ...group,
            productIds: group.productIds.filter((id) => !moving.includes(id)),
          };
        }
        if (group.id === targetId) {
          return {
            ...group,
            productIds: [
              ...group.productIds,
              ...moving.filter((id) => !group.productIds.includes(id)),
            ],
          };
        }
        return group;
      }),
      () => moveProductsToGroupAction(fromId, targetId, moving),
    );
  }

  function addTicked() {
    if (!picked || toAdd.length === 0) {
      return;
    }
    const groupId = picked.id;
    const adding = toAdd;
    setTickedProducts(new Set());
    lastProductClick.current = null;
    void save(withProductIds(groupId, [...memberIds, ...adding]), () =>
      addProductsToGroupAction(groupId, adding),
    );
  }

  // ----------------------------------------------------------------- ticks

  /** A click ticks or unticks the row; Shift+click ticks the run from the last one. */
  function tickRow(
    id: string,
    shiftKey: boolean,
    orderedIds: string[],
    last: { current: string | null },
    setTicked: (update: (current: ReadonlySet<string>) => Set<string>) => void,
  ) {
    const from = last.current;
    last.current = id;
    setTicked((current) => {
      const next = new Set(current);
      if (shiftKey && from && from !== id) {
        for (const between of idsBetween(orderedIds, from, id)) {
          next.add(between);
        }
      } else if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  /** Shift+click would otherwise select the text between the two rows. */
  function keepTextUnselected(event: MouseEvent) {
    if (event.shiftKey) {
      event.preventDefault();
    }
  }

  // ------------------------------------------------------------------ drag

  function clearDrag() {
    setDragId(null);
    setDropSlot(null);
  }

  /** Above the row when the pointer is in its top half, else under it. */
  function slotFor(event: DragEvent<HTMLTableRowElement>, index: number) {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY - box.top < box.height / 2 ? index : index + 1;
  }

  function dropRows(slot: number) {
    const dragged = dragId;
    clearDrag();
    if (!dragged) {
      return;
    }
    // A ticked row takes the other ticked rows with it.
    const moving = tickedMembers.has(dragged)
      ? new Set(tickedMemberIds)
      : new Set([dragged]);
    saveOrder(moveRowsToSlot(memberIds, moving, slot));
  }

  // ---------------------------------------------------------------- render

  const allMembersTicked =
    memberIds.length > 0 && tickedMemberIds.length === memberIds.length;
  const allAddableTicked =
    addableIds.length > 0 && toAdd.length === addableIds.length;
  const nameEditLabel =
    nameEdit?.mode === "group"
      ? "New group name"
      : nameEdit?.mode === "sub-group"
        ? `New sub-group in ${
            subGroupParentId ? groupPathName(groups, subGroupParentId) : ""
          }`
        : `New name for ${pickedName}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p role="status" className="text-xs text-slate-500">
          {savesRunning > 0 ? "Saving…" : "Every change saves by itself."}
        </p>
        {error ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-start gap-3">
        {/* Groups */}
        <SectionCard
          title="Groups"
          noPadding
          className="min-w-0 max-w-sm flex-[1_1_15rem]"
        >
          <div className={toolbarClassName}>
            <button
              type="button"
              className={toolButtonClassName}
              onClick={() =>
                setNameEdit({ mode: "group", value: "", error: null })
              }
            >
              New Group
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={!picked}
              onClick={() =>
                setNameEdit({ mode: "sub-group", value: "", error: null })
              }
            >
              New Sub-group
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={!picked}
              onClick={() =>
                setNameEdit({
                  mode: "rename",
                  value: picked?.name ?? "",
                  error: null,
                })
              }
            >
              Rename
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={
                !picked || !siblingOrderAfterMove(groups, picked.id, "up")
              }
              onClick={() => moveGroup("up")}
            >
              Move Up
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={
                !picked || !siblingOrderAfterMove(groups, picked.id, "down")
              }
              onClick={() => moveGroup("down")}
            >
              Move Down
            </button>
            <button
              type="button"
              className={dangerButtonClassName}
              disabled={!picked}
              onClick={() => void deleteGroup()}
            >
              Delete
            </button>
          </div>

          {nameEdit ? (
            <form
              onSubmit={(event) => void submitName(event)}
              className="border-b border-slate-200 px-3 py-2"
            >
              <Field label={nameEditLabel} htmlFor="product-group-name">
                <input
                  id="product-group-name"
                  // A new box for each of New Group / New Sub-group / Rename.
                  key={nameEdit.mode}
                  autoFocus
                  value={nameEdit.value}
                  maxLength={80}
                  onChange={(event) =>
                    setNameEdit({
                      ...nameEdit,
                      value: event.target.value,
                      error: null,
                    })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setNameEdit(null);
                    }
                  }}
                  aria-invalid={nameEdit.error ? true : undefined}
                  className={fieldBoxClassName("lg")}
                />
              </Field>
              {nameEdit.error ? (
                <p role="alert" className="mt-1 text-xs text-red-700">
                  {nameEdit.error}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button type="submit" className={mainButtonClassName}>
                  Save
                </button>
                <button
                  type="button"
                  className={toolButtonClassName}
                  onClick={() => setNameEdit(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {displayGroups.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">
              No groups yet. Press New Group to make the first one.
            </p>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={tableHeaderCellClassName}>Group</th>
                    <th className={`${tableHeaderCellClassName} w-16`}>
                      Products
                    </th>
                  </tr>
                </thead>
                <tbody className={tableBodyClassName}>
                  {displayGroups.map((group) => {
                    const isPicked = group.id === picked?.id;
                    const shade = isPicked ? selectedFillClassName : "";
                    return (
                      <tr
                        key={group.id}
                        onClick={() => pickGroup(group.id)}
                        className="cursor-pointer hover:bg-slate-50/60"
                      >
                        <td className={`${tableCellClassName} ${shade}`}>
                          <button
                            type="button"
                            aria-pressed={isPicked}
                            className={`block w-full cursor-pointer text-left ${
                              group.parentId ? "pl-5" : "font-bold"
                            }`}
                          >
                            {group.name}
                          </button>
                        </td>
                        <td
                          className={`${tableCellClassName} ${shade} tabular-nums`}
                        >
                          {group.productIds.length}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        {/* The picked group's products, in order */}
        <SectionCard
          title={picked ? pickedName : "No group picked"}
          count={picked ? memberIds.length : undefined}
          noPadding
          className="min-w-0 flex-[3_1_26rem]"
        >
          <div className={toolbarClassName}>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={tickedMemberIds.length === 0}
              onClick={() => saveOrder(moveTickedUp(memberIds, tickedMembers))}
            >
              Move Up
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={tickedMemberIds.length === 0}
              onClick={() =>
                saveOrder(moveTickedDown(memberIds, tickedMembers))
              }
            >
              Move Down
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={tickedMemberIds.length === 0}
              onClick={() =>
                saveOrder(moveTickedToTop(memberIds, tickedMembers))
              }
            >
              To Top
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={tickedMemberIds.length === 0}
              onClick={() =>
                saveOrder(moveTickedToBottom(memberIds, tickedMembers))
              }
            >
              To Bottom
            </button>
            <button
              type="button"
              className={toolButtonClassName}
              disabled={memberIds.length < 2}
              onClick={sortByCode}
            >
              Sort by Code
            </button>
            <button
              type="button"
              className={dangerButtonClassName}
              disabled={tickedMemberIds.length === 0}
              onClick={removeTicked}
            >
              Remove from Group
            </button>
            <select
              aria-label="Move ticked products to another group"
              value=""
              disabled={tickedMemberIds.length === 0 || otherGroups.length === 0}
              onChange={(event) => moveTickedToGroup(event.target.value)}
              className="rounded-md btn-plain px-2 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">Move to Group…</option>
              {otherGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {groupPathName(groups, group.id)}
                </option>
              ))}
            </select>
          </div>

          {!picked ? (
            <p className="px-3 py-3 text-xs text-slate-500">
              Make a group on the left first.
            </p>
          ) : memberIds.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">
              No products in this group yet. Tick products on the right and
              press Add.
            </p>
          ) : (
            <>
              <div className="max-h-[70vh] overflow-auto">
                <table className={tableClassName}>
                  <thead>
                    <tr>
                      <th className={`${tableHeaderCellClassName} w-8`}>
                        <input
                          type="checkbox"
                          aria-label="Tick every product in the group"
                          checked={allMembersTicked}
                          onChange={(event) =>
                            setTickedMembers(
                              new Set(event.target.checked ? memberIds : []),
                            )
                          }
                          className={tickBoxClassName}
                        />
                      </th>
                      <th className={`${tableHeaderCellClassName} w-12`}>#</th>
                      <th className={tableHeaderCellClassName}>Code</th>
                      <th className={tableHeaderCellClassName}>Name</th>
                      <th className={tableHeaderCellClassName}>List $</th>
                    </tr>
                  </thead>
                  <tbody className={tableBodyClassName}>
                    {memberIds.map((productId, index) => {
                      const product = productById.get(productId);
                      const isTicked = tickedMembers.has(productId);
                      const edge =
                        dragId == null
                          ? ""
                          : dropSlot === index
                            ? "[&>td]:border-t-2 [&>td]:border-t-sky-500"
                            : dropSlot === index + 1 &&
                                index === memberIds.length - 1
                              ? "[&>td]:border-b-2 [&>td]:border-b-sky-500"
                              : "";
                      return (
                        <tr
                          key={productId}
                          data-product-code={product?.productCode}
                          onMouseDown={keepTextUnselected}
                          onClick={(event) =>
                            tickRow(
                              productId,
                              event.shiftKey,
                              memberIds,
                              lastMemberClick,
                              setTickedMembers,
                            )
                          }
                          onDragOver={(event) => {
                            if (dragId == null) {
                              return;
                            }
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            setDropSlot(slotFor(event, index));
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            dropRows(slotFor(event, index));
                          }}
                          className={`cursor-pointer ${
                            isTicked ? tickedRowClassName : "hover:bg-slate-50/60"
                          } ${dragId === productId ? "opacity-40" : ""} ${edge}`}
                        >
                          <td className={tickCellClassName}>
                            <input
                              type="checkbox"
                              aria-label={`Tick ${product?.productCode ?? "product"}`}
                              checked={isTicked}
                              // The row's click does the ticking.
                              onChange={() => undefined}
                              className={tickBoxClassName}
                            />
                          </td>
                          <td
                            className={`${tableCellClassName} select-none text-slate-500`}
                          >
                            <span
                              draggable
                              onDragStart={(event) => {
                                setDragId(productId);
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData(
                                  "text/plain",
                                  productId,
                                );
                                const row = event.currentTarget.closest("tr");
                                if (row) {
                                  event.dataTransfer.setDragImage(row, 16, 12);
                                }
                              }}
                              onDragEnd={clearDrag}
                              title="Drag to move this row"
                              className="block cursor-grab tabular-nums active:cursor-grabbing"
                            >
                              {index + 1}
                            </span>
                          </td>
                          <td
                            className={`${tableCellClassName} whitespace-nowrap font-medium text-slate-900`}
                          >
                            {product?.productCode ?? "?"}
                          </td>
                          <td className={tableCellClassName}>
                            {product?.name ?? "Product not found"}
                            {product && !product.active ? (
                              <span className="ml-1.5 text-slate-500">
                                (not active, hidden on tickets)
                              </span>
                            ) : null}
                          </td>
                          <td
                            className={`${tableCellClassName} whitespace-nowrap tabular-nums`}
                          >
                            {formatUsd(product?.listPrice ?? null)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-slate-200 px-3 py-2 text-2xs text-slate-500">
                The walk-in ticket lists the group in this order. Drag a row by
                its number to move it. Shift+click ticks a run of rows.
              </p>
            </>
          )}
        </SectionCard>

        {/* Products to add */}
        <SectionCard
          title="Add Products"
          count={matchingProducts.length}
          noPadding
          className="min-w-0 flex-[4_1_28rem]"
        >
          <div className={`${toolbarClassName} gap-x-3`}>
            <input
              type="search"
              aria-label="Search products by code or name"
              placeholder="Search code or name"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={`${fieldBoxClassName("md")} py-1 text-xs`}
            />
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={onlyLoose}
                onChange={(event) => setOnlyLoose(event.target.checked)}
                className={tickBoxClassName}
              />
              Only products not in any group ({looseCount})
            </label>
            <button
              type="button"
              className={mainButtonClassName}
              disabled={!picked || toAdd.length === 0}
              onClick={addTicked}
            >
              {picked
                ? toAdd.length > 0
                  ? `Add ${toAdd.length} ticked to ${picked.name}`
                  : `Add ticked to ${picked.name}`
                : "Add ticked"}
            </button>
          </div>

          {shownProducts.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">
              {sortedProducts.length === 0
                ? "There are no active products yet."
                : onlyLoose && looseCount === 0
                  ? "Every product is in a group. Untick the box above to see them all."
                  : "No products match."}
            </p>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={`${tableHeaderCellClassName} w-8`}>
                      <input
                        type="checkbox"
                        aria-label="Tick every product shown"
                        checked={allAddableTicked}
                        disabled={addableIds.length === 0}
                        onChange={(event) =>
                          setTickedProducts(
                            new Set(event.target.checked ? addableIds : []),
                          )
                        }
                        className={tickBoxClassName}
                      />
                    </th>
                    <th className={tableHeaderCellClassName}>Code</th>
                    <th className={tableHeaderCellClassName}>Name</th>
                    <th className={tableHeaderCellClassName}>Category</th>
                    <th className={tableHeaderCellClassName}>In Groups</th>
                  </tr>
                </thead>
                <tbody className={tableBodyClassName}>
                  {shownProducts.map((product) => {
                    const inPicked = memberSet.has(product.id);
                    const isTicked = !inPicked && tickedProducts.has(product.id);
                    return (
                      <tr
                        key={product.id}
                        data-product-code={product.productCode}
                        onMouseDown={keepTextUnselected}
                        onClick={(event) => {
                          if (!inPicked) {
                            tickRow(
                              product.id,
                              event.shiftKey,
                              addableIds,
                              lastProductClick,
                              setTickedProducts,
                            );
                          }
                        }}
                        className={
                          inPicked
                            ? "bg-slate-50 text-slate-500"
                            : `cursor-pointer ${
                                isTicked
                                  ? tickedRowClassName
                                  : "hover:bg-slate-50/60"
                              }`
                        }
                      >
                        <td className={tickCellClassName}>
                          <input
                            type="checkbox"
                            aria-label={`Tick ${product.productCode}`}
                            checked={inPicked || isTicked}
                            disabled={inPicked}
                            // The row's click does the ticking.
                            onChange={() => undefined}
                            className={tickBoxClassName}
                          />
                        </td>
                        <td
                          className={`${tableCellClassName} whitespace-nowrap font-medium ${
                            inPicked ? "" : "text-slate-900"
                          }`}
                        >
                          {product.productCode}
                        </td>
                        <td className={tableCellClassName}>{product.name}</td>
                        <td className={`${tableCellClassName} whitespace-nowrap`}>
                          {product.categoryName}
                        </td>
                        <td className={tableCellClassName}>
                          {(groupNamesByProduct.get(product.id) ?? []).join(", ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {matchingProducts.length > shownProducts.length ? (
            <p className="border-t border-slate-200 px-3 py-2 text-2xs text-slate-500">
              Showing the first {shownProducts.length} of{" "}
              {matchingProducts.length}. Search to narrow the list.
            </p>
          ) : null}
        </SectionCard>
      </div>
    </div>
  );
}
