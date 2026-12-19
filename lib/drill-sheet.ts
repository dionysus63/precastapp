// Pure calculation helpers for drill sheets.
//
// All elevations and heights are expressed in DECIMAL FEET unless a name ends in
// `Inches`. Framework-agnostic (no Prisma / React imports).

import type { MoldDiameterBasis } from "@/lib/mold-sheet-settings";

export type SectionRole = "BASE" | "RISER";

export type PipeConnectionType =
  | "KOR_N_SEAL"
  | "CAST_IN"
  | "GROUTED"
  | "OTHER";

export type SumpMode = "DEFAULT" | "FIXED";

export type PipeOpeningSizeEntry = {
  pipeMaterial: string;
  pipeSizeInches: number;
  pipeType: string;
  /** Boot connection (Kor-N-Seal) vs. grouted/no-boot opening. */
  hasBoot: boolean;
  holeDiameterInches: number;
  /** Pipe wall thickness in inches; pipe OD = size + 2 × wall. */
  pipeWallThicknessInches: number;
  bootModel?: string | null;
  pricePerBoot?: number | null;
  /** Price came from the default price list, not the requested one. */
  priceUsedFallback?: boolean;
};

export type DiameterConfig = {
  insideDiameterFeet: number;
  maxBaseHeightFeet: number;
  maxRiserHeightFeet: number;
  keyHeightFeet: number;
  /**
   * False for a keyless mold (wall too thin to key, e.g. 4" grease traps):
   * the top slab and every joint are plain and keyHeightFeet is ignored.
   * Undefined = keyed, as every mold was before the option existed.
   */
  hasKey?: boolean;
  /** Which diameter drill sheets print for this mold (default inside). */
  sheetDiameterBasis?: MoldDiameterBasis;
  /** Mold registry extras (display/enforcement; the calc doesn't use them). */
  label?: string | null;
  wallThicknessInches?: number | null;
};

export type TemplateConfig = {
  wallThicknessInches: number;
  baseSlabThicknessInches: number;
  topSlabThicknessInches: number;
  minimumBrickInches: number;
  connectionType: PipeConnectionType;
  sumpMode: SumpMode;
  sumpFixedInches: number | null;
  openingToJointMinTopInches: number;
  openingToJointMinBottomInches: number;
  /**
   * What the template's structures are priced at: a base price plus a price
   * per foot of wall. The template holds them, not the mold, so two
   * templates cast in the same mold can cost differently.
   */
  wallPricePerFoot: number;
  basePrice: number;
  /**
   * Minimum billed wall height in feet: a shorter wall is billed as this
   * many feet. 0 or missing = no minimum.
   */
  minPricingHeightFeet?: number;
  /** No price entry on any list — prices are 0 until the template is priced. */
  priceMissing?: boolean;
  /** Prices came from the default price list, not the requested one. */
  priceUsedFallback?: boolean;
};

export type DrillSheetOpeningInput = {
  label?: string | null;
  pipeMaterial?: string | null;
  pipeSizeInches: number | null;
  pipeType?: string | null;
  invertElevation: number | null;
  angleDegrees?: number | null;
  connectionType?: PipeConnectionType | null;
};

export type DrillSheetInput = {
  rimElevation: number | null;
  castingHeightFeet: number | null;
  diameter: DiameterConfig;
  template: TemplateConfig;
  pipeOpeningSizes: PipeOpeningSizeEntry[];
  openings: DrillSheetOpeningInput[];
  /**
   * Manual wall height change in inches, in 6" steps (Quick Build's up/down
   * arrows). Added to the calculated wall and taken out of the brick, or
   * given back to it. Blank or 0 = the calculated wall stands.
   */
  wallHeightAdjustInches?: number | null;
};

export type ComputedSection = {
  role: SectionRole;
  heightFeet: number;
  label?: string | null;
  /** Keyed joint at the bottom of this section (always false for the base, which sits on the slab). */
  hasBottomKey: boolean;
  /** Keyed joint at the top of this section (topmost section mirrors the top-slab key). */
  hasTopKey: boolean;
};

export type ComputedOpening = DrillSheetOpeningInput & {
  holeDiameterInches: number | null;
  bootModel: string | null;
  pricePerBoot: number | null;
  /** Boot connection: hole position is fixed (pipe centered) and needs joint clearance. */
  hasBoot: boolean;
  pipeWallThicknessInches: number | null;
  isLowInvert: boolean;
  topOfPipeFeet: number | null;
  bottomOfOpeningFeet: number | null;
  topOfOpeningFeet: number | null;
  baseTopToOpeningBottomInches: number | null;
  /** Role of the section whose wall this hole penetrates (BASE or RISER). */
  containingSectionRole: SectionRole | null;
  /** Bottom of opening above the containing section's bottom, whole inches. */
  sectionBottomToOpeningBottomInches: number | null;
  /**
   * Which riser holds the hole, counted from the bottom (1 = the riser on
   * the base). Null in the base, and when the structure has one riser only:
   * there is nothing to tell apart then.
   */
  containingRiserNumber?: number | null;
};

export type DrillSheetResult = {
  rimElevation: number | null;
  lowInvertElevation: number | null;
  invertToTopFeet: number | null;
  castingHeightFeet: number;
  topSlabThicknessFeet: number;
  sumpFeet: number;
  rawAvailableFeet: number | null;
  wallHeightFeet: number;
  brickFeet: number;
  /** The manual wall height change that is part of wallHeightFeet (0 = none). */
  wallHeightAdjustInches?: number;
  hasKey: boolean;
  /** Key height for this diameter (drawing detail; 4" when unknown). */
  keyHeightFeet: number;
  /**
   * False when the mold forms no key at all — "no key" is then the normal
   * state, not an exception worth flagging on the sheet. Undefined = keyed.
   */
  moldHasKey?: boolean;
  totalHeightFeet: number | null;
  baseSlabThicknessFeet: number | null;
  sections: ComputedSection[];
  openings: ComputedOpening[];
  /**
   * Piece weights in lb, parallel to `sections` (the base piece includes the
   * monolithic floor slab). Null when the mold has no wall thickness.
   */
  sectionWeightsLb: number[] | null;
  topSlabWeightLb: number | null;
  totalWeightLb: number | null;
  wallPrice: number;
  bootsPrice: number;
  totalPrice: number;
  /** True when the template's minimum billed height set the wall price. */
  minPricingApplied?: boolean;
  errorMessage: string | null;
  /**
   * Set with `errorMessage` when the structure will not work under its rim:
   * the pipe is over the bottom of the top slab with no brick. The sheet is
   * complete all the same (the tallest wall, no brick, the error printed on
   * it), so it can be made and sent to the contractor to review.
   */
  doesNotFitUnderRim?: boolean;
  warnings: string[];
};

const EPSILON = 1e-6;
/**
 * Slack for comparing heights that were added up from rounded parts. Every
 * length is kept to 4 decimals of a foot, so one in twelfths is a hair off
 * (1" = 0.0833', not 0.08333…) and a sum of a few can sit 0.0001' or so
 * under the exact value. Anything within 0.0005' (0.006") of a limit counts
 * as meeting it, so brick of exactly the minimum is not "short".
 */
export const FEET_ROUNDING_SLACK = 5e-4;
const SIX_INCHES_FEET = 0.5;

/**
 * Combined pipe description for display, e.g. "PVC SDR35". New records keep
 * the whole string in `pipeMaterial`; legacy records split it across
 * material and type.
 */
