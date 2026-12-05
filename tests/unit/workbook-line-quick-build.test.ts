import { describe, expect, it } from "vitest";
import {
  replaceWorkbookLineWithSheets,
  replacedWorkbookLineNotes,
} from "@/lib/quotes/quote-add-sheets";
import type { RectQuoteStructureConfig } from "@/lib/quotes/rect-structure-workbook";
import { SHEET_ON_JOB_NOTE } from "@/lib/quotes/saved-sheet-line";
import type { QuoteStructureConfig } from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";
import {
  isWorkbookStructureLine,
  quickBuildSeedForLine,
} from "@/lib/quotes/workbook-line-quick-build";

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

const fullConfig: QuoteStructureConfig = {
  templateId: "template-mh",
  templateName: "SCDPW 4' MH",
  diameterFeet: 4,
  castingProductId: "casting-1040",
  rimElevation: 100,
  lowInvertElevation: 94.5,
  pipeMaterial: "RCP",
  pipeSizeInches: 15,
  bootCount: 2,
  detailLevel: "DRILL_SHEET",
  openings: [
    { label: "A", pipeMaterial: "RCP", pipeSizeInches: 15, invertElevation: 94.5, angleDegrees: 0 },
    { label: "B", pipeMaterial: "PVC", pipeSizeInches: 12, invertElevation: 95.25, angleDegrees: 180 },
  ],
  wallHeightFeet: 4,
  totalPrice: 1500,
};

const quoteOnlyConfig: QuoteStructureConfig = {
  templateId: "template-mh",
  diameterFeet: 4,
  castingProductId: "casting-1040",
  rimElevation: 100,
  lowInvertElevation: 94.5,
  bootCount: 3,
  detailLevel: "QUOTE",
  penetrations: [
    { pipeMaterial: "RCP", pipeSizeInches: 15, qty: 2 },
    { pipeMaterial: "PVC", pipeSizeInches: 12, qty: 1 },
  ],
  totalPrice: 1400,
};

const rectConfig: RectQuoteStructureConfig = {
  shape: "RECTANGULAR",
  templateId: "template-cb",
  insideLengthFeet: 4,
  insideWidthFeet: 3,
  castingProductId: "casting-grate",
  rimElevation: 50,
  lowInvertElevation: 46,
  hasTopSlab: true,
  hasBaseSlab: true,
  baseAttached: true,
  detailLevel: "FULL",
  openings: [
    {
      label: "A",
      wall: "LEFT",
      pipeMaterial: "RCP",
      pipeSizeInches: 15,
      invertElevation: 46,
      placement: "CENTERED",
      offsetInches: null,
      widthOverrideInches: 30,
    },
  ],
  totalPrice: 2000,
};

const workbookLine = (
  item: string,
  config: QuoteStructureConfig = fullConfig,
  overrides: Partial<EditableQuoteLineItem> = {},
) =>
  line({
    type: "CONFIGURABLE_STRUCTURE",
    item,
    unitPrice: "1500.00",
    statusNote: "Drill sheet ready — create after award.",
    structureConfig: config,
    ...overrides,
  });

const seedOptions = { takenNumbers: [] as string[], rectOpeningSizes: [] };

describe("which lines are old workbook structures", () => {
  it("takes a structure line that carries a workbook's numbers", () => {
    expect(isWorkbookStructureLine(workbookLine("MH-1"))).toBe(true);
    expect(
      isWorkbookStructureLine(
        line({ type: "CONFIGURABLE_STRUCTURE", item: "CB-1", rectStructureConfig: rectConfig }),
      ),
    ).toBe(true);
  });

  it("leaves out Quick Build lines, custom structures and lines with no numbers", () => {
    expect(
      isWorkbookStructureLine(workbookLine("MH-1", fullConfig, { statusNote: SHEET_ON_JOB_NOTE })),
    ).toBe(false);
    expect(isWorkbookStructureLine(line({ type: "CUSTOM_STRUCTURE", item: "GT-1" }))).toBe(false);
    expect(isWorkbookStructureLine(line({ type: "CONFIGURABLE_STRUCTURE", item: "MH-9" }))).toBe(
      false,
    );
    expect(quickBuildSeedForLine(line({ type: "STOCK_PRODUCT", item: "X" }), seedOptions)).toBeNull();
  });
});

