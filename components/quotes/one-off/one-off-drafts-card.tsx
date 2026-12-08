"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { openJobQuickBuild } from "@/app/quotes/job-quick-build-actions";
import { deleteOneOffDraft } from "@/app/quotes/one-off-draft-actions";
import { SectionCard } from "@/components/dashboard/section-card";
import { describeActionFailure, isActionError } from "@/lib/action-result";
import {
  describeDraftShape,
  type OneOffDraftSummary,
} from "@/lib/quotes/one-off-draft";
import {
  jobQuickBuildLinks,
  quickBuildPageLinks,
} from "@/lib/quotes/quick-build-links";
import { navigateAfterAction } from "@/lib/reload-after-action";

/** "Oct 31, 2:15 PM" in the viewer's locale. */
export function formatDraftSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Quick Build grids saved "for later" before each job kept its own Quick
 * Build. Open moves a draft's structures into its job's Quick Build (after
 * the ones already there) and removes the draft; a draft that was for a new
 * job asks for the job first. Delete throws it away (the sheets were never
 * created, so nothing else changes). The list is kept locally so a delete
 * shows at once without a router refresh, which is unreliable on the office
 * LAN.
 */
export function OneOffDraftsCard({
  drafts: initialDrafts,
}: {
  drafts: OneOffDraftSummary[];
}) {
  const [drafts, setDrafts] = useState(initialDrafts);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startDeleting] = useTransition();
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [, startOpening] = useTransition();

  if (drafts.length === 0) {
    return null;
  }

  function remove(draftId: string) {
    setError(null);
    setDeletingId(draftId);
    startDeleting(async () => {
      try {
        const response = await deleteOneOffDraft(draftId);
        if (isActionError(response)) {
          setError(response.error);
          return;
        }
        setConfirmingId(null);
        setDrafts((current) => current.filter((draft) => draft.id !== draftId));
      } catch (caught) {
        setError(describeActionFailure(caught, "Could not delete the draft."));
      } finally {
        setDeletingId(null);
      }
    });
  }

  /** Moves a draft for an existing job into that job's Quick Build. */
  function open(draft: OneOffDraftSummary, jobId: string) {
    setError(null);
    setOpeningId(draft.id);
    startOpening(async () => {
      try {
        const response = await openJobQuickBuild({
          job: { mode: "existing", jobId },
          draftId: draft.id,
        });
        if (isActionError(response)) {
          setError(response.error);
          setOpeningId(null);
          return;
        }
        const count = response.draftRows;
        navigateAfterAction(jobQuickBuildLinks(response.jobId).start, {
          type: "success",
          text: `${count} structure${count === 1 ? "" : "s"} from "${draft.name}" ${count === 1 ? "is" : "are"} in ${response.jobNumber}'s Quick Build now.`,
        });
      } catch (caught) {
        setError(describeActionFailure(caught, "Could not open the draft."));
        setOpeningId(null);
      }
    });
  }

  return (
    <SectionCard
      title="Saved for Later Before"
      description="Each job keeps its own Quick Build now, so nothing new is saved here. Open one of these to move its structures into its job's Quick Build."
      noPadding
    >
      <ul className="divide-y divide-slate-100">
        {drafts.map((draft) => {
          const confirming = confirmingId === draft.id;
          const deleting = deletingId === draft.id;
          const rows = `${draft.rowCount} row${draft.rowCount === 1 ? "" : "s"}`;
          return (
            <li
              key={draft.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {draft.name}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {draft.jobLabel ? (
                    <span className={draft.jobMissing ? "text-amber-700" : undefined}>
                      {draft.jobLabel}
                    </span>
                  ) : (
                    "No job picked yet"
                  )}
                  {" · "}
                  {describeDraftShape(draft.shapeChoice)}
                  {draft.shapeChoice ? ` · ${rows}` : ""}
                </p>
                <p className="text-2xs text-slate-400">
                  Saved{" "}
                  <span suppressHydrationWarning>{formatDraftSavedAt(draft.savedAt)}</span>
                  {draft.savedBy ? ` by ${draft.savedBy}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {confirming ? (
                  <>
                    <span className="text-xs text-slate-600">Delete this draft?</span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => remove(draft.id)}
                      className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {deleting ? "Deleting…" : "Delete"}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmingId(null)}
                      className="rounded-md btn-plain px-2.5 py-1 text-xs font-semibold disabled:opacity-50"
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <>
                    {draft.jobId ? (
                      <button
                        type="button"
                        disabled={openingId != null}
                        onClick={() => open(draft, draft.jobId!)}
                        data-quick-build-open-draft={draft.id}
                        title="Moves these structures into the job's Quick Build, after the ones already there, and removes this draft."
                        className="inline-flex items-center justify-center rounded-lg btn-main px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                      >
                        {openingId === draft.id ? "Opening…" : "Open"}
                      </button>
                    ) : (
                      <Link
                        href={quickBuildPageLinks.draft(draft.id)}
                        data-quick-build-open-draft={draft.id}
                        title="Pick or create the job these structures belong to."
                        className="inline-flex items-center justify-center rounded-lg btn-main px-3 py-1.5 text-xs font-semibold"
                      >
                        Pick Job
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setConfirmingId(draft.id);
                      }}
                      className="rounded-lg btn-plain px-3 py-1.5 text-xs font-semibold"
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {error ? <p className="px-4 pb-3 text-xs text-red-600">{error}</p> : null}
    </SectionCard>
  );
}
