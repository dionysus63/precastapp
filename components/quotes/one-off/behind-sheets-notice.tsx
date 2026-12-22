"use client";

/** "A", "A and B", "A, B and C"; past six names, "A, B, C, D, E and 4 more". */
function joinNames(names: string[], max = 6): string {
  if (names.length <= 1) {
    return names[0] ?? "";
  }
  if (names.length > max) {
    const shown = names.slice(0, max - 1);
    return `${shown.join(", ")} and ${names.length - shown.length} more`;
  }
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Says which saved drill sheets no longer match what their numbers
 * calculate to today, and offers to update them. A mold, template or
 * opening size changed after they were saved: the grid and its preview
 * already show the new sheet, the saved one (and its PDF) does not.
 */
export function BehindSheetsNotice({
  sheets,
  updating,
  disabled = false,
  onUpdate,
}: {
  sheets: { structureNumber: string; differences: string[] }[];
  updating: boolean;
  disabled?: boolean;
  onUpdate: () => void;
}) {
  if (sheets.length === 0) {
    return null;
  }
  const one = sheets.length === 1;
  const names = joinNames(
    sheets.map((sheet) => sheet.structureNumber.trim() || "a sheet with no number"),
  );
  const parts = joinNames([
    ...new Set(sheets.flatMap((sheet) => sheet.differences)),
  ]);
  return (
    <div
      data-quick-build-behind
      className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5"
    >
      <p className="min-w-0 flex-1 text-xs text-amber-900">
        <span className="font-semibold">
          {one
            ? `The saved drill sheet of ${names} is out of date.`
            : `${sheets.length} saved drill sheets are out of date: ${names}.`}
        </span>{" "}
        A mold, template or opening size was changed after{" "}
        {one ? "it was" : "they were"} saved. The grid and the preview show{" "}
        {one ? "it" : "them"} as {one ? "it calculates" : "they calculate"}{" "}
        today ({parts}); the saved {one ? "sheet and its PDF" : "sheets and their PDFs"}{" "}
        still have the old numbers.
      </p>
      <button
        type="button"
        onClick={onUpdate}
        disabled={updating || disabled}
        data-quick-build-update-behind
        className="rounded-lg btn-main px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
      >
        {updating
          ? "Updating…"
          : one
            ? "Update the saved sheet"
            : `Update ${sheets.length} saved sheets`}
      </button>
    </div>
  );
}
