"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  approveDroppedDrawings,
  clearApprovedDrawingPagePick,
  discardApprovedDrawings,
  loadApproveDrawingJobApproved,
  loadApproveDrawingJobStructures,
  readApprovedDrawingPages,
  refreshApproveDrawing,
  removeApprovedDrawingFile,
  setApprovedDrawingPageChange,
  setApprovedDrawingPageLeftOut,
  setApprovedDrawingPageSameAsAbove,
  setApprovedDrawingPageStructure,
  turnApprovedDrawingPage,
  uploadApprovedDrawings,
} from "@/app/production/approve-drawing/actions";
import {
  ScanCardHead,
  barButtonClassName,
  barPrimaryButtonClassName,
  cellLinkClassName,
  pluralize,
  scanCardClassName,
} from "@/components/invoices/scan-in/scan-ui";
import { DrawingPagePreview } from "@/components/production/approve-drawing/drawing-page-preview";
import {
  DrawingPagesGrid,
  type DrawingGridActions,
} from "@/components/production/approve-drawing/drawing-pages-grid";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { describeActionFailure } from "@/lib/action-result";
import type {
  ApproveDrawingActionResult,
  ApproveDrawingDone,
  ApproveDrawingJobApproved,
  ApproveDrawingOpen,
  ApproveDrawingRecent,
  ApproveDrawingRevision,
  ApproveDrawingRow,
  ApproveDrawingStructureOption,
  ApproveDrawingView,
} from "@/lib/approve-drawing/view-types";
import {
  tableBodyClassName,
  tableCellClassName,
  tableCompactClassName,
  tableFlushWrapperClassName,
  tableHeaderCellClassName,
  tableRowClassName,
} from "@/lib/table-styles";

/** How long a warning stays up: it names things to go and check. */
const WARNING_TOAST_MS = 15_000;
/** Next's server action body limit is 100 MB (next.config.ts). */
const MAX_UPLOAD_BYTES = 90 * 1024 * 1024;
/** A screen older than this was restored by Back: ask for the current one. */
const STALE_AFTER_MS = 15_000;
/** Rounds of reading that read nothing before the screen stops asking. */
const MAX_READ_STALLS = 3;

function isError(
  result: ApproveDrawingActionResult,
): result is Extract<ApproveDrawingActionResult, { error: string }> {
  return typeof result.error === "string";
}

/**
 * Production → Approve Drawing: drop the PDF of the approved drill sheets,
 * check that every page found its structure, and click Approve. Each
 * structure gets its signed pages as its approved drawing and is marked
 * approved.
 *
 * Every action returns the fresh screen, so nothing here reloads the page.
 */
