"use client";

import { formatDraftSavedAt } from "@/components/quotes/one-off/one-off-drafts-card";

/**
 * The strip above the job's Quick Build that says whether the grid is saved
 * on the job, with the Save button. Ready for Quote and Create Drill Sheets
 * save too; this is for stopping part way. The same Save writes the changes
 * typed on the drill sheets the grid also shows.
 */
export function OneOffJobSaveBar({
  jobNumber,
  saved,
  dirty,
  gridDirty = dirty,
  sheetChanges = 0,
  note = null,
  saving,
  error,
  onSave,
}: {
  jobNumber: string;
  /** When the job's Quick Build was last saved; null if never. */
  saved: { savedAt: string; savedBy: string | null } | null;
  /** Work since the last save (or since the page opened). */
  dirty: boolean;
  /** The structures not drill sheets yet differ from what the job holds. */
  gridDirty?: boolean;
  /** Drill sheets with changes that are not saved. */
  sheetChanges?: number;
  /** What the last save did, shown while nothing has changed since. */
  note?: string | null;
  saving: boolean;
  error: string | null;
  onSave: () => void;
}) {
  const sheetStatus =
    sheetChanges > 0
      ? `${sheetChanges === 1 ? "1 drill sheet has" : `${sheetChanges} drill sheets have`} changes that are not saved.`
      : "";
  const status = saving
    ? "Saving…"
    : dirty
      ? [
          gridDirty
            ? saved
              ? "Changes since the last save."
              : `Not saved yet. Save keeps these structures on ${jobNumber}.`
            : "",
          sheetStatus,
        ]
          .filter(Boolean)
          .join(" ")
      : [
          note ?? "",
          saved
            ? `Saved on ${jobNumber} ${formatDraftSavedAt(saved.savedAt)}${saved.savedBy ? ` by ${saved.savedBy}` : ""}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");

  return (
    <div
      data-quick-build-save-bar
      className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-2.5"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-600">
          This job&apos;s Quick Build
        </span>
        <span
          data-quick-build-save-status
          className={`text-2xs ${(saved || note) && !dirty && !saving ? "text-emerald-700" : "text-slate-500"}`}
          suppressHydrationWarning
        >
          {status}
        </span>
        {error ? <span className="text-2xs text-red-600">{error}</span> : null}
      </div>
      <button
        type="button"
        onClick={onSave}
        disabled={saving || !dirty}
        data-quick-build-save
        className="rounded-lg btn-plain px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </div>
  );
}
