import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Permission checks read the session cookie and revalidatePath needs a
// request store; neither exists in a test. Prisma and the rules run real.
vi.mock("@/lib/auth/session", () => ({
  requirePermission: vi.fn().mockResolvedValue({
    id: "test-user",
    displayName: "Test User",
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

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
import { prisma } from "@/lib/prisma";

const tag = `PGRP-${Date.now()}`;
let categoryId: string;
const productIds: string[] = [];

function saved<T extends ProductGroupsSaved>(result: T | ProductGroupsRefused): T {
  if ("error" in result) {
    throw new Error(`Expected a save, got: ${result.error}`);
  }
  return result;
}

function refused(result: ProductGroupsSaved | ProductGroupsRefused): ProductGroupsRefused {
  if (!("error" in result)) {
    throw new Error("Expected the save to be refused");
  }
  return result;
}

/** This test's groups only, as "name: product codes". */
function mine(result: ProductGroupsSaved | ProductGroupsRefused): string[] {
  return (result.groups ?? [])
    .filter((group) => group.name.startsWith(tag))
    .map(
      (group) =>
        `${group.name.slice(tag.length + 1)}: ${group.productIds
          .map((id) => productIds.indexOf(id))
          .join(",")}`,
    );
}

beforeAll(async () => {
  const category = await prisma.productCategory.create({
    data: { name: `${tag} category`, productType: "STOCK_PRECAST" },
  });
  categoryId = category.id;
  for (let index = 0; index < 5; index += 1) {
    const product = await prisma.product.create({
      data: {
        productCode: `${tag}-${index}`,
        name: `${tag} product ${index}`,
        categoryId,
      },
    });
    productIds.push(product.id);
  }
});

afterAll(async () => {
  await prisma.productGroup.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.productCategory.delete({ where: { id: categoryId } });
});

describe("product group saves", () => {
  let drainageId: string;
  let septicId: string;
  let ringsId: string;

  it("makes groups and sub-groups at the end of the ones beside them", async () => {
    drainageId = saved(
      await createProductGroupAction({ name: `  ${tag}  Drainage `, parentId: null }),
    ).createdId;
    septicId = saved(
      await createProductGroupAction({ name: `${tag} Septic`, parentId: null }),
    ).createdId;
    const result = saved(
      await createProductGroupAction({ name: `${tag} Rings`, parentId: drainageId }),
    );
    ringsId = result.createdId;

    // Saved order: sort number, then name. Rings is first under Drainage.
    expect(mine(result)).toEqual(["Drainage: ", "Rings: ", "Septic: "]);
    expect(result.groups.find((group) => group.id === ringsId)?.parentId).toBe(
      drainageId,
    );
  });

  it("refuses a second group with the same name, capitals ignored", async () => {
    const top = refused(
      await createProductGroupAction({
        name: `${tag} SEPTIC`,
        parentId: null,
      }),
    );
    expect(top.error).toContain("already a group named");
    expect(mine(top)).toHaveLength(3);

    const sub = refused(
      await createProductGroupAction({ name: `${tag} rings`, parentId: drainageId }),
    );
    expect(sub.error).toContain("already has a sub-group named");

    const rename = refused(
      await renameProductGroupAction(septicId, `${tag} drainage`),
    );
    expect(rename.error).toContain("already a group named");
  });

  it("refuses an empty name and a sub-group under a sub-group", async () => {
    expect(
      refused(await createProductGroupAction({ name: "   ", parentId: null })).error,
    ).toBe("Type a name for the group.");
    expect(
      refused(
        await createProductGroupAction({ name: `${tag} Deeper`, parentId: ringsId }),
      ).error,
    ).toContain("cannot hold sub-groups");
  });

  it("renames a group, and lets it keep its own name", async () => {
    saved(await renameProductGroupAction(septicId, `${tag} Septic`));
    const result = saved(await renameProductGroupAction(septicId, `${tag} Tanks`));
    expect(mine(result)).toContain("Tanks: ");
  });

  it("adds products at the end, once each", async () => {
    saved(await addProductsToGroupAction(ringsId, [productIds[2]!, productIds[0]!]));
    const result = saved(
      await addProductsToGroupAction(ringsId, [
        productIds[0]!,
        productIds[4]!,
        productIds[4]!,
        productIds[1]!,
      ]),
    );
    expect(mine(result)).toContain("Rings: 2,0,4,1");
  });

  it("saves a new order and keeps a product the page did not know about", async () => {
    const result = saved(
      await setProductGroupOrderAction(ringsId, [
        productIds[1]!,
        productIds[0]!,
        productIds[2]!,
      ]),
    );
    expect(mine(result)).toContain("Rings: 1,0,2,4");
  });

  it("takes products out of a group", async () => {
    const result = saved(
      await removeProductsFromGroupAction(ringsId, [productIds[0]!]),
    );
    expect(mine(result)).toContain("Rings: 1,2,4");
    expect(await prisma.product.count({ where: { id: productIds[0]! } })).toBe(1);
  });

  it("moves products to another group in the order they had", async () => {
    saved(await addProductsToGroupAction(septicId, [productIds[3]!, productIds[2]!]));
    const result = saved(
      await moveProductsToGroupAction(ringsId, septicId, [
        productIds[4]!,
        productIds[2]!,
        productIds[1]!,
      ]),
    );
    expect(mine(result)).toContain("Rings: ");
    // 2 was already in the group and keeps its place; 1 and 4 follow.
    expect(mine(result)).toContain("Tanks: 3,2,1,4");
  });

  it("moves a group up among the groups beside it", async () => {
    const result = saved(await moveProductGroupAction(septicId, "up"));
    const names = mine(result).map((line) => line.split(":")[0]);
    expect(names.indexOf("Tanks")).toBeLessThan(names.indexOf("Drainage"));
    // Moving up again past this test's first group is still a save.
    saved(await moveProductGroupAction(septicId, "up"));
  });

  it("deletes a group with its sub-groups and leaves the products", async () => {
    saved(await addProductsToGroupAction(ringsId, [productIds[0]!]));
    const result = saved(await deleteProductGroupAction(drainageId));
    expect(mine(result).map((line) => line.split(":")[0])).toEqual(["Tanks"]);
    expect(await prisma.product.count({ where: { id: { in: productIds } } })).toBe(5);
  });

  it("answers a save on a missing group with the groups as they are", async () => {
    const result = refused(await renameProductGroupAction("gone", `${tag} Nobody`));
    expect(result.error).toContain("no longer exists");
    expect(mine(result).map((line) => line.split(":")[0])).toEqual(["Tanks"]);
  });
});
