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
// The book's modules are server-only; under vitest that import would throw.
vi.mock("server-only", () => ({}));

import {
  moveBarcodeBookChapterAction,
  resetBarcodeBookChapterOrderAction,
  saveBarcodeBookChapterAction,
  setBarcodeBookHideCodesAction,
  type BarcodeBookArrangeRefused,
} from "@/app/walk-ins/barcode-book/actions";
import type {
  BarcodeBookArrange,
  BarcodeBookArrangeChapter,
} from "@/lib/barcode-book/book-arrange";
import {
  bookWithChapterArranged,
  loadBarcodeBookArrange,
} from "@/lib/barcode-book/book-arrange";
import { loadBarcodeBookData } from "@/lib/barcode-book/book-data";
import { prisma } from "@/lib/prisma";

const tag = `BOOKARR-${Date.now()}`;
let categoryId: string;
const productIds: string[] = [];
let ringsId: string;
let tenFootId: string;
let emptyId: string;
let valvesId: string;

type Saved = { arrange: BarcodeBookArrange };

function saved(result: Saved | BarcodeBookArrangeRefused): BarcodeBookArrange {
  if ("error" in result) {
    throw new Error(`Expected a save, got: ${result.error}`);
  }
  return result.arrange;
}

/** This test's chapters only, by the short name they were made with. */
function myChapters(arrange: BarcodeBookArrange): string[] {
  return arrange.chapters
    .filter((chapter) => chapter.name.startsWith(tag))
    .map((chapter) => chapter.name.slice(tag.length + 1));
}

function chapterOf(
  arrange: BarcodeBookArrange,
  groupId: string,
): BarcodeBookArrangeChapter {
  const chapter = arrange.chapters.find((entry) => entry.groupId === groupId);
  if (!chapter) {
    throw new Error("The chapter is not in the book");
  }
  return chapter;
}

/** A chapter's rows as product numbers, a "*" after one ticked New page. */
function rowsOf(arrange: BarcodeBookArrange, groupId: string): string[] {
  return chapterOf(arrange, groupId).rows.map(
    (row) =>
      `${row.code.slice(tag.length + 1)}${row.newPage ? "*" : ""}`,
  );
}

async function addMember(groupId: string, productIndex: number, sortOrder: number) {
  await prisma.productGroupMember.create({
    data: { groupId, productId: productIds[productIndex]!, sortOrder },
  });
}

beforeAll(async () => {
  const category = await prisma.productCategory.create({
    data: { name: `${tag} category`, productType: "STOCK_PRECAST" },
  });
  categoryId = category.id;
  for (let index = 0; index < 6; index += 1) {
    const product = await prisma.product.create({
      data: {
        productCode: `${tag}-${index}`,
        name: `${tag} product ${index}`,
        categoryId,
      },
    });
    productIds.push(product.id);
  }
  // After whatever groups the scratch database already holds.
  const makeGroup = async (name: string, parentId: string | null, sortOrder: number) =>
    (
      await prisma.productGroup.create({
        data: { name: `${tag} ${name}`, parentId, sortOrder },
        select: { id: true },
      })
    ).id;
  ringsId = await makeGroup("Rings", null, 9001);
  emptyId = await makeGroup("Empty", null, 9002);
  valvesId = await makeGroup("Valves", null, 9003);
  tenFootId = await makeGroup("10 ft", ringsId, 0);
  await addMember(ringsId, 0, 0);
  await addMember(tenFootId, 1, 0);
  await addMember(tenFootId, 2, 1);
  await addMember(valvesId, 3, 0);
});

afterAll(async () => {
  await prisma.appSettings.updateMany({ data: { barcodeBookHideCodes: false } });
  await prisma.productGroup.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  await prisma.productCategory.delete({ where: { id: categoryId } });
});