export function formatPipeDescription(
  material?: string | null,
  type?: string | null,
): string {
  return [material, type]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

/**
 * Text for the BOOT column of the pipe openings table. A hole with no boot
 * prints "No" so the shop does not read a blank cell as a missing value;
 * a booted hole prints its boot model (blank when the catalog has none).
 */
export function formatBootCell(opening: {
  hasBoot: boolean;
  bootModel?: string | null;
}): string {
  if (!opening.hasBoot) return "No";
  return opening.bootModel?.trim() ?? "";
}

function round4(value: number): number {
  return Math.round((value + EPSILON) * 10000) / 10000;
}

function round2(value: number): number {
  return Math.round((value + EPSILON) * 100) / 100;
}

function inchesToFeet(inches: number): number {
  return inches / 12;
}

/**
 * Looks up a pipe opening size entry by material/type and size, preferring
 * the requested boot variant; falls back to the other variant if only one is
 * configured. The catalog's `pipeMaterial` holds the combined material/type
 * string (e.g. "PVC SDR35"); legacy rows with a separate `pipeType` also
 * match when the requested string equals "<material> <type>".
 */
export function lookupPipeOpeningSize(
  catalog: PipeOpeningSizeEntry[],
  material: string | null | undefined,
  sizeInches: number | null,
  preferBoot: boolean | null = null,
): PipeOpeningSizeEntry | null {
  if (!material || sizeInches == null || !Number.isFinite(sizeInches)) {
    return null;
  }
  const wanted = material.trim().toLowerCase().replace(/\s+/g, " ");
  const matches = catalog.filter((entry) => {
    if (Math.abs(entry.pipeSizeInches - sizeInches) >= EPSILON) {
      return false;
    }
    const mat = entry.pipeMaterial.trim().toLowerCase();
    const combined = `${mat} ${entry.pipeType.trim().toLowerCase()}`.trim();
    return wanted === mat || wanted === combined;
  });
  if (matches.length === 0) {
    return null;
  }
  if (preferBoot != null) {
    const exact = matches.find((entry) => entry.hasBoot === preferBoot);
    if (exact) {
      return exact;
    }
  }
  return matches[0];
}

/** Sump in feet from hole/pipe sizes (pipe centered in hole). */
export function computeDefaultSumpFeet(
  holeDiameterInches: number | null,
  pipeSizeInches: number | null,
): number {
  if (holeDiameterInches == null || pipeSizeInches == null) {
    return 0;
  }
  const sumpInches = (holeDiameterInches - pipeSizeInches) / 2;
  return round4(Math.max(sumpInches, 0) / 12);
}

export function computeInvertToTopFeet(
  rimElevation: number | null,
  lowInvertElevation: number | null,
): number | null {
  if (rimElevation == null || lowInvertElevation == null) {
    return null;
  }
  return round4(rimElevation - lowInvertElevation);
}

/** Round wall height DOWN to nearest 6", ensuring brick >= minimum. */
export function computeWallHeightFeet(
  rawAvailableFeet: number,
  minimumBrickInches: number,
): { wallHeightFeet: number; brickFeet: number } {
  const minBrickFeet = inchesToFeet(minimumBrickInches);
  let wallHeightFeet =
    Math.floor((rawAvailableFeet + FEET_ROUNDING_SLACK) / SIX_INCHES_FEET) *
    SIX_INCHES_FEET;
  let brickFeet = round4(rawAvailableFeet - wallHeightFeet);

  if (
    brickFeet < minBrickFeet - FEET_ROUNDING_SLACK &&
    wallHeightFeet >= SIX_INCHES_FEET
  ) {
    wallHeightFeet = round4(wallHeightFeet - SIX_INCHES_FEET);
    brickFeet = round4(rawAvailableFeet - wallHeightFeet);
  }

  wallHeightFeet = round4(Math.max(wallHeightFeet, 0));
  brickFeet = round4(Math.max(brickFeet, 0));
  return { wallHeightFeet, brickFeet };
}

/** Walls pour in 6" steps, so a manual change moves a whole step at a time. */
export const WALL_HEIGHT_ADJUST_STEP_INCHES = 6;

/**
 * A stored or typed manual wall height change as whole 6" steps (0 when
 * blank or not a number), so a stray value can never put a wall off the
 * 6" increments.
 */
export function normalizeWallHeightAdjustInches(value: unknown): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  const steps = Math.round(parsed / WALL_HEIGHT_ADJUST_STEP_INCHES);
  // `|| 0` turns -0 into 0.
  return steps * WALL_HEIGHT_ADJUST_STEP_INCHES || 0;
}

/** "+6"" / "−12"" for a manual wall height change; "" when there is none. */
export function formatWallHeightAdjust(adjustInches: number): string {
  if (!adjustInches) {
    return "";
  }
  return `${adjustInches > 0 ? "+" : "\u2212"}${Math.abs(adjustInches)}"`;
}

/**
 * Applies a manual wall height change to the calculated wall. The change
 * comes out of the brick (raising) or goes back into it (lowering).
 * `shortByFeet` is how far a raised wall overshoots the space under the
 * casting; the brick is then 0 and the caller reports the error.
 */
export function applyWallHeightAdjust(
  heights: { wallHeightFeet: number; brickFeet: number },
  rawAvailableFeet: number,
  adjustInches: number,
): { wallHeightFeet: number; brickFeet: number; shortByFeet: number } {
  if (!adjustInches) {
    return { ...heights, shortByFeet: 0 };
  }
  const wallHeightFeet = round4(
    Math.max(heights.wallHeightFeet + inchesToFeet(adjustInches), 0),
  );
  const leftoverFeet = round4(rawAvailableFeet - wallHeightFeet);
  return {
    wallHeightFeet,
    brickFeet: Math.max(leftoverFeet, 0),
    shortByFeet: leftoverFeet < -FEET_ROUNDING_SLACK ? -leftoverFeet : 0,
  };
}

/** Error text for a wall raised by hand past the space under the casting. */
export function wallHeightAdjustError(
  adjustInches: number,
  shortByFeet: number,
): string {
  return `Wall raised ${adjustInches}" by hand is ${formatInchesShort(shortByFeet)} too tall for this rim. Lower the wall or raise the rim.`;
}

function formatInchesShort(feet: number): string {
  const inches = Math.round(feet * 12 * 100) / 100;
  return `${inches}"`;
}

/** The tallest 6" wall step that fits in the space under the top slab. */
function tallestWallFeet(spaceFeet: number): number {
  return round4(
    Math.max(
      Math.floor((spaceFeet + FEET_ROUNDING_SLACK) / SIX_INCHES_FEET) *
        SIX_INCHES_FEET,
      0,
    ),
  );
}

/**
 * An elevation to two places for a message. Elevations are kept to four
 * places of a foot, so 417.575 must read 417.58, not the 417.57 a plain
 * toFixed makes of the float under it.
 */
function feet2(valueFeet: number): string {
  return (Math.round(valueFeet * 100 + 1e-7) / 100).toFixed(2);
}

/**
 * What an opening needs kept under the top slab, and so inside the wall.
 * With no boot the hole can be drilled lower than centered, down to where
 * the pipe sits at the very top of it, so only the outside top of the pipe
 * counts. A boot keeps the pipe centered: the whole drilled hole counts.
 */
function openingReachFeet(
  opening: ComputedOpening,
  floorElevation: number,
): number | null {
  if (opening.hasBoot) {
    return drilledOpeningSpanFeet(opening, floorElevation)?.hi ?? null;
  }
  return opening.topOfPipeFeet;
}

/** The opening that reaches highest (see openingReachFeet). */
function highestReach(
  openings: ComputedOpening[],
  floorElevation: number,
): { feet: number; opening: ComputedOpening } | null {
  let highest: { feet: number; opening: ComputedOpening } | null = null;
  for (const opening of openings) {
    const feet = openingReachFeet(opening, floorElevation);
    if (feet != null && (highest == null || feet > highest.feet)) {
      highest = { feet, opening };
    }
  }
  return highest;
}

function openingLabel(opening: ComputedOpening): string {
  return opening.label?.trim() || "?";
}

/** "the top of pipe A" or, with a boot, "the top of the booted hole for pipe A". */
function reachName(opening: ComputedOpening): string {
  return opening.hasBoot
    ? `the top of the booted hole for pipe ${openingLabel(opening)}`
    : `the top of pipe ${openingLabel(opening)}`;
}

/**
 * Error for a structure nothing can save: even with all the brick given up
 * and the sump deepened to the next 6" wall, the pipe (or a hole its boot
 * keeps centered on it) is higher than the bottom of the top slab.
 */
function pipeDoesNotFitError(
  reach: { feet: number; opening: ComputedOpening },
  slabBottomNoBrickFeet: number,
): string {
  const overFeet = reach.feet - slabBottomNoBrickFeet;
  const name = reachName(reach.opening);
  const subject = `${name.charAt(0).toUpperCase()}${name.slice(1)} (${feet2(reach.feet)}')`;
  const slab = `the bottom of the top slab with no brick (${feet2(slabBottomNoBrickFeet)}')`;
  if (overFeet <= FEET_ROUNDING_SLACK) {
    // A booted hole is drilled on a whole inch above the floor, and the
    // deeper sump moved the floor: it no longer stays under the slab.
    return `Will not work under this rim. ${subject} does not stay under ${slab} once the sump is deepened to the next 6" wall. Raise the rim or lower the pipe.`;
  }
  // Rims are typed to two places: the first one that fits.
  const raiseRimFeet = Math.ceil((overFeet - FEET_ROUNDING_SLACK) * 100) / 100;
  return `Will not work under this rim. ${subject} is ${formatInchesShort(overFeet)} above ${slab}. Raise the rim ${raiseRimFeet.toFixed(2)}' or lower the pipe.`;
}

/**
 * A hole with no boot that would run out of the top of the wall, drilled
 * lower instead: its top at the top of the wall, on a whole inch above the
 * floor as the sheet prints it. Null when the hole is taller than the wall.
 */
function slideOpeningUnderWall(
  opening: ComputedOpening,
  floorElevation: number,
  wallHeightFeet: number,
): ComputedOpening | null {
  const holeInches = opening.holeDiameterInches ?? opening.pipeSizeInches ?? 0;
  const wallInches = wallHeightFeet * 12;
  if (holeInches > wallInches + 1e-6) {
    return null;
  }
  // Whole inches above the floor, never past the top of the wall; the exact
  // spot when a whole inch would leave the pipe sticking out of the hole.
  let riseInches = Math.floor(wallInches - holeInches + 1e-6);
  if (
    opening.topOfPipeFeet != null &&
    floorElevation + inchesToFeet(riseInches + holeInches) <
      opening.topOfPipeFeet - EPSILON
  ) {
    riseInches = wallInches - holeInches;
  }
  const bottomOfOpeningFeet = round4(floorElevation + inchesToFeet(riseInches));
  return {
    ...opening,
    bottomOfOpeningFeet,
    topOfOpeningFeet: round4(bottomOfOpeningFeet + inchesToFeet(holeInches)),
    baseTopToOpeningBottomInches: computeBaseTopToOpeningBottomInches(
      bottomOfOpeningFeet,
      floorElevation,
    ),
  };
}

/**
 * Picks the one opening that is the outlet (drawn as the template's up
 * arrow, angle 0). It is the lowest invert; when several openings share the
 * lowest elevation, the first of them with no angle or angle 0 wins, else the
 * first in order. Exactly one index comes back (or -1 with no inverts), so
 * two pipes at the same elevation never both collapse onto the outlet
 * callout and lose their own arrow.
 */
