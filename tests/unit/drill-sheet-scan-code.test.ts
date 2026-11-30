import { PDFDocument, PDFPage } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildQrModulePath } from "@/lib/delivery-ticket-pdf-scan-code";
import {
  SHEET_SCAN_CODE_SIZE,
  stampSheetScanCode,
} from "@/lib/drill-sheet-pdf-scan-code";
import {
  buildSheetScanCode,
  parseSheetScanCode,
  SCAN_CODE_MARKER_FIELD,
  sheetScanCodePrint,
  sheetScanTail,
  sheetScanTailToIdEnding,
} from "@/lib/drill-sheet-scan-code";
import {
  fillDrillSheetTemplatePdf,
  listTemplatePdfFields,
} from "@/lib/drill-sheet-template-pdf";
import {
  computeRectStructure,
  type RectTemplateConfig,
} from "@/lib/rect-structure";
import { fillRectSheetTemplatePdf } from "@/lib/rect-template-pdf";
import { buildTicketScanCode } from "@/lib/ticket-scan-code";

// Every saved drill sheet prints a half inch scan code, so a signed set that
// comes back as one PDF can be matched to its structures.

const STRUCTURE_ID = "cmri1bjua0000wsv8k7m3q9x2";
const MADE_AT = new Date("2026-11-30T20:00:00Z");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the text of a drill sheet scan code", () => {
  it("carries the end of the structure id and when the PDF was made", () => {
    const print = sheetScanCodePrint(STRUCTURE_ID, MADE_AT);
    expect(print).toEqual({ text: "LD/K7M3Q9X2/0AAXC", label: "K7M3Q9X2" });

    const read = parseSheetScanCode(print!.text);
    expect(read?.structureTail).toBe("K7M3Q9X2");
    expect(read?.madeAt.toISOString()).toBe(MADE_AT.toISOString());
    expect(STRUCTURE_ID.endsWith(sheetScanTailToIdEnding(read!.structureTail))).toBe(
      true,
    );
  });

  it("drops the seconds: the stamp is to the minute", () => {
    const text = buildSheetScanCode({
      structureTail: "K7M3Q9X2",
      madeAt: new Date("2026-11-30T20:00:59Z"),
    });
    expect(parseSheetScanCode(text)?.madeAt.toISOString()).toBe(
      MADE_AT.toISOString(),
    );
  });

  it("stays inside the QR capital letter set and its smallest strong symbol", () => {
    const far = buildSheetScanCode({
      structureTail: "ZZZZZZZZ",
      madeAt: new Date("2190-01-01T00:00:00Z"),
    });
    for (const text of [sheetScanCodePrint(STRUCTURE_ID, MADE_AT)!.text, far]) {
      expect(text).toMatch(/^[0-9A-Z/]{17}$/);
      // 25 x 25 dots at the strongest error correction: what prints at 0.5 in.
      expect(buildQrModulePath(text, "H").size).toBe(25);
    }
  });

  it("gives no code to a sheet that is not saved, or to an id it cannot carry", () => {
    expect(sheetScanCodePrint(null)).toBeNull();
    expect(sheetScanCodePrint("")).toBeNull();
    expect(sheetScanTail("short")).toBeNull();
    // Capitals in an id could not be told from lowercase once printed.
    expect(sheetScanTail("ABCdef0123456789")).toBeNull();
    expect(sheetScanTail("  cmri1bjua0000wsv8k7m3q9x2 ")).toBe("K7M3Q9X2");
  });

  it("does not read a delivery ticket's code, or anything else, as a sheet", () => {
    const ticket = buildTicketScanCode({
      ticketNumber: "T-10234",
      copyNumber: 1,
      pageNumber: 1,
      pageCount: 1,
      check: "K7Q",
    });
    expect(parseSheetScanCode(ticket)).toBeNull();
    expect(parseSheetScanCode("LD/K7M3Q9X2")).toBeNull();
    expect(parseSheetScanCode("LD/k7m3q9x2/0AAXC")).toBeNull();
    expect(parseSheetScanCode("LD/K7M3Q9X2/0AAXC/1")).toBeNull();
    expect(parseSheetScanCode("https://example.com")).toBeNull();
    expect(parseSheetScanCode(" LD/K7M3Q9X2/0AAXC\n")?.structureTail).toBe(
      "K7M3Q9X2",
    );
  });
});

const RECT_TEMPLATE: RectTemplateConfig = {
  wallThicknessInches: 8,
  baseSlabThicknessInches: 8,
  topSlabThicknessInches: 8,
  minimumBrickInches: 4,
  sumpMode: "FIXED",
  sumpFixedInches: 24,
  wallPricePerFoot: 0,
  minPricingHeightFeet: 0,
  topSlabPrice: 0,
  baseSlabPrice: 0,
  topSlabOpeningLengthInches: null,
  topSlabOpeningWidthInches: null,
  topSlabOpeningSide: null,
};

function rectResult() {
  return computeRectStructure({
    rimElevation: 103.4,
    castingHeightFeet: 0.42,
    insideLengthFeet: 4,
    insideWidthFeet: 3,
    baseAttached: true,
    template: RECT_TEMPLATE,
    openingSizes: [],
    openings: [],
    sectionHeightsFeet: [],
    jointKeys: [],
    topSlabOpening: null,
  });
}

type Box = { x: number; y: number; width: number; height: number };

