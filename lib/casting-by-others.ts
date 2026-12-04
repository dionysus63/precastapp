// A structure's casting can be supplied by the contractor ("by others"). Its
// height still sets the wall, so the drill sheet keeps naming it, but it is
// not sold on the quote. One place for how that is worded.

/** The casting's name as a drill sheet prints it. */
export function castingNameForSheet(
  name: string | null | undefined,
  byOthers: boolean | null | undefined,
): string {
  const text = (name ?? "").trim();
  if (!text) {
    return "";
  }
  return byOthers ? `${text} (by others)` : text;
}

/** What a quote's structure line adds to its description. */
export const CASTING_BY_OTHERS_NOTE = "Casting by others";