export function findLowInvertOpeningIndex(
  openings: ReadonlyArray<{
    invertElevation: number | null;
    angleDegrees?: number | null;
  }>,
): number {
  let lowInvert: number | null = null;
  for (const opening of openings) {
    if (
      opening.invertElevation != null &&
      (lowInvert == null || opening.invertElevation < lowInvert)
    ) {
      lowInvert = opening.invertElevation;
    }
  }
  if (lowInvert == null) {
    return -1;
  }
  const tied = openings
    .map((opening, index) => ({ opening, index }))
    .filter(
      ({ opening }) =>
        opening.invertElevation != null &&
        Math.abs(opening.invertElevation - lowInvert) < EPSILON,
    );
  const upward = tied.find(
    ({ opening }) =>
      opening.angleDegrees == null || Math.abs(opening.angleDegrees) < EPSILON,
  );
  return (upward ?? tied[0]).index;
}

function resolveOpenings(
  openings: DrillSheetOpeningInput[],
  catalog: PipeOpeningSizeEntry[],
  templateConnectionType: PipeConnectionType,
): ComputedOpening[] {
  const lowInvertIndex = findLowInvertOpeningIndex(openings);

  return openings.map((opening, index) => {
    const connectionType =
      opening.connectionType ?? templateConnectionType;
    const wantsBoot = connectionType === "KOR_N_SEAL";
    const match = lookupPipeOpeningSize(
      catalog,
      opening.pipeMaterial,
      opening.pipeSizeInches,
      wantsBoot,
    );
    return {
      ...opening,
      connectionType,
      holeDiameterInches: match?.holeDiameterInches ?? null,
      bootModel: match?.bootModel ?? null,
      pricePerBoot: match?.pricePerBoot ?? null,
      hasBoot: match?.hasBoot ?? wantsBoot,
      pipeWallThicknessInches: match?.pipeWallThicknessInches ?? null,
      isLowInvert: index === lowInvertIndex,
      topOfPipeFeet: null,
      bottomOfOpeningFeet: null,
      topOfOpeningFeet: null,
      baseTopToOpeningBottomInches: null,
      containingSectionRole: null,
      sectionBottomToOpeningBottomInches: null,
    };
  });
}

/**
 * Marks each opening with the section its hole penetrates and the drilling
 * offset from that section's bottom ("@ +N" on the sheet; the base measures
 * from the floor). Pure and reusable by the DB detail mapper.
 */
export function annotateOpeningSections(
  openings: ComputedOpening[],
  sections: ComputedSection[],
  floorElevation: number | null,
): ComputedOpening[] {
  if (floorElevation == null || sections.length === 0) {
    return openings;
  }

  const riserCount = sections.filter((s) => s.role === "RISER").length;
  const bounds: {
    role: SectionRole;
    lo: number;
    hi: number;
    riserNumber: number | null;
  }[] = [];
  let cursor = floorElevation;
  let risersSoFar = 0;
  for (const section of sections) {
    if (section.role === "RISER") {
      risersSoFar += 1;
    }
    bounds.push({
      role: section.role,
      lo: cursor,
      hi: round4(cursor + section.heightFeet),
      riserNumber:
        section.role === "RISER" && riserCount > 1 ? risersSoFar : null,
    });
    cursor = round4(cursor + section.heightFeet);
  }

  return openings.map((opening) => {
    if (opening.bottomOfOpeningFeet == null) {
      return opening;
    }
    const bottom = opening.bottomOfOpeningFeet;
    const top = opening.topOfOpeningFeet ?? bottom;
    const holder =
      bounds.find(
        (b) => bottom >= b.lo - EPSILON && top <= b.hi + EPSILON,
      ) ??
      bounds.find((b) => bottom >= b.lo - EPSILON && bottom < b.hi - EPSILON) ??
      null;
    if (!holder) {
      return opening;
    }
    return {
      ...opening,
      containingSectionRole: holder.role,
      containingRiserNumber: holder.riserNumber,
      sectionBottomToOpeningBottomInches: Math.round(
        (bottom - holder.lo) * 12,
      ),
    };
  });
}

/** Standard reinforced precast concrete unit weight. */
export const CONCRETE_DENSITY_LB_PER_CUFT = 150;

export type ComputedWeights = {
  sectionWeightsLb: number[] | null;
  topSlabWeightLb: number | null;
  totalWeightLb: number | null;
};

const NO_WEIGHTS: ComputedWeights = {
  sectionWeightsLb: null,
  topSlabWeightLb: null,
  totalWeightLb: null,
};

/**
 * Piece weights from the mold geometry: rings for wall sections (the base
 * piece adds the monolithic floor slab disc), a disc for the top slab, and
 * each opening deducted from its containing piece as a flat-wall core
 * (π/4 × holeØ² × wall). Simplifications, all small: the top slab counts as
 * a full disc (no casting-access deduction), joint keys and sump are
 * ignored, and the brick course is masonry so it never counts.
 */
export function computeWeights(
  sections: ComputedSection[],
  openings: ComputedOpening[],
  diameter: DiameterConfig,
  template: TemplateConfig,
  topSlabThicknessFeet: number,
  floorElevation: number | null,
): ComputedWeights {
  const wallInches = diameter.wallThicknessInches;
  if (wallInches == null || wallInches <= 0 || sections.length === 0) {
    return NO_WEIGHTS;
  }

  const wallFeet = wallInches / 12;
  const insideDiameter = diameter.insideDiameterFeet;
  const outsideDiameter = insideDiameter + 2 * wallFeet;
  const ringAreaSqFt =
    (Math.PI / 4) * (outsideDiameter ** 2 - insideDiameter ** 2);
  const discAreaSqFt = (Math.PI / 4) * outsideDiameter ** 2;
  const baseSlabFeet = inchesToFeet(template.baseSlabThicknessInches);

  const sectionWeights = sections.map((section) => {
    let volume = ringAreaSqFt * section.heightFeet;
    if (section.role === "BASE") {
      volume += discAreaSqFt * baseSlabFeet;
    }
    return volume * CONCRETE_DENSITY_LB_PER_CUFT;
  });

  // Same elevation bands annotateOpeningSections uses, but by index so a
  // hole comes out of the right piece. Unlocatable holes come out of the
  // base piece — the total stays right either way.
  const bounds: { lo: number; hi: number }[] = [];
  let cursor = floorElevation ?? 0;
  for (const section of sections) {
    bounds.push({ lo: cursor, hi: round4(cursor + section.heightFeet) });
    cursor = round4(cursor + section.heightFeet);
  }
  for (const opening of openings) {
    if (opening.holeDiameterInches == null) {
      continue;
    }
    const holeFeet = opening.holeDiameterInches / 12;
    const deductionLb =
      (Math.PI / 4) * holeFeet ** 2 * wallFeet * CONCRETE_DENSITY_LB_PER_CUFT;
    let index = 0;
    if (floorElevation != null && opening.bottomOfOpeningFeet != null) {
      const bottom = opening.bottomOfOpeningFeet;
      const top = opening.topOfOpeningFeet ?? bottom;
      const exact = bounds.findIndex(
        (b) => bottom >= b.lo - EPSILON && top <= b.hi + EPSILON,
      );
      const partial = bounds.findIndex(
        (b) => bottom >= b.lo - EPSILON && bottom < b.hi - EPSILON,
      );
      index = exact >= 0 ? exact : partial >= 0 ? partial : 0;
    }
    sectionWeights[index] -= deductionLb;
  }

  const sectionWeightsLb = sectionWeights.map((weight) =>
    Math.max(0, Math.round(weight)),
  );
  const topSlabWeightLb = Math.round(
    discAreaSqFt * topSlabThicknessFeet * CONCRETE_DENSITY_LB_PER_CUFT,
  );
  return {
    sectionWeightsLb,
    topSlabWeightLb,
    totalWeightLb:
      sectionWeightsLb.reduce((sum, weight) => sum + weight, 0) +
      topSlabWeightLb,
  };
}

export function getTopOfBottomSlabElevation(
  lowInvertElevation: number | null,
  sumpFeet: number,
): number | null {
  if (lowInvertElevation == null) {
    return null;
  }
  // Matches "Top of Bottom Slab (Floor)" in getStructureElevations.
  return round4(lowInvertElevation - sumpFeet);
}

export function computeBaseTopToOpeningBottomInches(
  bottomOfOpeningFeet: number | null,
  topOfBottomSlabFeet: number | null,
): number | null {
  if (bottomOfOpeningFeet == null || topOfBottomSlabFeet == null) {
    return null;
  }
  return Math.round((bottomOfOpeningFeet - topOfBottomSlabFeet) * 12);
}

function computeOpeningGeometry(
  opening: ComputedOpening,
  sumpFeet: number,
  topOfBottomSlabFeet: number | null,
): ComputedOpening {
  if (opening.invertElevation == null) {
    return opening;
  }
  const pipeSize = opening.pipeSizeInches ?? 0;
  const holeSize = opening.holeDiameterInches ?? pipeSize;
  const pipeWallFt = inchesToFeet(opening.pipeWallThicknessInches ?? 0);

  // Outside top of pipe: invert (inside bottom) + inside diameter + one wall.
  const topOfPipeFeet = round4(
    opening.invertElevation + inchesToFeet(pipeSize) + pipeWallFt,
  );
  // Hole centered on the pipe: hole center = invert + ID/2.
  const holeCenter = opening.invertElevation + inchesToFeet(pipeSize / 2);
  const bottomOfOpeningFeet = round4(holeCenter - inchesToFeet(holeSize / 2));
  const topOfOpeningFeet = round4(holeCenter + inchesToFeet(holeSize / 2));

  let baseTopToOpeningBottomInches: number | null = null;
  if (topOfBottomSlabFeet != null) {
    baseTopToOpeningBottomInches = computeBaseTopToOpeningBottomInches(
      bottomOfOpeningFeet,
      topOfBottomSlabFeet,
    );
  }

  return {
    ...opening,
    topOfPipeFeet,
    bottomOfOpeningFeet,
    topOfOpeningFeet,
    baseTopToOpeningBottomInches,
  };
}

