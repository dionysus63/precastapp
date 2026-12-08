"use client";

import { useState, useTransition } from "react";
import { openJobQuickBuild } from "@/app/quotes/job-quick-build-actions";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  OneOffJobStep,
  isJobChoiceComplete,
  type OneOffJobChoice,
} from "@/components/quotes/one-off/one-off-job-step";
import { describeActionFailure, isActionError } from "@/lib/action-result";
import {
  jobQuickBuildLinks,
  quickBuildPageLinks,
} from "@/lib/quotes/quick-build-links";
import { navigateAfterAction } from "@/lib/reload-after-action";
import { selectedClassName } from "@/lib/selected-styles";

/** A draft saved for later that is waiting for its job. */
export type QuickBuildWaitingDraft = {
  id: string;
  name: string;
  rowCount: number;
  /** The job the draft was saved with, to start the picker from. */
  choice: OneOffJobChoice | null;
  /** The draft pointed at a job that no longer exists. */
  jobMissing: boolean;
};

type NewJobStatus = "QUOTING" | "AWARDED";

const STATUS_CHOICES: { value: NewJobStatus; title: string; description: string }[] = [
  {
    value: "QUOTING",
    title: "Being quoted",
    description: "The job starts as Quoting.",
  },
  {
    value: "AWARDED",
    title: "Already ours",
    description: "The job starts as Awarded, dated today.",
  },
];

/**
 * The Quick Build page under Sales. Every Quick Build belongs to a job, so
 * the page only asks which one (or creates it) and then opens that job's
 * Quick Build tab.
 */
export function QuickBuildJobPicker({
  draft = null,
}: {
  draft?: QuickBuildWaitingDraft | null;
}) {
  const [choice, setChoice] = useState<OneOffJobChoice | null>(
    () => draft?.choice ?? null,
  );
  const [status, setStatus] = useState<NewJobStatus>("QUOTING");
  const [error, setError] = useState<string | null>(null);
  const [opening, startOpening] = useTransition();
  const [leaving, setLeaving] = useState(false);

  const complete = isJobChoiceComplete(choice);
  const isNew = choice?.mode === "new";

  function open() {
    if (!choice || !complete) {
      return;
    }
    if (choice.mode === "existing" && choice.job && !draft) {
      // Nothing to do on the server: the job's own tab is the Quick Build.
      setLeaving(true);
      navigateAfterAction(jobQuickBuildLinks(choice.job.id).start);
      return;
    }
    setError(null);
    startOpening(async () => {
      try {
        const response = await openJobQuickBuild({
          job:
            choice.mode === "existing"
              ? { mode: "existing", jobId: choice.job!.id }
              : { mode: "new", status, ...choice.fields },
          draftId: draft?.id ?? null,
        });
        if (isActionError(response)) {
          setError(response.error);
          return;
        }
        const parts: string[] = [];
        if (response.jobCreated) {
          parts.push(`Job ${response.jobNumber} — ${response.projectName} was created.`);
        }
        if (draft) {
          const count = response.draftRows;
          parts.push(
            `${count} structure${count === 1 ? "" : "s"} from "${draft.name}" ${count === 1 ? "is" : "are"} in its Quick Build now.`,
          );
        }
        const folderMissing = response.jobCreated && !response.folderCreated;
        if (folderMissing) {
          parts.push(
            "The job's folders couldn't be created on the file share. Use Create Folder on the job page to try again.",
          );
        }
        setLeaving(true);
        navigateAfterAction(
          jobQuickBuildLinks(response.jobId).start,
          parts.length > 0
            ? { type: folderMissing ? "warning" : "success", text: parts.join(" ") }
            : undefined,
        );
      } catch (caught) {
        setError(describeActionFailure(caught, "Could not open the Quick Build."));
      }
    });
  }

  const busy = opening || leaving;
  return (
    <SectionCard
      title="Job"
      description="Each job has one Quick Build, kept on the job. Pick the job, or start a new one, and its Quick Build opens."
    >
      <div className="space-y-4">
        {draft ? (
          <div
            data-quick-build-waiting-draft
            className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900"
          >
            <p className="font-semibold">
              &ldquo;{draft.name}&rdquo; was saved for later with{" "}
              {draft.rowCount} structure{draft.rowCount === 1 ? "" : "s"}.
            </p>
            <p className="mt-1">
              {draft.jobMissing
                ? "The job it was for no longer exists. Pick the job these structures belong to, or start a new one, and they go into its Quick Build."
                : "Pick the job these structures belong to, or start a new one, and they go into its Quick Build."}{" "}
              <a href={quickBuildPageLinks.start} className="font-semibold underline">
                Leave the draft for now
              </a>
            </p>
          </div>
        ) : null}

        <OneOffJobStep choice={choice} onChange={setChoice} />

        {isNew ? (
          <div>
            <p className="text-xs font-medium text-slate-700">This job is</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {STATUS_CHOICES.map((entry) => {
                const active = status === entry.value;
                return (
                  <button
                    key={entry.value}
                    type="button"
                    onClick={() => setStatus(entry.value)}
                    aria-pressed={active}
                    data-quick-build-new-job-status={entry.value}
                    title={entry.description}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? selectedClassName
                        : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {entry.title}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-2xs text-slate-500">
              {STATUS_CHOICES.find((entry) => entry.value === status)?.description}{" "}
              It can be changed on the job page.
            </p>
          </div>
        ) : null}

        {choice ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!complete || busy}
              onClick={open}
              data-quick-build-open-job
              className="inline-flex items-center justify-center rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy
                ? "Opening…"
                : isNew
                  ? "Create Job and Open Quick Build"
                  : "Open Quick Build"}
            </button>
            {error ? <span className="text-xs text-red-600">{error}</span> : null}
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
