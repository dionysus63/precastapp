/**
 * Pure pieces of the Product Groups page (Settings → Product Groups): what a
 * group looks like to the page, the order groups are shown in, and the list
 * moves behind Move Up / Move Down / To Top / To Bottom / drag.
 *
 * No database and no React here, so everything is unit-tested.
 */

/** One group with the ids of its products, in the order set on the group. */
export type ProductGroupSnapshot = {
  id: string;
  name: string;
  /** Null for a group, the group's id for a sub-group (one level only). */
  parentId: string | null;
  productIds: string[];
};

/** Product codes as people read them: DR-41 before DR-101. */
export function compareProductCodes(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
}

/** A typed name with outer and doubled spaces removed. */
export function cleanGroupName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Whether another group beside this one (same parent) already has the name,
 * ignoring capitals. `exceptId` is the group being renamed.
 */
export function isGroupNameTaken(
  groups: readonly Pick<ProductGroupSnapshot, "id" | "name" | "parentId">[],
  parentId: string | null,
  name: string,
  exceptId?: string,
): boolean {
  const wanted = cleanGroupName(name).toLowerCase();
  return groups.some(
    (group) =>
      group.id !== exceptId &&
      (group.parentId ?? null) === parentId &&
      cleanGroupName(group.name).toLowerCase() === wanted,
  );
}

/**
 * Groups in the order the page lists them: each group followed by its
 * sub-groups. `groups` comes in saved order (sort number, then name).
 */
export function groupsInDisplayOrder<
  T extends Pick<ProductGroupSnapshot, "id" | "parentId">,
>(groups: readonly T[]): T[] {
  const ordered: T[] = [];
  for (const group of groups) {
    if (group.parentId != null) {
      continue;
    }
    ordered.push(group);
    for (const child of groups) {
      if (child.parentId === group.id) {
        ordered.push(child);
      }
    }
  }
  return ordered;
}

/** "Drainage / Rings" for a sub-group, "Drainage" for a group. */
export function groupPathName(
  groups: readonly Pick<ProductGroupSnapshot, "id" | "name" | "parentId">[],
  groupId: string,
): string {
  const group = groups.find((entry) => entry.id === groupId);
  if (!group) {
    return "";
  }
  const parent = group.parentId
    ? groups.find((entry) => entry.id === group.parentId)
    : null;
  return parent ? `${parent.name} / ${group.name}` : group.name;
}

/**
 * The ids of a group and the groups beside it (same parent) after moving it
 * one place up or down. Null when it is already at that end.
 */
export function siblingOrderAfterMove(
  groups: readonly Pick<ProductGroupSnapshot, "id" | "parentId">[],
  groupId: string,
  direction: "up" | "down",
): string[] | null {
  const group = groups.find((entry) => entry.id === groupId);
  if (!group) {
    return null;
  }
  const siblings = groups
    .filter((entry) => (entry.parentId ?? null) === (group.parentId ?? null))
    .map((entry) => entry.id);
  const from = siblings.indexOf(groupId);
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= siblings.length) {
    return null;
  }
  [siblings[from], siblings[to]] = [siblings[to]!, siblings[from]!];
  return siblings;
}

/** Saved order with one group's siblings put in the given order. */
export function applySiblingOrder<
  T extends Pick<ProductGroupSnapshot, "id" | "parentId">,
>(groups: readonly T[], orderedSiblingIds: readonly string[]): T[] {
  const place = new Map(orderedSiblingIds.map((id, index) => [id, index]));
  const moved = groups
    .filter((group) => place.has(group.id))
    .sort((a, b) => place.get(a.id)! - place.get(b.id)!);
  let next = 0;
  return groups.map((group) => (place.has(group.id) ? moved[next++]! : group));
}

/** Ticked rows each move one place up; a block at the top stays. */
export function moveTickedUp(
  list: readonly string[],
  ticked: ReadonlySet<string>,
): string[] {
  const next = [...list];
  for (let index = 1; index < next.length; index += 1) {
    if (ticked.has(next[index]!) && !ticked.has(next[index - 1]!)) {
      [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
    }
  }
  return next;
}

/** Ticked rows each move one place down; a block at the bottom stays. */
export function moveTickedDown(
  list: readonly string[],
  ticked: ReadonlySet<string>,
): string[] {
  const next = [...list];
  for (let index = next.length - 2; index >= 0; index -= 1) {
    if (ticked.has(next[index]!) && !ticked.has(next[index + 1]!)) {
      [next[index + 1], next[index]] = [next[index]!, next[index + 1]!];
    }
  }
  return next;
}

export function moveTickedToTop(
  list: readonly string[],
  ticked: ReadonlySet<string>,
): string[] {
  return [
    ...list.filter((id) => ticked.has(id)),
    ...list.filter((id) => !ticked.has(id)),
  ];
}

export function moveTickedToBottom(
  list: readonly string[],
  ticked: ReadonlySet<string>,
): string[] {
  return [
    ...list.filter((id) => !ticked.has(id)),
    ...list.filter((id) => ticked.has(id)),
  ];
}

/**
 * A drag: the moved rows (kept in their order) land so that they start at
 * slot `insertIndex` of the list as it was (0 = above the first row,
 * `list.length` = under the last).
 */
export function moveRowsToSlot(
  list: readonly string[],
  movedIds: ReadonlySet<string>,
  insertIndex: number,
): string[] {
  const moved = list.filter((id) => movedIds.has(id));
  const rest = list.filter((id) => !movedIds.has(id));
  const slot = Math.max(0, Math.min(insertIndex, list.length));
  const movedAbove = list.slice(0, slot).filter((id) => movedIds.has(id)).length;
  rest.splice(slot - movedAbove, 0, ...moved);
  return rest;
}

/** The rows from one clicked row to another, both included (Shift+click). */
export function idsBetween(
  ids: readonly string[],
  fromId: string,
  toId: string,
): string[] {
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from < 0 || to < 0) {
    return to >= 0 ? [toId] : [];
  }
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/** True when both lists hold the same ids in the same order. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