export function ApproveDrawingScreen({
  initialView,
  fromJob = null,
}: {
  initialView: ApproveDrawingView;
  /**
   * The job whose Production tab opened this screen, if it was one, with the
   * structures already approved on it.
   */
  fromJob?: ApproveDrawingJobApproved | null;
}) {
  const confirm = useConfirm();
  const [view, setView] = useState(initialView);
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const [pending, setPending] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [dragDepth, setDragDepth] = useState(0);
  const [readProblem, setReadProblem] = useState<string | null>(null);
  const [readRound, setReadRound] = useState(0);
  const [done, setDone] = useState<ApproveDrawingDone | null>(null);
  // Structures of jobs picked by hand, fetched as they are picked.
  const [fetchedJobs, setFetchedJobs] = useState<
    Record<string, ApproveDrawingStructureOption[]>
  >({});
  const [lastJobId, setLastJobId] = useState<string | null>(null);
  const [jobApproved, setJobApproved] = useState(fromJob);
  // "Nothing changed, all as drawn": asked again for every Approve.
  const [nothingChanged, setNothingChanged] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const busy = pending > 0;
  const canApprove = view.canApprove;
  const open = view.open;
  const rows = view.rows;
  const selectedRow =
    rows.find((row) => row.seq === selectedSeq) ??
    rows.find((row) => row.kind === "needsStructure" || row.kind === "blocked") ??
    rows[0] ??
    null;
  const selectedAt = selectedRow ? rows.indexOf(selectedRow) : -1;

  const applyView = useCallback((next: ApproveDrawingView) => {
    // An answer that left before a newer one came back is out of date.
    setView((current) =>
      current.open &&
      next.open &&
      current.open.id === next.open.id &&
      next.open.version < current.open.version
        ? current
        : next,
    );
  }, []);

  async function runAction(
    call: () => Promise<ApproveDrawingActionResult>,
  ): Promise<ApproveDrawingActionResult | null> {
    setPending((count) => count + 1);
    try {
      const result = await call();
      if (isError(result)) {
        if (result.view) {
          applyView(result.view);
        }
        toast.error(result.error);
        return result;
      }
      applyView(result.view);
      if (result.warning) {
        toast.warning(result.warning, { duration: WARNING_TOAST_MS });
      }
      if (result.notice) {
        toast.success(result.notice);
      }
      return result;
    } catch (error) {
      toast.error(describeActionFailure(error, "That did not save. Try again."));
      return null;
    } finally {
      setPending((count) => count - 1);
    }
  }

  // A screen restored by the Back button can be old: ask for the current
  // one, once for each screen the server hands over.
  const checkedLoadedAt = useRef<number | null>(null);
  useEffect(() => {
    if (checkedLoadedAt.current === initialView.loadedAt) {
      return;
    }
    checkedLoadedAt.current = initialView.loadedAt;
    if (Math.abs(Date.now() - initialView.loadedAt) < STALE_AFTER_MS) {
      return;
    }
    void (async () => {
      try {
        const result = await refreshApproveDrawing();
        if (!isError(result)) {
          applyView(result.view);
        }
      } catch {
        // The screen still works from what it has.
      }
    })();
  }, [initialView.loadedAt, applyView]);

  // Reading: ask the server for the next few pages until none are waiting.
  const openId = open?.id ?? null;
  const shouldRead =
    canApprove && open != null && open.counts.reading > 0 && !open.approving;
  useEffect(() => {
    if (!shouldRead || !openId) {
      return;
    }
    let stopped = false;
    void (async () => {
      let left = Number.POSITIVE_INFINITY;
      let stalls = 0;
      while (!stopped) {
        let result: ApproveDrawingActionResult;
        try {
          result = await readApprovedDrawingPages(openId);
        } catch (error) {
          if (!stopped) {
            setReadProblem(
              describeActionFailure(error, "Reading the pages stopped."),
            );
          }
          return;
        }
        if (stopped) {
          return;
        }
        if (isError(result)) {
          if (result.view) {
            applyView(result.view);
          }
          setReadProblem(result.error);
          return;
        }
        applyView(result.view);
        const nowLeft =
          result.view.open?.id === openId ? result.view.open.counts.reading : 0;
        if (nowLeft === 0) {
          setReadProblem(null);
          return;
        }
        stalls = nowLeft < left ? 0 : stalls + 1;
        left = nowLeft;
        if (stalls >= MAX_READ_STALLS) {
          setReadProblem(
            `${pluralize(nowLeft, "page")} could not be read. Try again, or start over and drop the PDF again.`,
          );
          return;
        }
      }
    })();
    return () => {
      stopped = true;
    };
  }, [shouldRead, openId, readRound, applyView]);

  // ------------------------------------------------------------------------
  // The dropped files
  // ------------------------------------------------------------------------

  async function upload(files: File[]) {
    if (files.length === 0 || uploading) {
      return;
    }
    const tooBig = files.find((file) => file.size > MAX_UPLOAD_BYTES);
    const total = files.reduce((sum, file) => sum + file.size, 0);
    if (tooBig || total > MAX_UPLOAD_BYTES) {
      toast.error(
        `${tooBig ? tooBig.name : "That"} is too big to drop at once (the limit is 90 MB). Drop it in two parts.`,
      );
      return;
    }
    const formData = new FormData();
    for (const file of files) {
      formData.append("files", file);
    }
    setUploading(true);
    const result = await runAction(() => uploadApprovedDrawings(formData));
    setUploading(false);
    if (result && !isError(result)) {
      setReadProblem(null);
      setDone(null);
      // More pages: the question is about them too.
      setNothingChanged(false);
    }
  }

  async function startOver(batch: ApproveDrawingOpen) {
    const ok = await confirm({
      title: "Start over?",
      message: `${pluralize(batch.counts.pages, "page")} come off the screen and the dropped PDF is deleted. Nothing on them is approved. Drawings already approved stay approved.`,
      confirmLabel: "Start Over",
      variant: "danger",
    });
    if (ok) {
      await runAction(() => discardApprovedDrawings(batch.id));
      setNothingChanged(false);
    }
  }

  async function removeFile(batch: ApproveDrawingOpen, sourceId: string) {
    const source = batch.sources.find((entry) => entry.id === sourceId);
    if (!source) {
      return;
    }
    const ok = await confirm({
      title: `Remove ${source.fileName}?`,
      message: `Its ${pluralize(source.pageCount, "page")} come off the screen. Nothing on them is approved.`,
      confirmLabel: "Remove File",
      variant: "danger",
    });
    if (ok) {
      await runAction(() => removeApprovedDrawingFile(batch.id, sourceId));
    }
  }

  async function approve(batch: ApproveDrawingOpen) {
    const result = await runAction(() =>
      approveDroppedDrawings(
        batch.id,
        batch.version,
        nothingChanged && batch.counts.changeTicked === 0,
      ),
    );
    if (!result || isError(result)) {
      return;
    }
    setDone(result.done ?? null);
    setNothingChanged(false);
    setSelectedSeq(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void reloadJobApproved();
  }

  /** The job's approved structures again, after something may have changed them. */
  async function reloadJobApproved() {
    if (!fromJob) {
      return;
    }
    try {
      const result = await loadApproveDrawingJobApproved(fromJob.jobId);
      if (!("error" in result) && result.jobApproved) {
        setJobApproved(result.jobApproved);
      }
    } catch {
      // The table keeps what it showed; Refresh asks again.
    }
  }

  async function refresh() {
    setReadProblem(null);
    const result = await runAction(() => refreshApproveDrawing());
    if (result && !isError(result)) {
      setReadRound((round) => round + 1);
    }
    void reloadJobApproved();
  }

  // ------------------------------------------------------------------------
  // One page
  // ------------------------------------------------------------------------

  /**
   * A change to one row. When it gives the row its structure, the next row
   * that still needs one is picked, so a run of them can be worked down.
   */
  async function rowAction(
    row: ApproveDrawingRow,
    call: () => Promise<ApproveDrawingActionResult>,
  ) {
    const result = await runAction(call);
    if (!result || isError(result) || row.kind !== "needsStructure") {
      return;
    }
    const after = result.view.rows.find((entry) => entry.seq === row.seq);
    if (after?.kind === "needsStructure") {
      return;
    }
    const waiting = result.view.rows.filter(
      (entry) => entry.kind === "needsStructure",
    );
    const next = waiting.find((entry) => entry.seq > row.seq) ?? waiting[0];
    if (next) {
      setSelectedSeq(next.seq);
    }
  }

  const gridActions: DrawingGridActions = {
    setStructure: (row, structureId) => {
      if (open) {
        void rowAction(row, () =>
          setApprovedDrawingPageStructure(open.id, row.seq, structureId),
        );
      }
    },
    sameAsAbove: (row) => {
      if (open) {
        void rowAction(row, () =>
          setApprovedDrawingPageSameAsAbove(open.id, row.seq),
        );
      }
    },
    clearPick: (row) => {
      if (open) {
        void rowAction(row, () => clearApprovedDrawingPagePick(open.id, row.seq));
      }
    },
    setLeftOut: (row, leftOut) => {
      if (open) {
        void rowAction(row, () =>
          setApprovedDrawingPageLeftOut(open.id, row.seq, leftOut),
        );
      }
    },
    setChange: (row, change) => {
      if (open) {
        void rowAction(row, () =>
          setApprovedDrawingPageChange(open.id, row.seq, change),
        );
      }
    },
  };

  // Jobs asked for and not answered yet, so each is fetched once.
  const askedJobs = useRef(new Set<string>());
  function needJob(jobId: string) {
    if (askedJobs.current.has(jobId)) {
      return;
    }
    askedJobs.current.add(jobId);
    void (async () => {
      try {
        const result = await loadApproveDrawingJobStructures(jobId);
        if ("error" in result) {
          toast.error(result.error);
          askedJobs.current.delete(jobId);
          return;
        }
        setFetchedJobs((current) => ({ ...current, [jobId]: result.structures }));
      } catch (error) {
        askedJobs.current.delete(jobId);
        toast.error(
          describeActionFailure(error, "That job's structures did not load."),
        );
      }
    })();
  }

  const structuresByJob = { ...fetchedJobs, ...view.structuresByJob };
  // Opened from a job: a page with no code starts on that job.
  const startJobId = lastJobId ?? fromJob?.jobId ?? view.defaultJobId;
  // The job a row starts on may be one no page points at yet.
  useEffect(() => {
    if (
      startJobId &&
      !view.structuresByJob[startJobId] &&
      !fetchedJobs[startJobId] &&
      view.rows.some((row) => row.kind === "needsStructure")
    ) {
      needJob(startJobId);
    }
  });

  function step(delta: number) {
    const next = rows[selectedAt + delta];
    if (next) {
      setSelectedSeq(next.seq);
    }
  }

  // ------------------------------------------------------------------------
  // Dropping a PDF anywhere on the screen
  // ------------------------------------------------------------------------

  function carriesFiles(event: React.DragEvent): boolean {
    return Array.from(event.dataTransfer.types).includes("Files");
  }

  const dropHandlers = canApprove
    ? {
        onDragEnter: (event: React.DragEvent) => {
          if (carriesFiles(event)) {
            event.preventDefault();
            setDragDepth((depth) => depth + 1);
          }
        },
        onDragOver: (event: React.DragEvent) => {
          if (carriesFiles(event)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        },
        onDragLeave: (event: React.DragEvent) => {
          if (carriesFiles(event)) {
            setDragDepth((depth) => Math.max(0, depth - 1));
          }
        },
        onDrop: (event: React.DragEvent) => {
          if (carriesFiles(event)) {
            event.preventDefault();
            setDragDepth(0);
            void upload(Array.from(event.dataTransfer.files));
          }
        },
      }
    : {};

  const chooseFiles = () => fileInput.current?.click();

  const previewActions =
    canApprove && open && selectedRow && selectedRow.kind !== "reading" ? (
      <>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void rowAction(selectedRow, () =>
              turnApprovedDrawingPage(open.id, selectedRow.seq),
            )
          }
          title="Turn the page a quarter turn. It is filed the way it shows here."
          className={`${barButtonClassName} px-2.5 py-1`}
        >
          Turn
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            gridActions.setLeftOut(
              selectedRow,
              !(selectedRow.kind === "leftOut" || selectedRow.kind === "blank"),
            )
          }
          className={`${barButtonClassName} px-2.5 py-1`}
        >
          {selectedRow.kind === "leftOut" || selectedRow.kind === "blank"
            ? "Put Back"
            : "Leave Out"}
        </button>
      </>
    ) : null;

  return (
    <div className="relative space-y-3" {...dropHandlers}>
      {canApprove ? (
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void upload(files);
          }}
        />
      ) : null}

      {dragDepth > 0 ? (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-start justify-items-center rounded-xl border-2 border-dashed border-sky-500 bg-sky-50/80 pt-24">
          <p className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-sky-900 shadow">
            {open ? "Drop to add these pages" : "Drop the approved drill sheets here"}
          </p>
        </div>
      ) : null}

      <Link
        href={
          fromJob
            ? `/jobs/${fromJob.jobId}?tab=production`
            : "/production?tab=awaiting-approval"
        }
        className="inline-block text-xs font-medium text-sky-700 hover:text-sky-900"
      >
        {fromJob ? `← Back to job ${fromJob.jobNumber}` : "← Back to Production"}
      </Link>

      {!canApprove ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          You can look at Approve Drawing. Approving drawings takes the
          permission to manage Production.
        </p>
      ) : null}

      {done ? <DoneNotes done={done} onClose={() => setDone(null)} /> : null}

      {open ? (
        <FileStrip
          batch={open}
          canApprove={canApprove}
          busy={busy}
          uploading={uploading}
          readProblem={readProblem}
          onAdd={chooseFiles}
          onStartOver={() => void startOver(open)}
          onRemoveFile={(sourceId) => void removeFile(open, sourceId)}
          onRefresh={() => void refresh()}
        />
      ) : canApprove ? (
        <DropZone
          compact={done != null}
          uploading={uploading}
          onChoose={chooseFiles}
        />
      ) : null}

      {open ? (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,34%)]">
          <div className="flex min-w-0 flex-col gap-3">
            {canApprove ? (
              <ApproveBar
                batch={open}
                rows={rows}
                busy={busy}
                canChangeQuotes={view.canChangeQuotes}
                nothingChanged={nothingChanged}
                onNothingChanged={setNothingChanged}
                onApprove={() => void approve(open)}
                onRefresh={() => void refresh()}
              />
            ) : null}
            <DrawingPagesGrid
              rows={rows}
              selectedSeq={selectedRow?.seq ?? null}
              onSelect={setSelectedSeq}
              canApprove={canApprove}
              canChangeQuotes={view.canChangeQuotes}
              busy={busy}
              lists={{
                jobs: view.jobs,
                structuresByJob,
                startJobId,
                needJob,
                onJobPicked: setLastJobId,
              }}
              actions={gridActions}
            />
          </div>
          <div className="lg:sticky lg:top-[82px]">
            <DrawingPagePreview
              row={selectedRow}
              onPrevious={() => step(-1)}
              onNext={() => step(1)}
              hasPrevious={selectedAt > 0}
              hasNext={selectedAt >= 0 && selectedAt < rows.length - 1}
              actions={previewActions}
            />
          </div>
        </div>
      ) : null}

      {jobApproved ? <JobApprovedStructures job={jobApproved} /> : null}
      {view.recent.length > 0 ? <RecentDrawings recent={view.recent} /> : null}
    </div>
  );
}

