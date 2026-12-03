"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  searchCustomersForQuoteForm,
  searchJobsForQuoteForm,
  type QuoteSaveDestination,
} from "@/app/quotes/actions";
import { QuoteFormTypeahead } from "@/components/quotes/quote-form-typeahead";
import {
  type QuoteFormCustomerOption,
  type QuoteFormJobOption,
  type calculateQuoteTotals,
  formatQuoteCurrency,
  formatQuoteWeight,
  formatQuoteYards,
  quoteCompactInputClassName,
} from "@/components/quotes/quote-utils";

/**
 * Sticky strip at the top of the quote form: the quote's job, customer /
 * scope, running totals, and the save / preview / send actions.
 *
 * Every quote belongs to a job. Once it has one, the job number and project
 * name stand large at the top as plain text, and the job picker only comes
 * out through the small "Change job" button, so the job is not swapped by
 * accident. A quote with no job yet shows the picker straight away.
 */
export function QuoteFormStickyHeader({
  customerId,
  customerName,
  selectedCustomer,
  onCustomerSelect,
  onCustomerNameChange,
  jobId,
  initialJob,
  onJobSelect,
  jobNumber,
  projectName,
  scopeLabel,
  onScopeLabelChange,
  totals,
  isPending,
  isEditing,
  quoteId,
  onSaveDraft,
  onSaveAndPreview,
}: {
  customerId: string;
  customerName: string;
  selectedCustomer: QuoteFormCustomerOption | null;
  onCustomerSelect: (customer: QuoteFormCustomerOption | null) => void;
  onCustomerNameChange: (value: string) => void;
  jobId: string;
  initialJob: QuoteFormJobOption | null;
  onJobSelect: (job: QuoteFormJobOption | null) => void;
  /** From the picked job (or, on an old quote with no job, as it was typed). */
  jobNumber: string;
  projectName: string;
  scopeLabel: string;
  onScopeLabelChange: (value: string) => void;
  totals: ReturnType<typeof calculateQuoteTotals>;
  isPending: boolean;
  isEditing: boolean;
  quoteId: string | undefined;
  onSaveDraft: (afterSave?: QuoteSaveDestination) => void;
  onSaveAndPreview: () => void;
}) {
  const [changingJob, setChangingJob] = useState(false);
  const showJobPicker = !jobId || changingJob;

  // "Change job" opens the picker ready to type in.
  useEffect(() => {
    if (changingJob) {
      document.getElementById("sticky-job")?.focus();
    }
  }, [changingJob]);

  return (
    <div className="sticky top-[calc(var(--app-header-height)_-_1px)] z-[9] -mx-5 mb-4 border-b border-slate-200/80 bg-white/95 px-5 py-2 shadow-sm backdrop-blur">
      <div
        data-quote-job={jobId ? (changingJob ? "changing" : "set") : "none"}
        className="mb-2 border-b border-slate-100 pb-2"
      >
        {jobId || jobNumber || projectName ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p
              className={`min-w-0 text-xl font-semibold leading-tight ${
                jobId ? "text-slate-900" : "text-slate-500"
              }`}
            >
              {jobNumber ? (
                <span data-quote-job-number className="mr-3">
                  {jobNumber}
                </span>
              ) : null}
              <span data-quote-project-name>{projectName}</span>
            </p>
            {jobId && !changingJob ? (
              <button
                type="button"
                onClick={() => setChangingJob(true)}
                className="rounded-md btn-plain px-2 py-0.5 text-3xs font-semibold"
              >
                Change job
              </button>
            ) : null}
          </div>
        ) : null}
        {showJobPicker ? (
          <div className={jobId || jobNumber || projectName ? "mt-1.5" : ""}>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sticky-job"
                className="block text-3xs font-medium uppercase tracking-wide text-slate-500"
              >
                {jobId ? "Move this quote to another job" : "Job"}
              </label>
              <Link
                href="/jobs/new"
                className="text-3xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
              >
                Create New Job
              </Link>
            </div>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <QuoteFormTypeahead
                  inputId="sticky-job"
                  selectedLabel=""
                  placeholder="Search by job number, project, or customer"
                  initialItems={initialJob ? [initialJob] : []}
                  searchItems={searchJobsForQuoteForm}
                  itemKey={(job) => job.id}
                  itemLabel={(job) => job.label}
                  onSelect={(job) => {
                    setChangingJob(false);
                    if (job) {
                      onJobSelect(job);
                    }
                  }}
                  emptyLabel="No jobs match."
                  inputClassName={quoteCompactInputClassName}
                />
              </div>
              {jobId ? (
                <button
                  type="button"
                  onClick={() => setChangingJob(false)}
                  className="rounded-md btn-plain px-2 py-1 text-2xs font-semibold"
                >
                  Keep {jobNumber || "this job"}
                </button>
              ) : null}
            </div>
            {!jobId ? (
              <p className="mt-1 text-2xs font-medium text-amber-700">
                {jobNumber || projectName
                  ? "This quote has no job yet. Pick its job before saving."
                  : "Pick a job. Every quote belongs to a job."}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <label
            htmlFor="sticky-customer"
            className="block text-3xs font-medium uppercase tracking-wide text-slate-500"
          >
            Customer
          </label>
          <div className="space-y-1">
            <QuoteFormTypeahead
              inputId="sticky-customer"
              selectedLabel={customerId ? customerName : ""}
              placeholder="Search customers"
              initialItems={selectedCustomer ? [selectedCustomer] : []}
              searchItems={searchCustomersForQuoteForm}
              itemKey={(customer) => customer.id}
              itemLabel={(customer) => customer.name}
              onSelect={onCustomerSelect}
              clearLabel="No linked customer"
              emptyLabel="No customers match."
              inputClassName={quoteCompactInputClassName}
            />
            {!customerId ? (
              <input
                type="text"
                value={customerName}
                onChange={(event) => onCustomerNameChange(event.target.value)}
                placeholder="Or type customer name"
                className={quoteCompactInputClassName}
              />
            ) : null}
          </div>
        </div>
        <div>
          <label
            htmlFor="sticky-scopeLabel"
            className="block text-3xs font-medium uppercase tracking-wide text-slate-500"
          >
            Scope / Area
          </label>
          <input
            id="sticky-scopeLabel"
            name="scopeLabel"
            type="text"
            value={scopeLabel}
            onChange={(event) => onScopeLabelChange(event.target.value)}
            placeholder="Area A — Structural"
            className={quoteCompactInputClassName}
          />
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 pt-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="text-slate-500">
            Subtotal{" "}
            <span className="font-medium text-slate-700">
              {formatQuoteCurrency(totals.subtotal)}
            </span>
          </span>
          <span className="text-slate-500">
            Tax{" "}
            <span className="font-medium text-slate-700">
              {formatQuoteCurrency(totals.salesTax)}
            </span>
          </span>
          <span className="text-slate-700">
            Total{" "}
            <span className="text-sm font-semibold text-slate-900">
              {formatQuoteCurrency(totals.total)}
            </span>
          </span>
          <span className="text-slate-500">
            Weight{" "}
            <span className="font-medium text-slate-700">
              {formatQuoteWeight(totals.totalWeight)}
            </span>
          </span>
          <span className="text-slate-500">
            Yards{" "}
            <span className="font-medium text-slate-700">
              {formatQuoteYards(totals.totalYards)}
            </span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSaveDraft()}
            disabled={isPending}
            className="rounded-md btn-main px-2.5 py-1 text-2xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending
              ? "Saving..."
              : isEditing
                ? "Save Changes"
                : "Save Draft"}
          </button>
          <button
            type="button"
            onClick={onSaveAndPreview}
            disabled={isPending}
            className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Preview PDF"}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => onSaveDraft("send")}
            title="Save the quote, then open the send dialog"
            className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Send Quote"}
          </button>
          <Link
            href={isEditing ? `/quotes/${quoteId}` : "/quotes"}
            className="rounded-md btn-plain px-2.5 py-1 text-2xs font-semibold"
          >
            Cancel
          </Link>
        </div>
      </div>
    </div>
  );
}
