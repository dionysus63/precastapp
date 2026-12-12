import { describe, expect, it } from "vitest";
import {
  bookEntriesWithProblems,
  bookEntryProblem,
  buildBookChapters,
  productsOutsideBook,
  type BookChapter,
  type BookProductInput,
} from "@/lib/barcode-book/book";
import { buildBarcodeBookHtml } from "@/lib/barcode-book/book-html";
import {
  BOOK_COLUMN_HEIGHT,
  BOOK_ENTRY_HEIGHT,
  BOOK_HEADING_HEIGHT,
  layOutBook,
  layOutChapterColumns,
  type BookColumnItem,
} from "@/lib/barcode-book/book-layout";
import type { ProductGroupSnapshot } from "@/lib/product-groups/group-editing";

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

function chapterOf(name: string, sectionSizes: [string | null, number][]): BookChapter {
  let counter = 0;
  const sections = sectionSizes.map(([title, size]) => ({
    title,
    entries: Array.from({ length: size }, () => {
      counter += 1;
      const code = `${name}-${counter}`;
      return {
        productId: `p-${code}`,
        code,
        name: `Product ${code}`,
        unit: "EA",
        listPrice: 10,
        problem: null,
      };
    }),
  }));
  return { groupId: `g-${name}`, name, sections, entryCount: counter };
}

const heightOf = (column: BookColumnItem[]) =>
  column.reduce(
    (total, item) =>
      total + (item.kind === "entry" ? BOOK_ENTRY_HEIGHT : BOOK_HEADING_HEIGHT),
    0,
  );

describe("barcode book chapters", () => {
  const groups: ProductGroupSnapshot[] = [
    { id: "rings", name: "Drain Rings", parentId: null, productIds: ["p-R-TOP"] },
    { id: "empty", name: "Empty", parentId: null, productIds: [] },
    { id: "r10", name: "10 ft", parentId: "rings", productIds: ["p-R10-2", "p-R10-1", "p-GONE"] },
    { id: "r8", name: "8 ft", parentId: "rings", productIds: ["p-R8-1"] },
    { id: "valves", name: "Valve Boxes", parentId: null, productIds: ["p-V-1", "p-R-TOP"] },
  ];
  const products = [
    product("R-TOP"),
    product("R10-1"),
    product("R10-2", { listPrice: null }),
    product("R8-1"),
    product(" V-1 ", { id: "p-V-1", unit: " " }),
    product("LOOSE"),
  ];

  it("makes a chapter per group with its sub-groups as sections, in saved order", () => {
    const chapters = buildBookChapters(groups, products);
    expect(chapters.map((chapter) => chapter.name)).toEqual([
      "Drain Rings",
      "Valve Boxes",
    ]);
    expect(
      chapters[0].sections.map((section) => [
        section.title,
        section.entries.map((entry) => entry.code),
      ]),
    ).toEqual([
      [null, ["R-TOP"]],
      ["10 ft", ["R10-2", "R10-1"]],
      ["8 ft", ["R8-1"]],
    ]);
    expect(chapters[0].entryCount).toBe(4);
  });

  it("prints a product in every group it is in, with a trimmed code", () => {
    const valves = buildBookChapters(groups, products)[1];
    expect(valves.sections[0].entries.map((entry) => entry.code)).toEqual([
      "V-1",
      "R-TOP",
    ]);
    expect(valves.sections[0].entries[0].unit).toBe("EA");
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
      [{ id: "g", name: "G", parentId: null, productIds: ["p-A1", "p-OK-1"] }],
      [product("A1"), product("OK-1")],
    );
    expect(
      bookEntriesWithProblems(chapters).map(({ entry }) => entry.code),
    ).toEqual(["A1"]);
  });
});

describe("barcode book pages", () => {
  it("puts six products in a column and twelve on a page", () => {
    const columns = layOutChapterColumns(chapterOf("A", [[null, 14]]));
    expect(columns.map((column) => column.length)).toEqual([6, 6, 2]);
    const layout = layOutBook([chapterOf("A", [[null, 14]])]);
    expect(
      layout.pages.map((page) => [page.pageInChapter, page.pagesInChapter]),
    ).toEqual([
      [1, 2],
      [2, 2],
    ]);
    // The inside cover counts.
    expect(layout.pageCount).toBe(3);
  });

  it("never overfills a column, headings included", () => {
    const chapter = chapterOf("A", [
      [null, 3],
      ["One", 7],
      ["Two", 1],
      ["Three", 9],
    ]);
    const columns = layOutChapterColumns(chapter);
    for (const column of columns) {
      expect(heightOf(column)).toBeLessThanOrEqual(BOOK_COLUMN_HEIGHT);
      // A heading is always followed by a product.
      expect(column.at(-1)?.kind).toBe("entry");
    }
    const codes = columns.flatMap((column) =>
      column.flatMap((item) => (item.kind === "entry" ? [item.entry.code] : [])),
    );
    expect(codes).toEqual(
      chapter.sections.flatMap((section) =>
        section.entries.map((entry) => entry.code),
      ),
    );
  });

  it("repeats a sub-group's heading when it runs into the next column", () => {
    const columns = layOutChapterColumns(chapterOf("A", [["Big", 8]]));
    expect(columns[0][0]).toEqual({ kind: "heading", title: "Big", continued: false });
    expect(columns[1][0]).toEqual({ kind: "heading", title: "Big", continued: true });
  });

  it("starts every chapter on its own page and numbers its pages on their own", () => {
    const layout = layOutBook([
      chapterOf("A", [[null, 13]]),
      chapterOf("B", [[null, 1]]),
      chapterOf("C", [[null, 30]]),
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
  const chapters = [
    chapterOf("Rings", [[null, 2]]),
    chapterOf("Valves <&>", [[null, 1]]),
  ];
  chapters[0].sections[0].entries[1].problem = "characters";
  const base = {
    layout: layOutBook(chapters),
    companyName: "Test Precast",
    priceListName: "Standard",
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
