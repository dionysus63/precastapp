import { describe, expect, it } from "vitest";
import {
  bookEntriesWithProblems,
  bookEntryProblem,
  buildBookChapters,
  productsOutsideBook,
  type BookChapter,
  type BookGroupInput,
  type BookMemberInput,
  type BookProductInput,
} from "@/lib/barcode-book/book";
import { buildBarcodeBookHtml } from "@/lib/barcode-book/book-html";
import {
  BOOK_COLUMN_HEIGHT,
  BOOK_ENTRY_HEIGHT,
  layOutBook,
  layOutChapterColumns,
  layOutColumns,
} from "@/lib/barcode-book/book-layout";

function product(code: string, extra: Partial<BookProductInput> = {}): BookProductInput {
  return {
    id: `p-${code}`,
    productCode: code,
    name: `Product ${code}`,
    unit: "EA",
    listPrice: 100,
    ...extra,
  };
}

/** A chapter of `size` products; `newPageAt` are the places (from 0) ticked "New page". */
function chapterOf(name: string, size: number, newPageAt: number[] = []): BookChapter {
  const entries = Array.from({ length: size }, (_, index) => {
    const code = `${name}-${index + 1}`;
    return {
      memberId: `m-${code}`,
      productId: `p-${code}`,
      code,
      name: `Product ${code}`,
      unit: "EA",
      listPrice: 10,
      problem: null,
      newPage: newPageAt.includes(index),
    };
  });
  return { groupId: `g-${name}`, name, entries, entryCount: size };
}

/** A group whose members are the given product ids, not arranged for the book. */
function group(
  id: string,
  name: string,
  parentId: string | null,
  productIds: string[],
  arranged: Record<string, Partial<BookMemberInput>> = {},
): BookGroupInput {
  return {
    id,
    name,
    parentId,
    members: productIds.map((productId) => ({
      id: `${id}:${productId}`,
      productId,
      bookSortOrder: null,
      bookPageBreak: false,
      ...arranged[productId],
    })),
  };
}