/** Whether the mold forms a key at all (keyless molds: grease traps). */
export function moldHasKey(diameter: Pick<DiameterConfig, "hasKey">): boolean {
  return diameter.hasKey !== false;
}

/** Key height the calc uses: zero on a keyless mold, whatever is stored. */
function effectiveKeyHeightFeet(diameter: DiameterConfig): number {
  return moldHasKey(diameter) ? diameter.keyHeightFeet : 0;
}

function getTopSlabThicknessFeet(
  template: TemplateConfig,
  diameter: DiameterConfig,
  hasKey: boolean,
): number {
  const full = inchesToFeet(template.topSlabThicknessInches);
  if (hasKey) {
    return round4(full);
  }
  // A keyed mold's slab loses its key; a keyless mold's slab was always
  // flat, so the template thickness stands as entered.
  return round4(Math.max(full - effectiveKeyHeightFeet(diameter), 0));
}

/**
 * Where the shop drills a hole. The sheet gives the bottom of an opening in
 * whole inches above the bottom of its section (`@ +2"`), and sections stack
 * from the floor in 6" steps, so the drilled hole sits on a whole inch above
 * the floor: up to half an inch off the pipe-centered elevation in
 * `bottomOfOpeningFeet`. The clearance checks judge this span, so they agree
 * with the number the sheet prints.
 */
export function drilledOpeningSpanFeet(
  opening: Pick<
    ComputedOpening,
    "bottomOfOpeningFeet" | "holeDiameterInches" | "pipeSizeInches"
  >,
  floorElevation: number,
): { lo: number; hi: number } | null {
  if (opening.bottomOfOpeningFeet == null) {
    return null;
  }
  // The same rounding as the printed rise (computeBaseTopToOpeningBottomInches).
  const riseInches = Math.round(
    (opening.bottomOfOpeningFeet - floorElevation) * 12,
  );
  const holeInches = opening.holeDiameterInches ?? opening.pipeSizeInches ?? 0;
  const lo = floorElevation + inchesToFeet(riseInches);
  return { lo, hi: lo + inchesToFeet(holeInches) };
}

/** Top of the highest hole as drilled (see drilledOpeningSpanFeet). */
function highestOpeningTop(
  openings: ComputedOpening[],
  floorElevation: number,
): number | null {
  let highest: number | null = null;
  for (const opening of openings) {
    const span = drilledOpeningSpanFeet(opening, floorElevation);
    if (span != null && (highest == null || span.hi > highest)) {
      highest = span.hi;
    }
  }
  return highest;
}

/** Top of precast wall elevation (below top slab). */
function wallTopElevation(
  floorElevation: number,
  wallHeightFeet: number,
): number {
  return round4(floorElevation + wallHeightFeet);
}

// ---------------------------------------------------------------------------
// Section solver
//
// Splits the wall height into base + riser pours and decides which joints are
// keyed, respecting:
//   - mold max heights (per diameter, from Settings)
//   - base pours in 6" increments; riser pours in 12" increments
//     (6" riser increments only as a last resort)
//   - booted openings: hole fixed (pipe centered, then on the whole inch
//     the sheet prints), and its top/bottom must clear every joint zone by
//     the template minimums (default 4"). A keyed joint's zone is one key
//     height tall, from the outside joint plane up.
//   - no-boot openings: no clearance minimums, and the hole may slide around
//     the pipe (pipe anywhere inside the hole) — but the hole must still fit
//     within a single section, outside any key zone.
//   - risers containing a hole need 6" of wall above-or-below it (bases are
//     monolithic with the slab and exempt).
//   - joints must mate: keyed-to-keyed or plain-to-plain, so key choice is
//     per joint. Remedy order for conflicts: re-split first, then remove the
//     key at the conflicting joint, then error.
// ---------------------------------------------------------------------------

/** Structural minimum riser wall above-or-below a contained hole (6"). */
const RISER_HOLE_CLEARANCE_FEET = 0.5;
const STANDARD_RISER_STEP_FEET = 1;
const LAST_RESORT_RISER_STEP_FEET = 0.5;
const BASE_STEP_FEET = 0.5;

type SolverHole = {
  label: string;
  hasBoot: boolean;
  holeDiaFeet: number;
  /** Fixed hole span (booted: pipe centered in the hole, as drilled). */
  fixedSpan: { lo: number; hi: number } | null;
  /** Pipe OD span (no-boot: hole may slide around the pipe). */
  pipeSpan: { lo: number; hi: number } | null;
};

function buildSolverHoles(
  openings: ComputedOpening[],
  floorElevation: number,
): SolverHole[] {
  const holes: SolverHole[] = [];
  for (const opening of openings) {
    if (
      opening.invertElevation == null ||
      opening.holeDiameterInches == null
    ) {
      continue;
    }
    const holeDiaFeet = inchesToFeet(opening.holeDiameterInches);
    const idFeet = inchesToFeet(opening.pipeSizeInches ?? 0);
    const wallFeet = inchesToFeet(opening.pipeWallThicknessInches ?? 0);
    const label = opening.label?.trim() || "?";
    if (opening.hasBoot) {
      // The hole as drilled: on the whole inch the sheet prints, not at the
      // exact pipe-centered elevation.
      const center = opening.invertElevation + idFeet / 2;
      const fixedSpan = drilledOpeningSpanFeet(
        {
          ...opening,
          bottomOfOpeningFeet:
            opening.bottomOfOpeningFeet ?? round4(center - holeDiaFeet / 2),
        },
        floorElevation,
      );
      holes.push({
        label,
        hasBoot: true,
        holeDiaFeet,
        fixedSpan,
        pipeSpan: null,
      });
    } else {
      holes.push({
        label,
        hasBoot: false,
        holeDiaFeet,
        fixedSpan: null,
        pipeSpan: {
          lo: opening.invertElevation - wallFeet,
          hi: opening.invertElevation + idFeet + wallFeet,
        },
      });
    }
  }
  return holes;
}

type SegmentContext = {
  keyHeightFeet: number;
  marginTopFeet: number;
  marginBottomFeet: number;
  /** Top of the wall (the top slab joint) and the margin kept under it. */
  wallTopFeet: number;
  wallTopMarginFeet: number;
  holes: SolverHole[];
};

/**
 * Whether a pour spanning [segLo, segHi] is valid. `lowerKeyed` is the key
 * state of the joint below (null = floor below, i.e. the base pour).
 */
function segmentAllows(
  segLo: number,
  segHi: number,
  role: SectionRole,
  lowerKeyed: boolean | null,
  ctx: SegmentContext,
): boolean {
  const keyInset =
    lowerKeyed == null ? 0 : lowerKeyed ? ctx.keyHeightFeet : 0;
  const clearLo = segLo + keyInset;
  const clearHi = segHi;

  for (const hole of ctx.holes) {
    const span = hole.fixedSpan ?? hole.pipeSpan;
    if (!span) {
      continue;
    }
    // Only holes that vertically overlap this segment are relevant.
    if (span.hi <= segLo + EPSILON || span.lo >= segHi - EPSILON) {
      continue;
    }

    if (hole.fixedSpan) {
      // Booted: fixed hole must clear the joint zone below (plus margin) and
      // the joint above (margin). The floor is not a joint — no lower margin.
      const loBound =
        clearLo + (lowerKeyed == null ? 0 : ctx.marginBottomFeet);
      const hiBound =
        clearHi -
        (segHi >= ctx.wallTopFeet - EPSILON
          ? ctx.wallTopMarginFeet
          : ctx.marginTopFeet);
      if (
        hole.fixedSpan.lo < loBound - EPSILON ||
        hole.fixedSpan.hi > hiBound + EPSILON
      ) {
        return false;
      }
    } else if (hole.pipeSpan) {
      // No-boot: some hole placement containing the pipe must fit in the
      // clear interval (no margins).
      const placeMin = Math.max(clearLo, hole.pipeSpan.hi - hole.holeDiaFeet);
      const placeMax = Math.min(
        hole.pipeSpan.lo,
        clearHi - hole.holeDiaFeet,
      );
      // Elevations are kept to four places of a foot: a pipe drawn at the
      // very top of its hole must not fail on that rounding.
      if (placeMin > placeMax + FEET_ROUNDING_SLACK) {
        return false;
      }
    }

    if (
      role === "RISER" &&
      segHi - segLo < hole.holeDiaFeet + RISER_HOLE_CLEARANCE_FEET - EPSILON
    ) {
      return false;
    }
  }
  return true;
}

type RiserPlan = {
  /** Riser heights bottom-to-top. */
  heights: number[];
  /** Key state of the joint at the bottom of each riser (index-aligned). */
  jointKeys: boolean[];
  keyRemovals: number;
};

/**
 * DP over cut positions: split [bTop, top] into risers of `step` increments
 * (each ≤ maxRiser), minimizing section count, then key removals. Joints are
 * keyed by default; when `allowUnkey` is set, a joint may be unkeyed to
 * clear a conflict.
 */
