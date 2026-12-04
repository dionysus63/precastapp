// Which structures the Production board's "not submitted yet" queues list.
//
// A structure built in Quick Build for a job that is still being quoted is a
// bid, not work for the plant: it stays off the board until a quote for the
// job is marked Won (which moves the job from Quoting to Awarded), or until
// someone moves the structure itself forward. Structures that are already
// submitted, approved, in production or made always show, whatever their
// job's status says.

import type { Prisma } from "@/app/generated/prisma/client";

type StructureWhere = Prisma.JobStructureWhereInput;

// Quote-only placeholders: quoted structures whose drill sheet hasn't been
// created yet. Scoped to CONFIGURABLE_PRODUCT — custom structures never get
// templates (their drawings are submittals).
export const needsDrillSheetWhere = {
  needsCutSheet: true,
  structureTemplateId: null,
  structureType: "CONFIGURABLE_PRODUCT",
} as const satisfies StructureWhere;

/** A structure whose job is still being quoted. */
export const onQuotingJobWhere: StructureWhere = {
  job: { is: { status: "QUOTING" } },
};

/**
 * The filters of the two queues that list structures nobody has submitted
 * yet. `showQuoting` puts the structures of jobs still in Quoting back in.
 */
export function notSubmittedQueueWheres(showQuoting: boolean): {
  needsSubmittal: StructureWhere;
  skippableApproval: StructureWhere;
} {
  return {
    needsSubmittal: {
      status: "NOT_SUBMITTED",
      needsSubmittal: true,
      ...(showQuoting ? {} : { NOT: [onQuotingJobWhere] }),
    },
    // Genuinely approval-ready: excludes quote-only placeholders, which get
    // their own "Needs drill sheet" queue.
    skippableApproval: {
      status: "NOT_SUBMITTED",
      needsSubmittal: false,
      NOT: showQuoting
        ? [needsDrillSheetWhere]
        : [needsDrillSheetWhere, onQuotingJobWhere],
    },
  };
}

/**
 * The structures those two queues leave out because their job is still in
 * Quoting, for the board's "not shown" line.
 */
export const hiddenOnQuotingJobsWhere: StructureWhere = {
  status: "NOT_SUBMITTED",
  ...onQuotingJobWhere,
  OR: [
    { needsSubmittal: true },
    { needsSubmittal: false, NOT: [needsDrillSheetWhere] },
  ],
};