describe("barcode book Arrange saves", () => {
  it("starts in the Product Groups order, sub-groups run into their group", async () => {
    const arrange = await loadBarcodeBookArrange();
    expect(myChapters(arrange)).toEqual(["Rings", "Valves"]);
    expect(rowsOf(arrange, ringsId)).toEqual(["0", "1", "2"]);
    expect(chapterOf(arrange, ringsId).hasOwnOrder).toBe(false);
  });

  it("saves a chapter's own order and New page ticks, across sub-groups", async () => {
    const before = chapterOf(await loadBarcodeBookArrange(), ringsId).rows;
    const [zero, one, two] = before;
    const valve = chapterOf(await loadBarcodeBookArrange(), valvesId).rows[0]!;
    const arrange = saved(
      await saveBarcodeBookChapterAction(ringsId, [
        { memberId: two!.memberId, newPage: false },
        // A row of another chapter and a row sent twice are passed over.
        { memberId: valve.memberId, newPage: true },
        { memberId: zero!.memberId, newPage: true },
        { memberId: two!.memberId, newPage: true },
        { memberId: one!.memberId, newPage: false },
      ]),
    );
    expect(rowsOf(arrange, ringsId)).toEqual(["2", "0*", "1"]);
    expect(chapterOf(arrange, ringsId).hasOwnOrder).toBe(true);
    expect(rowsOf(arrange, valvesId)).toEqual(["3"]);

    // The walk-in ticket's order (the group's own) did not move.
    const members = await prisma.productGroupMember.findMany({
      where: { groupId: tenFootId },
      orderBy: { sortOrder: "asc" },
      select: { productId: true },
    });
    expect(members.map((member) => productIds.indexOf(member.productId))).toEqual([
      1, 2,
    ]);
  });

  it("prints a product added to the group afterwards at the end of the chapter", async () => {
    await addMember(ringsId, 4, 1);
    await addMember(tenFootId, 5, 2);
    const arrange = await loadBarcodeBookArrange();
    expect(rowsOf(arrange, ringsId)).toEqual(["2", "0*", "1", "4", "5"]);
  });

  it("previews an order without saving it", async () => {
    const book = await loadBarcodeBookData();
    const rows = chapterOf(await loadBarcodeBookArrange(), ringsId).rows;
    const preview = bookWithChapterArranged(book, ringsId, [
      { memberId: rows[4]!.memberId, newPage: false },
      { memberId: rows[0]!.memberId, newPage: true },
    ]);
    const chapter = preview.chapters.find((entry) => entry.groupId === ringsId)!;
    expect(
      chapter.entries.map(
        (entry) => `${entry.code.slice(tag.length + 1)}${entry.newPage ? "*" : ""}`,
      ),
    ).toEqual(["5", "2*", "0*", "1", "4"]);
    expect(rowsOf(await loadBarcodeBookArrange(), ringsId)).toEqual([
      "2",
      "0*",
      "1",
      "4",
      "5",
    ]);
  });

  it("goes back to the Product Groups order and keeps the New page ticks", async () => {
    const arrange = saved(await resetBarcodeBookChapterOrderAction(ringsId));
    expect(rowsOf(arrange, ringsId)).toEqual(["0*", "4", "1", "2", "5"]);
    expect(chapterOf(arrange, ringsId).hasOwnOrder).toBe(false);
  });

  it("moves a chapter past a group with no products in one step", async () => {
    const up = saved(await moveBarcodeBookChapterAction(valvesId, "up"));
    expect(myChapters(up)).toEqual(["Valves", "Rings"]);
    // Its group moved with it, in front of the empty group too.
    const groups = await prisma.productGroup.findMany({
      where: { id: { in: [ringsId, emptyId, valvesId] } },
      orderBy: { sortOrder: "asc" },
      select: { id: true, sortOrder: true },
    });
    expect(groups.map((group) => group.id)).toEqual([valvesId, ringsId, emptyId]);
    expect(new Set(groups.map((group) => group.sortOrder)).size).toBe(3);

    const down = saved(await moveBarcodeBookChapterAction(valvesId, "down"));
    expect(myChapters(down)).toEqual(["Rings", "Valves"]);
  });

  it("hides the product codes for the whole book and brings them back", async () => {
    expect((await loadBarcodeBookArrange()).hideCodes).toBe(false);
    const hidden = saved(await setBarcodeBookHideCodesAction(true));
    expect(hidden.hideCodes).toBe(true);
    expect((await loadBarcodeBookData()).hideCodes).toBe(true);
    // The order and ticks are untouched.
    expect(myChapters(hidden)).toEqual(["Rings", "Valves"]);
    const shown = saved(await setBarcodeBookHideCodesAction(false));
    expect(shown.hideCodes).toBe(false);
    expect((await loadBarcodeBookData()).hideCodes).toBe(false);
  });

  it("refuses a chapter whose group is gone and answers with the book as it is", async () => {
    const result = await saveBarcodeBookChapterAction("no-such-group", []);
    if (!("error" in result)) {
      throw new Error("Expected the save to be refused");
    }
    expect(result.error).toMatch(/no longer exists/);
    expect(myChapters(result.arrange!)).toEqual(["Rings", "Valves"]);
    // A sub-group is not a chapter either.
    const sub = await resetBarcodeBookChapterOrderAction(tenFootId);
    expect("error" in sub).toBe(true);
  });
});
