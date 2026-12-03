-- Approve Drawing, "Did anything change?": an approval that changed the
-- structure's description or price says so, and keeps what they were.
ALTER TABLE "ApprovedDrawingFile"
  ADD COLUMN "changedAtApproval" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "descriptionBefore" TEXT,
  ADD COLUMN "unitPriceBefore" DECIMAL(12,2);
