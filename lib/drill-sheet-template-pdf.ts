import {
  AnnotationFlags,
  LineCapStyle,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFString,
  PDFTextField,
  TextAlignment,
  defaultTextFieldAppearanceProvider,
  drawTextField,
  layoutSinglelineText,
  rgb,
  StandardFonts,
} from "pdf-lib";
import { PDF_SAVE_OPTIONS } from "@/lib/pdf-save-options";
import { drawSheetScanCode } from "@/lib/drill-sheet-pdf-scan-code";
import {
  SCAN_CODE_MARKER_FIELD,
  type SheetScanCodePrint,
} from "@/lib/drill-sheet-scan-code";
import type { DrillSheetPreviewMeta } from "@/components/drill-sheets/drill-sheet-preview";
import { angleToClockPosition } from "@/lib/drill-sheet-diagram";
import {
  ARROW_OVERSHOOT_PT,
  BADGE_RADIAL_OUTSIDE_PT,
  BADGE_RADIUS_PT,
  BADGE_TANGENT_OFFSET_PT,
  CALLOUT_ABOVE_TIP_GAP_PT,
  CALLOUT_FONT_SIZE_PT,
  CALLOUT_MASK_PADDING_PT,
  GLYPH_HALF_WIDTH_PT,
  GLYPH_INNER_OFFSET_PT,
  GLYPH_OUTER_OFFSET_PT,
  HALF_CAP_HEIGHT_RATIO,
  REFERENCE_RADIUS_PT,
  WALL_BAND_PT,
  type LabelSide,
  type PenetrationLabelPlacement,
  badgeSideTangentUnit,
  calloutLineHeight,
  calloutRadialOutsidePt,
  layoutPenetrationLabels,
  outwardRadialUnit,
} from "@/lib/drill-sheet-label-layout";
import { printedSheetDiameter } from "@/lib/mold-sheet-settings";
import { toWinAnsiText } from "@/lib/pdf-text";
import {
  PIN_CONTRACT_FIELD,
  SHEET_OPTIONAL_FIELD_NAMES,
} from "@/lib/sheet-pin-contract";
import {
  type ComputedOpening,
  type DrillSheetResult,
  drilledOpeningSpanFeet,
  formatBootCell,
  formatFeetInches,
  formatPipeDescription,
  getStructureElevations,
} from "@/lib/drill-sheet";

/** AcroForm marker field drawn over the base-section plan circle bounding box. */
export const PLAN_CIRCLE_MARKER_FIELD = "plan_circle";
/** AcroForm marker field drawn over the riser plan circle bounding box. */
export const RISER_CIRCLE_MARKER_FIELD = "riser_circle";
/**
 * AcroForm marker field over the cross-section wall cavity: left/right edges
 * on the inner wall faces, top at the bottom of the top slab, bottom at the
 * floor (top of bottom slab). The app draws section joints inside it.
 */
export const SECTION_STACK_MARKER_FIELD = "section_stack";

// Penetration-arrow line work, measured from the outlet arrow in the AutoCAD
// template. The shared geometry (circle radius, overshoot, glyph, badge and
// callout positions) lives in lib/drill-sheet-label-layout.ts, which also
// decides where each arrow's labels go.
const ARROW_SHAFT_WIDTH_PT = 0.8;
const ARROW_HEAD_LENGTH_PT = 7.6;
const ARROW_HEAD_HALF_WIDTH_PT = 5.3;
const ARROW_HEAD_EDGE_WIDTH_PT = 0.3;
const GLYPH_STROKE_WIDTH_PT = 0.8;
const BADGE_BORDER_WIDTH_PT = 0.3;
const BADGE_FONT_SIZE_PT = 15;

// Section-stack joint geometry, measured from the AutoCAD example sheets
// (cavity 105.8 pt wide, wall band 11 pt). A KEYED joint steps up through
// the wall band — horizontal from the outer face ~45% across, a diagonal
// rising ~10 pt, then horizontal to the inner face ("bottom piece sticks up
// on the inside") — plus a line across the cavity at the top of the key. An
// UNKEYED joint is one flat line across the whole structure, outer face to
// outer face, so the split reads the same as a keyed one. The bottom of the
// top slab is drawn the same way (flat full-width line when there is no
// top-slab key). Lengths scale with the marker width.
const STACK_REF_CAVITY_WIDTH_PT = 105.8;
const STACK_WALL_BAND_PT = 11;
const STACK_SEAM_RISE_PT = 10;
const STACK_SEAM_OUTER_RUN = 0.45;
const STACK_SEAM_DIAGONAL_RUN = 0.15;
const STACK_LINE_WIDTH_PT = 0.5;
/** Font size for all app-generated cross-section diagram text (labels + elevations). */
const DIAGRAM_TEXT_FONT_SIZE_PT = 8.5;
// Static dimension/elevation line work measured from the T3 template: the
// left dimension rail is a full-height line 25.7 pt left of the cavity with
// 45-degree slash ticks; right-side elevations are short horizontal leaders
// just right of the outer wall face with the value printed after them.
const STACK_RAIL_FROM_CAVITY_PT = 25.7;
const STACK_TICK_HALF_PT = 2.45;
/** Extension lines run from just left of the rail to near the outer wall. */
const STACK_EXT_HALF_PT = 4.3;
const STACK_EXT_WALL_GAP_PT = 3.5;
const STACK_LABEL_GAP_PT = 4.3;
// "RISER 2" box left of a riser's height label (structures with 2+ risers).
const STACK_RISER_BOX_GAP_PT = 4;
const STACK_RISER_BOX_PAD_X_PT = 2.5;
const STACK_RISER_BOX_PAD_Y_PT = 2.2;
/** Drawn top-slab band height in the static artwork (shell top - cavity top). */
const STACK_SLAB_BAND_PT = 17.6;
// Fallback rail-tick offsets above the cavity top when elevation marker fields
// are missing from a template variant.
const STACK_SHELL_TOP_TICK_PT = 16.6;
const STACK_CASTING_BOTTOM_TICK_PT = 26.1;
const STACK_CASTING_TOP_TICK_PT = 34.9;
/** All filled form fields inside the cross-section diagram print at this size. */
const DIAGRAM_FIELD_FONT_SIZE_PT = DIAGRAM_TEXT_FONT_SIZE_PT;
const ELEV_LEADER_GAP_PT = 1.8;
const ELEV_LEADER_LEN_PT = 7.2;
const ELEV_TEXT_GAP_PT = 1.7;
const ELEV_FONT_SIZE_PT = DIAGRAM_TEXT_FONT_SIZE_PT;
const NO_KEY_NOTE_FONT_SIZE_PT = 14;
/** Note sits high above the riser circle, level with the header block. */
const NO_KEY_NOTE_ABOVE_CIRCLE_PT = 130;
// The error box: a structure that will not work says so in red on its own
// sheet, in the blank strip between "Approved By" and the no-key note.
const ERROR_NOTE_COLOR = rgb(0.8, 0, 0);
/** Bottom edge of the box, above the riser circle (clear of the no-key note). */
const ERROR_NOTE_ABOVE_CIRCLE_PT =
  NO_KEY_NOTE_ABOVE_CIRCLE_PT + NO_KEY_NOTE_FONT_SIZE_PT + 4;
const ERROR_NOTE_WIDTH_PT = 290;
/** Room up to the "Approved By" line; the text shrinks to stay under it. */
const ERROR_NOTE_MAX_HEIGHT_PT = 62;
const ERROR_NOTE_PADDING_PT = 6;
const ERROR_NOTE_FONT_SIZE_PT = 8.5;
const ERROR_NOTE_MIN_FONT_SIZE_PT = 6;
const ERROR_NOTE_LINE_STEP = 1.22;
const ERROR_NOTE_BORDER_PT = 1.25;
/** AcroForm field names expected in uploaded drill sheet PDF templates. */
export const DRILL_SHEET_TEMPLATE_FIELD_NAMES = [
  "contractor",
  "project",
  "date",
  "manhole_no",
  "casting",
  "inspection",
  "approved_by",
  "template_name",
  "diameter",
  "rim_elevation",
  // Split from rim_elevation (2026-07-30): the schematic-side blank keeps
  // the old name; the calc-column blank is rim_elevation_calcs so the two
  // spots can hold their own alignment.
  "rim_elevation_calcs",
  "low_invert",
  "invert_to_top",
  "casting_minus",
  "top_slab_minus",
  "sump_plus",
  "brick_minus",
  "wall_height",
  "total_height",
  "key",
  "has_riser",
  "use_base",
  "use_riser",
  "casting_thickness_inches",
  "brick_thickness_inches",
  "brick_adjustment_inches",
  "top_slab_opening_inches",
  "top_slab_thickness_inches",
  "base_height_inches",
  "base_height_feet_and_inches",
  "total_riser_height_inches",
  "total_riser_height_feet_and_inches",
  "base_slab_thickness_inches",
  "diameter_feet_only",
  "bottom_casting_elevation",
  "top_of_top_slab_elevation",
  "bottom_of_top_slab_elevation",
  "top_of_bottom_slab_elevation",
  "bottom_of_bottom_slab_elevation",
  PLAN_CIRCLE_MARKER_FIELD,
  RISER_CIRCLE_MARKER_FIELD,
  SECTION_STACK_MARKER_FIELD,
  ...(["a", "b", "c", "d"] as const).flatMap((row) =>
    (
      [
        "invert",
        "dia",
        "type",
        "boot",
        "material",
        "hole",
        "base_to_bottom",
        "angle",
      ] as const
    ).map((suffix) => `${suffix}_${row}`),
  ),
] as const;