function planRisers(
  bTop: number,
  top: number,
  step: number,
  maxRiserFeet: number,
  allowUnkey: boolean,
  ctx: SegmentContext,
): RiserPlan | null {
  const total = round4(top - bTop);
  const count = Math.round(total / step);
  if (Math.abs(count * step - total) > 1e-4 || count <= 0) {
    return null;
  }
  const maxParts = Math.max(1, Math.floor(maxRiserFeet / step + EPSILON));

  type State = { cost: [number, number]; nextIdx: number; keyed: boolean } | null;
  // best[i][k]: from grid index i (joint keyed-state k at position i) to top.
  const memo = new Map<string, State>();

  const posAt = (idx: number) => round4(bTop + idx * step);

  const solve = (idx: number, lowerKeyed: boolean): State => {
    const memoKey = `${idx}|${lowerKeyed ? 1 : 0}`;
    if (memo.has(memoKey)) {
      return memo.get(memoKey) ?? null;
    }
    memo.set(memoKey, null);

    let best: State = null;
    // Prefer taller lower risers: try the largest jump first.
    for (
      let parts = Math.min(maxParts, count - idx);
      parts >= 1;
      parts -= 1
    ) {
      const nextIdx = idx + parts;
      const segLo = posAt(idx);
      const segHi = posAt(nextIdx);
      if (!segmentAllows(segLo, segHi, "RISER", lowerKeyed, ctx)) {
        continue;
      }
      if (nextIdx === count) {
        const candidate: State = { cost: [1, 0], nextIdx, keyed: true };
        if (best == null || compareCost(candidate.cost, best.cost) < 0) {
          best = candidate;
        }
        continue;
      }
      for (const keyed of allowUnkey ? [true, false] : [true]) {
        const rest = solve(nextIdx, keyed);
        if (!rest) {
          continue;
        }
        const cost: [number, number] = [
          1 + rest.cost[0],
          (keyed ? 0 : 1) + rest.cost[1],
        ];
        if (best == null || compareCost(cost, best.cost) < 0) {
          best = { cost, nextIdx, keyed };
        }
      }
    }
    memo.set(memoKey, best);
    return best;
  };

  const tryBottomKeyed = (bottomKeyed: boolean): RiserPlan | null => {
    const start = solve(0, bottomKeyed);
    if (!start) {
      return null;
    }
    const heights: number[] = [];
    const jointKeys: boolean[] = [bottomKeyed];
    let idx = 0;
    let keyed = bottomKeyed;
    let removals = bottomKeyed ? 0 : 1;
    for (;;) {
      const state = solve(idx, keyed);
      if (!state) {
        return null;
      }
      heights.push(round4((state.nextIdx - idx) * step));
      if (state.nextIdx === count) {
        break;
      }
      jointKeys.push(state.keyed);
      if (!state.keyed) {
        removals += 1;
      }
      idx = state.nextIdx;
      keyed = state.keyed;
    }
    return { heights, jointKeys, keyRemovals: removals };
  };

  const keyedPlan = tryBottomKeyed(true);
  if (keyedPlan || !allowUnkey) {
    return keyedPlan;
  }
  return tryBottomKeyed(false);
}

function compareCost(a: [number, number], b: [number, number]): number {
  if (a[0] !== b[0]) {
    return a[0] - b[0];
  }
  return a[1] - b[1];
}

export type SelectSectionsResult = {
  sections: ComputedSection[];
  warnings: string[];
  errorMessage: string | null;
};

/** Greedy split with all keys, used when there is no elevation context. */
function greedySections(
  wallHeightFeet: number,
  maxBase: number,
  maxRiser: number,
): ComputedSection[] {
  const sections: ComputedSection[] = [];
  const baseHeight = Math.min(wallHeightFeet, maxBase);
  let remaining = round4(wallHeightFeet - baseHeight);
  if (baseHeight > EPSILON) {
    sections.push({
      role: "BASE",
      heightFeet: round4(baseHeight),
      hasBottomKey: false,
      hasTopKey: true,
    });
  }
  while (remaining > EPSILON) {
    const riserHeight = Math.min(remaining, maxRiser);
    sections.push({
      role: "RISER",
      heightFeet: round4(riserHeight),
      hasBottomKey: true,
      hasTopKey: true,
    });
    remaining = round4(remaining - riserHeight);
  }
  return sections;
}

/**
 * Split wall height into base + riser sections and choose joint keys.
 * Remedy order for booted-opening conflicts: re-split, then unkey the
 * conflicting joint, then 6" riser increments, then error.
 */
export function selectSections(
  wallHeightFeet: number,
  diameter: DiameterConfig,
  template: TemplateConfig,
  floorElevation: number | null,
  openings: ComputedOpening[],
  /**
   * Wall kept over a hole under the top slab, when the sheet has accepted
   * less than the template's minimum there. Joints between sections keep
   * the template's minimum.
   */
  wallTopMarginFeet?: number,
): SelectSectionsResult {
  if (moldHasKey(diameter)) {
    return solveSections(
      wallHeightFeet,
      diameter,
      template,
      floorElevation,
      openings,
      wallTopMarginFeet,
    );
  }
  // Keyless mold: solve with zero-height key zones (so no joint ever needs
  // its key "removed"), then mark every joint plain.
  const solved = solveSections(
    wallHeightFeet,
    { ...diameter, keyHeightFeet: 0 },
    template,
    floorElevation,
    openings,
    wallTopMarginFeet,
  );
  return {
    ...solved,
    sections: solved.sections.map((section) => ({
      ...section,
      hasBottomKey: false,
      hasTopKey: false,
    })),
    errorMessage: solved.errorMessage
      ? "No base/riser combination clears every pipe opening. Check opening inverts, hole sizes, and mold heights."
      : null,
  };
}

function solveSections(
  wallHeightFeet: number,
  diameter: DiameterConfig,
  template: TemplateConfig,
  floorElevation: number | null,
  openings: ComputedOpening[],
  wallTopMarginFeet?: number,
): SelectSectionsResult {
  const warnings: string[] = [];
  if (wallHeightFeet <= EPSILON) {
    return { sections: [], warnings, errorMessage: null };
  }

  const maxBase = diameter.maxBaseHeightFeet;
  const maxRiser = diameter.maxRiserHeightFeet;

  if (floorElevation == null) {
    return {
      sections: greedySections(wallHeightFeet, maxBase, maxRiser),
      warnings,
      errorMessage: null,
    };
  }

  const top = round4(floorElevation + wallHeightFeet);
  const marginTopFeet = inchesToFeet(template.openingToJointMinTopInches);
  const ctx: SegmentContext = {
    keyHeightFeet: diameter.keyHeightFeet,
    marginTopFeet,
    marginBottomFeet: inchesToFeet(template.openingToJointMinBottomInches),
    wallTopFeet: top,
    wallTopMarginFeet: wallTopMarginFeet ?? marginTopFeet,
    holes: buildSolverHoles(openings, floorElevation),
  };

  // Candidate base heights, largest first (fewest sections preferred).
  const baseCandidates: number[] = [];
  const largestBase = round4(
    Math.floor(Math.min(wallHeightFeet, maxBase) / BASE_STEP_FEET + EPSILON) *
      BASE_STEP_FEET,
  );
  for (
    let b = largestBase;
    b >= BASE_STEP_FEET - EPSILON;
    b = round4(b - BASE_STEP_FEET)
  ) {
    baseCandidates.push(b);
  }

  type Attempt = { riserStep: number; allowUnkey: boolean };
  const attempts: Attempt[] = [
    { riserStep: STANDARD_RISER_STEP_FEET, allowUnkey: false },
    { riserStep: STANDARD_RISER_STEP_FEET, allowUnkey: true },
    { riserStep: LAST_RESORT_RISER_STEP_FEET, allowUnkey: false },
    { riserStep: LAST_RESORT_RISER_STEP_FEET, allowUnkey: true },
  ];

  for (const attempt of attempts) {
    let best:
      | { sections: ComputedSection[]; keyRemovals: number; sectionCount: number }
      | null = null;

    for (const baseHeight of baseCandidates) {
      const bTop = round4(floorElevation + baseHeight);
      const riserTotal = round4(wallHeightFeet - baseHeight);

      if (riserTotal <= EPSILON) {
        // Base-only solution: top joint is the top-slab joint.
        if (
          segmentAllows(floorElevation, top, "BASE", null, ctx)
        ) {
          const sections: ComputedSection[] = [
            {
              role: "BASE",
              heightFeet: round4(baseHeight),
              hasBottomKey: false,
              hasTopKey: true,
            },
          ];
          if (best == null || 1 < best.sectionCount) {
            best = { sections, keyRemovals: 0, sectionCount: 1 };
          }
        }
        continue;
      }

      if (!segmentAllows(floorElevation, bTop, "BASE", null, ctx)) {
        continue;
      }

      const plan = planRisers(
        bTop,
        top,
        attempt.riserStep,
        maxRiser,
        attempt.allowUnkey,
        ctx,
      );
      if (!plan) {
        continue;
      }

      const sections: ComputedSection[] = [
        {
          role: "BASE",
          heightFeet: round4(baseHeight),
          hasBottomKey: false,
          hasTopKey: plan.jointKeys[0] ?? true,
        },
      ];
      plan.heights.forEach((height, index) => {
        sections.push({
          role: "RISER",
          heightFeet: height,
          hasBottomKey: plan.jointKeys[index] ?? true,
          hasTopKey: plan.jointKeys[index + 1] ?? true,
        });
      });

      const candidate = {
        sections,
        keyRemovals: plan.keyRemovals,
        sectionCount: sections.length,
      };
      if (
        best == null ||
        candidate.sectionCount < best.sectionCount ||
        (candidate.sectionCount === best.sectionCount &&
          candidate.keyRemovals < best.keyRemovals)
      ) {
        best = candidate;
      }
    }

    if (best) {
      if (best.keyRemovals > 0) {
        const unkeyed: string[] = [];
        let cumulative = floorElevation;
        for (let i = 0; i < best.sections.length - 1; i += 1) {
          cumulative = round4(cumulative + best.sections[i].heightFeet);
          if (!best.sections[i].hasTopKey) {
            unkeyed.push(`${cumulative.toFixed(2)}'`);
          }
        }
        warnings.push(
          `Key removed at joint${unkeyed.length === 1 ? "" : "s"} ${unkeyed.join(", ")} to clear a pipe opening.`,
        );
      }
      if (attempt.riserStep === LAST_RESORT_RISER_STEP_FEET) {
        warnings.push(
          'Riser heights use 6" increments (last resort) to clear pipe openings.',
        );
      }
      return { sections: best.sections, warnings, errorMessage: null };
    }
  }

  // Remedy (c): nothing fits — report and fall back to the greedy split so
  // the sheet still renders something reviewable.
  return {
    sections: greedySections(wallHeightFeet, maxBase, maxRiser),
    warnings,
    errorMessage:
      "No base/riser combination clears every pipe opening, even after removing keys. Check opening inverts, hole sizes, and mold heights.",
  };
}

