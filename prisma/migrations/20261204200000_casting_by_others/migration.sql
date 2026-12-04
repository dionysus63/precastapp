-- A structure's casting can be supplied by the contractor ("by others"):
-- its height still sets the wall, but it is not put on the quote.
ALTER TABLE "JobStructureCasting" ADD COLUMN "byOthers" BOOLEAN NOT NULL DEFAULT false;
