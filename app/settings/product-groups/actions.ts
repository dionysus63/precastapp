"use server";

import { revalidatePath } from "next/cache";
import { AppPermission } from "@/app/generated/prisma/client";
import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { withDatabaseRetry } from "@/lib/prisma";
import {
  applySiblingOrder,
  cleanGroupName,
  isGroupNameTaken,
  siblingOrderAfterMove,
  type ProductGroupSnapshot,
} from "@/lib/product-groups/group-editing";
import { loadProductGroupSnapshots } from "@/lib/product-groups/product-groups-data";
import {
  isNextRedirectError,
  translatePrismaError,
} from "@/lib/server/action-errors";

const PAGE_PATH = "/settings/product-groups";

/**
 * Every save on the Product Groups page answers with all groups as the
 * database now holds them, so the page shows the result without a reload
 * (in-place refreshes fail on the office LAN: lib/reload-after-action.ts;
 * an action's return value always arrives).
 */
export type ProductGroupsSaved = { groups: ProductGroupSnapshot[] };

/** A refused save: why, and the groups as they stand, when they could be read. */
export type ProductGroupsRefused = {
  error: string;
  groups?: ProductGroupSnapshot[];
};

/** Thrown inside a save for something the user can put right. */
class GroupSaveRefused extends Error {}

/**
 * Checks the permission, runs one save and answers with the fresh groups.
 * A failure comes back as `{ error }` (a thrown message would not reach the
 * user in a production build) together with the groups as they are, so the
 * page can drop the change it had already shown.
 */
async function saveGroups<Extra extends object = object>(
  run: (client: PrismaClient) => Promise<Extra | void>,
): Promise<(ProductGroupsSaved & Extra) | ProductGroupsRefused> {
  await requirePermission(AppPermission.SETTINGS_MANAGE);
  try {
    const result = await withDatabaseRetry(async (client) => {
      const extra = await run(client);
      const groups = await loadProductGroupSnapshots(client);
      return { ...(extra ?? {}), groups } as ProductGroupsSaved & Extra;
    });
    revalidatePath(PAGE_PATH);
    return result;
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    const message =
      error instanceof GroupSaveRefused
        ? error.message
        : translatePrismaError(error).message;
    try {
      const groups = await withDatabaseRetry(loadProductGroupSnapshots);
      return { error: message, groups };
    } catch {
      return { error: message };
    }
  }
}

function distinctIds(ids: readonly string[]): string[] {
  return [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))];
}

async function listGroupsForNaming(client: PrismaClient) {
  return client.productGroup.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, parentId: true },
  });
}

function requireName(raw: string): string {
  const name = cleanGroupName(String(raw ?? ""));
  if (!name) {
    throw new GroupSaveRefused("Type a name for the group.");
  }
  if (name.length > 80) {
    throw new GroupSaveRefused("Keep the group name under 80 characters.");
  }
  return name;
}

function nameTakenMessage(name: string, parentName: string | null): string {
  return parentName
    ? `${parentName} already has a sub-group named "${name}".`
    : `There is already a group named "${name}".`;
}

/**
 * Makes a group (no parent) or a sub-group, at the end of the groups beside
 * it. Sub-groups go one level deep only.
 */
export async function createProductGroupAction(input: {
  name: string;
  parentId: string | null;
}): Promise<(ProductGroupsSaved & { createdId: string }) | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const name = requireName(input.name);
    const parentId = input.parentId?.trim() || null;
    const groups = await listGroupsForNaming(client);
    const parent = parentId
      ? groups.find((group) => group.id === parentId)
      : null;
    if (parentId && !parent) {
      throw new GroupSaveRefused(
        "That group no longer exists. It may have been deleted on another PC.",
      );
    }
    if (parent?.parentId) {
      throw new GroupSaveRefused("A sub-group cannot hold sub-groups of its own.");
    }
    if (isGroupNameTaken(groups, parentId, name)) {
      throw new GroupSaveRefused(nameTakenMessage(name, parent?.name ?? null));
    }
    const last = await client.productGroup.aggregate({
      where: { parentId },
      _max: { sortOrder: true },
    });
    const created = await client.productGroup.create({
      data: { name, parentId, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select: { id: true },
    });
    return { createdId: created.id };
  });
}

export async function renameProductGroupAction(
  groupId: string,
  rawName: string,
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const name = requireName(rawName);
    const groups = await listGroupsForNaming(client);
    const group = groups.find((entry) => entry.id === groupId);
    if (!group) {
      throw new GroupSaveRefused(
        "That group no longer exists. It may have been deleted on another PC.",
      );
    }
    if (isGroupNameTaken(groups, group.parentId, name, group.id)) {
      const parent = groups.find((entry) => entry.id === group.parentId);
      throw new GroupSaveRefused(nameTakenMessage(name, parent?.name ?? null));
    }
    await client.productGroup.update({ where: { id: group.id }, data: { name } });
  });
}

