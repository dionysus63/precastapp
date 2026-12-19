import { PDFDocument, PDFPage } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeDrillSheet,
  type DiameterConfig,
  type DrillSheetInput,
  type DrillSheetOpeningInput,
  type PipeOpeningSizeEntry,
  type TemplateConfig,
} from "@/lib/drill-sheet";
import {
  CALLOUT_RADIAL_OUTSIDE_PT,
  REFERENCE_RADIUS_PT,
  calloutRadialOutsidePt,
  defaultPenetrationLabelPlacement,
  outwardRadialUnit,
} from "@/lib/drill-sheet-label-layout";
import {
  fillDrillSheetTemplatePdf,
  PLAN_CIRCLE_MARKER_FIELD,
  RISER_CIRCLE_MARKER_FIELD,
  SECTION_STACK_MARKER_FIELD,
} from "@/lib/drill-sheet-template-pdf";

// A structure with more than one riser has to say which riser a hole is
// drilled in: the sheet has one RISER circle, and `@ +10"` is measured from
// the bottom of whichever riser the hole falls in. Nick's SMH-C (2026-12-19,
// SCDPW 5'Ø MH): base 4'-6" under risers of 4', 5' and 2', pipe C in the
// second one.

const template: TemplateConfig = {
  wallThicknessInches: 6,
  baseSlabThicknessInches: 8,
  topSlabThicknessInches: 15,
  minimumBrickInches: 4,
  connectionType: "KOR_N_SEAL",
  sumpMode: "DEFAULT",
  sumpFixedInches: null,
  openingToJointMinTopInches: 4,
  openingToJointMinBottomInches: 4,
  wallPricePerFoot: 185,
  basePrice: 778,
};

const diameter: DiameterConfig = {
  insideDiameterFeet: 5,
  maxBaseHeightFeet: 5,
  maxRiserHeightFeet: 5,
  wallThicknessInches: 6,
  // 5", as on Nick's mold once the 5 FEET typed there was corrected.
  keyHeightFeet: 0.4167,
};

const pipeOpeningSizes: PipeOpeningSizeEntry[] = [
  {
    pipeMaterial: "DR-18",
    pipeSizeInches: 8,
    pipeType: "",
    hasBoot: true,
    holeDiameterInches: 12,
    pipeWallThicknessInches: 0.52,
    bootModel: "S106-12T",
    pricePerBoot: 0,
  },
];

function inlet(
  label: string,
  invertElevation: number,
  angleDegrees: number,
): DrillSheetOpeningInput {
  return {
    label,
    pipeMaterial: "DR-18",
    pipeSizeInches: 8,
    invertElevation,
    angleDegrees,
  };
}

function sheet(rimElevation: number, openings: DrillSheetOpeningInput[]) {
  const input: DrillSheetInput = {
    rimElevation,
    castingHeightFeet: 0.67,
    diameter,
    template,
    pipeOpeningSizes,
    openings,
  };
  return computeDrillSheet(input);
}

const A = inlet("A", 26.22, 0);
const B = inlet("B", 26.32, 183);
const C = inlet("C", 35.57, 274);

/** SMH-C as Nick entered it. */
const smhC = () => sheet(43.87, [A, B, C]);
/** The same floor under a rim low enough for one riser, pipe C left out. */
const oneRiserNoHole = () => sheet(35.87, [A, B]);

describe("which riser a hole is drilled in", () => {
  it("numbers the risers from the bottom and names pipe C's", () => {
    const result = smhC();
    expect(result.errorMessage).toBeNull();
    expect(result.sections.map((s) => `${s.role} ${s.heightFeet}`)).toEqual([
      "BASE 4.5",
      "RISER 4",
      "RISER 5",
      "RISER 2",
    ]);
    const [a, b, c] = result.openings;
    expect(a.containingSectionRole).toBe("BASE");
    expect(a.containingRiserNumber ?? null).toBeNull();
    expect(b.containingRiserNumber ?? null).toBeNull();
    expect(c.containingSectionRole).toBe("RISER");
    expect(c.containingRiserNumber).toBe(2);
    expect(c.sectionBottomToOpeningBottomInches).toBe(10);
  });

  it("tells two holes in different risers apart", () => {
    const result = sheet(43.87, [A, B, C, inlet("D", 31.5, 90)]);
    expect(result.errorMessage).toBeNull();
    const numbers = Object.fromEntries(
      result.openings.map((o) => [o.label, o.containingRiserNumber ?? null]),
    );
    expect(numbers).toEqual({ A: null, B: null, C: 2, D: 1 });
  });

  it("gives no number when there is only one riser", () => {
    // A lower rim: base 4'-6" and a single riser, pipe C's hole in it.
    const result = sheet(34.37 + 4, [A, B, inlet("C", 32.4, 274)]);
    expect(result.errorMessage).toBeNull();
    expect(result.sections.filter((s) => s.role === "RISER")).toHaveLength(1);
    const c = result.openings[2];
    expect(c.containingSectionRole).toBe("RISER");
    expect(c.containingRiserNumber ?? null).toBeNull();
  });
});