export type TemplatePdfFieldCoverage = {
  pdfFields: string[];
  matched: string[];
  unmatched: string[];
  missingFromPdf: string[];
};

function decimalFeet(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return "";
  }
  return (Math.round(value * 100) / 100).toFixed(2);
}

function inchesFromFeet(feet: number | null | undefined): string {
  if (feet == null || Number.isNaN(feet)) {
    return "";
  }
  const totalInches = Math.round(feet * 12 * 100) / 100;
  if (Number.isInteger(totalInches)) {
    return `${totalInches}"`;
  }
  return `${totalInches}"`;
}

/** formatFeetInches, but blank (not an em dash) for missing values. */
function feetInchesOrBlank(feet: number | null | undefined): string {
  if (feet == null || Number.isNaN(feet)) {
    return "";
  }
  return formatFeetInches(feet);
}

/** Inches rounded to the nearest whole number, e.g. 0.33 ft -> `4"`. */
function wholeInchesFromFeet(feet: number | null | undefined): string {
  if (feet == null || Number.isNaN(feet)) {
    return "";
  }
  return `${Math.round(feet * 12)}"`;
}

/** "2.35\"" or "2.35" → "2" — bare whole-inch number for template blanks
 * that print their own inch mark. Non-numeric text passes through as-is. */
function wholeInchesText(value: string): string {
  const bare = value.replace(/"/g, "").trim();
  if (!bare) {
    return "";
  }
  const numeric = Number(bare);
  if (!Number.isFinite(numeric)) {
    return bare;
  }
  return String(Math.round(numeric));
}

function elevationFeet(
  result: DrillSheetResult,
  key: string,
): number | null {
  const entry = getStructureElevations(result).find(
    (elevation) => elevation.key === key,
  );
  return entry?.elevation ?? null;
}

function baseSectionHeightFeet(result: DrillSheetResult): number | null {
  const baseSections = result.sections.filter(
    (section) => section.role === "BASE",
  );
  if (baseSections.length === 0) {
    return null;
  }
  return baseSections.reduce((sum, section) => sum + section.heightFeet, 0);
}

function totalRiserHeightFeet(result: DrillSheetResult): number | null {
  const risers = result.sections.filter(
    (section) => section.role === "RISER",
  );
  if (risers.length === 0) {
    return null;
  }
  return risers.reduce((sum, section) => sum + section.heightFeet, 0);
}

function openingRowLabel(index: number): string {
  return String.fromCharCode("a".charCodeAt(0) + index);
}

export function templateVariantKey(hasRiser: boolean, hasKey: boolean): string {
  return `${hasRiser ? "riser" : "norisers"}-${hasKey ? "key" : "nokey"}`;
}

export function buildDrillSheetFieldMap(
  meta: DrillSheetPreviewMeta,
  result: DrillSheetResult,
): Record<string, string> {
  const hasRiser = result.sections.some((section) => section.role === "RISER");
  // Inside Ø, or outside Ø for molds called by their OD (grease traps).
  const sheetDiameterFeet = printedSheetDiameter(meta).feet;
  const map: Record<string, string> = {
    contractor: meta.contractor,
    project: meta.project,
    // NYSDOT jobs only; drawings without the blank skip it.
    [PIN_CONTRACT_FIELD]: meta.pinContractNumber ?? "",
    date: meta.date,
    manhole_no: meta.manholeNumber,
    casting: meta.castingName,
    inspection: meta.inspection,
    approved_by: meta.approvedBy,
    template_name: meta.templateName,
    diameter:
      sheetDiameterFeet != null ? formatFeetInches(sheetDiameterFeet) : "",
    rim_elevation: decimalFeet(result.rimElevation),
    rim_elevation_calcs: decimalFeet(result.rimElevation),
    low_invert: decimalFeet(result.lowInvertElevation),
    invert_to_top: decimalFeet(result.invertToTopFeet),
    casting_minus: decimalFeet(result.castingHeightFeet),
    top_slab_minus: decimalFeet(result.topSlabThicknessFeet),
    sump_plus: decimalFeet(result.sumpFeet),
    brick_minus: decimalFeet(result.brickFeet) || meta.brickAdjustment,
    wall_height: decimalFeet(result.wallHeightFeet),
    total_height: decimalFeet(result.totalHeightFeet),
    key: result.hasKey ? "Yes" : "No",
    has_riser: hasRiser ? "Yes" : "No",
    use_base: meta.useBase,
    use_riser: meta.useRiser,
    // Diagram dimension column: whole inches to match the drawn artwork.
    casting_thickness_inches: wholeInchesFromFeet(result.castingHeightFeet),
    brick_thickness_inches: wholeInchesFromFeet(result.brickFeet),
    // Bare number; the template prints the inch mark after the box. Brick
    // ships in whole courses, so the printed adjustment rounds to the
    // nearest full inch.
    brick_adjustment_inches: wholeInchesText(
      meta.brickAdjustment || inchesFromFeet(result.brickFeet),
    ),
    // Template-configured clear opening in the top slab.
    top_slab_opening_inches:
      meta.topSlabOpeningInches != null
        ? `${meta.topSlabOpeningInches}"`
        : "",
    // Alias for the "Use: __'Ø" blank on templates that kept the old name.
    "Manhole Diameter":
      sheetDiameterFeet != null ? String(sheetDiameterFeet) : "",
    top_slab_thickness_inches: inchesFromFeet(result.topSlabThicknessFeet),
    base_height_inches: inchesFromFeet(baseSectionHeightFeet(result)),
    // Feet-and-inches variants for templates whose blanks print e.g. 4'-0".
    base_height_feet_and_inches: feetInchesOrBlank(baseSectionHeightFeet(result)),
    total_riser_height_inches: inchesFromFeet(totalRiserHeightFeet(result)),
    total_riser_height_feet_and_inches: feetInchesOrBlank(
      totalRiserHeightFeet(result),
    ),
    // Bare feet number for the "Use: __'Ø" blank (template prints the 'Ø).
    diameter_feet_only:
      sheetDiameterFeet != null ? String(sheetDiameterFeet) : "",
    base_slab_thickness_inches: inchesFromFeet(result.baseSlabThicknessFeet),
    bottom_casting_elevation: decimalFeet(elevationFeet(result, "casting")),
    top_of_top_slab_elevation: decimalFeet(elevationFeet(result, "top-slab-top")),
    bottom_of_top_slab_elevation: decimalFeet(
      elevationFeet(result, "top-slab-bottom"),
    ),
    top_of_bottom_slab_elevation: decimalFeet(elevationFeet(result, "floor")),
    bottom_of_bottom_slab_elevation: decimalFeet(
      elevationFeet(result, "bottom-slab"),
    ),
  };

  result.openings.slice(0, 4).forEach((opening, index) => {
    const row = openingRowLabel(index);
    map[`invert_${row}`] = decimalFeet(opening.invertElevation);
    map[`dia_${row}`] =
      opening.pipeSizeInches != null ? `${opening.pipeSizeInches}"` : "";
    map[`type_${row}`] = formatPipeDescription(
      opening.pipeMaterial,
      opening.pipeType,
    );
    map[`boot_${row}`] = formatBootCell(opening);
    map[`material_${row}`] = opening.pipeMaterial ?? "";
    map[`hole_${row}`] =
      opening.holeDiameterInches != null
        ? `${opening.holeDiameterInches}"`
        : "";
    map[`base_to_bottom_${row}`] =
      opening.baseTopToOpeningBottomInches != null
        ? `${opening.baseTopToOpeningBottomInches}"`
        : "";
    map[`angle_${row}`] =
      opening.angleDegrees != null
        ? angleToClockPosition(opening.angleDegrees)
        : "";
  });

  return map;
}

type PlanCircleLayout = {
  center: { x: number; y: number };
  radius: number;
  page: PDFPage;
};

/** Outward radial unit vector for a clockwise-from-up angle in PDF coordinates. */
function getWidgetPage(
  doc: PDFDocument,
  widget: { P: () => unknown },
): PDFPage | null {
  const pageRef = widget.P();
  if (!pageRef) {
    return null;
  }
  return doc.getPages().find((page) => page.ref === pageRef) ?? null;
}

type MarkerRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  page: PDFPage;
};