describe("an old circular workbook line as a Quick Build row", () => {
  it("fills the row with every number the workbook had", () => {
    const seed = quickBuildSeedForLine(workbookLine("MH-1"), seedOptions);
    expect(seed?.shape).toBe("CIRCULAR");
    expect(seed?.rect.rows).toBeNull();
    expect(seed?.notes).toEqual([]);
    const rows = seed?.circular.rows ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      structureNumber: "MH-1",
      templateId: "template-mh",
      diameterFeet: "4",
      castingProductId: "casting-1040",
      pipeType: "RCP",
      pipeSize: "15",
      rimElevation: "100.00",
    });
    expect(
      rows[0].openings.map((cell) => [cell.invert, cell.pipeType, cell.pipeSize, cell.angle]),
    ).toEqual([
      ["94.50", "RCP", "15", "0"],
      ["95.25", "PVC", "12", "180"],
    ]);
    expect(seed?.circular.setup).toMatchObject({
      templateId: "template-mh",
      quantity: "1",
      prefix: "MH-",
      startNumber: "",
    });
  });

  it("gives a rim, low invert and pipe count line one blank inlet per pipe", () => {
    const seed = quickBuildSeedForLine(workbookLine("MH-2", quoteOnlyConfig), seedOptions);
    const row = seed?.circular.rows?.[0];
    expect(seed?.circular.openingCount).toBe(3);
    expect(row?.openings.map((cell) => [cell.invert, cell.pipeType, cell.pipeSize])).toEqual([
      ["", "RCP", "15"],
      ["", "RCP", "15"],
      ["", "PVC", "12"],
    ]);
    expect(seed?.notes).toEqual([
      "MH-2 was priced from rim 100.00, low invert 94.50 and 2 × 15\" RCP and 1 × 12\" PVC. Type each pipe's invert to finish it: a pipe with no invert is left off.",
    ]);
  });

  it("makes one row for each of a line that stood for several, on free numbers", () => {
    const seed = quickBuildSeedForLine(workbookLine("MH-3", fullConfig, { qty: "3" }), {
      ...seedOptions,
      takenNumbers: ["MH-3", "MH-4", "CB-9"],
    });
    expect(seed?.rowNumbers).toEqual(["MH-3", "MH-5", "MH-6"]);
    expect(seed?.circular.rows?.map((row) => row.structureNumber)).toEqual([
      "MH-3",
      "MH-5",
      "MH-6",
    ]);
    expect(new Set(seed?.circular.rows?.map((row) => row.id)).size).toBe(3);
    expect(seed?.circular.setup.quantity).toBe("3");
    expect(seed?.notes).toHaveLength(1);
    expect(seed?.notes[0]).toContain("stood for 3 alike");
    expect(seed?.notes[0]).toContain("MH-3, MH-5 and MH-6");
    const rough = quickBuildSeedForLine(
      workbookLine("MH-7", quoteOnlyConfig, { qty: "2" }),
      seedOptions,
    );
    expect(rough?.notes[0]).toMatch(/^Each one was priced from rim 100\.00/);
    expect(rough?.notes).toHaveLength(2);
  });
});

describe("an old rectangular workbook line as a Quick Build row", () => {
  it("keeps the size quoted, the wall of each opening and a wider opening", () => {
    const seed = quickBuildSeedForLine(
      line({ type: "CONFIGURABLE_STRUCTURE", item: "CB-1", rectStructureConfig: rectConfig }),
      {
        takenNumbers: [],
        rectOpeningSizes: [
          {
            pipeMaterial: "RCP",
            pipeSizeInches: 15,
            openingWidthInches: 24,
            openingHeightInches: 24,
          },
        ] as never,
      },
    );
    expect(seed?.shape).toBe("RECTANGULAR");
    expect(seed?.circular.rows).toBeNull();
    const row = seed?.rect.rows?.[0];
    expect(row).toMatchObject({
      structureNumber: "CB-1",
      templateId: "template-cb",
      castingProductId: "casting-grate",
      rimElevation: "50.00",
      insideLengthFeet: "4",
      insideWidthFeet: "3",
    });
    expect(row?.openings[0]).toMatchObject({
      invert: "46.00",
      pipeType: "RCP",
      pipeSize: "15",
      wall: "LEFT",
      special: "WIDEN",
      widenInches: "30",
    });
    // Padded to the grid's two inlet columns.
    expect(row?.openings).toHaveLength(2);
    expect(row?.openings[1].invert).toBe("");
  });
});