/**
 * The feet of wall a round structure is billed for: its wall height, or the
 * template's minimum billed height when the wall is shorter. The same rule
 * as a rectangular structure's (computeRectPricing): the note that the
 * minimum applied is only raised once a wall height has been worked out.
 */
export function billedWallHeightFeet(
  wallHeightFeet: number,
  minPricingHeightFeet: number | null | undefined,
): { billedHeightFeet: number; minPricingApplied: boolean } {
  const minimum =
    minPricingHeightFeet != null && Number.isFinite(minPricingHeightFeet)
      ? minPricingHeightFeet
      : 0;
  const billedHeightFeet = Math.max(wallHeightFeet, minimum);
  return {
    billedHeightFeet,
    minPricingApplied:
      wallHeightFeet > EPSILON && billedHeightFeet > wallHeightFeet + EPSILON,
  };
}

function computePricing(
  wallHeightFeet: number,
  template: Pick<
    TemplateConfig,
    "wallPricePerFoot" | "basePrice" | "minPricingHeightFeet"
  >,
  openings: ComputedOpening[],
): {
  wallPrice: number;
  bootsPrice: number;
  totalPrice: number;
  minPricingApplied: boolean;
} {
  const { billedHeightFeet, minPricingApplied } = billedWallHeightFeet(
    wallHeightFeet,
    template.minPricingHeightFeet,
  );
  const wallPrice = round2(
    template.basePrice + billedHeightFeet * template.wallPricePerFoot,
  );
  // Only a boot is charged for. An opening with no boot costs nothing, also
  // when its catalog row still carries a price from before that rule.
  let bootsPrice = 0;
  for (const opening of openings) {
    if (
      opening.connectionType === "KOR_N_SEAL" &&
      opening.hasBoot &&
      opening.pricePerBoot != null
    ) {
      bootsPrice += opening.pricePerBoot;
    }
  }
  bootsPrice = round2(bootsPrice);
  return {
    wallPrice,
    bootsPrice,
    totalPrice: round2(wallPrice + bootsPrice),
    minPricingApplied,
  };
}

/**
 * Computes a full drill sheet from rim/invert inputs.
 */
export function computeDrillSheet(input: DrillSheetInput): DrillSheetResult {
  return computeDrillSheetWithSump(input, 0);
}

/**
 * The calculation, with the sump `deepenSumpFeet` deeper than the template
 * or the lowest pipe makes it. Only the calculation itself asks for that,
 * once: when the pipe fits under the top slab with no brick but under no 6"
 * wall, it runs again with the floor lowered to the next 6" wall.
 */
