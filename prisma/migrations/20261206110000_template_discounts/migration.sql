-- Each structure template, round or rectangular, carries its own standard
-- discount: one percentage when the load is delivered and one when it is
-- picked up. Both start at 0, so no price changes until one is typed in.

-- AlterTable
ALTER TABLE "StructureTemplate" ADD COLUMN     "deliveredDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "pickupDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0;