/** Reads a marker field's rectangle, then removes/hides the field. */
async function consumeMarkerField(
  form: ReturnType<PDFDocument["getForm"]>,
  doc: PDFDocument,
  fieldName: string,
): Promise<MarkerRect | null> {
  let markerField: PDFTextField;
  try {
    markerField = form.getTextField(fieldName);
  } catch {
    return null;
  }

  const widgets = markerField.acroField.getWidgets();
  const widget = widgets[0] ?? null;
  const rect = widget?.getRectangle() ?? null;
  const page = widget ? (getWidgetPage(doc, widget) ?? doc.getPage(0)) : null;

  // Fields authored in AutoCAD/Bluebeam often lack appearance streams, and
  // pdf-lib's removeField throws ("Unexpected N type: undefined") resolving
  // them. Generate default appearances first so removal succeeds; if removal
  // still fails, hide the widgets so the marker never renders.
  try {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    markerField.defaultUpdateAppearances(font);
    form.removeField(markerField);
  } catch {
    markerField.enableReadOnly();
    for (const w of markerField.acroField.getWidgets()) {
      w.setFlagTo(AnnotationFlags.Hidden, true);
    }
  }

  if (!widget || !rect || !page || rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, page };
}

async function readCircleMarker(
  form: ReturnType<PDFDocument["getForm"]>,
  doc: PDFDocument,
  fieldName: string,
): Promise<PlanCircleLayout | null> {
  const rect = await consumeMarkerField(form, doc, fieldName);
  if (!rect) {
    return null;
  }
  return {
    center: {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    },
    radius: Math.min(rect.width, rect.height) / 2,
    page: rect.page,
  };
}

function drawInwardPenetrationArrow(
  page: PDFPage,
  layout: PlanCircleLayout,
  angleDeg: number,
  label: string,
  font: PDFFont,
  badgeSide: LabelSide,
): void {
  const radial = outwardRadialUnit(angleDeg);
  const { center, radius } = layout;
  const scale = radius / REFERENCE_RADIUS_PT;
  const black = rgb(0, 0, 0);

  const at = (radialDistance: number) => ({
    x: center.x + radial.x * radialDistance,
    y: center.y + radial.y * radialDistance,
  });
  // Tangent pointing to the same side of the shaft as the template badge
  // (to the right of the arrow when it points up).
  const tangent = badgeSideTangentUnit(angleDeg);

  // Tail overshoots the outer circle; tip overshoots the inner circle by
  // the same amount (mirror of the template's outward-pointing outlet).
  const tail = at(radius + ARROW_OVERSHOOT_PT * scale);
  const tipRadial = radius - (WALL_BAND_PT + ARROW_OVERSHOOT_PT) * scale;
  const tip = at(tipRadial);

  page.drawLine({
    start: tail,
    end: tip,
    thickness: ARROW_SHAFT_WIDTH_PT * scale,
    lineCap: LineCapStyle.Round,
    color: black,
  });

  // X boot glyph straddling the wall band: two side lines parallel to the
  // shaft plus diagonals joining opposite corners.
  const glyphHalf = GLYPH_HALF_WIDTH_PT * scale;
  const glyphInner = radius - GLYPH_INNER_OFFSET_PT * scale;
  const glyphOuter = radius - GLYPH_OUTER_OFFSET_PT * scale;
  const corner = (radialDistance: number, side: number) => {
    const base = at(radialDistance);
    return {
      x: base.x + tangent.x * glyphHalf * side,
      y: base.y + tangent.y * glyphHalf * side,
    };
  };
  const glyphLines: [{ x: number; y: number }, { x: number; y: number }][] = [
    [corner(glyphInner, -1), corner(glyphOuter, -1)],
    [corner(glyphInner, 1), corner(glyphOuter, 1)],
    [corner(glyphInner, -1), corner(glyphOuter, 1)],
    [corner(glyphInner, 1), corner(glyphOuter, -1)],
  ];
  for (const [start, end] of glyphLines) {
    page.drawLine({
      start,
      end,
      thickness: GLYPH_STROKE_WIDTH_PT * scale,
      lineCap: LineCapStyle.Round,
      color: black,
    });
  }

  // Solid triangular head with stroked edges, apex at the tip, pointing
  // inward. Base sits back toward the wall along the shaft.
  const headHalf = ARROW_HEAD_HALF_WIDTH_PT * scale;
  const headBase = at(tipRadial + ARROW_HEAD_LENGTH_PT * scale);
  const headLeft = {
    x: headBase.x + tangent.x * headHalf,
    y: headBase.y + tangent.y * headHalf,
  };
  const headRight = {
    x: headBase.x - tangent.x * headHalf,
    y: headBase.y - tangent.y * headHalf,
  };

  // drawSvgPath flips the y-axis (SVG is y-down); negate y so the head lands
  // at the intended page coordinates.
  page.drawSvgPath(
    `M ${tip.x} ${-tip.y} L ${headLeft.x} ${-headLeft.y} L ${headRight.x} ${-headRight.y} Z`,
    {
      x: 0,
      y: 0,
      color: black,
      borderColor: black,
      borderWidth: ARROW_HEAD_EDGE_WIDTH_PT * scale,
    },
  );

  // Lettered circle badge beside the shaft, outside the wall — same layout
  // as the template's outlet "A" badge, on whichever side of the shaft the
  // label layout found clear.
  const badgeAnchor = at(radius + BADGE_RADIAL_OUTSIDE_PT * scale);
  const badgeOffset = BADGE_TANGENT_OFFSET_PT * scale * badgeSide;
  const badge = {
    x: badgeAnchor.x + tangent.x * badgeOffset,
    y: badgeAnchor.y + tangent.y * badgeOffset,
  };

  page.drawCircle({
    x: badge.x,
    y: badge.y,
    size: BADGE_RADIUS_PT * scale,
    borderWidth: BADGE_BORDER_WIDTH_PT * scale,
    borderColor: black,
  });

  const fontSize = BADGE_FONT_SIZE_PT * scale;
  const labelWidth = font.widthOfTextAtSize(label, fontSize);
  page.drawText(label, {
    x: badge.x - labelWidth / 2,
    y: badge.y - fontSize * HALF_CAP_HEIGHT_RATIO,
    size: fontSize,
    font,
    color: black,
  });
}