function computeDrillSheetWithSump(
  input: DrillSheetInput,
  deepenSumpFeet: number,
): DrillSheetResult {
  const warnings: string[] = [];
  const template = input.template;
  const diameter = input.diameter;
  const castingHeightFeet = input.castingHeightFeet ?? 0;

  let openings = resolveOpenings(
    input.openings,
    input.pipeOpeningSizes,
    template.connectionType,
  );

  const lowInvertOpening = openings.find((o) => o.isLowInvert);
  const lowInvertElevation = lowInvertOpening?.invertElevation ?? null;

  for (const opening of openings) {
    if (
      opening.pipeSizeInches != null &&
      opening.pipeMaterial &&
      opening.holeDiameterInches == null
    ) {
      warnings.push(
        `No pipe opening size configured for ${opening.pipeSizeInches}" ${opening.pipeMaterial}.`,
      );
    }
  }

  let sumpFeet = 0;
  if (template.sumpMode === "FIXED" && template.sumpFixedInches != null) {
    sumpFeet = round4(inchesToFeet(template.sumpFixedInches));
  } else if (lowInvertOpening) {
    sumpFeet = computeDefaultSumpFeet(
      lowInvertOpening.holeDiameterInches,
      lowInvertOpening.pipeSizeInches,
    );
  }

  sumpFeet = round4(sumpFeet + deepenSumpFeet);

  const invertToTopFeet = computeInvertToTopFeet(
    input.rimElevation,
    lowInvertElevation,
  );

  const minBrickFeet = inchesToFeet(template.minimumBrickInches);
  const wallHeightAdjustInches = normalizeWallHeightAdjustInches(
    input.wallHeightAdjustInches,
  );

  const spaceUnderCasting = (hasKey: boolean) => {
    const topSlabThicknessFeet = getTopSlabThicknessFeet(
      template,
      diameter,
      hasKey,
    );
    const rawAvailableFeet =
      invertToTopFeet == null
        ? null
        : round4(
            invertToTopFeet -
              castingHeightFeet -
              topSlabThicknessFeet +
              sumpFeet,
          );
    return { hasKey, topSlabThicknessFeet, rawAvailableFeet };
  };

  /**
   * Wall and brick for one key choice: the automatic wall (6" steps, brick
   * kept at the minimum), then the change made by hand. `raiseToFeet` is a
   * taller automatic wall, taken out of the brick, for a pipe opening the
   * usual wall would leave sticking out of the top.
   */
  const computeHeights = (hasKey: boolean, raiseToFeet: number | null = null) => {
    const space = spaceUnderCasting(hasKey);
    if (space.rawAvailableFeet == null) {
      return { ...space, wallHeightFeet: 0, brickFeet: 0, shortByFeet: 0 };
    }
    const usual = computeWallHeightFeet(
      space.rawAvailableFeet,
      template.minimumBrickInches,
    );
    const automatic =
      raiseToFeet != null && raiseToFeet > usual.wallHeightFeet
        ? {
            wallHeightFeet: raiseToFeet,
            brickFeet: round4(
              Math.max(space.rawAvailableFeet - raiseToFeet, 0),
            ),
          }
        : usual;
    return {
      ...space,
      ...applyWallHeightAdjust(
        automatic,
        space.rawAvailableFeet,
        wallHeightAdjustInches,
      ),
    };
  };

  /** The same wall with another key choice; the brick takes the difference. */
  const heightsAtWall = (hasKey: boolean, wallHeightFeet: number) => {
    const space = spaceUnderCasting(hasKey);
    const leftoverFeet = round4((space.rawAvailableFeet ?? 0) - wallHeightFeet);
    return {
      ...space,
      wallHeightFeet,
      brickFeet: Math.max(leftoverFeet, 0),
      shortByFeet: leftoverFeet < -FEET_ROUNDING_SLACK ? -leftoverFeet : 0,
    };
  };

  // A keyless mold starts (and stays) without a top-slab key.
  const keyedMold = moldHasKey(diameter);
  let hasKey = keyedMold;
  let heights = computeHeights(hasKey);
  let errorMessage: string | null = null;

  const floorElevation =
    lowInvertElevation != null ? round4(lowInvertElevation - sumpFeet) : null;
  const topOfBottomSlabFeet = getTopOfBottomSlabElevation(
    lowInvertElevation,
    sumpFeet,
  );

  openings = openings.map((opening) =>
    computeOpeningGeometry(opening, sumpFeet, topOfBottomSlabFeet),
  );

  // Judged where the hole is drilled (whole inches above the floor, as the
  // sheet prints it), so a hole the sheet puts 4" under the wall top passes.
  const highestOpening =
    floorElevation != null ? highestOpeningTop(openings, floorElevation) : null;
  const minTopFt = inchesToFeet(template.openingToJointMinTopInches);

  // Set when the automatic wall was raised into the brick for an opening.
  let raisedForOpeningFeet: number | null = null;
  // Set when the hole is inside the wall with less wall over it than the
  // template's minimum, because no taller wall fits under this rim.
  let shortCoverFeet: number | null = null;
  // Set when nothing under this rim holds the highest pipe.
  let noWallFits = false;
  // Set when the error is that one: the pipe is over the top slab.
  let doesNotFitUnderRim = false;
  // Set when holes with no boot are drilled lower than centered on their
  // pipes, so they stay inside a wall that cannot go any higher.
  let holesSlideUnderWall = false;

  if (
    floorElevation != null &&
    highestOpening != null &&
    heights.rawAvailableFeet != null
  ) {
    const coverFeet = (wallHeightFeet: number) =>
      wallTopElevation(floorElevation, wallHeightFeet) - highestOpening;
    const clearsOpening = (wallHeightFeet: number) =>
      coverFeet(wallHeightFeet) >= minTopFt - EPSILON;
    // Inside the wall at all, whatever is left over it.
    const holdsOpening = (wallHeightFeet: number) =>
      coverFeet(wallHeightFeet) >= -EPSILON;
    const sixInchStepAtOrAbove = (feet: number) =>
      round4(Math.ceil(feet / SIX_INCHES_FEET - EPSILON) * SIX_INCHES_FEET);

    if (clearsOpening(heights.wallHeightFeet)) {
      // A wall raised by hand that is too tall with the key in the top slab
      // may fit once the key is dropped: same wall, thinner slab.
      if (heights.shortByFeet > 0 && keyedMold) {
        const withoutKey = heightsAtWall(false, heights.wallHeightFeet);
        if (withoutKey.shortByFeet === 0) {
          hasKey = false;
          heights = withoutKey;
        }
      }
    } else {
      // Remedy: drop the top-slab key (no-op on a keyless mold).
      hasKey = false;
      heights = computeHeights(false);
      if (!clearsOpening(heights.wallHeightFeet)) {
        // Still short. A hole cannot run out of the top of the wall, so the
        // wall takes whatever brick it needs (down to none) to reach the
        // first 6" step that clears the hole. A change made by hand then
        // counts from that raised wall.
        const neededWallFeet = sixInchStepAtOrAbove(
          highestOpening + minTopFt - floorElevation,
        );
        const spaceFeet = heights.rawAvailableFeet ?? 0;
        const usualWallFeet = computeWallHeightFeet(
          spaceFeet,
          template.minimumBrickInches,
        ).wallHeightFeet;
        const fits = neededWallFeet <= spaceFeet + FEET_ROUNDING_SLACK;
        // The first 6" step with the whole hole inside it, clearance or not.
        const holdWallFeet = sixInchStepAtOrAbove(
          highestOpening - floorElevation,
        );
        const holdFits = holdWallFeet <= spaceFeet + FEET_ROUNDING_SLACK;
        if (fits) {
          heights = computeHeights(false, neededWallFeet);
          if (
            neededWallFeet > usualWallFeet &&
            clearsOpening(heights.wallHeightFeet)
          ) {
            raisedForOpeningFeet = neededWallFeet;
          }
        } else if (holdFits) {
          // The wall with the full clearance is too tall for this rim, and
          // a shorter one still holds the hole. Take the tallest 6" step
          // that fits (the most wall over the hole) and warn about the
          // clearance instead of refusing the structure.
          const tallestFeet = tallestWallFeet(spaceFeet);
          heights = computeHeights(false, tallestFeet);
          if (
            heights.shortByFeet === 0 &&
            holdsOpening(heights.wallHeightFeet) &&
            !clearsOpening(heights.wallHeightFeet)
          ) {
            shortCoverFeet = Math.max(coverFeet(heights.wallHeightFeet), 0);
            if (tallestFeet > usualWallFeet) {
              raisedForOpeningFeet = tallestFeet;
            }
          }
        } else {
          // No 6" wall under this rim holds the hole where it is centered
          // on its pipe. What decides whether the structure can be made is
          // the pipe: a hole with no boot is drilled lower, the pipe at the
          // top of it, and the sump goes deeper to reach the next 6" wall
          // with no brick. Only a pipe (or a booted hole) higher than the
          // bottom of the top slab with no brick cannot be made.
          const tallestFeet = tallestWallFeet(spaceFeet);
          const reach = highestReach(openings, floorElevation);
          const slabBottomNoBrickFeet = round4(floorElevation + spaceFeet);
          const reachFeet = reach?.feet ?? highestOpening;
          if (
            reachFeet <=
            wallTopElevation(floorElevation, tallestFeet) + FEET_ROUNDING_SLACK
          ) {
            // The tallest wall that fits holds the pipe. A change made by
            // hand counts from that wall.
            heights = computeHeights(false, tallestFeet);
            const wallTopFeet = wallTopElevation(
              floorElevation,
              heights.wallHeightFeet,
            );
            if (reachFeet <= wallTopFeet + FEET_ROUNDING_SLACK) {
              holesSlideUnderWall = true;
              if (tallestFeet > usualWallFeet) {
                raisedForOpeningFeet = tallestFeet;
              }
            } else if (heights.shortByFeet === 0 && reach) {
              // Only a wall lowered by hand gets here.
              const name = reachName(reach.opening);
              errorMessage = `Wall lowered ${-wallHeightAdjustInches}" by hand leaves ${name} (${feet2(reachFeet)}') above the top of the wall (${feet2(wallTopFeet)}'). Raise the wall.`;
            }
          } else if (
            deepenSumpFeet === 0 &&
            reachFeet <= slabBottomNoBrickFeet + FEET_ROUNDING_SLACK
          ) {
            // The pipe fits under the top slab with no brick, but not under
            // the tallest 6" wall. Lower the floor to the next 6" wall: the
            // sump takes what the brick cannot give.
            const deeperWallFeet = round4(tallestFeet + SIX_INCHES_FEET);
            const deepenFeet = round4(deeperWallFeet - spaceFeet);
            // (Should a booted hole, drilled on a whole inch above the new
            // floor, no longer fit, that run reports it.)
            const deeper = computeDrillSheetWithSump(input, deepenFeet);
            return {
              ...deeper,
              warnings: [
                `Sump deepened ${formatInchesShort(deepenFeet)} to ${formatInchesShort(deeper.sumpFeet)}, so a ${deeperWallFeet.toFixed(2)}' wall with no brick holds the pipe under the top slab.`,
                ...deeper.warnings,
              ],
            };
          } else {
            // Show the tallest wall that fits (the brick given up), so the
            // sheet and its elevations say how far off the structure is; a
            // change made by hand counts from that wall too.
            heights = computeHeights(false, tallestFeet);
            noWallFits = true;
            if (heights.shortByFeet === 0) {
              errorMessage = reach
                ? pipeDoesNotFitError(reach, slabBottomNoBrickFeet)
                : `Highest pipe opening top (${feet2(highestOpening)}') is above the bottom of the top slab with no brick (${feet2(slabBottomNoBrickFeet)}').`;
              doesNotFitUnderRim = true;
            }
          }
        }
        if (
          shortCoverFeet == null &&
          !holesSlideUnderWall &&
          errorMessage == null &&
          heights.shortByFeet === 0 &&
          !clearsOpening(heights.wallHeightFeet)
        ) {
          // Only a wall lowered by hand gets here.
          const wallTopNoKey = wallTopElevation(
            floorElevation,
            heights.wallHeightFeet,
          );
          errorMessage = `Highest pipe opening top (${highestOpening.toFixed(2)}') is too close to the top of the wall (${wallTopNoKey.toFixed(2)}'). Minimum clearance is ${template.openingToJointMinTopInches}".`;
        }
      }
    }

    if (holesSlideUnderWall && heights.shortByFeet === 0) {
      // Drill each hole that would run out of the wall lower, its top at the
      // top of the wall. A booted hole stays where it is; it is under the
      // wall top already, and the wall over it may be short of the minimum.
      const wallTopFeet = wallTopElevation(floorElevation, heights.wallHeightFeet);
      let bootedTopFeet: number | null = null;
      const placed: ComputedOpening[] = [];
      for (const opening of openings) {
        const span = drilledOpeningSpanFeet(opening, floorElevation);
        if (span == null) {
          placed.push(opening);
          continue;
        }
        if (opening.hasBoot) {
          bootedTopFeet = Math.max(bootedTopFeet ?? span.hi, span.hi);
          placed.push(opening);
          continue;
        }
        if (span.hi <= wallTopFeet + EPSILON) {
          placed.push(opening);
          continue;
        }
        const slid = slideOpeningUnderWall(
          opening,
          floorElevation,
          heights.wallHeightFeet,
        );
        const holeInches =
          opening.holeDiameterInches ?? opening.pipeSizeInches ?? 0;
        if (slid == null || slid.bottomOfOpeningFeet == null) {
          errorMessage ??= `The ${holeInches}" hole for pipe ${openingLabel(opening)} is taller than the ${heights.wallHeightFeet.toFixed(2)}' wall that fits under this rim. Raise the rim or lower the pipe.`;
          placed.push(opening);
          continue;
        }
        // Say the pipe is at the top of the hole only when it is (within
        // the half inch a whole-inch drill mark can leave).
        const pipeAtTop =
          opening.topOfPipeFeet != null &&
          slid.topOfOpeningFeet != null &&
          slid.topOfOpeningFeet - opening.topOfPipeFeet < inchesToFeet(0.5);
        warnings.push(
          `The ${holeInches}" hole for pipe ${openingLabel(opening)} is drilled ${formatInchesShort(span.lo - slid.bottomOfOpeningFeet)} lower than centered on the pipe, so it stays inside the wall.${pipeAtTop ? " The pipe sits at the top of the hole." : ""}`,
        );
        placed.push(slid);
      }
      openings = placed;
      if (bootedTopFeet != null) {
        const bootCoverFeet = wallTopFeet - bootedTopFeet;
        if (bootCoverFeet < minTopFt - EPSILON) {
          shortCoverFeet = Math.max(bootCoverFeet, 0);
        }
      }
    }
  }

  if (heights.shortByFeet > 0) {
    errorMessage = wallHeightAdjustError(
      wallHeightAdjustInches,
      heights.shortByFeet,
    );
  }

  const brickBelowMinimum =
    heights.brickFeet < minBrickFeet - FEET_ROUNDING_SLACK;
  if (deepenSumpFeet > 0) {
    // The note about the deeper sump already says the brick is gone.
  } else if (raisedForOpeningFeet != null && wallHeightAdjustInches === 0) {
    // The usual wall is the tallest that keeps the minimum brick, so a wall
    // raised past it is always under the minimum: one note says both.
    warnings.push(
      `Wall raised to ${raisedForOpeningFeet.toFixed(2)}' so the highest pipe opening stays inside the wall. Brick (${formatInchesShort(heights.brickFeet)}) is below the ${template.minimumBrickInches}" minimum.`,
    );
  } else if (brickBelowMinimum && wallHeightAdjustInches <= 0 && !noWallFits) {
    // A wall raised by hand is short on brick on purpose; say nothing then.
    // Nor when no wall fits: the error already says the brick is all gone.
    warnings.push(
      `Brick (${heights.brickFeet.toFixed(2)}') is below the ${minBrickFeet.toFixed(2)}' minimum.`,
    );
  }
  if (shortCoverFeet != null) {
    warnings.push(
      `Only ${formatInchesShort(shortCoverFeet)} of wall is over the highest pipe opening. The template asks for ${template.openingToJointMinTopInches}", and a taller wall does not fit under this rim.`,
    );
  }

  const {
    sections,
    warnings: sectionWarnings,
    errorMessage: sectionError,
  } = selectSections(
    heights.wallHeightFeet,
    diameter,
    template,
    floorElevation,
    openings,
    shortCoverFeet ?? undefined,
  );
  warnings.push(...sectionWarnings);
  if (sectionError && !errorMessage) {
    errorMessage = sectionError;
  }

  // The topmost section's top joint is the top-slab joint; mirror its key.
  if (sections.length > 0) {
    sections[sections.length - 1] = {
      ...sections[sections.length - 1],
      hasTopKey: hasKey,
    };
  }

  openings = annotateOpeningSections(openings, sections, floorElevation);

  if (sections.length === 0 && invertToTopFeet != null && heights.wallHeightFeet > EPSILON) {
    warnings.push("No sections could be configured for this wall height.");
  }

  const pricing = computePricing(heights.wallHeightFeet, template, openings);

  const weights = computeWeights(
    sections,
    openings,
    diameter,
    template,
    heights.topSlabThicknessFeet,
    floorElevation,
  );
  if (
    weights.totalWeightLb == null &&
    sections.length > 0 &&
    (diameter.wallThicknessInches == null ||
      diameter.wallThicknessInches <= 0)
  ) {
    warnings.push(
      "No wall thickness on this mold — weights unavailable. Set it in Settings → Structure Molds.",
    );
  }

  const baseSlabThicknessFeet = round4(
    inchesToFeet(template.baseSlabThicknessInches),
  );

  const totalHeightFeet =
    invertToTopFeet != null
      ? round4(
          heights.wallHeightFeet +
            heights.topSlabThicknessFeet +
            castingHeightFeet +
            inchesToFeet(template.baseSlabThicknessInches),
        )
      : null;

  return {
    rimElevation: input.rimElevation,
    lowInvertElevation,
    invertToTopFeet,
    castingHeightFeet: round4(castingHeightFeet),
    topSlabThicknessFeet: round4(heights.topSlabThicknessFeet),
    sumpFeet,
    rawAvailableFeet: heights.rawAvailableFeet,
    wallHeightFeet: round4(heights.wallHeightFeet),
    brickFeet: round4(heights.brickFeet),
    wallHeightAdjustInches,
    hasKey,
    keyHeightFeet: effectiveKeyHeightFeet(diameter),
    moldHasKey: keyedMold,
    totalHeightFeet,
    baseSlabThicknessFeet,
    sections,
    openings,
    sectionWeightsLb: weights.sectionWeightsLb,
    topSlabWeightLb: weights.topSlabWeightLb,
    totalWeightLb: weights.totalWeightLb,
    wallPrice: pricing.wallPrice,
    bootsPrice: pricing.bootsPrice,
    totalPrice: pricing.totalPrice,
    ...(pricing.minPricingApplied ? { minPricingApplied: true } : {}),
    errorMessage,
    ...(doesNotFitUnderRim && errorMessage != null
      ? { doesNotFitUnderRim: true }
      : {}),
    warnings,
  };
}

