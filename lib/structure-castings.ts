// A structure can carry more than one casting (a grease trap takes two).
// The first one is the structure's `castingProductId`, as before: its height
// sets the wall. The rest ride beside it as "extra castings", which only
// count, price and print. One place for their shape and the small rules.

export type ExtraCasting = {
  castingProductId: string;
  /** The contractor supplies it: it prints, but it is not on the quote. */
  byOthers: boolean;
};

/** Castings on one structure, the first one included. */
export const MAX_STRUCTURE_CASTINGS = 4;

/** Reads extra castings out of saved JSON, a form post or a draft. */
export function parseExtraCastings(value: unknown): ExtraCasting[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: ExtraCasting[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const data = entry as Record<string, unknown>;
    const castingProductId =
      typeof data.castingProductId === "string"
        ? data.castingProductId.trim()
        : "";
    if (!castingProductId) {
      continue;
    }
    result.push({ castingProductId, byOthers: data.byOthers === true });
    if (result.length >= MAX_STRUCTURE_CASTINGS - 1) {
      break;
    }
  }
  return result;
}

/** One string for a list of extra castings, for "did it change" checks. */
export function extraCastingsKey(
  extras: readonly ExtraCasting[] | null | undefined,
): string {
  return (extras ?? [])
    .filter((extra) => extra.castingProductId.trim() !== "")
    .map(
      (extra) => `${extra.castingProductId.trim()}${extra.byOthers ? "*" : ""}`,
    )
    .join(",");
}

export function sameExtraCastings(
  a: readonly ExtraCasting[] | null | undefined,
  b: readonly ExtraCasting[] | null | undefined,
): boolean {
  return extraCastingsKey(a) === extraCastingsKey(b);
}

/**
 * Every casting of a structure in order, the first one first. A structure
 * with no first casting has none: the extras never stand alone.
 */
export function allStructureCastings(
  castingProductId: string | null | undefined,
  castingByOthers: boolean | null | undefined,
  extras: readonly ExtraCasting[] | null | undefined,
): ExtraCasting[] {
  const first = (castingProductId ?? "").trim();
  if (!first) {
    return [];
  }
  return [
    { castingProductId: first, byOthers: castingByOthers === true },
    ...(extras ?? []).filter((extra) => extra.castingProductId.trim() !== ""),
  ];
}

/** The ids of the castings we supply, one entry per casting. */
export function suppliedCastingIds(castings: readonly ExtraCasting[]): string[] {
  return castings
    .filter((casting) => !casting.byOthers)
    .map((casting) => casting.castingProductId);
}

/**
 * The extra slots of a grid or form as an `extraCastings` value: blanks are
 * dropped, so the second casting moving up when the first extra is cleared
 * is the same list.
 */
export function compactExtraCastings(
  slots: readonly (ExtraCasting | null | undefined)[],
): ExtraCasting[] {
  return slots
    .filter(
      (slot): slot is ExtraCasting =>
        slot != null && slot.castingProductId.trim() !== "",
    )
    .map((slot) => ({
      castingProductId: slot.castingProductId.trim(),
      byOthers: slot.byOthers === true,
    }))
    .slice(0, MAX_STRUCTURE_CASTINGS - 1);
}

/** The extra castings with their names, for printing. Unknown ids are left out. */
export function namedExtraCastings(
  extras: readonly ExtraCasting[] | null | undefined,
  options: readonly { id: string; name: string }[],
): { name: string; byOthers: boolean }[] {
  const names = new Map(options.map((option) => [option.id, option.name]));
  const result: { name: string; byOthers: boolean }[] = [];
  for (const extra of extras ?? []) {
    const name = names.get(extra.castingProductId);
    if (name) {
      result.push({ name, byOthers: extra.byOthers === true });
    }
  }
  return result;
}

/** What a new structure of this template starts with, after the first casting. */
export function templateExtraCastings(
  template: { defaultExtraCastingProductIds?: string[] } | null | undefined,
): ExtraCasting[] {
  return (template?.defaultExtraCastingProductIds ?? [])
    .slice(0, MAX_STRUCTURE_CASTINGS - 1)
    .map((castingProductId) => ({ castingProductId, byOthers: false }));
}