function formatCalloutInches(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/**
 * Builds the `12"Ø` and `@ +5"` callout lines for an opening. The rise is
 * measured from the bottom of the section the hole penetrates (the drilling
 * offset); a hole sitting on the section bottom reads `@ Bottom`.
 */
function getCalloutLines(opening: ComputedOpening): string[] {
  const lines: string[] = [];
  if (opening.holeDiameterInches != null) {
    lines.push(`${formatCalloutInches(opening.holeDiameterInches)}"\u00d8`);
  }
  const rise =
    opening.sectionBottomToOpeningBottomInches ??
    opening.baseTopToOpeningBottomInches;
  if (rise != null) {
    lines.push(
      rise <= 0 ? "@ Bottom" : `@ +${formatCalloutInches(rise)}"`,
    );
  }
  // With more than one riser, say which one the hole is drilled in.
  if (opening.containingRiserNumber != null) {
    lines.push(`RISER ${opening.containingRiserNumber}`);
  }
  return lines;
}

/**
 * Hole-size callout beside a penetration arrow: two lines centered on each
 * other. Normally on the opposite tangent side of the shaft from the letter
 * badge; the label layout moves it when a neighboring pipe is in the way.
 */
function drawPenetrationCallout(
  page: PDFPage,
  layout: PlanCircleLayout,
  angleDeg: number,
  lines: string[],
  font: PDFFont,
  placement: PenetrationLabelPlacement,
): void {
  if (lines.length === 0) {
    return;
  }
  const radial = outwardRadialUnit(angleDeg);
  const tangent = badgeSideTangentUnit(angleDeg);
  const { center, radius } = layout;
  const scale = radius / REFERENCE_RADIUS_PT;
  const fontSize = CALLOUT_FONT_SIZE_PT * scale;
  const lineHeight = calloutLineHeight(fontSize, scale);

  // Reference-size widths, the same the label layout judged overlaps with.
  const outsidePt = calloutRadialOutsidePt(
    {
      angleDegrees: angleDeg,
      calloutLineWidthsPt: lines.map((line) =>
        font.widthOfTextAtSize(line, CALLOUT_FONT_SIZE_PT),
      ),
    },
    placement,
  );
  const anchorRadial = radius + outsidePt * scale;
  const tangentOffset =
    placement.calloutTangentOffsetPt * scale * placement.calloutSide;
  const blockCenter = {
    x: center.x + radial.x * anchorRadial + tangent.x * tangentOffset,
    y: center.y + radial.y * anchorRadial + tangent.y * tangentOffset,
  };

  const blockHeight = lineHeight * (lines.length - 1);
  const baselineY = (index: number) =>
    blockCenter.y +
    blockHeight / 2 -
    lineHeight * index -
    fontSize * HALF_CAP_HEIGHT_RATIO;

  const maxWidth = Math.max(
    ...lines.map((line) => font.widthOfTextAtSize(line, fontSize)),
  );
  drawCalloutMask(page, {
    left: blockCenter.x - maxWidth / 2,
    right: blockCenter.x + maxWidth / 2,
    top: baselineY(0) + fontSize * 0.75,
    bottom: baselineY(lines.length - 1) - fontSize * 0.25,
    padding: CALLOUT_MASK_PADDING_PT * scale,
  });

  lines.forEach((line, index) => {
    const width = font.widthOfTextAtSize(line, fontSize);
    page.drawText(line, {
      x: blockCenter.x - width / 2,
      y: baselineY(index),
      size: fontSize,
      font,
      color: rgb(0, 0, 0),
    });
  });
}

/** Draws the white AutoCAD-style background mask behind callout text. */
function drawCalloutMask(
  page: PDFPage,
  box: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    padding: number;
  },
): void {
  page.drawRectangle({
    x: box.left - box.padding,
    y: box.bottom - box.padding,
    width: box.right - box.left + box.padding * 2,
    height: box.top - box.bottom + box.padding * 2,
    color: rgb(1, 1, 1),
  });
}

/**
 * Single-line callout for the low-invert outlet, centered on the circle's
 * vertical axis just above the template's up arrow.
 */
function drawOutletCallout(
  page: PDFPage,
  layout: PlanCircleLayout,
  lines: string[],
  font: PDFFont,
): void {
  if (lines.length === 0) {
    return;
  }
  const { center, radius } = layout;
  const scale = radius / REFERENCE_RADIUS_PT;
  const fontSize = CALLOUT_FONT_SIZE_PT * scale;
  const text = lines.join(" ");
  const width = font.widthOfTextAtSize(text, fontSize);
  const tipY = center.y + radius + ARROW_OVERSHOOT_PT * scale;
  const baselineY = tipY + CALLOUT_ABOVE_TIP_GAP_PT * scale;

  drawCalloutMask(page, {
    left: center.x - width / 2,
    right: center.x + width / 2,
    top: baselineY + fontSize * 0.75,
    bottom: baselineY - fontSize * 0.25,
    padding: CALLOUT_MASK_PADDING_PT * scale,
  });

  page.drawText(text, {
    x: center.x - width / 2,
    y: baselineY,
    size: fontSize,
    font,
    color: rgb(0, 0, 0),
  });
}

async function drawPenetrationArrows(
  doc: PDFDocument,
  planCircle: PlanCircleLayout | null,
  riserCircle: PlanCircleLayout | null,
  openings: ComputedOpening[],
): Promise<void> {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const calloutWidth = (text: string) =>
    font.widthOfTextAtSize(text, CALLOUT_FONT_SIZE_PT);

  type Inlet = {
    angleDegrees: number;
    label: string;
    lines: string[];
  };
  type CircleGroup = {
    layout: PlanCircleLayout;
    inlets: Inlet[];
    /** Width of the outlet callout printed above this circle's up arrow. */
    outletCalloutWidthPt: number | null;
  };
  const groups: CircleGroup[] = [];
  const groupFor = (layout: PlanCircleLayout) => {
    let group = groups.find((entry) => entry.layout === layout);
    if (!group) {
      group = { layout, inlets: [], outletCalloutWidthPt: null };
      groups.push(group);
    }
    return group;
  };

  for (const [index, opening] of openings.entries()) {
    // Each opening is drawn on the circle of the section its hole
    // penetrates; falls back to the base circle when unknown.
    const layout =
      (opening.containingSectionRole === "RISER" ? riserCircle : null) ??
      planCircle;
    if (!layout) {
      continue;
    }

    const lines = getCalloutLines(opening);

    if (opening.isLowInvert) {
      drawOutletCallout(layout.page, layout, lines, font);
      if (lines.length > 0) {
        groupFor(layout).outletCalloutWidthPt = calloutWidth(lines.join(" "));
      }
      continue;
    }
    if (opening.angleDegrees == null) {
      continue;
    }

    groupFor(layout).inlets.push({
      angleDegrees: opening.angleDegrees,
      label: opening.label?.trim() || String.fromCharCode(65 + index),
      lines,
    });
  }

  for (const group of groups) {
    // Only the base circle carries the template's outlet arrow and "A"
    // badge; labels on it must also stay clear of that artwork.
    const hasOutletArtwork = group.layout === planCircle;
    const placements = layoutPenetrationLabels({
      inlets: group.inlets.map((inlet) => ({
        angleDegrees: inlet.angleDegrees,
        calloutLineWidthsPt: inlet.lines.map(calloutWidth),
      })),
      outlet:
        hasOutletArtwork || group.outletCalloutWidthPt != null
          ? { calloutWidthPt: group.outletCalloutWidthPt }
          : undefined,
    });

    // All arrows first, then the callouts, so a callout's white mask never
    // erases part of a neighboring arrow drawn after it.
    group.inlets.forEach((inlet, index) => {
      drawInwardPenetrationArrow(
        group.layout.page,
        group.layout,
        inlet.angleDegrees,
        inlet.label,
        font,
        placements[index]!.badgeSide,
      );
    });
    group.inlets.forEach((inlet, index) => {
      drawPenetrationCallout(
        group.layout.page,
        group.layout,
        inlet.angleDegrees,
        inlet.lines,
        font,
        placements[index]!,
      );
    });
  }
}

/**
 * Draws the section joints inside the cross-section wall cavity. The marker
 * rect maps the cavity: bottom = floor, top = bottom of top slab, sides on
 * the inner wall faces. Keyed joints get the stepped seam plus the
 * top-of-key line across the cavity; unkeyed joints are one flat line
 * across the walls and the cavity. Also draws
 * the bottom-of-top-slab line (left off the template artwork), the left
 * dimension rail with slash ticks and section-height labels, and the right
 * elevation rail connecting the static top/bottom elevation ticks.
 */
