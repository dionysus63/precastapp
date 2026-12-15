import "server-only";

import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  loadBarcodeBookData,
  loadBookGroups,
  type BarcodeBookData,
} from "@/lib/barcode-book/book-data";
import { getAppSettings } from "@/lib/app-settings";
import { withDatabaseRetry } from "@/lib/prisma";

/**
 * Walk-Ins → Barcode Book → Arrange: the order of the chapters, the order of
 * the products inside a chapter, the products that start a new page, and
 * whether the pages print the product codes.
 *
 * A chapter's order here is the book's own. It starts as the order set on
 * Settings → Product Groups and stops following it the first time the
 * chapter is arranged; the walk-in ticket's product list keeps the group
 * order either way. The order of the chapters is the order of the groups
 * themselves, so moving a chapter here moves its group on Product Groups.
 */

/** One product of a chapter, as the Arrange grid shows it. */
export type BarcodeBookArrangeRow = {
  /** The ProductGroupMember's id. */
  memberId: string;
  code: string;
  name: string;
  unit: string;
  listPrice: number | null;
  /** Ticked "New page". */
  newPage: boolean;
};

export type BarcodeBookArrangeChapter = {
  groupId: string;
  name: string;
  /** In the order they print. */
  rows: BarcodeBookArrangeRow[];
  /** The chapter has an order of its own, apart from Product Groups. */
  hasOwnOrder: boolean;
};

/** Everything the Arrange tab shows; every save answers with it afresh. */
export type BarcodeBookArrange = {
  chapters: BarcodeBookArrangeChapter[];
  /** Ticked "Hide product codes": the whole book prints without them. */
  hideCodes: boolean;
};

/** What the Arrange tab sends for one row of a chapter. */
export type BarcodeBookArrangeRowInput = { memberId: string; newPage: boolean };

/** Thrown for something the user can put right; its message is shown. */
export class BookArrangeRefused extends Error {}

const GROUP_GONE =
  "That chapter's group no longer exists. It may have been deleted on another PC.";

export function arrangeFromBook(book: BarcodeBookData): BarcodeBookArrange {
  return {
    hideCodes: book.hideCodes,
    chapters: book.chapters.map((chapter) => ({
      groupId: chapter.groupId,
      name: chapter.name,
      rows: chapter.entries.map((entry) => ({
        memberId: entry.memberId,
        code: entry.code,
        name: entry.name,
        unit: entry.unit,
        listPrice: entry.listPrice,
        newPage: entry.newPage,
      })),
      hasOwnOrder: book.groups
        .filter(
          (group) =>
            group.id === chapter.groupId || group.parentId === chapter.groupId,
        )
        .some((group) =>
          group.members.some((member) => member.bookSortOrder != null),
        ),
    })),
  };
}

export async function loadBarcodeBookArrange(): Promise<BarcodeBookArrange> {
  return arrangeFromBook(await loadBarcodeBookData());
}

/** The products of a chapter: the group's own and its sub-groups'. */
async function loadChapterMembers(client: PrismaClient, groupId: string) {
  const group = await client.productGroup.findFirst({
    where: { id: groupId, parentId: null },
    select: { id: true },
  });
  if (!group) {
    throw new BookArrangeRefused(GROUP_GONE);
  }
  return client.productGroupMember.findMany({
    where: { group: { OR: [{ id: groupId }, { parentId: groupId }] } },
    select: { id: true, bookSortOrder: true, bookPageBreak: true },
  });
}

/**
 * Saves a chapter as arranged: each row takes the place it has in `rows`
 * and its "New page" tick. A product of the chapter that is not among the
 * rows (added on another PC a moment ago, or not active) is left as it is.
 */
