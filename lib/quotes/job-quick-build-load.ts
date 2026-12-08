import "server-only";

import { withDatabaseRetry } from "@/lib/prisma";
import type { JobQuickBuildSaved } from "@/lib/quotes/job-quick-build";
import { parseOneOffDraftState } from "@/lib/quotes/one-off-draft";

/** The job's own Quick Build as last saved; null when it has none. */
export async function loadJobQuickBuild(
  jobId: string,
): Promise<JobQuickBuildSaved | null> {
  const record = await withDatabaseRetry((client) =>
    client.jobQuickBuild.findUnique({
      where: { jobId },
      select: { stateJson: true, savedBy: true, updatedAt: true },
    }),
  );
  if (!record) {
    return null;
  }
  const state = parseOneOffDraftState(record.stateJson);
  if (!state) {
    return null;
  }
  return {
    // Whatever the JSON says, this record is this job's.
    state: { ...state, job: { mode: "existing", jobId }, jobConfirmed: true },
    savedBy: record.savedBy,
    savedAt: record.updatedAt.toISOString(),
  };
}