function drawSectionStack(
  marker: MarkerRect,
  result: DrillSheetResult,
  font: PDFFont,
): void {
  const sections = result.sections;
  if (sections.length === 0 || result.wallHeightFeet <= 0) {
    return;
  }

  const { page } = marker;
  const black = rgb(0, 0, 0);
  const scale = marker.width / STACK_REF_CAVITY_WIDTH_PT;
  const wallBand = STACK_WALL_BAND_PT * scale;
  const rise = STACK_SEAM_RISE_PT * scale;
  const thickness = STACK_LINE_WIDTH_PT * scale;

  const innerLeft = marker.x;
  const innerRight = marker.x + marker.width;
  const outerLeft = innerLeft - wallBand;
  const outerRight = innerRight + wallBand;
  const cavityTop = marker.y + marker.height;

  // The marker's top edge is the BOTTOM OF THE TOP SLAB, i.e. the top of the
  // key when the top joint is keyed. The outside-measured wall therefore
  // spans floor to one key-rise below it; scale section bands to that span
  // so the top section isn't shortchanged by the key.
  const topKeyed = sections[sections.length - 1]?.hasTopKey ?? false;
  const topJointY = topKeyed ? cavityTop - rise : cavityTop;
  const feetToPt = (topJointY - marker.y) / result.wallHeightFeet;

  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) =>
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness,
      color: black,
    });

  /**
   * Stepped key seam through one wall band. `jointY` is the outside joint
   * plane (bottom of key); the seam rises from it toward the inside.
   */
  const drawKeySeam = (jointY: number, mirror: boolean) => {
    const outerX = mirror ? outerRight : outerLeft;
    const innerX = mirror ? innerRight : innerLeft;
    const dir = mirror ? -1 : 1;
    const run = wallBand;
    const x1 = outerX + dir * run * STACK_SEAM_OUTER_RUN;
    const x2 = x1 + dir * run * STACK_SEAM_DIAGONAL_RUN;
    line(outerX, jointY, x1, jointY);
    line(x1, jointY, x2, jointY + rise);
    line(x2, jointY + rise, innerX, jointY + rise);
  };

  /**
   * One joint at its outside plane: keyed = stepped seams rising from the
   * plane + top-of-key line across the cavity; unkeyed = flat butt seam
   * carried across the cavity too, so the split shows across the whole
   * structure either way.
   */
  const drawJoint = (jointY: number, keyed: boolean) => {
    if (keyed) {
      drawKeySeam(jointY, false);
      drawKeySeam(jointY, true);
      line(innerLeft, jointY + rise, innerRight, jointY + rise);
    } else {
      line(outerLeft, jointY, outerRight, jointY);
    }
  };

  // The vertical dimension rail (left) and the elevation labels' column
  // (right) are part of the static template artwork — the app only adds
  // slash ticks, height labels, joint seams, and joint elevation leaders.
  const railLeftX = innerLeft - STACK_RAIL_FROM_CAVITY_PT * scale;
  const tickHalf = STACK_TICK_HALF_PT * scale;
  const slashTick = (y: number) => {
    line(railLeftX - tickHalf, y - tickHalf, railLeftX + tickHalf, y + tickHalf);
    // Extension line from just left of the rail to near the outer wall,
    // matching the template's static band boundary lines.
    line(
      railLeftX - STACK_EXT_HALF_PT * scale,
      y,
      outerLeft - STACK_EXT_WALL_GAP_PT * scale,
      y,
    );
  };

  // Floor elevation drives the joint elevation callouts on the right.
  const floorElevation =
    getStructureElevations(result).find((entry) => entry.key === "floor")
      ?.elevation ?? null;

  const drawJointElevation = (y: number, cumulativeFeet: number) => {
    if (floorElevation == null) {
      return;
    }
    const leaderStart = outerRight + ELEV_LEADER_GAP_PT * scale;
    const leaderEnd = leaderStart + ELEV_LEADER_LEN_PT * scale;
    line(leaderStart, y, leaderEnd, y);
    const fontSize = ELEV_FONT_SIZE_PT * scale;
    page.drawText(
      (Math.round((floorElevation + cumulativeFeet) * 100) / 100).toFixed(2),
      {
        x: leaderEnd + ELEV_TEXT_GAP_PT * scale,
        y: y - fontSize * HALF_CAP_HEIGHT_RATIO,
        size: fontSize,
        font,
        color: black,
      },
    );
  };

  // Top-of-wall boundary: left tick and the top-of-top-riser elevation.
  slashTick(topJointY);
  drawJointElevation(topJointY, result.wallHeightFeet);

  // Top slab thickness label in the left dimension column, centered between
  // the slab's outside bottom plane and the drawn slab top.
  if (result.topSlabThicknessFeet > 0) {
    const slabLabel = `${Math.round(result.topSlabThicknessFeet * 12)}"`;
    const fontSize = ELEV_FONT_SIZE_PT * scale;
    const labelWidth = font.widthOfTextAtSize(slabLabel, fontSize);
    const slabTop = cavityTop + STACK_SLAB_BAND_PT * scale;
    page.drawText(slabLabel, {
      x: railLeftX - STACK_LABEL_GAP_PT * scale - labelWidth,
      y: (topJointY + slabTop) / 2 - fontSize * HALF_CAP_HEIGHT_RATIO,
      size: fontSize,
      font,
      color: black,
    });
  }

  const riserCount = sections.filter((s) => s.role === "RISER").length;
  let riserNumber = 0;
  let cumulativeFeet = 0;
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    const bandLo = marker.y + cumulativeFeet * feetToPt;
    cumulativeFeet += section.heightFeet;
    const bandHi = Math.min(marker.y + cumulativeFeet * feetToPt, topJointY);
    const isTop = i === sections.length - 1;

    // Section height label left of the rail, matching the static dimension
    // labels' alignment (right-aligned toward the rail).
    const label = formatFeetInches(section.heightFeet);
    const fontSize = DIAGRAM_TEXT_FONT_SIZE_PT * scale;
    const labelWidth = font.widthOfTextAtSize(label, fontSize);
    const labelX = railLeftX - STACK_LABEL_GAP_PT * scale - labelWidth;
    const labelMidY = (bandLo + bandHi) / 2;
    page.drawText(label, {
      x: labelX,
      y: labelMidY - fontSize * HALF_CAP_HEIGHT_RATIO,
      size: fontSize,
      font,
      color: black,
    });

    // With more than one riser each is numbered from the bottom, in a box
    // left of its height: the number a hole's callout names on the riser
    // circle. The box keeps the number apart from the height beside it.
    if (section.role === "RISER") {
      riserNumber += 1;
      if (riserCount > 1) {
        const name = `RISER ${riserNumber}`;
        const nameWidth = font.widthOfTextAtSize(name, fontSize);
        const padX = STACK_RISER_BOX_PAD_X_PT * scale;
        const boxHeight = Math.min(
          fontSize * 2 * HALF_CAP_HEIGHT_RATIO +
            2 * STACK_RISER_BOX_PAD_Y_PT * scale,
          // Short risers on a tall structure: boxes must not run together.
          bandHi - bandLo - thickness,
        );
        const boxRight = labelX - STACK_RISER_BOX_GAP_PT * scale;
        const boxLeft = boxRight - nameWidth - 2 * padX;
        page.drawRectangle({
          x: boxLeft,
          y: labelMidY - boxHeight / 2,
          width: boxRight - boxLeft,
          height: boxHeight,
          borderWidth: thickness,
          borderColor: black,
        });
        page.drawText(name, {
          x: boxLeft + padX,
          y: labelMidY - fontSize * HALF_CAP_HEIGHT_RATIO,
          size: fontSize,
          font,
          color: black,
        });
      }
    }

    if (isTop) {
      // Bottom of the top slab (left off the template artwork): keyed slab
      // steps over the wall key, with the top of key at the marker top;
      // unkeyed slab sits flush — one flat line.
      if (section.hasTopKey) {
        drawJoint(topJointY, true);
      } else {
        line(outerLeft, cavityTop, outerRight, cavityTop);
      }
    } else {
      drawJoint(bandHi, section.hasTopKey);
      slashTick(bandHi);
      drawJointElevation(bandHi, cumulativeFeet);
    }
  }
}

/**
 * The holes in the cross-section, each a circle to scale at the height it
 * is drilled, with its letter: which riser a hole belongs to shows at a
 * glance. Only on a structure with a hole in a riser; with every hole in
 * the base the base circle already says it all. The side view has no
 * angles, so the holes are spread across the cavity in letter order.
 */
function drawSectionStackHoles(
  marker: MarkerRect,
  result: DrillSheetResult,
  openings: ComputedOpening[],
  font: PDFFont,
): void {
  if (!openings.some((opening) => opening.containingSectionRole === "RISER")) {
    return;
  }
  const floorElevation =
    getStructureElevations(result).find((entry) => entry.key === "floor")
      ?.elevation ?? null;
  if (
    floorElevation == null ||
    result.sections.length === 0 ||
    result.wallHeightFeet <= 0
  ) {
    return;
  }

  // The same vertical scale as drawSectionStack.
  const scale = marker.width / STACK_REF_CAVITY_WIDTH_PT;
  const topKeyed =
    result.sections[result.sections.length - 1]?.hasTopKey ?? false;
  const topJointY =
    marker.y + marker.height - (topKeyed ? STACK_SEAM_RISE_PT * scale : 0);
  const feetToPt = (topJointY - marker.y) / result.wallHeightFeet;

  const holes: { label: string; lo: number; hi: number }[] = [];
  openings.forEach((opening, index) => {
    const span = drilledOpeningSpanFeet(opening, floorElevation);
    if (span != null && span.hi > span.lo) {
      holes.push({
        label: opening.label?.trim() || String.fromCharCode(65 + index),
        lo: span.lo,
        hi: span.hi,
      });
    }
  });

  const black = rgb(0, 0, 0);
  const placed = holes.map((hole, index) => {
    const radius = ((hole.hi - hole.lo) / 2) * feetToPt;
    // Evenly across the cavity, and never out through a wall.
    const slotX = marker.x + ((index + 0.5) * marker.width) / holes.length;
    const x =
      radius * 2 >= marker.width
        ? marker.x + marker.width / 2
        : Math.min(
            Math.max(slotX, marker.x + radius),
            marker.x + marker.width - radius,
          );
    const y = marker.y + ((hole.lo + hole.hi) / 2 - floorElevation) * feetToPt;
    return { ...hole, x, y, radius };
  });

  // Every circle first, then the letters, so a big hole never hides the
  // letter of the one next to it.
  for (const hole of placed) {
    marker.page.drawCircle({
      x: hole.x,
      y: hole.y,
      size: hole.radius,
      borderWidth: STACK_LINE_WIDTH_PT * scale,
      borderColor: black,
      color: rgb(1, 1, 1),
    });
  }
  for (const hole of placed) {
    const fontSize = Math.min(
      DIAGRAM_TEXT_FONT_SIZE_PT * scale,
      hole.radius * 1.5,
    );
    const width = font.widthOfTextAtSize(hole.label, fontSize);
    marker.page.drawText(hole.label, {
      x: hole.x - width / 2,
      y: hole.y - fontSize * HALF_CAP_HEIGHT_RATIO,
      size: fontSize,
      font,
      color: black,
    });
  }
}