/** A one-page Sheet PDF with a "project" blank and, when asked, the marker. */
async function sheetPdf(
  size: [number, number],
  marker: Box | null = null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(size);
  const form = doc.getForm();
  form
    .createTextField("project")
    .addToPage(page, { x: 100, y: 500, width: 160, height: 16 });
  if (marker) {
    form
      .createTextField(SCAN_CODE_MARKER_FIELD)
      .addToPage(page, { ...marker, borderWidth: 0 });
  }
  return doc.save();
}

async function fieldNames(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getForm().getFields().map((field) => field.getName());
}

type DrawnSymbol = { path: string; left: number; bottom: number; size: number };

/** Where each symbol was drawn: its left edge, bottom edge and printed size. */
function drawnSymbols(spy: {
  mock: { calls: Parameters<PDFPage["drawSvgPath"]>[] };
}): DrawnSymbol[] {
  return spy.mock.calls.map(([path, options]) => ({
    path,
    left: options?.x ?? 0,
    // drawSvgPath is given the symbol's top edge.
    bottom: (options?.y ?? 0) - SHEET_SCAN_CODE_SIZE,
    size: Number(options?.scale ?? 0) * 25,
  }));
}

const print = sheetScanCodePrint(STRUCTURE_ID, MADE_AT)!;
const expectedPath = buildQrModulePath(print.text, "H").path;

describe("the scan code on a manhole sheet", () => {
  it("prints half an inch square in the bottom right corner", async () => {
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    const drawText = vi.spyOn(PDFPage.prototype, "drawText");
    await fillDrillSheetTemplatePdf(await sheetPdf([612, 792]), {}, [], null, print);

    const [symbol, ...others] = drawnSymbols(drawSvgPath);
    expect(others).toHaveLength(0);
    expect(symbol!.path).toBe(expectedPath);
    expect(symbol!.size).toBeCloseTo(36);
    expect(symbol!.left).toBeCloseTo(552);
    expect(symbol!.bottom).toBeCloseTo(25);
    // The same code in letters, above the symbol.
    expect(drawText.mock.calls.map(([text]) => text)).toContain("K7M3Q9X2");
  });

  it("prints nothing on a sheet that is not saved yet", async () => {
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    await fillDrillSheetTemplatePdf(await sheetPdf([612, 792]), {}, [], null);
    expect(drawSvgPath).not.toHaveBeenCalled();
  });

  it("moves to the scan_code box when the Sheet PDF has one", async () => {
    const marker = { x: 300, y: 400, width: 60, height: 50 };
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    const filled = await fillDrillSheetTemplatePdf(
      await sheetPdf([612, 792], marker),
      {},
      [],
      null,
      print,
    );

    const [symbol] = drawnSymbols(drawSvgPath);
    expect(symbol!.left).toBeCloseTo(300 + (60 - 36) / 2);
    expect(symbol!.bottom).toBeCloseTo(400 + (50 - 36) / 2);
    // The box itself never prints.
    expect(await fieldNames(filled)).toEqual(["project"]);
  });

  it("takes the box away even when no code prints", async () => {
    const filled = await fillDrillSheetTemplatePdf(
      await sheetPdf([612, 792], { x: 300, y: 400, width: 60, height: 50 }),
      {},
      [],
      null,
    );
    expect(await fieldNames(filled)).toEqual(["project"]);
  });
});

describe("the scan code on a catch basin sheet", () => {
  it("prints half an inch square in the bottom left corner", async () => {
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    await fillRectSheetTemplatePdf(
      await sheetPdf([792, 612]),
      {},
      rectResult(),
      print,
    );

    const symbol = drawnSymbols(drawSvgPath).find(
      (entry) => entry.path === expectedPath,
    );
    expect(symbol!.size).toBeCloseTo(36);
    expect(symbol!.left).toBeCloseTo(40);
    expect(symbol!.bottom).toBeCloseTo(37);
  });

  it("prints nothing on a sheet that is not saved yet", async () => {
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    await fillRectSheetTemplatePdf(await sheetPdf([792, 612]), {}, rectResult());
    expect(
      drawnSymbols(drawSvgPath).some((entry) => entry.path === expectedPath),
    ).toBe(false);
  });

  it("moves to the scan_code box when the Sheet PDF has one, and hides the box", async () => {
    const marker = { x: 600, y: 300, width: 40, height: 40 };
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    const filled = await fillRectSheetTemplatePdf(
      await sheetPdf([792, 612], marker),
      {},
      rectResult(),
      print,
    );

    const symbol = drawnSymbols(drawSvgPath).find(
      (entry) => entry.path === expectedPath,
    );
    expect(symbol!.left).toBeCloseTo(602);
    expect(symbol!.bottom).toBeCloseTo(302);
    expect(await fieldNames(filled)).toEqual(["project"]);
  });
});

describe("the scan code on a sheet with more than one page", () => {
  it("prints on every page, so each page of a scan finds its structure", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    doc.addPage([612, 792]);
    const drawSvgPath = vi.spyOn(PDFPage.prototype, "drawSvgPath");
    await stampSheetScanCode(await doc.save(), print, "round");

    const symbols = drawnSymbols(drawSvgPath);
    expect(symbols).toHaveLength(2);
    expect(symbols.every((entry) => entry.path === expectedPath)).toBe(true);
  });
});

describe("the Sheet PDF field check", () => {
  it("counts scan_code as a field the app knows, not a stray one", async () => {
    const coverage = await listTemplatePdfFields(
      await sheetPdf([612, 792], { x: 300, y: 400, width: 60, height: 50 }),
      ["project"],
    );
    expect(coverage.unmatched).toEqual([]);
    expect(coverage.matched).toContain(SCAN_CODE_MARKER_FIELD);
    expect(coverage.missingFromPdf).toEqual([]);
  });
});
