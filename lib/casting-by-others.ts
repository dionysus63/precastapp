// A structure's casting can be supplied by the contractor ("by others"). Its
// height still sets the wall, so the drill sheet keeps naming it, but it is
// not sold on the quote. One place for how that is worded.

/**
 * The casting as a drill sheet prints it. A structure with more than one
 * names them all: the same one twice prints "(2) 1040 Frame & Cover", two
 * different ones print one after the other.
 */
export function castingNameForSheet(
  name: string | null | undefined,
  byOthers: boolean | null | undefined,
  extraCastings: readonly {
    name: string | null | undefined;
    byOthers?: boolean | null;
  }[] = [],
): string {
  const labels: string[] = [];
  const counts = new Map<string, number>();
  for (const casting of [{ name, byOthers }, ...extraCastings]) {
    const text = (casting.name ?? "").trim();
    if (!text) {
      continue;
    }
    const label = casting.byOthers ? `${text} (by others)` : text;
    if (!counts.has(label)) {
      labels.push(label);
    }
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return labels
    .map((label) => {
      const count = counts.get(label) ?? 1;
      return count > 1 ? `(${count}) ${label}` : label;
    })
    .join(", ");
}

/** What a quote's structure line adds to its description. */
export const CASTING_BY_OTHERS_NOTE = "Casting by others";

/**
 * What a quote's structure line says about castings the contractor
 * supplies: nothing when we supply them all.
 */
export function castingsByOthersNote(
  castings: readonly { byOthers: boolean }[],
): string {
  const others = castings.filter((casting) => casting.byOthers).length;
  if (others === 0) {
    return "";
  }
  if (castings.length === 1) {
    return CASTING_BY_OTHERS_NOTE;
  }
  return others === castings.length
    ? "Castings by others"
    : `${others} of ${castings.length} castings by others`;
}