/** Red annotation naming unkeyed joints, drawn above the riser circle. */
function drawNoKeyNote(
  riserCircle: PlanCircleLayout | null,
  planCircle: PlanCircleLayout | null,
  result: DrillSheetResult,
  font: PDFFont,
): void {
  const layout = riserCircle ?? planCircle;
  if (!layout) {
    return;
  }
  // A keyless mold never has a key, so its absence isn't worth a red flag.
  if (result.moldHasKey === false) {
    return;
  }
  const missingSlabKey = !result.hasKey;
  const missingSectionKey = result.sections.some(
    (section, index) =>
      (index > 0 && !section.hasBottomKey) ||
      (index < result.sections.length - 1 && !section.hasTopKey),
  );
  if (!missingSlabKey && !missingSectionKey) {
    return;
  }

  const parts: string[] = [];
  if (missingSlabKey) {
    parts.push("TOP SLAB");
  }
  if (missingSectionKey) {
    parts.push(result.sections.length > 1 ? "RISER" : "BASE");
  }
  const text = `NO KEY IN ${parts.join(" OR ")}`;

  const scale = layout.radius / REFERENCE_RADIUS_PT;
  const fontSize = NO_KEY_NOTE_FONT_SIZE_PT * scale;
  const width = font.widthOfTextAtSize(text, fontSize);
  layout.page.drawText(text, {
    x: layout.center.x - width / 2,
    y: layout.center.y + layout.radius + NO_KEY_NOTE_ABOVE_CIRCLE_PT * scale,
    size: fontSize,
    font,
    color: rgb(0.85, 0, 0),
  });
}

/** Breaks text into lines no wider than `maxWidth` at this font size. */
function wrapTextToWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

/**
 * Red box with the calculation's error, so a sheet for a structure that
 * will not work cannot be mistaken for a good one. It sits above the riser
 * circle (the plan circle on a sheet with no riser circle), over the no-key
 * note and under the "Approved By" line.
 */
function drawErrorNote(
  riserCircle: PlanCircleLayout | null,
  planCircle: PlanCircleLayout | null,
  result: DrillSheetResult,
  font: PDFFont,
): void {
  const layout = riserCircle ?? planCircle;
  const message = result.errorMessage?.trim();
  if (!layout || !message) {
    return;
  }

  const { page } = layout;
  const scale = layout.radius / REFERENCE_RADIUS_PT;
  const padding = ERROR_NOTE_PADDING_PT * scale;
  const pageWidth = page.getSize().width;
  // Centered on the circle, pulled in where that would run off the page.
  const width = Math.min(ERROR_NOTE_WIDTH_PT * scale, pageWidth - 2 * 24);
  const x = Math.min(
    Math.max(layout.center.x - width / 2, 24),
    pageWidth - 24 - width,
  );
  const bottom =
    layout.center.y + layout.radius + ERROR_NOTE_ABOVE_CIRCLE_PT * scale;
  const text = toWinAnsiText(`ERROR: ${message}`);

  // Shrink the text until the box stays under the "Approved By" line.
  let fontSize = ERROR_NOTE_FONT_SIZE_PT * scale;
  let lines = wrapTextToWidth(text, font, fontSize, width - 2 * padding);
  const heightAt = (size: number, count: number) =>
    count * size * ERROR_NOTE_LINE_STEP + 2 * padding;
  while (
    heightAt(fontSize, lines.length) > ERROR_NOTE_MAX_HEIGHT_PT * scale &&
    fontSize > ERROR_NOTE_MIN_FONT_SIZE_PT * scale
  ) {
    fontSize -= 0.25 * scale;
    lines = wrapTextToWidth(text, font, fontSize, width - 2 * padding);
  }

  const lineStep = fontSize * ERROR_NOTE_LINE_STEP;
  const height = heightAt(fontSize, lines.length);
  page.drawRectangle({
    x,
    y: bottom,
    width,
    height,
    color: rgb(1, 1, 1),
    borderColor: ERROR_NOTE_COLOR,
    borderWidth: ERROR_NOTE_BORDER_PT * scale,
  });
  lines.forEach((line, index) => {
    page.drawText(line, {
      x: x + padding,
      // Baseline of each line, the first one a cap height under the top.
      y: bottom + height - padding - fontSize * 0.78 - index * lineStep,
      size: fontSize,
      font,
      color: ERROR_NOTE_COLOR,
    });
  });
}

export async function fillDrillSheetTemplatePdf(
  bytes: Uint8Array,
  fieldMap: Record<string, string>,
  openings: ComputedOpening[] = [],
  result: DrillSheetResult | null = null,
  /** The saved sheet's scan code; null for a preview of rows not created yet. */
  scanCode: SheetScanCodePrint | null = null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const planCircle = await readCircleMarker(
    form,
    doc,
    PLAN_CIRCLE_MARKER_FIELD,
  );
  const riserCircle = await readCircleMarker(
    form,
    doc,
    RISER_CIRCLE_MARKER_FIELD,
  );
  const sectionStack = await consumeMarkerField(
    form,
    doc,
    SECTION_STACK_MARKER_FIELD,
  );
  // Read even when no code prints, so the marker's box never shows.
  const scanCodeMarker = await consumeMarkerField(
    form,
    doc,
    SCAN_CODE_MARKER_FIELD,
  );

  const filledFields: PDFTextField[] = [];

  for (const field of form.getFields()) {
    if (!(field instanceof PDFTextField)) {
      continue;
    }

    const name = field.getName();
    const value = fieldMap[name];
    if (value == null || value === "") {
      continue;
    }

    // Acrobat authors alignment on the widget; pdf-lib's default appearance
    // (the fallback when no printed neighbor is found — e.g. when pdfjs text
    // extraction is unavailable in a packaged build) reads only the
    // field-level /Q. Promote a unanimous widget /Q so both render paths
    // align identically on every machine.
    const fieldDict = field.acroField.dict;
    if (!(fieldDict.get(PDFName.of("Q")) instanceof PDFNumber)) {
      const widgetQs = field.acroField
        .getWidgets()
        .map((entry) =>
          entry.dict.lookupMaybe(PDFName.of("Q"), PDFNumber)?.asNumber(),
        )
        .filter((q): q is number => q != null);
      if (widgetQs.length > 0 && widgetQs.every((q) => q === widgetQs[0])) {
        fieldDict.set(PDFName.of("Q"), PDFNumber.of(widgetQs[0]!));
      }
    }

    const text = toWinAnsiText(value);
    try {
      field.setText(text);
      filledFields.push(field);
    } catch {
      // Field may carry a maxLength from the authoring tool; lift it rather
      // than truncating engineering values.
      try {
        field.removeMaxLength();
        field.setText(text);
        filledFields.push(field);
      } catch {
        // Leave the field blank rather than failing the whole sheet.
      }
    }
  }

  await applyTemplateFieldFonts(doc, form, filledFields, bytes, sectionStack);

  if ((planCircle || riserCircle) && openings.length > 0) {
    await drawPenetrationArrows(doc, planCircle, riserCircle, openings);
  }

  if (result) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    if (sectionStack) {
      drawSectionStack(sectionStack, result, font);
      drawSectionStackHoles(sectionStack, result, openings, font);
    }
    drawNoKeyNote(riserCircle, planCircle, result, font);
    if (result.errorMessage) {
      drawErrorNote(
        riserCircle,
        planCircle,
        result,
        await doc.embedFont(StandardFonts.HelveticaBold),
      );
    }
  }

  if (scanCode) {
    await drawSheetScanCode(doc, scanCode, "round", scanCodeMarker);
  }

  return doc.save(PDF_SAVE_OPTIONS);
}

type TemplateFontKey = "calibri" | "arial" | "helvetica";

/** Windows font files for the typefaces AutoCAD/Acrobat templates use. */
const TEMPLATE_FONT_FILES: Record<
  Exclude<TemplateFontKey, "helvetica">,
  string
> = {
  calibri: "calibri.ttf",
  arial: "arial.ttf",
};

