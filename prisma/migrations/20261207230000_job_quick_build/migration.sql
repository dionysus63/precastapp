-- One Quick Build per job: the grid of structures still being worked on is
-- kept on the job. Drafts saved for later before this stay in "OneOffDraft"
-- and are moved into a job's Quick Build when they are opened.
CREATE TABLE "JobQuickBuild" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "savedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobQuickBuild_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobQuickBuild_jobId_key" ON "JobQuickBuild"("jobId");

-- AddForeignKey
ALTER TABLE "JobQuickBuild" ADD CONSTRAINT "JobQuickBuild_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
