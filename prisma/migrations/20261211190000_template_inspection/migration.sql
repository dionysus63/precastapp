-- A template can say what prints in the INSPECTION box of its drill sheets.
-- A sheet with its own inspection keeps it; a sheet without one prints the
-- template's. Empty on every template until someone types it.
ALTER TABLE "StructureTemplate" ADD COLUMN "inspection" TEXT;