function classifyDaFont(da: string | undefined): TemplateFontKey | null {
  const match = da?.match(/\/([^\s/]+)\s+[\d.]+\s+Tf/);
  if (!match) {
    return null;
  }
  const lower = match[1]!.toLowerCase();
  if (lower.includes("calibri")) {
    return "calibri";
  }
  if (lower.includes("arial")) {
    return "arial";
  }
  if (lower.includes("helv")) {
    return "helvetica";
  }
  return null;
}

/**
 * Picks the font for a field whose own DA is missing or the Acrobat default
 * (Helvetica): first match its opening-table column siblings (`type_a..d`
 * etc.), then fall back to the majority font across the whole template, so
 * the filled text looks like the text printed around it.
 */
function inferTemplateFieldFont(
  name: string,
  ownFont: TemplateFontKey | null,
  fontByField: Map<string, TemplateFontKey | null>,
): TemplateFontKey {
  if (ownFont && ownFont !== "helvetica") {
    return ownFont;
  }

  const majority = (
    filter: (otherName: string) => boolean,
  ): TemplateFontKey | null => {
    const counts = new Map<TemplateFontKey, number>();
    for (const [otherName, otherFont] of fontByField) {
      if (
        otherName === name ||
        !otherFont ||
        otherFont === "helvetica" ||
        !filter(otherName)
      ) {
        continue;
      }
      counts.set(otherFont, (counts.get(otherFont) ?? 0) + 1);
    }
    let best: TemplateFontKey | null = null;
    let bestCount = 0;
    for (const [key, count] of counts) {
      if (count > bestCount) {
        best = key;
        bestCount = count;
      }
    }
    return best;
  };

  const rowMatch = name.match(/^(.+)_[a-d]$/);
  if (rowMatch) {
    const sibling = majority((otherName) =>
      otherName.startsWith(`${rowMatch[1]}_`),
    );
    if (sibling) {
      return sibling;
    }
  }

  return majority(() => true) ?? ownFont ?? "helvetica";
}

/**
 * Regenerates the appearance streams of just-filled fields using the typeface
 * each field's template DA names (Calibri/Arial from the Windows font folder,
 * embedded subset), instead of the Helvetica-everywhere default that
 * flattening would otherwise apply. The custom appearance also aligns each
 * value's baseline with the template text printed beside the field, so filled
 * values sit on the same line as their labels. Fields marked clean here are
 * skipped by the later flatten pass, so fonts and baselines survive into the
 * final PDF.
 */
async function applyTemplateFieldFonts(
  doc: PDFDocument,
  form: ReturnType<PDFDocument["getForm"]>,
  filledFields: PDFTextField[],
  originalBytes: Uint8Array,
  sectionStack: MarkerRect | null,
): Promise<void> {
  if (filledFields.length === 0) {
    return;
  }

  const fontByField = new Map<string, TemplateFontKey | null>();
  for (const field of form.getFields()) {
    if (field instanceof PDFTextField) {
      // Widget-level /DA wins over the field-level one (PDF spec order, and
      // it's the layer Acrobat's editor actually writes) — a stale
      // field-level entry would otherwise pick a different typeface than
      // the one authored, making e.g. one thickness blank render smaller
      // than its neighbors.
      const widgetDa = field.acroField
        .getWidgets()[0]
        ?.dict.lookupMaybe(PDFName.of("DA"), PDFString, PDFHexString)
        ?.decodeText();
      fontByField.set(
        field.getName(),
        classifyDaFont(widgetDa ?? field.acroField.getDefaultAppearance()),
      );
    }
  }

  const resolved = new Map<PDFTextField, TemplateFontKey>();
  const neededKeys = new Set<TemplateFontKey>();
  for (const field of filledFields) {
    const name = field.getName();
    const key = inferTemplateFieldFont(
      name,
      fontByField.get(name) ?? null,
      fontByField,
    );
    resolved.set(field, key);
    neededKeys.add(key);
  }

  const embedded = new Map<TemplateFontKey, PDFFont>();
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  embedded.set("helvetica", helvetica);

  const wantsRealFonts = [...neededKeys].some((key) => key !== "helvetica");
  if (wantsRealFonts) {
    try {
      // Server-only deps loaded lazily: this module is also imported by
      // client components for its field-name constants.
      const [{ readFile }, path, fontkitModule] = await Promise.all([
        import("fs/promises"),
        import("path"),
        import("@pdf-lib/fontkit"),
      ]);
      doc.registerFontkit(fontkitModule.default);
      const fontsDir = path.join(
        process.env.WINDIR ?? "C:\\Windows",
        "Fonts",
      );
      for (const key of neededKeys) {
        if (key === "helvetica") {
          continue;
        }
        try {
          const fontBytes = await readFile(
            path.join(fontsDir, TEMPLATE_FONT_FILES[key]),
          );
          embedded.set(key, await doc.embedFont(fontBytes, { subset: true }));
        } catch {
          // Font file unavailable on this machine; Helvetica fallback below.
        }
      }
    } catch {
      // fontkit unavailable; Helvetica fallback below.
    }
  }

  const textItemsByPage = await extractTemplateTextBaselines(originalBytes);
  const diagram = buildDiagramLayout(sectionStack, form);

  // The casting/brick thickness values center between static rail ticks that
  // don't line up with the authored field rects; re-center each widget on its
  // band so the repositioned text stays inside the appearance clip area.
  if (diagram) {
    for (const field of filledFields) {
      const bandCenterY = diagram.bandCenterByField.get(field.getName());
      if (bandCenterY == null) {
        continue;
      }
      for (const widget of field.acroField.getWidgets()) {
        const rect = widget.getRectangle();
        widget.setRectangle({
          ...rect,
          y: bandCenterY - rect.height / 2,
        });
      }
    }
  }

  for (const [field, key] of resolved) {
    const font = embedded.get(key) ?? helvetica;
    try {
      field.updateAppearances(
        font,
        makeBaselineAlignedProvider(doc, textItemsByPage, diagram),
      );
    } catch {
      try {
        field.updateAppearances(font);
      } catch {
        // Leave the appearance to the flatten pass rather than failing.
      }
    }
  }
}

type TemplateTextItem = {
  x: number;
  width: number;
  baselineY: number;
};

/**
 * Baselines of the template's printed text per page (via pdfjs), used to line
 * filled values up with the labels next to them.
 */
async function extractTemplateTextBaselines(
  bytes: Uint8Array,
): Promise<TemplateTextItem[][]> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    const pages: TemplateTextItem[][] = [];
    for (let pageIndex = 1; pageIndex <= pdf.numPages; pageIndex += 1) {
      const page = await pdf.getPage(pageIndex);
      const textContent = await page.getTextContent();
      const items: TemplateTextItem[] = [];
      for (const item of textContent.items) {
        if (!("str" in item) || !item.str.trim()) {
          continue;
        }
        items.push({
          x: item.transform[4],
          width: item.width ?? 0,
          baselineY: item.transform[5],
        });
      }
      pages.push(items);
    }
    void pdf.cleanup();
    return pages;
  } catch {
    return [];
  }
}

/**
 * Max horizontal gap between a field and a text item to count as "next to".
 * Wide enough that opening-table cells align to the row letter at the left
 * edge of the table; the same-line requirement keeps matches on one row.
 */
const NEIGHBOR_MAX_GAP_PT = 200;

function readDaFontSize(dict: PDFDict): number | undefined {
  try {
    const da = dict.lookupMaybe(PDFName.of("DA"), PDFString, PDFHexString);
    const text = da?.decodeText();
    const match = text?.match(/\/[^\s/]+\s+([\d.]+)\s+Tf/);
    if (!match) {
      return undefined;
    }
    const size = Number.parseFloat(match[1]!);
    return Number.isFinite(size) && size > 0 ? size : undefined;
  } catch {
    return undefined;
  }
}

function widgetCenterY(widget: { getRectangle(): { y: number; height: number } }): number {
  const rect = widget.getRectangle();
  return rect.y + rect.height / 2;
}

/** Vertical center of a template field widget, optionally filtered (e.g. right rail). */
function readFieldWidgetCenterY(
  form: ReturnType<PDFDocument["getForm"]>,
  fieldName: string,
  filter?: (rect: { x: number; y: number; width: number; height: number }) => boolean,
): number | null {
  try {
    const field = form.getTextField(fieldName);
    for (const widget of field.acroField.getWidgets()) {
      const rect = widget.getRectangle();
      if (filter && !filter(rect)) {
        continue;
      }
      return widgetCenterY(widget);
    }
  } catch {
    // Field absent on this template variant.
  }
  return null;
}

/**
 * Cross-section diagram geometry derived from the section_stack marker:
 * the region whose fields print at the diagram font size, and the static
 * rail-tick band centers for the casting/brick thickness values.
 */
