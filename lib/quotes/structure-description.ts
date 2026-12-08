// The wording of a structure line on a quote, and which parts of it a quote
// shows.
//
// A description is the structure's name followed by short parts, joined by
// commas:
//
//   5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall, 12" HDPE
//   4'x2'-6" w/ Footing - 2' Sump (No Top Slab), Rim 33.10, Inv 29.55, 4.5' Wall, (2) 12" HDPE
//   5'Ø Storm MH, 6.50' Deep, 2.5' Wall, 12" HDPE   (priced from a depth)
//
// Each quote says which of the parts its structure lines show (the check
// boxes above the quote's lines). What the price covers always prints: the
// name, the slabs of a rectangular structure and "Casting by others".
//
// This file holds only the pieces both shapes share; the two formatters live
// with their workbooks (formatStructureDescription,
// formatRectStructureDescription), and what a whole quote line says is in
// structure-line-description.ts.

/** The parts of a structure description a quote can show or hide. */
export type StructureDescriptionParts = {
  rimInvert: boolean;
  wallHeight: boolean;
  pipes: boolean;
};

export type StructureDescriptionPart = keyof StructureDescriptionParts;

/** In the order the parts are written and the check boxes stand. */
export const STRUCTURE_DESCRIPTION_PARTS: StructureDescriptionPart[] = [
  "rimInvert",
  "wallHeight",
  "pipes",
];

export const STRUCTURE_DESCRIPTION_PART_LABELS: Record<
  StructureDescriptionPart,
  string
> = {
  rimInvert: "Rim & invert",
  wallHeight: "Wall height",
  pipes: "Pipes",
};

/** Everything shown: how a new quote starts. */
export const ALL_STRUCTURE_DESCRIPTION_PARTS: StructureDescriptionParts = {
  rimInvert: true,
  wallHeight: true,
  pipes: true,
};

/** A setting that was never saved counts as shown. */
export function resolveStructureDescriptionParts(
  parts: Partial<Record<StructureDescriptionPart, boolean | null>> | null | undefined,
): StructureDescriptionParts {
  return {
    rimInvert: parts?.rimInvert !== false,
    wallHeight: parts?.wallHeight !== false,
    pipes: parts?.pipes !== false,
  };
}

/** Every way the parts can be ticked, all shown first. */
export function everyStructureDescriptionParts(): StructureDescriptionParts[] {
  const all: StructureDescriptionParts[] = [];
  for (const rimInvert of [true, false]) {
    for (const wallHeight of [true, false]) {
      for (const pipes of [true, false]) {
        all.push({ rimInvert, wallHeight, pipes });
      }
    }
  }
  return all;
}

/** The parts that have something to say, joined the one way. */
export function joinStructureDescription(
  pieces: (string | null | undefined | false)[],
): string {
  return pieces
    .map((piece) => (piece ? piece.trim() : ""))
    .filter(Boolean)
    .join(", ");
}

/** "Rim 33.15, Inv 28.75": elevations carry no foot mark. */
export function rimInvertText(rim: number, lowInvert: number): string {
  return `Rim ${rim.toFixed(2)}, Inv ${lowInvert.toFixed(2)}`;
}

/**
 * "6.50' Deep": a structure priced from its depth (Quote by Depth) has no
 * rim or invert to print yet, so the depth stands where they would.
 */
export function depthText(depthFeet: number): string {
  return `${depthFeet.toFixed(2)}' Deep`;
}

/**
 * The rim and invert part of a description: the depth for a structure priced
 * from one, the rim and low invert otherwise.
 */
export function rimInvertOrDepthText(config: {
  rimElevation: number;
  lowInvertElevation: number;
  depthFeet?: number | null;
}): string {
  return config.depthFeet != null
    ? depthText(config.depthFeet)
    : rimInvertText(config.rimElevation, config.lowInvertElevation);
}

/** "4.5' Wall", or nothing when the wall was never worked out. */
export function wallHeightText(wallHeightFeet: number | null | undefined): string {
  return wallHeightFeet != null ? `${wallHeightFeet.toFixed(1)}' Wall` : "";
}

/**
 * Pipes as the castings read elsewhere: equal ones are counted, a single one
 * carries no count. `(2) 12" HDPE, 15" RCP`.
 */
export function countedPipesText(
  pipes: { sizeInches: number; material?: string | null; qty?: number }[],
): string {
  const counts = new Map<string, number>();
  for (const pipe of pipes) {
    const label = `${pipe.sizeInches}" ${pipe.material ?? ""}`.trim();
    const qty = Math.max(1, Math.floor(pipe.qty ?? 1));
    counts.set(label, (counts.get(label) ?? 0) + qty);
  }
  return [...counts.entries()]
    .map(([label, qty]) => (qty > 1 ? `(${qty}) ${label}` : label))
    .join(", ");
}

/** 4 -> 4', 2.5 -> 2'-6", 0.5 -> 6". */
export function shortFeetInches(feet: number): string {
  const totalInches = Math.round(Math.abs(feet) * 12);
  const wholeFeet = Math.floor(totalInches / 12);
  const inches = totalInches - wholeFeet * 12;
  if (wholeFeet === 0) {
    return `${inches}"`;
  }
  return inches === 0 ? `${wholeFeet}'` : `${wholeFeet}'-${inches}"`;
}

/** The inside size of a rectangular structure, short: `4'x2'-6"`. */
export function shortRectSize(lengthFeet: number, widthFeet: number): string {
  return `${shortFeetInches(lengthFeet)}x${shortFeetInches(widthFeet)}`;
}

// One side of a size as an office writes it in a template name: 4, 4', 4'-0",
// 2'-6", 2'6", 2.5', 30". The inches after a foot count need their inch mark,
// so "4x4 - 2' Sump" is not read as 4'-2".
const DIMENSION = String.raw`(\d+(?:\.\d+)?)\s*(['’"”]|ft\b|in\b)?(?:\s?-?\s?(\d+(?:\.\d+)?)\s*(?:["”]|in\b))?`;
const SIZE_PAIR = new RegExp(
  String.raw`(?<![\d.'’"”-])${DIMENSION}\s*[x×]\s*${DIMENSION}`,
  "gi",
);

function dimensionFeet(
  value: string,
  unit: string | undefined,
  inches: string | undefined,
): number {
  const number = Number.parseFloat(value);
  const inchUnit = unit === '"' || unit === "”" || unit?.toLowerCase() === "in";
  if (inchUnit) {
    return number / 12;
  }
  // A bare 48 x 30 is inches; nobody casts a 48 foot box.
  if (!unit && !inches && number >= 12) {
    return number / 12;
  }
  return number + (inches ? Number.parseFloat(inches) / 12 : 0);
}

/**
 * Whether a template's name already says this inside size, written any of
 * the usual ways and in either order ("4'x2'-6\" w/ Footing" for 4 by 2.5).
 * When it does, the description does not say the size a second time.
 */
export function nameCarriesRectSize(
  name: string | null | undefined,
  lengthFeet: number,
  widthFeet: number,
): boolean {
  if (!name) {
    return false;
  }
  const same = (first: number, second: number) => Math.abs(first - second) < 0.02;
  for (const match of name.matchAll(SIZE_PAIR)) {
    const first = dimensionFeet(match[1], match[2], match[3]);
    const second = dimensionFeet(match[4], match[5], match[6]);
    if (
      (same(first, lengthFeet) && same(second, widthFeet)) ||
      (same(first, widthFeet) && same(second, lengthFeet))
    ) {
      return true;
    }
  }
  return false;
}