function DropZone({
  compact,
  uploading,
  onChoose,
}: {
  compact: boolean;
  uploading: boolean;
  onChoose: () => void;
}) {
  return (
    <div
      className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 text-center ${
        compact ? "py-4" : "py-10"
      }`}
    >
      <p className="text-sm font-semibold text-slate-900">
        {uploading
          ? "Saving the PDF…"
          : compact
            ? "Drop the next approved drill sheets here"
            : "Drop the approved drill sheets here"}
      </p>
      {compact ? null : (
        <p className="max-w-xl text-xs text-slate-500">
          One file or several, any number of pages, in any order. The app reads
          the code on each sheet and finds its structure. Nothing is approved
          until you click Approve.
        </p>
      )}
      <button
        type="button"
        disabled={uploading}
        onClick={onChoose}
        className={barButtonClassName}
      >
        Choose the PDF
      </button>
    </div>
  );
}

function FileStrip({
  batch,
  canApprove,
  busy,
  uploading,
  readProblem,
  onAdd,
  onStartOver,
  onRemoveFile,
  onRefresh,
}: {
  batch: ApproveDrawingOpen;
  canApprove: boolean;
  busy: boolean;
  uploading: boolean;
  readProblem: string | null;
  onAdd: () => void;
  onStartOver: () => void;
  onRemoveFile: (sourceId: string) => void;
  onRefresh: () => void;
}) {
  const { counts } = batch;
  const several = batch.sources.length > 1;
  const read = counts.pages - counts.reading;
  return (
    <div className={`${scanCardClassName} px-4 py-2.5`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {batch.sources.map((source) => (
            <span key={source.id} className="inline-flex items-center gap-1.5">
              <span className="break-all text-sm font-semibold text-slate-900">
                {source.fileName}
              </span>
              {several ? (
                <>
                  <span className="text-slate-500">
                    ({source.letter}, {pluralize(source.pageCount, "page")})
                  </span>
                  {canApprove ? (
                    <button
                      type="button"
                      disabled={busy || batch.approving}
                      onClick={() => onRemoveFile(source.id)}
                      aria-label={`Remove ${source.fileName}`}
                      title="Take this file's pages off the screen"
                      className={cellLinkClassName}
                    >
                      Remove
                    </button>
                  ) : null}
                </>
              ) : null}
            </span>
          ))}
        </div>
        <Fact count={counts.pages} label={counts.pages === 1 ? "page" : "pages"} />
        <Fact
          count={counts.codesRead}
          label={counts.codesRead === 1 ? "code read" : "codes read"}
        />
        <Fact
          count={counts.needsYou}
          label={counts.needsYou === 1 ? "needs you" : "need you"}
          tone={counts.needsYou > 0 ? "warn" : undefined}
        />
        {counts.reading > 0 && !readProblem ? (
          <span
            className="inline-flex items-center gap-2 font-medium text-sky-800"
            role="status"
          >
            Reading page {Math.min(read + 1, counts.pages)} of {counts.pages}…
            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-sky-100">
              <span
                className="block h-full rounded-full bg-sky-600 transition-[width]"
                style={{
                  width: `${counts.pages > 0 ? (read / counts.pages) * 100 : 0}%`,
                }}
              />
            </span>
          </span>
        ) : null}
        {uploading ? (
          <span className="font-medium text-sky-800" role="status">
            Saving the PDF…
          </span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canApprove ? (
            <>
              <button
                type="button"
                disabled={uploading}
                onClick={onAdd}
                title="Add another PDF to these pages. You can also drop it anywhere on this screen."
                className={barButtonClassName}
              >
                Add Another PDF
              </button>
              <button
                type="button"
                disabled={busy || batch.approving}
                onClick={onStartOver}
                className={barButtonClassName}
              >
                Start Over
              </button>
            </>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={onRefresh}
            className={barButtonClassName}
          >
            Refresh
          </button>
        </div>
      </div>
      {readProblem ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>Reading stopped: {readProblem}</span>
          <button type="button" onClick={onRefresh} className="font-semibold underline">
            Try again
          </button>
        </p>
      ) : null}
    </div>
  );
}

function Fact({
  count,
  label,
  tone,
}: {
  count: number;
  label: string;
  tone?: "warn";
}) {
  return (
    <span className={tone === "warn" ? "text-amber-800" : undefined}>
      <span
        className={`text-sm font-semibold tabular-nums ${
          tone === "warn" ? "text-amber-900" : "text-slate-900"
        }`}
      >
        {count.toLocaleString()}
      </span>{" "}
      {label}
    </span>
  );
}

/** "MH-2", "MH-2 and CB-1", "MH-2, CB-1 and CB-4" */
function listWords(words: string[]): string {
  return words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "Makes revision R1 of quote Q-26-014 with the new MH-2 price, marked won." */
function revisionLine(revision: ApproveDrawingRevision): string {
  const names = listWords(revision.structures);
  const what =
    revision.structures.length > 1
      ? `the changes to ${names}`
      : `the new ${names} ${revision.changesPrice ? "price" : "description"}`;
  return `Makes revision ${revision.revisionLabel} of quote ${revision.quoteNumber} with ${what}, marked won.`;
}

function ApproveBar({
  batch,
  rows,
  busy,
  canChangeQuotes,
  nothingChanged,
  onNothingChanged,
  onApprove,
  onRefresh,
}: {
  batch: ApproveDrawingOpen;
  rows: ApproveDrawingRow[];
  busy: boolean;
  canChangeQuotes: boolean;
  /** "Nothing changed, all as drawn" is ticked. */
  nothingChanged: boolean;
  onNothingChanged: (ticked: boolean) => void;
  onApprove: () => void;
  onRefresh: () => void;
}) {
  const { counts } = batch;
  const reading = counts.reading > 0;
  const nothingReady = counts.drawings === 0;

  if (batch.approving) {
    return (
      <section
        className={`${scanCardClassName} flex flex-wrap items-center gap-3 px-4 py-3`}
      >
        <p className="flex-1 text-sm font-semibold text-slate-900">
          These drawings are being approved right now.
          <span className="block text-xs font-normal text-slate-500">
            Refresh in a moment to see what was approved.
          </span>
        </p>
        <button type="button" onClick={onRefresh} className={barButtonClassName}>
          Refresh
        </button>
      </section>
    );
  }

  const waiting = rows.filter(
    (row) => row.kind === "needsStructure" || row.kind === "blocked",
  );
  const onlyGetDrawing = counts.drawings - counts.marksApproved;
  const small = [
    !nothingReady && counts.marksApproved > 0
      ? `${pluralize(counts.marksApproved, "structure")} will be marked approved.`
      : null,
    !nothingReady && onlyGetDrawing > 0
      ? `${pluralize(onlyGetDrawing, "structure")} ${onlyGetDrawing === 1 ? "is" : "are"} approved already and only ${onlyGetDrawing === 1 ? "gets" : "get"} the drawing.`
      : null,
    !nothingReady && counts.leftOut > 0
      ? `${pluralize(counts.leftOut, "left-out page")} will not be filed.`
      : null,
  ].filter(Boolean);
  const waitingLine =
    waiting.length === 1
      ? `Page ${waiting[0]!.pgLabel} still needs ${waiting[0]!.kind === "blocked" ? "you" : "a structure"} and stays here.`
      : waiting.length > 1
        ? `${waiting.length.toLocaleString()} pages still need you and stay here.`
        : null;

  if (nothingReady) {
    return (
      <section
        className={`${scanCardClassName} flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3`}
      >
        <p className="min-w-[16rem] flex-1 text-sm font-semibold text-slate-900">
          {reading ? "Reading the pages…" : "Nothing is ready to approve yet"}
          {waitingLine ? (
            <span className="block text-xs font-normal text-slate-500">
              {waitingLine}
            </span>
          ) : null}
        </p>
        <button type="button" disabled className={barPrimaryButtonClassName}>
          Approve Drawings
        </button>
      </section>
    );
  }

  // The question has an answer: nothing changed, or these rows did.
  const anyTicked = counts.changeTicked > 0;
  const answered = anyTicked || nothingChanged;
  const needsQuotes = batch.revisions.length > 0 && !canChangeQuotes;

  return (
    <section
      aria-label="Did anything change"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3"
    >
      <div className="min-w-[18rem] flex-1 space-y-1">
        <p className="text-sm font-semibold text-slate-900">
          Did any structure change from the sheet you sent?
        </p>
        <p className="text-xs text-slate-700">
          A different height, a different pipe size for a boot, and so on. Tick
          Changed on each row that did, then fix its description and price.
        </p>
        <label
          className={`flex w-fit items-center gap-2 pt-0.5 text-xs font-medium ${
            anyTicked ? "text-slate-400" : "cursor-pointer text-slate-900"
          }`}
        >
          <input
            type="checkbox"
            checked={nothingChanged && !anyTicked}
            disabled={anyTicked}
            onChange={(event) => onNothingChanged(event.target.checked)}
            className="h-4 w-4"
          />
          Nothing changed, all as drawn
        </label>
      </div>
      <div className="flex max-w-md flex-col items-start gap-1">
        <button
          type="button"
          disabled={busy || reading || !answered || needsQuotes}
          onClick={onApprove}
          className={barPrimaryButtonClassName}
        >
          {busy && answered && !reading
            ? "Working…"
            : `Approve ${pluralize(counts.drawings, "Drawing")}${
                counts.changed > 0 ? `, ${counts.changed.toLocaleString()} Changed` : ""
              }`}
        </button>
        {!answered ? (
          <p className="text-xs font-medium text-amber-900">
            Answer the question first: tick Nothing changed, or tick Changed on
            a row.
          </p>
        ) : null}
        {batch.revisions.map((revision) => (
          <p key={revision.quoteNumber} className="text-xs text-slate-900">
            {revisionLine(revision)}
          </p>
        ))}
        {needsQuotes ? (
          <p className="text-xs font-medium text-amber-900">
            A quote revision takes the Quotes permission. Untick Changed, or ask
            someone who has it.
          </p>
        ) : null}
        {small.length > 0 ? (
          <p className="text-xs text-slate-600">{small.join(" ")}</p>
        ) : null}
        {waitingLine ? (
          <p className="text-xs text-amber-900">{waitingLine}</p>
        ) : null}
        {reading ? (
          <p className="text-xs text-slate-600">
            Wait for the reading to finish before approving.
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** What the last Approve click did: green for filed, amber for what was not. */
function DoneNotes({
  done,
  onClose,
}: {
  done: ApproveDrawingDone;
  onClose: () => void;
}) {
  const marked = done.approved.filter((entry) => entry.markedApproved).length;
  return (
    <div className="space-y-2">
      {done.approved.length > 0 ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-semibold">
              Approved {pluralize(done.approved.length, "drawing")}
              {marked > 0
                ? `, ${pluralize(marked, "structure")} marked approved`
                : ""}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="ml-auto font-semibold underline"
            >
              Hide
            </button>
          </div>
          <ul className="mt-1.5 space-y-1">
            {done.approved.map((entry) => (
              <li
                key={entry.structureId}
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5"
              >
                <span className="font-semibold">{entry.label}</span>
                <span>{pluralize(entry.pageCount, "page")}</span>
                <span>
                  {entry.markedApproved ? "Marked approved" : "Kept its status"}
                  {entry.replaced ? ", replaced the earlier copy" : ""}
                  {entry.jobFolderCopy === "saved"
                    ? ", copy saved in the job folder"
                    : ""}
                  {entry.changed
                    ? entry.changed.description && entry.changed.price
                      ? ", description and price changed"
                      : entry.changed.price
                        ? ", price changed"
                        : ", description changed"
                    : ""}
                </span>
                <a
                  href={entry.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold underline"
                >
                  Open
                </a>
                {entry.warnings.map((warning) => (
                  <span key={warning} className="basis-full text-amber-900">
                    {warning}
                  </span>
                ))}
              </li>
            ))}
          </ul>
          {done.revisions.map((revision) => (
            <p key={revision.quoteId} className="mt-1.5">
              Quote revision{" "}
              <Link
                href={`/quotes/${revision.quoteId}`}
                className="font-semibold underline"
              >
                {revision.quoteNumber}
              </Link>{" "}
              was made with the changes and marked won.
            </p>
          ))}
        </section>
      ) : null}
      {done.failures.length > 0 ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <p className="text-sm font-semibold">
            {pluralize(done.failures.length, "drawing")}{" "}
            {done.failures.length === 1 ? "was" : "were"} not approved
          </p>
          <ul className="mt-1.5 space-y-1">
            {done.failures.map((failure) => (
              <li key={failure.structure}>
                <span className="font-semibold">{failure.structure}:</span>{" "}
                {failure.error}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** The structures already approved on the job the screen was opened from. */
function JobApprovedStructures({ job }: { job: ApproveDrawingJobApproved }) {
  const total = job.structureCount;
  return (
    <section className={scanCardClassName}>
      <ScanCardHead
        title={`Approved on job ${job.jobNumber}`}
        hint={`${job.rows.length.toLocaleString()} of ${pluralize(total, "structure")}`}
      />
      {job.rows.length === 0 ? (
        <p className="px-4 py-3 text-xs text-slate-500">
          No structure on this job is approved yet.
        </p>
      ) : (
        <div className={tableFlushWrapperClassName}>
          <table className={tableCompactClassName}>
            <thead>
              <tr>
                <th className={tableHeaderCellClassName}>Structure</th>
                <th className={tableHeaderCellClassName}>Description</th>
                <th className={tableHeaderCellClassName}>Status Now</th>
                <th className={tableHeaderCellClassName}>Approved</th>
                <th className={tableHeaderCellClassName}>Drawing</th>
              </tr>
            </thead>
            <tbody className={tableBodyClassName}>
              {job.rows.map((row) => (
                <tr key={row.structureId} className={tableRowClassName}>
                  <td className={`${tableCellClassName} whitespace-nowrap font-semibold`}>
                    {row.structureNumber?.trim() || "No number"}
                  </td>
                  <td className={tableCellClassName}>{row.description ?? ""}</td>
                  <td className={`${tableCellClassName} whitespace-nowrap`}>
                    {row.statusLabel}
                  </td>
                  <td className={`${tableCellClassName} whitespace-nowrap tabular-nums`}>
                    {row.approvedLabel}
                  </td>
                  <td className={`${tableCellClassName} whitespace-nowrap`}>
                    {row.drawing ? (
                      <a
                        href={row.drawing.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-700 underline hover:text-sky-900"
                      >
                        Approved Drawing
                      </a>
                    ) : (
                      <span className="text-slate-500">No signed copy</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Closed until its arrow is clicked: a look back, not part of the work. */
function RecentDrawings({ recent }: { recent: ApproveDrawingRecent[] }) {
  const [shown, setShown] = useState(false);
  if (!shown) {
    return (
      <section className={scanCardClassName}>
        <RecentDrawingsHead shown={false} onToggle={() => setShown(true)} />
      </section>
    );
  }
  return (
    <section className={scanCardClassName}>
      <RecentDrawingsHead shown onToggle={() => setShown(false)} />
      <div className={tableFlushWrapperClassName}>
        <table className={tableCompactClassName}>
          <thead>
            <tr>
              <th className={tableHeaderCellClassName}>Approved</th>
              <th className={tableHeaderCellClassName}>By</th>
              <th className={tableHeaderCellClassName}>Job</th>
              <th className={tableHeaderCellClassName}>Structure</th>
              <th className={tableHeaderCellClassName}>Pages</th>
              <th className={tableHeaderCellClassName}>Drawing</th>
            </tr>
          </thead>
          <tbody className={tableBodyClassName}>
            {recent.map((file) => (
              <tr key={file.fileId} className={tableRowClassName}>
                <td className={`${tableCellClassName} whitespace-nowrap`}>
                  {file.filedLabel}
                </td>
                <td className={`${tableCellClassName} whitespace-nowrap`}>
                  {file.approvedBy ?? ""}
                </td>
                <td className={`${tableCellClassName} whitespace-nowrap`}>
                  {file.jobId ? (
                    <Link
                      href={`/jobs/${file.jobId}`}
                      className="text-sky-700 underline hover:text-sky-900"
                    >
                      {[file.jobNumber, file.projectName].filter(Boolean).join(" ")}
                    </Link>
                  ) : (
                    ""
                  )}
                </td>
                <td className={`${tableCellClassName} whitespace-nowrap`}>
                  {file.structureNumber?.trim() || "No number"}
                </td>
                <td className={`${tableCellClassName} tabular-nums`}>
                  {file.pageCount.toLocaleString()}
                </td>
                <td className={`${tableCellClassName} whitespace-nowrap`}>
                  <a
                    href={file.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-700 underline hover:text-sky-900"
                  >
                    {file.isCurrent ? "Approved Drawing" : "Earlier copy"}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RecentDrawingsHead({
  shown,
  onToggle,
}: {
  shown: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={shown}
      className={`flex w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50 ${
        shown ? "border-b border-slate-100" : ""
      }`}
    >
      <span aria-hidden className="w-3 text-xs text-slate-500">
        {shown ? "▾" : "▸"}
      </span>
      <span className="text-sm font-semibold text-slate-900">Recently approved</span>
    </button>
  );
}