type DiagramLayout = {
  page: PDFPage;
  region: { xLo: number; xHi: number; yLo: number; yHi: number };
  /** Static rail-tick band centers keyed by field name. */
  bandCenterByField: Map<string, number>;
};

function buildDiagramLayout(
  marker: MarkerRect | null,
  form: ReturnType<PDFDocument["getForm"]>,
): DiagramLayout | null {
  if (!marker) {
    return null;
  }
  const cavityTop = marker.y + marker.height;
  const bandCenterByField = new Map<string, number>();

  // The right-rail elevation fields share horizontal leader lines with the
  // left-rail slash ticks above the cavity; center thickness labels between
  // those pairs rather than using the authored widget rects.
  const rightRail = (rect: { x: number }) => rect.x > 400;
  const shellTopTick = readFieldWidgetCenterY(
    form,
    "top_of_top_slab_elevation",
    rightRail,
  );
  const castingBottomTick = readFieldWidgetCenterY(
    form,
    "bottom_casting_elevation",
    rightRail,
  );
  const rimTick = readFieldWidgetCenterY(form, "rim_elevation", rightRail);

  if (shellTopTick != null && castingBottomTick != null) {
    bandCenterByField.set(
      "brick_thickness_inches",
      (shellTopTick + castingBottomTick) / 2,
    );
  }
  if (castingBottomTick != null && rimTick != null) {
    bandCenterByField.set(
      "casting_thickness_inches",
      (castingBottomTick + rimTick) / 2,
    );
  }

  if (bandCenterByField.size === 0) {
    bandCenterByField.set(
      "brick_thickness_inches",
      cavityTop +
        (STACK_SHELL_TOP_TICK_PT + STACK_CASTING_BOTTOM_TICK_PT) / 2,
    );
    bandCenterByField.set(
      "casting_thickness_inches",
      cavityTop +
        (STACK_CASTING_BOTTOM_TICK_PT + STACK_CASTING_TOP_TICK_PT) / 2,
    );
  }

  return {
    page: marker.page,
    region: {
      xLo: marker.x - 90,
      xHi: marker.x + marker.width + 100,
      yLo: marker.y - 50,
      yHi: cavityTop + 45,
    },
    bandCenterByField,
  };
}

/**
 * Appearance provider matching pdf-lib's default single-line text field
 * appearance, except:
 * - the text baseline is moved onto the baseline of the closest template
 *   text beside the field, so values line up with their labels;
 * - fields inside the cross-section diagram print at the diagram font size,
 *   vertically centered (the casting/brick thickness widgets are re-centered
 *   between their rail ticks before this runs).
 * Falls back to the default provider for rotated/multiline/combed fields.
 */
function makeBaselineAlignedProvider(
  doc: PDFDocument,
  textItemsByPage: TemplateTextItem[][],
  diagram: DiagramLayout | null,
) {
  return (
    textField: PDFTextField,
    widget: Parameters<typeof defaultTextFieldAppearanceProvider>[1],
    font: PDFFont,
  ) => {
    const fallback = () =>
      defaultTextFieldAppearanceProvider(textField, widget, font);

    if (textField.isMultiline() || textField.isCombed()) {
      return fallback();
    }
    const rotation = widget.getAppearanceCharacteristics()?.getRotation() ?? 0;
    if (rotation % 360 !== 0) {
      return fallback();
    }

    const rect = widget.getRectangle();
    const pageIndex = doc
      .getPages()
      .findIndex((page) => page.ref === widget.P());
    const items = textItemsByPage[pageIndex === -1 ? 0 : pageIndex] ?? [];

    const widgetPage = doc.getPages()[pageIndex === -1 ? 0 : pageIndex];
    const inDiagram =
      diagram != null &&
      widgetPage === diagram.page &&
      rect.x + rect.width / 2 >= diagram.region.xLo &&
      rect.x + rect.width / 2 <= diagram.region.xHi &&
      rect.y + rect.height / 2 >= diagram.region.yLo &&
      rect.y + rect.height / 2 <= diagram.region.yHi;
    const bandCenterY = inDiagram
      ? diagram!.bandCenterByField.get(textField.getName())
      : undefined;

    // Closest printed text whose baseline falls inside the field's vertical
    // span, preferring the smallest horizontal gap (the label beside it).
    // Band-centered fields skip this: their position comes from the ticks.
    let target: TemplateTextItem | null = null;
    let targetGap = Number.POSITIVE_INFINITY;
    if (bandCenterY == null) {
      for (const item of items) {
        if (
          item.baselineY < rect.y - 0.5 ||
          item.baselineY > rect.y + rect.height + 0.5
        ) {
          continue;
        }
        const gap =
          item.x + item.width < rect.x
            ? rect.x - (item.x + item.width)
            : item.x > rect.x + rect.width
              ? item.x - (rect.x + rect.width)
              : 0;
        if (gap > NEIGHBOR_MAX_GAP_PT) {
          continue;
        }
        if (gap < targetGap) {
          target = item;
          targetGap = gap;
        }
      }
    }

    if (!target && !inDiagram) {
      return fallback();
    }

    const borderWidth = widget.getBorderStyle()?.getWidth() ?? 0;
    const padding = 1;
    const bounds = {
      x: borderWidth + padding,
      y: borderWidth + padding,
      width: rect.width - (borderWidth + padding) * 2,
      height: rect.height - (borderWidth + padding) * 2,
    };
    const daSize =
      readDaFontSize(widget.dict) ?? readDaFontSize(textField.acroField.dict);
    // An explicitly authored size always wins — the form is the design
    // authority. The diagram size only fills in for auto-sized (0 Tf)
    // fields inside the stack region, so they match the drawn labels
    // instead of ballooning to fit their boxes.
    const fontSize = daSize ?? (inDiagram ? DIAGRAM_FIELD_FONT_SIZE_PT : undefined);

    // Alignment follows the authored /Q — widget-level first (a field
    // placed twice can align each spot independently), then field-level.
    const widgetQ = widget.dict.lookupMaybe(PDFName.of("Q"), PDFNumber);
    const alignment =
      widgetQ != null
        ? (widgetQ.asNumber() as TextAlignment)
        : (textField.getAlignment() ?? TextAlignment.Left);

    let layout: ReturnType<typeof layoutSinglelineText>;
    try {
      layout = layoutSinglelineText(textField.getText() ?? "", {
        alignment,
        fontSize,
        font,
        bounds,
      });
    } catch {
      return fallback();
    }

    if (target) {
      const baselineInRect = target.baselineY - rect.y;
      if (baselineInRect < 0 || baselineInRect > rect.height) {
        return fallback();
      }
      layout.line.y = baselineInRect;
    } else if (bandCenterY != null) {
      // Center the glyphs on the tick-band center (widget rect was already
      // re-centered onto the band, so this stays inside the clip area).
      layout.line.y =
        bandCenterY - rect.y - layout.fontSize * HALF_CAP_HEIGHT_RATIO;
    } else {
      // Diagram field with no printed text on its line: center the glyphs
      // vertically in the widget (same convention as the drawn stack labels).
      layout.line.y =
        rect.height / 2 - layout.fontSize * HALF_CAP_HEIGHT_RATIO;
    }

    return drawTextField({
      x: borderWidth / 2,
      y: borderWidth / 2,
      width: rect.width - borderWidth,
      height: rect.height - borderWidth,
      borderWidth,
      borderColor: undefined,
      textColor: rgb(0, 0, 0),
      font: font.name,
      fontSize: layout.fontSize,
      color: undefined,
      textLines: [layout.line],
      padding,
    });
  };
}

/**
 * `optionalNames` are fields the app fills when a drawing has them (the
 * NYSDOT PIN / contract blank): matched when present, not missing when absent.
 */
export async function listTemplatePdfFields(
  bytes: Uint8Array,
  expectedNames: readonly string[] = DRILL_SHEET_TEMPLATE_FIELD_NAMES,
  optionalNames: readonly string[] = SHEET_OPTIONAL_FIELD_NAMES,
): Promise<TemplatePdfFieldCoverage> {
  const doc = await PDFDocument.load(bytes);
  const pdfFields = doc.getForm().getFields().map((field) => field.getName());
  const known = new Set<string>([...expectedNames, ...optionalNames]);
  const pdfFieldSet = new Set(pdfFields);

  const matched = pdfFields.filter((name) => known.has(name));
  const unmatched = pdfFields.filter((name) => !known.has(name));
  const missingFromPdf = expectedNames.filter(
    (name) => !pdfFieldSet.has(name),
  );

  return { pdfFields, matched, unmatched, missingFromPdf };
}
