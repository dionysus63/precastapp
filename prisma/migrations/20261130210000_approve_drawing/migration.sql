-- CreateTable
CREATE TABLE "DrawingScanBatch" (
    "id" TEXT NOT NULL,
    "sourcesJson" JSONB NOT NULL,
    "pagesJson" JSONB NOT NULL,
    "nextSeq" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "approvingStartedAt" TIMESTAMP(3),
    "uploadedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DrawingScanBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovedDrawingFile" (
    "id" TEXT NOT NULL,
    "jobStructureId" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "jobFolderCopyPath" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "sheetMadeAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovedDrawingFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApprovedDrawingFile_jobStructureId_isCurrent_idx" ON "ApprovedDrawingFile"("jobStructureId", "isCurrent");

-- CreateIndex
CREATE INDEX "ApprovedDrawingFile_createdAt_idx" ON "ApprovedDrawingFile"("createdAt");

-- AddForeignKey
ALTER TABLE "ApprovedDrawingFile" ADD CONSTRAINT "ApprovedDrawingFile_jobStructureId_fkey" FOREIGN KEY ("jobStructureId") REFERENCES "JobStructure"("id") ON DELETE CASCADE ON UPDATE CASCADE;