export async function saveBarcodeBookChapterArrangement(
  groupId: string,
  rows: readonly BarcodeBookArrangeRowInput[],
): Promise<void> {
  await withDatabaseRetry(async (client) => {
    const members = await loadChapterMembers(client, groupId);
    const memberById = new Map(members.map((member) => [member.id, member]));
    const seen = new Set<string>();
    const changes: { id: string; bookSortOrder: number; bookPageBreak: boolean }[] =
      [];
    let place = 0;
    for (const row of rows) {
      const member = memberById.get(row.memberId);
      if (!member || seen.has(row.memberId)) {
        continue;
      }
      seen.add(row.memberId);
      if (
        member.bookSortOrder !== place ||
        member.bookPageBreak !== row.newPage
      ) {
        changes.push({
          id: member.id,
          bookSortOrder: place,
          bookPageBreak: row.newPage,
        });
      }
      place += 1;
    }
    if (changes.length === 0) {
      return;
    }
    await client.$transaction(
      changes.map(({ id, ...data }) =>
        client.productGroupMember.update({ where: { id }, data }),
      ),
    );
  });
}

/**
 * Gives a chapter back the order set on Settings → Product Groups. The
 * "New page" ticks stay with their products.
 */
export async function resetBarcodeBookChapterOrder(
  groupId: string,
): Promise<void> {
  await withDatabaseRetry(async (client) => {
    const members = await loadChapterMembers(client, groupId);
    await client.productGroupMember.updateMany({
      where: { id: { in: members.map((member) => member.id) } },
      data: { bookSortOrder: null },
    });
  });
}

/**
 * Moves a chapter one place up or down in the binder, which is its group's
 * place among the groups. It steps over groups that have no products (they
 * are not chapters), so one press always moves it past a chapter. The groups
 * are renumbered so their order no longer leans on equal sort numbers.
 */
export async function moveBarcodeBookChapter(
  groupId: string,
  direction: "up" | "down",
): Promise<void> {
  const book = await loadBarcodeBookData();
  const chapterIds = book.chapters.map((chapter) => chapter.groupId);
  const from = chapterIds.indexOf(groupId);
  if (from < 0) {
    throw new BookArrangeRefused(GROUP_GONE);
  }
  const neighborId = chapterIds[direction === "up" ? from - 1 : from + 1];
  if (!neighborId) {
    return;
  }
  await withDatabaseRetry(async (client) => {
    const groups = await loadBookGroups(client);
    const topIds = groups
      .filter((group) => group.parentId == null && group.id !== groupId)
      .map((group) => group.id);
    const neighborAt = topIds.indexOf(neighborId);
    if (neighborAt < 0) {
      throw new BookArrangeRefused(GROUP_GONE);
    }
    topIds.splice(direction === "up" ? neighborAt : neighborAt + 1, 0, groupId);
    await client.$transaction(
      topIds.map((id, index) =>
        client.productGroup.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );
  });
}

/**
 * The "Hide product codes" tick: the whole book prints with or without the
 * code under each barcode. One value for the app, kept with its settings.
 */
export async function setBarcodeBookHideCodes(hide: boolean): Promise<void> {
  // Makes sure the settings row is there before it is changed.
  await getAppSettings();
  await withDatabaseRetry((client) =>
    client.appSettings.update({
      where: { id: "default" },
      data: { barcodeBookHideCodes: hide },
    }),
  );
}

/**
 * The book as it would print with one chapter arranged as given, without
 * saving anything: what the Arrange tab's preview draws. Rows that are not
 * in the chapter are passed over; products of the chapter that are not among
 * the rows keep their place after them.
 */
export function bookWithChapterArranged(
  book: BarcodeBookData,
  groupId: string,
  rows: readonly BarcodeBookArrangeRowInput[],
): BarcodeBookData {
  return {
    ...book,
    chapters: book.chapters.map((chapter) => {
      if (chapter.groupId !== groupId) {
        return chapter;
      }
      const entryById = new Map(
        chapter.entries.map((entry) => [entry.memberId, entry]),
      );
      const placed = new Set<string>();
      const arranged = rows.flatMap((row) => {
        const entry = entryById.get(row.memberId);
        if (!entry || placed.has(row.memberId)) {
          return [];
        }
        placed.add(row.memberId);
        return [{ ...entry, newPage: row.newPage }];
      });
      return {
        ...chapter,
        entries: [
          ...arranged,
          ...chapter.entries.filter((entry) => !placed.has(entry.memberId)),
        ],
      };
    }),
  };
}
