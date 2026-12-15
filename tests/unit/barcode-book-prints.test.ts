import { describe, expect, it } from "vitest";
import type { BookChapter } from "@/lib/barcode-book/book";
import {
  chapterChangesSincePrint,
  coverChangesSincePrint,
  parsePrintedContent,
  printedChapterContent,
  type PrintedChapterContent,
  type PrintedEntry,
} from "@/lib/barcode-book/book-prints";

function entry(code: string, extra: Partial<PrintedEntry> = {}): PrintedEntry {
  return {
    productId: `p-${code}`,
    code,
    name: `Ring ${code}`,
    unit: "EA",
    listPrice: 100,
    hasBarcode: true,
    ...extra,
  };
}

function chapter(
  sections: [string | null, PrintedEntry[]][],
  pageCount = 1,
): PrintedChapterContent {
  return {
    kind: "chapter",
    pageCount,
    sections: sections.map(([title, entries]) => ({ title, entries })),
  };
}

describe("barcode book: what changed in a chapter since it was printed", () => {
  const printed = chapter([[null, [entry("A"), entry("B"), entry("C")]]]);

  it("says nothing when the chapter prints the same", () => {
    expect(
      chapterChangesSincePrint(
        printed,
        chapter([[null, [entry("A"), entry("B"), entry("C")]]]),
      ),
    ).toEqual([]);
  });

  it("ignores a price that only differs in how it is stored", () => {
    expect(
      chapterChangesSincePrint(
        chapter([[null, [entry("A", { listPrice: 198.4 })]]]),
        chapter([[null, [entry("A", { listPrice: 198.40000000000003 })]]]),
      ),
    ).toEqual([]);
  });

  it("names products added and removed", () => {
    expect(
      chapterChangesSincePrint(
        printed,
        chapter([[null, [entry("A"), entry("C"), entry("D")]]]),
      ),
    ).toEqual(["Added: Ring D (D)", "Removed: Ring B (B)"]);
  });

  it("puts a changed code first, then description, price and unit", () => {
    const now = chapter([
      [
        null,
        [
          entry("A", { name: "Drain Ring A" }),
          entry("B", { listPrice: 125.5 }),
          { ...entry("C2"), productId: "p-C", name: "Ring C", unit: "FT" },
        ],
      ],
    ]);
    expect(chapterChangesSincePrint(printed, now)).toEqual([
      "Code changed, so the barcode did too: Ring C was C, now C2",
      'Description changed: was "Ring A", now "Drain Ring A"',
      "Price changed: Ring B was $100.00, now $125.50",
      "Unit changed: Ring C was EA, now FT",
    ]);
  });

  it("tells a price added or taken away", () => {
    expect(
      chapterChangesSincePrint(
        chapter([[null, [entry("A", { listPrice: null }), entry("B")]]]),
        chapter([[null, [entry("A"), entry("B", { listPrice: null })]]]),
      ),
    ).toEqual([
      "Price changed: Ring A was no price, now $100.00",
      "Price changed: Ring B was $100.00, now no price",
    ]);
  });

  it("tells when a barcode appears or goes without the code changing", () => {
    expect(
      chapterChangesSincePrint(
        chapter([[null, [entry("A", { hasBarcode: false })]]]),
        chapter([[null, [entry("A")]]]),
      ),
    ).toEqual(["Now has a barcode: Ring A (A)"]);
  });

  it("tells a new order", () => {
    expect(
      chapterChangesSincePrint(
        printed,
        chapter([[null, [entry("B"), entry("A"), entry("C")]]]),
      ),
    ).toEqual(["The order of the products changed"]);
  });

  it("tells that a printing from before 2026-12-14 still has sub-group headings", () => {
    const withHeadings = chapter([
      ["8 ft", [entry("A"), entry("B")]],
      ["10 ft", [entry("C")]],
    ]);
    expect(chapterChangesSincePrint(withHeadings, printed)).toEqual([
      "Sub-group headings are no longer printed",
    ]);
    // A chapter that never had sub-groups printed the same before and after.
    expect(chapterChangesSincePrint(printed, printed)).toEqual([]);
    expect(
      chapterChangesSincePrint(
        withHeadings,
        chapter([[null, [entry("C"), entry("A"), entry("B")]]]),
      ),
    ).toEqual([
      "Sub-group headings are no longer printed",
      "The order of the products changed",
    ]);
  });

  it("tells when a New page tick was added, taken away or moved", () => {
    const ticked = chapter(
      [[null, [entry("A"), entry("B", { newPage: true }), entry("C")]]],
      2,
    );
    expect(chapterChangesSincePrint(printed, ticked)).toEqual([
      "The page breaks changed",
      "The chapter is now 2 pages, it was 1 page",
    ]);
    expect(chapterChangesSincePrint(ticked, printed)).toEqual([
      "The page breaks changed",
      "The chapter is now 1 page, it was 2 pages",
    ]);
    expect(
      chapterChangesSincePrint(
        ticked,
        chapter(
          [[null, [entry("A"), entry("B"), entry("C", { newPage: true })]]],
          2,
        ),
      ),
    ).toEqual(["The page breaks changed"]);
    expect(chapterChangesSincePrint(ticked, ticked)).toEqual([]);
  });

  it("tells when the product codes were hidden or brought back", () => {
    const hidden = { ...printed, hideCodes: true };
    expect(chapterChangesSincePrint(printed, hidden)).toEqual([
      "Product codes are no longer printed",
    ]);
    expect(chapterChangesSincePrint(hidden, printed)).toEqual([
      "Product codes are printed again",
    ]);
    expect(chapterChangesSincePrint(hidden, hidden)).toEqual([]);
  });

  it("mentions the page count only along with a real change", () => {
    const grown = chapter([[null, [entry("A"), entry("B"), entry("C"), entry("D")]]], 2);
    expect(chapterChangesSincePrint(printed, grown)).toEqual([
      "Added: Ring D (D)",
      "The chapter is now 2 pages, it was 1 page",
    ]);
    expect(
      chapterChangesSincePrint(printed, { ...printed, pageCount: 2 }),
    ).toEqual([]);
  });
});

