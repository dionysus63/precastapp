-- Which parts the descriptions of a quote's structure lines show: the
-- "Structure lines show" check boxes above the quote's lines. Every quote
-- starts with all three shown, which is how the lines read before.
ALTER TABLE "Quote" ADD COLUMN "showStructureRimInvert" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Quote" ADD COLUMN "showStructureWallHeight" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Quote" ADD COLUMN "showStructurePipes" BOOLEAN NOT NULL DEFAULT true;
