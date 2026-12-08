import { describe, expect, it } from "vitest";
import {
  addedSheetsNotes,
  defaultPickedChoiceKeys,
  defaultPickedSheetIds,
  mergeSheetLinesIntoQuote,
  quickBuildChoiceBasis,
  quickBuildChoicesNotOnQuote,
  quoteStructureNumbers,
  sheetsNotOnQuote,
  splitPickedChoices,
  type SavedSheetChoice,
} from "@/lib/quotes/quote-add-sheets";
import type { GridStructureChoice } from "@/lib/quotes/quote-from-quick-build";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

function line(
  overrides: Partial<EditableQuoteLineItem> & Pick<EditableQuoteLineItem, "type" | "item">,
): EditableQuoteLineItem {
  return {
    id: `${overrides.type}-${overrides.item}`,
    lineNumber: 0,
    typeLabel: "",
    description: "",
    qty: "1",
    unit: "EA",
    unitPrice: "100.00",
    weight: "",
    yards: "",
    taxable: true,
    ...overrides,
  };
}

const structure = (item: string, price = "1236.00") =>
  line({ type: "CONFIGURABLE_STRUCTURE", item, unitPrice: price });
const casting = (qty: string, price = "385.00") =>
  line({
    type: "STOCK_PRODUCT",
    item: "1040-FC",
    description: "1040 Frame & Cover",
    productId: "casting-1040",
    qty,
    unitPrice: price,
  });
const stock = (item: string) =>
  line({ type: "STOCK_PRODUCT", item, productId: `product-${item}` });

function choice(
  structureNumber: string,
  onQuote: SavedSheetChoice["onQuote"] = null,
): SavedSheetChoice {
  return {
    id: `sheet-${structureNumber}`,
    structureNumber,
    shape: "CIRCULAR",
    templateName: "SCDPW 4' MH",
    wallHeightFeet: 4,
    onQuote,
  };
}

describe("which saved sheets can still go on a quote", () => {
  const lines = [stock("LP-8x4"), structure("MH-1"), line({ type: "CUSTOM_STRUCTURE", item: "GT-1" })];

  it("reads the structure numbers off the quote's structure lines only", () => {
    expect([...quoteStructureNumbers(lines)].sort()).toEqual(["gt-1", "mh-1"]);
  });

  it("leaves out a sheet whose number a line already has, whatever its case", () => {
    const choices = [choice("mh-1"), choice("MH-2"), choice("GT-1"), choice("CB-1")];
    expect(sheetsNotOnQuote(choices, lines).map((entry) => entry.structureNumber)).toEqual([
      "MH-2",
      "CB-1",
    ]);
  });

  it("starts with every sheet ticked except one another quote already has", () => {
    const choices = [
      choice("MH-1"),
      choice("MH-2", { id: "q1", quoteNumber: "Q-26-118-1" }),
      choice("MH-3"),
    ];
    expect(defaultPickedSheetIds(choices)).toEqual(["sheet-MH-1", "sheet-MH-3"]);
  });
});

describe("putting saved sheets on a quote", () => {
  it("adds the structures at the end of a quote that has none, then the casting", () => {
    const merged = mergeSheetLinesIntoQuote(
      [stock("LP-8x4"), stock("LP-8-DOME")],
      [structure("MH-1"), structure("MH-2"), casting("2")],
    );
    expect(merged.lineItems.map((entry) => [entry.lineNumber, entry.item, entry.qty])).toEqual([
      [1, "LP-8x4", "1"],
      [2, "LP-8-DOME", "1"],
      [3, "MH-1", "1"],
      [4, "MH-2", "1"],
      [5, "1040-FC", "2"],
    ]);
    expect(merged.structuresAdded).toEqual(["MH-1", "MH-2"]);
    expect(merged.unpriced).toEqual([]);
  });

  it("puts later structures after the ones already there and raises the casting's count", () => {
    const first = mergeSheetLinesIntoQuote(
      [stock("LP-8x4")],
      [structure("MH-1"), structure("MH-2"), casting("2")],
    ).lineItems;
    // The price typed on the casting line stays; only its count moves.
    const typed = first.map((entry) =>
      entry.item === "1040-FC"
        ? { ...entry, unitPrice: "350.00", discountPercent: "5", discountTyped: true }
        : entry,
    );
    const merged = mergeSheetLinesIntoQuote(typed, [structure("MH-3"), casting("1")]);
    expect(merged.lineItems.map((entry) => [entry.lineNumber, entry.item, entry.qty])).toEqual([
      [1, "LP-8x4", "1"],
      [2, "MH-1", "1"],
      [3, "MH-2", "1"],
      [4, "MH-3", "1"],
      [5, "1040-FC", "3"],
    ]);
    expect(merged.lineItems[4]).toMatchObject({
      unitPrice: "350.00",
      discountPercent: "5",
      discountTyped: true,
    });
  });

  it("does not repeat a structure the quote already has, nor count its casting again", () => {
    const current = [structure("MH-1"), casting("1")];
    const merged = mergeSheetLinesIntoQuote(current, [structure("mh-1"), casting("1")]);
    expect(merged.lineItems.map((entry) => [entry.item, entry.qty])).toEqual([
      ["MH-1", "1"],
      ["1040-FC", "1"],
    ]);
    expect(merged.structuresAdded).toEqual([]);
    expect(merged.structuresSkipped).toEqual(["mh-1"]);
  });

  it("keeps a casting with no product as its own typed line", () => {
    const typed = line({
      type: "MISC",
      item: "CASTING",
      description: "Old Frame & Grate",
      productId: null,
      unitPrice: "0.00",
    });
    const first = mergeSheetLinesIntoQuote([], [structure("CB-1"), typed]);
    expect(first.unpriced).toEqual(["Old Frame & Grate"]);
    const second = mergeSheetLinesIntoQuote(first.lineItems, [
      structure("CB-2"),
      { ...typed, id: "another" },
    ]);
    expect(second.lineItems.map((entry) => [entry.item, entry.qty])).toEqual([
      ["CB-1", "1"],
      ["CB-2", "1"],
      ["CASTING", "2"],
    ]);
    // The line was already on the quote, so it is not reported a second time.
    expect(second.unpriced).toEqual([]);
  });

  it("names a structure that came in with no price", () => {
    const merged = mergeSheetLinesIntoQuote([], [structure("MH-9", "0.00"), casting("1")]);
    expect(merged.unpriced).toEqual(["MH-9"]);
  });
});