export type StructureElevation = {
  key: string;
  label: string;
  elevation: number;
};

/**
 * Ordered elevation ladder from rim down to bottom of bottom slab,
 * including each precast section joint within the wall.
 */
export function getStructureElevations(
  result: DrillSheetResult,
): StructureElevation[] {
  if (result.rimElevation == null) {
    return [];
  }

  const entries: StructureElevation[] = [];
  let current = round4(result.rimElevation);

  entries.push({ key: "rim", label: "Rim Elevation", elevation: current });

  current = round4(current - result.castingHeightFeet);
  entries.push({
    key: "casting",
    label: "Bottom of Casting / Top of Brick",
    elevation: current,
  });

  current = round4(current - result.brickFeet);
  entries.push({
    key: "top-slab-top",
    label: "Top of Top Slab",
    elevation: current,
  });

  current = round4(current - result.topSlabThicknessFeet);
  entries.push({
    key: "top-slab-bottom",
    label: "Bottom of Top Slab (Joint / Top of Wall)",
    elevation: current,
  });

  const topOfWall = current;
  const reversedSections = [...result.sections].reverse();

  for (let i = 0; i < reversedSections.length - 1; i += 1) {
    const above = reversedSections[i];
    const below = reversedSections[i + 1];
    current = round4(current - above.heightFeet);
    const aboveLabel = above.role === "BASE" ? "Base" : "Riser";
    const belowLabel = below.role === "BASE" ? "Base" : "Riser";
    entries.push({
      key: `joint-${i}`,
      label: `Joint ${i + 1} (${aboveLabel} ${formatFeetInches(above.heightFeet)} / ${belowLabel} ${formatFeetInches(below.heightFeet)})`,
      elevation: current,
    });
  }

  if (
    result.lowInvertElevation != null &&
    result.sumpFeet != null
  ) {
    const floor = getTopOfBottomSlabElevation(
      result.lowInvertElevation,
      result.sumpFeet,
    );
    if (floor != null) {
      entries.push({
        key: "floor",
        label: "Top of Bottom Slab (Floor)",
        elevation: floor,
      });

      if (
        result.baseSlabThicknessFeet != null &&
        result.baseSlabThicknessFeet > EPSILON
      ) {
        entries.push({
          key: "bottom-slab",
          label: "Bottom of Bottom Slab",
          elevation: round4(floor - result.baseSlabThicknessFeet),
        });
      }
    }
  } else if (reversedSections.length > 0) {
    const floorFromWall = round4(
      topOfWall -
        reversedSections.reduce((sum, section) => sum + section.heightFeet, 0),
    );
    entries.push({
      key: "floor",
      label: "Top of Bottom Slab (Floor)",
      elevation: floorFromWall,
    });
    if (
      result.baseSlabThicknessFeet != null &&
      result.baseSlabThicknessFeet > EPSILON
    ) {
      entries.push({
        key: "bottom-slab",
        label: "Bottom of Bottom Slab",
        elevation: round4(floorFromWall - result.baseSlabThicknessFeet),
      });
    }
  }

  return entries;
}

export type StructureDimension = {
  key: string;
  label: string;
  feet: number;
};

/** Top-to-bottom component heights/thicknesses for the drill sheet dimensions list. */
export function getStructureDimensions(
  result: DrillSheetResult,
): StructureDimension[] {
  const dims: StructureDimension[] = [];
  const push = (key: string, label: string, feet: number | null | undefined) => {
    dims.push({ key, label, feet: feet ?? 0 });
  };

  push("casting", "Casting", result.castingHeightFeet);
  push("brick", "Brick", result.brickFeet);
  push("top-slab", "Top Slab", result.topSlabThicknessFeet);

  const reversed = [...result.sections].reverse();
  reversed.forEach((section, i) => {
    const role = section.role === "BASE" ? "Base" : "Riser";
    push(`section-${i}`, role, section.heightFeet);
  });

  push("base-slab", "Base Slab", result.baseSlabThicknessFeet);
  return dims;
}

/** Formats decimal feet as a foot-inch string, e.g. 10.5 -> 10'-6". */
export function formatFeetInches(feet: number | null | undefined): string {
  if (feet == null || Number.isNaN(feet)) {
    return "—";
  }
  const sign = feet < 0 ? "-" : "";
  const absFeet = Math.abs(feet);
  let wholeFeet = Math.floor(absFeet + EPSILON);
  let inches = Math.round((absFeet - wholeFeet) * 12);
  if (inches === 12) {
    wholeFeet += 1;
    inches = 0;
  }
  return `${sign}${wholeFeet}'-${inches}"`;
}

/** Like formatFeetInches but drops the feet part when under 1 ft: 0.667 -> 8", 4.5 -> 4'-6". */
export function formatFeetInchesShort(feet: number | null | undefined): string {
  const full = formatFeetInches(feet);
  if (full === "—") {
    return full;
  }
  return full.startsWith("0'-") ? full.slice(3) : full;
}

export function formatCurrency(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}