// A blank page carrying the three markers the fill draws on: both plan
// circles at the template's 87 pt radius and the cross-section cavity.
const PLAN = { x: 40, y: 400, width: 174, height: 174 };
const RISER = { x: 340, y: 400, width: 174, height: 174 };
const CAVITY = { x: 380, y: 100, width: 105.8, height: 180 };

async function blankSheet(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  form
    .createTextField(PLAN_CIRCLE_MARKER_FIELD)
    .addToPage(page, { ...PLAN, borderWidth: 0 });
  form
    .createTextField(RISER_CIRCLE_MARKER_FIELD)
    .addToPage(page, { ...RISER, borderWidth: 0 });
  form
    .createTextField(SECTION_STACK_MARKER_FIELD)
    .addToPage(page, { ...CAVITY, borderWidth: 0 });
  return doc.save();
}

type Drawn = {
  texts: { text: string; x: number; y: number }[];
  /** Outlined boxes (the white callout masks have no border). */
  boxes: { left: number; right: number; bottom: number; top: number }[];
  /** Circles inside the cross-section cavity: the holes of the side view. */
  sideViewHoles: { x: number; y: number; radius: number }[];
};

async function draw(result: ReturnType<typeof smhC>): Promise<Drawn> {
  const drawText = vi.spyOn(PDFPage.prototype, "drawText");
  const drawRectangle = vi.spyOn(PDFPage.prototype, "drawRectangle");
  const drawCircle = vi.spyOn(PDFPage.prototype, "drawCircle");
  await fillDrillSheetTemplatePdf(
    await blankSheet(),
    {},
    result.openings,
    result,
  );
  return {
    texts: drawText.mock.calls.map(([text, options]) => ({
      text,
      x: options?.x ?? 0,
      y: options?.y ?? 0,
    })),
    boxes: drawRectangle.mock.calls
      .map(([options]) => options)
      .filter((options) => options?.borderColor != null)
      .map((options) => ({
        left: options?.x ?? 0,
        bottom: options?.y ?? 0,
        right: (options?.x ?? 0) + (options?.width ?? 0),
        top: (options?.y ?? 0) + (options?.height ?? 0),
      })),
    sideViewHoles: drawCircle.mock.calls
      .map(([options]) => ({
        x: options?.x ?? 0,
        y: options?.y ?? 0,
        radius: options?.size ?? 0,
      }))
      .filter(
        (circle) =>
          circle.x >= CAVITY.x &&
          circle.x <= CAVITY.x + CAVITY.width &&
          circle.y <= CAVITY.y + CAVITY.height,
      ),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("riser numbers on the filled circular sheet", () => {
  it("boxes RISER 1 to 3 left of the heights in the side view", async () => {
    const drawn = await draw(smhC());
    const leftOfCavity = drawn.texts.filter((t) => t.x < CAVITY.x);
    for (const [name, height] of [
      ["RISER 1", `4'-0"`],
      ["RISER 2", `5'-0"`],
      ["RISER 3", `2'-0"`],
    ]) {
      // The callout prints "RISER 2" as well; that one is by the circle.
      const label = leftOfCavity.find(
        (t) => t.text === name && t.y < CAVITY.y + CAVITY.height,
      );
      const heightLabel = leftOfCavity.find(
        (t) => t.text === height && Math.abs(t.y - (label?.y ?? -99)) < 0.01,
      );
      expect(label, name).toBeDefined();
      expect(heightLabel, `${name} beside ${height}`).toBeDefined();
      // The name sits left of the height, inside a box that stops short of
      // the height.
      const box = drawn.boxes.find(
        (b) =>
          b.left < label!.x &&
          b.bottom < label!.y &&
          b.top > label!.y &&
          b.right > label!.x,
      );
      expect(box, `box around ${name}`).toBeDefined();
      expect(box!.right).toBeLessThan(heightLabel!.x);
    }
    expect(drawn.boxes).toHaveLength(3);
    // The base has no number.
    expect(drawn.texts.some((t) => t.text.startsWith("BASE"))).toBe(false);
  });

  it("names the riser on pipe C's callout only", async () => {
    const drawn = await draw(smhC());
    const byRiserCircle = drawn.texts.filter(
      (t) => t.y > RISER.y - 60 && t.text.startsWith("RISER"),
    );
    expect(byRiserCircle.map((t) => t.text)).toEqual(["RISER 2"]);
    expect(drawn.texts.map((t) => t.text)).toContain('@ +10"');
  });

  it("draws every hole in the side view at the height it is drilled", async () => {
    const result = smhC();
    const drawn = await draw(result);
    expect(drawn.sideViewHoles).toHaveLength(3);

    // 15.50' of wall over the cavity, less the key rise at the top.
    const feetToPt = (CAVITY.height - 10) / result.wallHeightFeet;
    const [a, b, c] = drawn.sideViewHoles;
    // 12" holes, to scale.
    for (const hole of [a, b, c]) {
      expect(hole.radius).toBeCloseTo(0.5 * feetToPt, 3);
      expect(hole.x - hole.radius).toBeGreaterThanOrEqual(CAVITY.x);
      expect(hole.x + hole.radius).toBeLessThanOrEqual(
        CAVITY.x + CAVITY.width,
      );
    }
    // A sits on the floor, B an inch up.
    expect(a.y - a.radius).toBeCloseTo(CAVITY.y, 3);
    expect(b.y - b.radius).toBeCloseTo(CAVITY.y + (1 / 12) * feetToPt, 3);
    // C: 10" above the joint on top of the 4'-6" base and the 4' riser.
    expect(c.y - c.radius).toBeCloseTo(
      CAVITY.y + (8.5 + 10 / 12) * feetToPt,
      3,
    );
    // Left to right in letter order.
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    // Each letter is printed in its circle.
    for (const [letter, hole] of [
      ["A", a],
      ["B", b],
      ["C", c],
    ] as const) {
      expect(
        drawn.texts.some(
          (t) =>
            t.text === letter &&
            Math.abs(t.x - hole.x) < hole.radius &&
            Math.abs(t.y - hole.y) < hole.radius,
        ),
        `letter ${letter}`,
      ).toBe(true);
    }
  });

  it("leaves the side view as it was when no hole is in a riser", async () => {
    const result = oneRiserNoHole();
    expect(result.errorMessage).toBeNull();
    expect(
      result.openings.every((o) => o.containingSectionRole === "BASE"),
    ).toBe(true);
    const drawn = await draw(result);
    expect(drawn.sideViewHoles).toHaveLength(0);
    expect(drawn.boxes).toHaveLength(0);
    expect(drawn.texts.some((t) => t.text.startsWith("RISER"))).toBe(false);
  });

  it("draws the holes but no riser number on a structure with one riser", async () => {
    const result = sheet(34.37 + 4, [A, B, inlet("C", 32.4, 274)]);
    const drawn = await draw(result);
    expect(drawn.sideViewHoles).toHaveLength(3);
    expect(drawn.boxes).toHaveLength(0);
    expect(drawn.texts.some((t) => t.text.startsWith("RISER"))).toBe(false);
  });
});

describe("a callout too wide for its spot beside the circle", () => {
  // Helvetica widths at the 11 pt callout size.
  const TWO_LINES = [24.7, 36.8]; // `12"Ø` over `@ +10"`
  const WITH_RISER = [...TWO_LINES, 45.2]; // plus `RISER 2`

  it("leaves the usual two-line callout where it always printed", () => {
    for (let angle = 0; angle < 360; angle += 5) {
      const inlet = { angleDegrees: angle, calloutLineWidthsPt: TWO_LINES };
      expect(
        calloutRadialOutsidePt(inlet, defaultPenetrationLabelPlacement(inlet)),
      ).toBe(CALLOUT_RADIAL_OUTSIDE_PT);
    }
  });

  it("moves a three-line callout out until its mask clears the wall", () => {
    for (let angle = 0; angle < 360; angle += 5) {
      const inlet = { angleDegrees: angle, calloutLineWidthsPt: WITH_RISER };
      const placement = defaultPenetrationLabelPlacement(inlet);
      const outside = calloutRadialOutsidePt(inlet, placement);
      expect(outside).toBeGreaterThanOrEqual(CALLOUT_RADIAL_OUTSIDE_PT);
      // Never far: the calc text and the title sit close to the circle.
      expect(outside).toBeLessThan(CALLOUT_RADIAL_OUTSIDE_PT + 10);

      // The mask box (text plus 2 pt of padding) against the circle.
      const radial = outwardRadialUnit(angle);
      const tangent = { x: radial.y, y: -radial.x };
      const along = REFERENCE_RADIUS_PT + outside;
      const across = placement.calloutSide * placement.calloutTangentOffsetPt;
      const cx = radial.x * along + tangent.x * across;
      const cy = radial.y * along + tangent.y * across;
      const halfWidth = Math.max(...WITH_RISER) / 2 + 2;
      const nearest = Math.hypot(
        Math.max(Math.abs(cx) - halfWidth, 0),
        Math.max(Math.abs(cy) - 19.7, 0),
      );
      // A point clear of the circle's line.
      expect(nearest).toBeGreaterThan(REFERENCE_RADIUS_PT + 0.9);
    }
  });
});