describe("barcode book chapters", () => {
  const groups: BookGroupInput[] = [
    group("rings", "Drain Rings", null, ["p-R-TOP"]),
    group("empty", "Empty", null, []),
    group("r10", "10 ft", "rings", ["p-R10-2", "p-R10-1", "p-GONE"]),
    group("r8", "8 ft", "rings", ["p-R8-1"]),
    group("valves", "Valve Boxes", null, ["p-V-1", "p-R-TOP"]),
  ];
  const products = [
    product("R-TOP"),
    product("R10-1"),
    product("R10-2", { listPrice: null }),
    product("R8-1"),
    product(" V-1 ", { id: "p-V-1", unit: " " }),
    product("LOOSE"),
  ];

  it("makes a chapter per group, its own products then each sub-group's, with no headings", () => {
    const chapters = buildBookChapters(groups, products);
    expect(chapters.map((chapter) => chapter.name)).toEqual([
      "Drain Rings",
      "Valve Boxes",
    ]);
    expect(chapters[0].entries.map((entry) => entry.code)).toEqual([
      "R-TOP",
      "R10-2",
      "R10-1",
      "R8-1",
    ]);
    expect(chapters[0].entryCount).toBe(4);
    expect(chapters[0].entries.map((entry) => entry.memberId)).toEqual([
      "rings:p-R-TOP",
      "r10:p-R10-2",
      "r10:p-R10-1",
      "r8:p-R8-1",
    ]);
  });

  it("prints a product in every group it is in, with a trimmed code", () => {
    const valves = buildBookChapters(groups, products)[1];
    expect(valves.entries.map((entry) => entry.code)).toEqual(["V-1", "R-TOP"]);
    expect(valves.entries[0].unit).toBe("EA");
  });

  it("follows the order set for the book, across sub-groups, and carries the New page ticks", () => {
    const arranged = [
      group("rings", "Drain Rings", null, ["p-R-TOP"], {
        "p-R-TOP": { bookSortOrder: 2 },
      }),
      group("r10", "10 ft", "rings", ["p-R10-2", "p-R10-1"], {
        "p-R10-1": { bookSortOrder: 0 },
        "p-R10-2": { bookSortOrder: 3, bookPageBreak: true },
      }),
      group("r8", "8 ft", "rings", ["p-R8-1"], {
        "p-R8-1": { bookSortOrder: 1 },
      }),
    ];
    const [chapter] = buildBookChapters(arranged, products);
    expect(chapter.entries.map((entry) => entry.code)).toEqual([
      "R10-1",
      "R8-1",
      "R-TOP",
      "R10-2",
    ]);
    expect(chapter.entries.map((entry) => entry.newPage)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it("prints a product added after the chapter was arranged at its end", () => {
    const arranged = [
      group("rings", "Drain Rings", null, ["p-R-TOP"]),
      group("r10", "10 ft", "rings", ["p-R10-2", "p-R10-1"], {
        "p-R10-1": { bookSortOrder: 0 },
        "p-R10-2": { bookSortOrder: 1 },
      }),
      group("r8", "8 ft", "rings", ["p-R8-1"]),
    ];
    const [chapter] = buildBookChapters(arranged, products);
    // The two with no place yet keep the group order between them.
    expect(chapter.entries.map((entry) => entry.code)).toEqual([
      "R10-1",
      "R10-2",
      "R-TOP",
      "R8-1",
    ]);
  });

  it("lists the products that are in no group", () => {
    expect(
      productsOutsideBook(groups, products).map((entry) => entry.productCode),
    ).toEqual(["LOOSE"]);
  });

  it("finds the codes that cannot be a barcode that scans", () => {
    expect(bookEntryProblem("R10-SD-2")).toBeNull();
    expect(bookEntryProblem("10Ø-2")).toBe("characters");
    expect(bookEntryProblem("A1")).toBe("too-short");
    expect(bookEntryProblem("new-walk-in-ticket")).toBe("reserved");
    expect(bookEntryProblem("X".repeat(60))).toBe("too-long");
    expect(bookEntryProblem("X".repeat(26))).toBeNull();

    const chapters = buildBookChapters(
      [group("g", "G", null, ["p-A1", "p-OK-1"])],
      [product("A1"), product("OK-1")],
    );
    expect(
      bookEntriesWithProblems(chapters).map(({ entry }) => entry.code),
    ).toEqual(["A1"]);
  });
});

describe("barcode book pages", () => {
  it("puts seven products in a column and fourteen on a page", () => {
    const columns = layOutChapterColumns(chapterOf("A", 16));
    expect(columns.map((column) => column.length)).toEqual([7, 7, 2]);
    expect(7 * BOOK_ENTRY_HEIGHT).toBeLessThanOrEqual(BOOK_COLUMN_HEIGHT);
    expect(8 * BOOK_ENTRY_HEIGHT).toBeGreaterThan(BOOK_COLUMN_HEIGHT);
    // Two barcodes (0.42 in tall) stay further apart than the 0.7 in gap the
    // scanner test was happy with.
    expect(BOOK_ENTRY_HEIGHT - 42).toBeGreaterThanOrEqual(70);
    const layout = layOutBook([chapterOf("A", 16)]);
    expect(
      layout.pages.map((page) => [page.pageInChapter, page.pagesInChapter]),
    ).toEqual([
      [1, 2],
      [2, 2],
    ]);
    // The inside cover counts.
    expect(layout.pageCount).toBe(3);
  });

  it("starts a new page at a product ticked New page", () => {
    // Ticked in the left column: the right column of that page stays empty.
    const early = layOutChapterColumns(chapterOf("A", 11, [3]));
    expect(early.map((column) => column.length)).toEqual([3, 0, 7, 1]);
    expect(early[2][0].code).toBe("A-4");
    // Ticked in the right column: the next page starts at once.
    const late = layOutChapterColumns(chapterOf("A", 11, [9]));
    expect(late.map((column) => column.length)).toEqual([7, 2, 2]);
    // Where a page starts anyway, the tick changes nothing.
    expect(
      layOutChapterColumns(chapterOf("A", 16, [14])).map((column) => column.length),
    ).toEqual([7, 7, 2]);
    // A chapter starts a page already, so a tick on its first product is idle.
    expect(
      layOutChapterColumns(chapterOf("A", 3, [0])).map((column) => column.length),
    ).toEqual([3]);

    const layout = layOutBook([chapterOf("A", 11, [3])]);
    expect(layout.chapters[0].pageCount).toBe(2);
    expect(layout.pages[0].columns.map((column) => column.length)).toEqual([3, 0]);
    expect(layout.pages[1].columns.map((column) => column.length)).toEqual([7, 1]);
  });

  it("keeps every product, in order, whatever is ticked", () => {
    const chapter = chapterOf("A", 20, [1, 2, 9, 19]);
    const codes = layOutColumns(chapter.entries).flatMap((column) =>
      column.map((entry) => entry.code),
    );
    expect(codes).toEqual(chapter.entries.map((entry) => entry.code));
  });

  it("starts every chapter on its own page and numbers its pages on their own", () => {
    const layout = layOutBook([
      chapterOf("A", 15),
      chapterOf("B", 1),
      chapterOf("C", 30),
    ]);
    expect(
      layout.chapters.map((chapter) => [chapter.name, chapter.pageCount]),
    ).toEqual([
      ["A", 2],
      ["B", 1],
      ["C", 3],
    ]);
    expect(layout.pages.map((page) => `${page.chapterName}${page.pageInChapter}`)).toEqual([
      "A1",
      "A2",
      "B1",
      "C1",
      "C2",
      "C3",
    ]);
    expect(layout.pageCount).toBe(7);
  });
});

describe("barcode book HTML", () => {
  const chapters = [chapterOf("Rings", 2), chapterOf("Valves <&>", 1)];
  chapters[0].entries[1].problem = "characters";
  const base = {
    layout: layOutBook(chapters),
    companyName: "Test Precast",
    priceListName: "Standard",
    hideCodes: false,
    printedOn: new Date(2026, 11, 12),
  };

  it("draws the cover, every chapter and one barcode per good code", () => {
    const html = buildBarcodeBookHtml({ ...base, includeCover: true, onlyGroupIds: null });
    expect(html.match(/<section class="page/g)?.length).toBe(3);
    expect(html).toContain('data-code="NEW-WALK-IN-TICKET"');
    expect(html).toContain('data-code="Rings-1"');
    expect(html).not.toContain('data-code="Rings-2"');
    expect(html).toContain("No barcode");
    expect(html).toContain("Valves &lt;&amp;&gt;, page 1 of 1");
    expect(html).toContain("Rings, page 1 of 1");
    expect(html).toContain("List prices from Standard. Printed 12-12-2026.");
    expect(html).toContain("$10.00 / EA");
    expect(html).not.toContain("continued");
  });

  it("leaves the codes off and puts the price first when codes are hidden", () => {
    const shown = buildBarcodeBookHtml({ ...base, includeCover: false, onlyGroupIds: null });
    expect(shown).toContain(
      '<div class="meta"><span class="code">Rings-1</span><span class="price">',
    );
    const hidden = buildBarcodeBookHtml({
      ...base,
      hideCodes: true,
      includeCover: false,
      onlyGroupIds: null,
    });
    expect(hidden).not.toContain('class="code"');
    expect(hidden).toContain('<div class="meta"><span class="price">$10.00 / EA</span>');
    // The barcode still holds the code.
    expect(hidden).toContain('data-code="Rings-1"');
  });

  it("prints only the ticked chapters", () => {
    const html = buildBarcodeBookHtml({
      ...base,
      includeCover: false,
      onlyGroupIds: new Set(["g-Valves <&>"]),
    });
    expect(html.match(/<section class="page/g)?.length).toBe(1);
    expect(html).not.toContain("NEW-WALK-IN-TICKET");
    expect(html).not.toContain("Rings, page");
    expect(html).toContain("page 1 of 1");
  });
});
