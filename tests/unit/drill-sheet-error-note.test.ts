import { PDFDocument, PDFPage } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrillSheetResult } from "@/lib/drill-sheet";
import {
  fillDrillSheetTemplatePdf,
  RISER_CIRCLE_MARKER_FIELD,
} from "@/lib/drill-sheet-template-pdf";

// A structure that will not work says so on its own sheet: the calculation's
// error prints in a red box above the riser circle, over the no-key note and
// under the "Approved By" line.

// The riser circle of the real sheet: center (433, 425.5), radius 87.5.
const CIRCLE = { x: 345.5, y: 338, width: 175, height: 175 };
const CIRCLE_TOP = CIRCLE.y + CIRCLE.height;
/** Baseline of the red "NO KEY IN TOP SLAB" note above the circle. */
const NO_KEY_NOTE_Y = CIRCLE_TOP + 130 * (87.5 / 87);
/** The "Approved By" line on the real sheet. */
const APPROVED_BY_Y = 728;

const CB1_ERROR =
  "Will not work under this rim. The highest pipe opening tops out at 417.92', 5\" above the top of the wall (417.50'). It takes a 4.50' wall and the tallest that fits is 4.00' with no brick. Raise the rim 0.49' or lower the pipe.";

async function templateWithRiserCircle(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  doc
    .getForm()
    .createTextField(RISER_CIRCLE_MARKER_FIELD)
    .addToPage(page, { ...CIRCLE, borderWidth: 0 });
  return doc.save();
}

function sheetResult(errorMessage: string | null): DrillSheetResult {
  return {
    rimElevation: 418.5,
    lowInvertElevation: 415.5,
    invertToTopFeet: 3,
    castingHeightFeet: 0.3333,
    topSlabThicknessFeet: 0.66,
    sumpFeet: 2,
    rawAvailableFeet: 4.0067,
    wallHeightFeet: 4,
    brickFeet: 0.0067,
    hasKey: false,
    moldHasKey: true,
    keyHeightFeet: 0.34,
    totalHeightFeet: 5.66,
    baseSlabThicknessFeet: 0.6667,
    sections: [
      { role: "BASE", heightFeet: 4, hasBottomKey: false, hasTopKey: false },
    ],
    openings: [],
    wallPrice: 0,
    bootsPrice: 0,
    totalPrice: 0,
    errorMessage,
    warnings: [],
  } as unknown as DrillSheetResult;
}

type Box = { x: number; y: number; width: number; height: number };

/** What the fill drew for the error: its box and its lines of text. */
async function errorNote(errorMessage: string | null): Promise<{
  boxes: Box[];
  lines: { text: string; x: number; y: number; size: number }[];
}> {
  const drawRectangle = vi.spyOn(PDFPage.prototype, "drawRectangle");
  const drawText = vi.spyOn(PDFPage.prototype, "drawText");
  await fillDrillSheetTemplatePdf(
    await templateWithRiserCircle(),
    {},
    [],
    sheetResult(errorMessage),
  );
  const isRed = (color: unknown) =>
    JSON.stringify(color) ===
    JSON.stringify({ type: "RGB", red: 0.8, green: 0, blue: 0 });
  return {
    boxes: drawRectangle.mock.calls
      .map(([options]) => options ?? {})
      .filter((options) => isRed(options.borderColor))
      .map((options) => ({
        x: options.x ?? 0,
        y: options.y ?? 0,
        width: options.width ?? 0,
        height: options.height ?? 0,
      })),
    lines: drawText.mock.calls
      .filter(([, options]) => isRed(options?.color))
      .map(([text, options]) => ({
        text,
        x: options?.x ?? 0,
        y: options?.y ?? 0,
        size: options?.size ?? 0,
      })),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("error box on the circular drill sheet", () => {
  it("prints the whole error in a red box", async () => {
    const { boxes, lines } = await errorNote(CB1_ERROR);
    expect(boxes).toHaveLength(1);
    expect(lines.map((line) => line.text).join(" ")).toBe(
      `ERROR: ${CB1_ERROR}`,
    );
    // Every line sits inside the box.
    const [box] = boxes;
    for (const line of lines) {
      expect(line.x).toBeGreaterThan(box.x);
      expect(line.y).toBeGreaterThan(box.y);
      expect(line.y + line.size).toBeLessThan(box.y + box.height);
    }
  });

  it("sits between the no-key note and the Approved By line", async () => {
    const { boxes } = await errorNote(CB1_ERROR);
    const [box] = boxes;
    // Clear of the 14 pt note under it and of the signature line over it.
    expect(box.y).toBeGreaterThan(NO_KEY_NOTE_Y + 14);
    expect(box.y + box.height).toBeLessThan(APPROVED_BY_Y);
    // Inside the page border on both sides.
    expect(box.x).toBeGreaterThan(24);
    expect(box.x + box.width).toBeLessThan(612 - 24);
  });

  it("shrinks a long error rather than running into the Approved By line", async () => {
    const long = `${CB1_ERROR} ${CB1_ERROR}`;
    const short = await errorNote(CB1_ERROR);
    vi.restoreAllMocks();
    const { boxes, lines } = await errorNote(long);
    expect(lines.map((line) => line.text).join(" ")).toBe(`ERROR: ${long}`);
    expect(lines[0].size).toBeLessThan(short.lines[0].size);
    expect(boxes[0].y + boxes[0].height).toBeLessThan(APPROVED_BY_Y);
  });

  it("draws nothing on a sheet with no error", async () => {
    const { boxes, lines } = await errorNote(null);
    expect(boxes).toEqual([]);
    expect(lines).toEqual([]);
  });
});