/**
 * Moves a group one place up or down among the groups beside it, and
 * renumbers those so their order no longer leans on equal sort numbers.
 */
export async function moveProductGroupAction(
  groupId: string,
  direction: "up" | "down",
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const groups = await listGroupsForNaming(client);
    const siblingIds = siblingOrderAfterMove(groups, groupId, direction);
    if (!siblingIds) {
      return;
    }
    const ordered = applySiblingOrder(groups, siblingIds).filter((group) =>
      siblingIds.includes(group.id),
    );
    await client.$transaction(
      ordered.map((group, index) =>
        client.productGroup.update({
          where: { id: group.id },
          data: { sortOrder: index },
        }),
      ),
    );
  });
}

/** Deletes the group, its sub-groups and what was in them. Products stay. */
export async function deleteProductGroupAction(
  groupId: string,
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    await client.productGroup.deleteMany({ where: { id: groupId } });
  });
}

/** Adds products at the end of the group, in the order given. */
export async function addProductsToGroupAction(
  groupId: string,
  productIds: string[],
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const ids = distinctIds(productIds);
    if (ids.length === 0) {
      return;
    }
    await appendMembers(client, groupId, ids);
  });
}

async function appendMembers(
  client: PrismaClient | Prisma.TransactionClient,
  groupId: string,
  productIds: string[],
): Promise<void> {
  const [existing, last] = await Promise.all([
    client.productGroupMember.findMany({
      where: { groupId, productId: { in: productIds } },
      select: { productId: true },
    }),
    client.productGroupMember.aggregate({
      where: { groupId },
      _max: { sortOrder: true },
    }),
  ]);
  const have = new Set(existing.map((member) => member.productId));
  const start = (last._max.sortOrder ?? -1) + 1;
  await client.productGroupMember.createMany({
    data: productIds
      .filter((productId) => !have.has(productId))
      .map((productId, index) => ({
        groupId,
        productId,
        sortOrder: start + index,
      })),
    skipDuplicates: true,
  });
}

/** Takes products out of the group. The products themselves stay. */
export async function removeProductsFromGroupAction(
  groupId: string,
  productIds: string[],
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const ids = distinctIds(productIds);
    if (ids.length === 0) {
      return;
    }
    await client.productGroupMember.deleteMany({
      where: { groupId, productId: { in: ids } },
    });
  });
}

/**
 * Saves the order of a group's products: each takes the place of its id in
 * `orderedProductIds`. A product added on another PC meanwhile keeps its
 * place after them.
 */
export async function setProductGroupOrderAction(
  groupId: string,
  orderedProductIds: string[],
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const wanted = distinctIds(orderedProductIds);
    const members = await client.productGroupMember.findMany({
      where: { groupId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, productId: true, sortOrder: true },
    });
    const place = new Map(wanted.map((productId, index) => [productId, index]));
    const ordered = [...members].sort(
      (a, b) =>
        (place.get(a.productId) ?? wanted.length) -
        (place.get(b.productId) ?? wanted.length),
    );
    const changed = ordered
      .map((member, index) => ({ member, index }))
      .filter(({ member, index }) => member.sortOrder !== index);
    if (changed.length === 0) {
      return;
    }
    await client.$transaction(
      changed.map(({ member, index }) =>
        client.productGroupMember.update({
          where: { id: member.id },
          data: { sortOrder: index },
        }),
      ),
    );
  });
}

/**
 * Moves products from one group to the end of another. One that is already
 * in the other group just leaves the first.
 */
export async function moveProductsToGroupAction(
  fromGroupId: string,
  toGroupId: string,
  productIds: string[],
): Promise<ProductGroupsSaved | ProductGroupsRefused> {
  return saveGroups(async (client) => {
    const ids = distinctIds(productIds);
    if (ids.length === 0 || fromGroupId === toGroupId) {
      return;
    }
    const target = await client.productGroup.findUnique({
      where: { id: toGroupId },
      select: { id: true },
    });
    if (!target) {
      throw new GroupSaveRefused(
        "That group no longer exists. It may have been deleted on another PC.",
      );
    }
    // Keep the order the products had in the group they leave.
    const leaving = await client.productGroupMember.findMany({
      where: { groupId: fromGroupId, productId: { in: ids } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { productId: true },
    });
    const moving = leaving.map((member) => member.productId);
    if (moving.length === 0) {
      return;
    }
    await client.$transaction(async (tx) => {
      await appendMembers(tx, toGroupId, moving);
      await tx.productGroupMember.deleteMany({
        where: { groupId: fromGroupId, productId: { in: moving } },
      });
    });
  });
}