describe("putting the new Quick Build lines where the old line was", () => {
  const savedSheet = (item: string, price = "1400.00") =>
    line({
      id: `sheet-${item}`,
      type: "CONFIGURABLE_STRUCTURE",
      item,
      unitPrice: price,
      statusNote: SHEET_ON_JOB_NOTE,
    });
  const casting = (qty: string) =>
    line({
      id: `casting-${qty}`,
      type: "STOCK_PRODUCT",
      item: "1040-FC",
      description: "1040 Frame & Cover",
      productId: "casting-1040",
      qty,
      unitPrice: "385.00",
    });
  const note = line({ type: "NOTE" as EditableQuoteLineItem["type"], item: "" });

  it("takes the old line's place and adds a casting the quote did not list", () => {
    const old = workbookLine("MH-1");
    const result = replaceWorkbookLineWithSheets(
      [note, old, workbookLine("MH-2")],
      old.id,
      [savedSheet("MH-1"), casting("1")],
    );
    expect(result.lineItems.map((entry) => entry.id)).toEqual([
      note.id,
      "sheet-MH-1",
      "CONFIGURABLE_STRUCTURE-MH-2",
      "casting-1",
    ]);
    expect(result.lineItems.map((entry) => entry.lineNumber)).toEqual([1, 2, 3, 4]);
    expect(result).toMatchObject({
      replaced: true,
      structures: ["MH-1"],
      castingsAdded: [{ name: "1040 Frame & Cover", qty: 1 }],
      castingsKept: [],
      oldPrice: 1500,
      newPrice: 1400,
    });
    const notes = replacedWorkbookLineNotes(result, "MH-1", "26-118");
    expect(notes.info).toBe(
      "MH-1 now comes from Quick Build. Its drill sheet is saved on 26-118. Added below: 1 1040 Frame & Cover. Nothing is saved on this quote until you save it.",
    );
    expect(notes.warnings).toEqual([
      "MH-1 was $1,500.00 each on this quote. Quick Build gives $1,400.00. Type the old price on the line if it should stay.",
    ]);
  });

  it("leaves a casting count typed by hand alone and says so", () => {
    const old = workbookLine("MH-1", fullConfig, { unitPrice: "1400.00" });
    const result = replaceWorkbookLineWithSheets([old, casting("2")], old.id, [
      savedSheet("MH-1"),
      casting("1"),
    ]);
    expect(result.lineItems.map((entry) => [entry.item, entry.qty])).toEqual([
      ["MH-1", "1"],
      ["1040-FC", "2"],
    ]);
    expect(result.castingsKept).toEqual([{ name: "1040 Frame & Cover", qty: 2 }]);
    expect(replacedWorkbookLineNotes(result, "MH-1", "").warnings).toEqual([
      "1040 Frame & Cover is already on this quote with a count of 2. That count was left as typed: raise it if this structure's casting is not counted yet.",
    ]);
  });

  it("puts every row of a line that stood for several in its place, with its typed discount", () => {
    const old = workbookLine("MH-3", fullConfig, {
      qty: "2",
      discountPercent: "5",
      discountTyped: true,
    });
    const result = replaceWorkbookLineWithSheets([old, workbookLine("MH-9")], old.id, [
      savedSheet("MH-3"),
      savedSheet("MH-5"),
      casting("2"),
    ]);
    expect(result.lineItems.map((entry) => entry.item)).toEqual([
      "MH-3",
      "MH-5",
      "MH-9",
      "1040-FC",
    ]);
    expect(result.lineItems.slice(0, 2).map((entry) => entry.discountPercent)).toEqual(["5", "5"]);
    expect(replacedWorkbookLineNotes(result, "MH-3", "").info).toContain(
      "MH-3 and MH-5 now come from Quick Build, in place of the MH-3 line. Their drill sheets are saved.",
    );
  });

  it("skips a number another line of the quote already uses", () => {
    const old = workbookLine("MH-1");
    const result = replaceWorkbookLineWithSheets([old, workbookLine("MH-2")], old.id, [
      savedSheet("MH-2"),
    ]);
    expect(result.structures).toEqual([]);
    expect(result.lineItems.map((entry) => entry.item)).toEqual(["MH-2"]);
  });

  it("adds the sheets like any others once the old line is gone", () => {
    const result = replaceWorkbookLineWithSheets([workbookLine("MH-2"), casting("1")], "gone", [
      savedSheet("MH-6"),
      casting("1"),
    ]);
    expect(result.replaced).toBe(false);
    expect(result.lineItems.map((entry) => [entry.item, entry.qty])).toEqual([
      ["MH-2", "1"],
      ["MH-6", "1"],
      ["1040-FC", "2"],
    ]);
    expect(replacedWorkbookLineNotes(result, "MH-6", "").info).toContain(
      "Added MH-6 from Quick Build.",
    );
  });
});
