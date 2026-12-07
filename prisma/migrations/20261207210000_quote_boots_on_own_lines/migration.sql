-- The quote's "Boots on their own lines" check box: off keeps a round
-- structure's boots inside its line, on lists them under the structures.
ALTER TABLE "Quote" ADD COLUMN "bootsOnOwnLines" BOOLEAN NOT NULL DEFAULT false;
