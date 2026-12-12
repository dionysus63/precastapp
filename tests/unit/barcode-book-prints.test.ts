import { describe, expect, it } from "vitest";
import {
  chapterChangesSincePrint,
  coverChangesSincePrint,
  parsePrintedContent,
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

  it("tells a new order, new headings, and products moved between sub-groups", () => {
    expect(
      chapterChangesSincePrint(
        printed,
        chapter([[null, [entry("B"), entry("A"), entry("C")]]]),
      ),
    ).toEqual(["The order of the products changed"]);

    const bySize = chapter([
      ["8 ft", [entry("A"), entry("B")]],
      ["10 ft", [entry("C")]],
    ]);
    expect(chapterChangesSincePrint(printed, bySize)).toEqual([
      "The sub-group headings changed",
    ]);
    expect(
      chapterChangesSincePrint(
        bySize,
        chapter([
          ["8 ft", [entry("A")]],
          ["10 ft", [entry("B"), entry("C")]],
        ]),
      ),
    ).toEqual(["Products moved between sub-groups"]);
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