describe("the note above the quote form after adding sheets", () => {
  it("says what was added and that nothing is saved yet", () => {
    const notes = addedSheetsNotes(
      { structuresAdded: ["MH-1", "MH-2"], structuresSkipped: [], unpriced: [] },
      "26-118",
    );
    expect(notes.info).toBe(
      "Added MH-1 and MH-2 from Quick Build on 26-118, with their castings below. Nothing is saved on this quote until you save it.",
    );
    expect(notes.warnings).toEqual([]);
  });

  it("warns about a line with no price and a structure it did not repeat", () => {
    const notes = addedSheetsNotes(
      { structuresAdded: ["MH-3"], structuresSkipped: ["MH-1"], unpriced: ["MH-3"] },
      "26-118",
    );
    expect(notes.info).toContain("Added MH-3 from Quick Build on 26-118, with its casting below.");
    expect(notes.warnings).toEqual([
      "No price was found for MH-3. That line is at $0.00: type the price in.",
      "Already on this quote, so not added again: MH-1.",
    ]);
  });

  it("says so when nothing was added", () => {
    const notes = addedSheetsNotes(
      { structuresAdded: [], structuresSkipped: ["MH-1"], unpriced: [] },
      "26-118",
    );
    expect(notes.info).toBe("Nothing was added: those structures are already on this quote.");
    expect(notes.warnings).toEqual([]);
  });
});

describe("the Add from Quick Build list", () => {
  const sheets = [choice("MH-1"), choice("MH-10"), choice("MH-3", { id: "q9", quoteNumber: "Q-9" })];
  const grid: GridStructureChoice[] = [
    gridChoice("MH-2"),
    gridChoice("MH-4", { depthFeet: 6.5, pipeCount: 2 }),
    // MH-10 has a saved sheet already: the sheet is the one listed.
    gridChoice("mh-10"),
    gridChoice("MH-5", { onQuote: { id: "q9", quoteNumber: "Q-9" } }),
  ];

  it("lists saved sheets and grid structures not on the quote, in number order", () => {
    const choices = quickBuildChoicesNotOnQuote(sheets, grid, [
      structure("mh-1"),
      structure("MH-4"),
    ]);
    expect(choices.map((entry) => [entry.structureNumber, entry.kind])).toEqual([
      ["MH-2", "grid"],
      ["MH-3", "sheet"],
      ["MH-5", "grid"],
      ["MH-10", "sheet"],
    ]);
    expect(choices[0]).toMatchObject({
      key: "grid:mh-2",
      sheetId: null,
      unitPrice: 1636,
    });
    expect(choices[3]).toMatchObject({
      key: "sheet:sheet-MH-10",
      sheetId: "sheet-MH-10",
      unitPrice: null,
    });
  });

  it("ticks what no other quote has and splits the ticks for the server", () => {
    const choices = quickBuildChoicesNotOnQuote(sheets, grid, []);
    const picked = defaultPickedChoiceKeys(choices);
    expect(picked).toEqual([
      "sheet:sheet-MH-1",
      "grid:mh-2",
      "grid:mh-4",
      "sheet:sheet-MH-10",
    ]);
    expect(splitPickedChoices(choices, picked)).toEqual({
      sheetIds: ["sheet-MH-1", "sheet-MH-10"],
      gridNumbers: ["MH-2", "MH-4"],
    });
    expect(splitPickedChoices(choices, [])).toEqual({
      sheetIds: [],
      gridNumbers: [],
    });
  });

  it("says how much of each structure is known", () => {
    const choices = quickBuildChoicesNotOnQuote(sheets, grid, []);
    const basis = Object.fromEntries(
      choices.map((entry) => [entry.structureNumber, quickBuildChoiceBasis(entry)]),
    );
    expect(basis["MH-1"]).toBe("Drill sheet saved");
    expect(basis["MH-2"]).toBe("Rim and inverts");
    expect(basis["MH-4"]).toBe("6.50' deep, 2 pipes");
    expect(
      quickBuildChoiceBasis({ ...choices[1], depthFeet: 8, pipeCount: 1 }),
    ).toBe("8.00' deep, 1 pipe");
  });
});

function gridChoice(
  structureNumber: string,
  patch: Partial<GridStructureChoice> = {},
): GridStructureChoice {
  return {
    structureNumber,
    shape: "CIRCULAR",
    templateName: "SCDPW 4' MH",
    wallHeightFeet: 4,
    depthFeet: null,
    pipeCount: null,
    unitPrice: 1636,
    onQuote: null,
    ...patch,
  };
}