describe("barcode book: what changed on the inside cover", () => {
  it("only changes with the list of chapters", () => {
    const printed = { kind: "cover" as const, chapters: ["Rings", "Valves", "Pipe"] };
    expect(coverChangesSincePrint(printed, { ...printed })).toEqual([]);
    expect(
      coverChangesSincePrint(printed, {
        kind: "cover",
        chapters: ["Valves", "Rings", "Castings"],
      }),
    ).toEqual([
      "Chapter added: Castings",
      "Chapter removed: Pipe",
      "The order of the chapters changed",
    ]);
  });
});

describe("barcode book: what a printing keeps", () => {
  it("keeps the products in print order with their New page ticks", () => {
    const entryOf = (code: string, newPage: boolean) => ({
      memberId: `m-${code}`,
      productId: `p-${code}`,
      code,
      name: `Ring ${code}`,
      unit: "EA",
      listPrice: 100,
      problem: null,
      newPage,
    });
    const book: BookChapter = {
      groupId: "g",
      name: "Rings",
      // The tick on the first product does nothing, so it is not kept.
      entries: [entryOf("A", true), entryOf("B", false), entryOf("C", true)],
      entryCount: 3,
    };
    expect(printedChapterContent(book, 2)).toEqual({
      kind: "chapter",
      pageCount: 2,
      sections: [
        {
          title: null,
          entries: [entry("A"), entry("B"), entry("C", { newPage: true })],
        },
      ],
    });
    // Hidden codes are kept only when they are hidden.
    expect(printedChapterContent(book, 2, true).hideCodes).toBe(true);
    expect("hideCodes" in printedChapterContent(book, 2, false)).toBe(false);
  });
});

describe("barcode book: stored printings", () => {
  it("reads back what it wrote and refuses anything else", () => {
    const stored = JSON.parse(JSON.stringify(chapter([[null, [entry("A")]]])));
    expect(parsePrintedContent(stored)?.kind).toBe("chapter");
    expect(parsePrintedContent({ kind: "cover", chapters: [] })?.kind).toBe("cover");
    expect(parsePrintedContent(null)).toBeNull();
    expect(parsePrintedContent({ kind: "chapter" })).toBeNull();
    expect(parsePrintedContent("cover")).toBeNull();
  });
});
