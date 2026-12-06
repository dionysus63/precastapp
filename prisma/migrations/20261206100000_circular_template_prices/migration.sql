-- Round structures (manholes) are priced by template instead of by mold, the
-- way rectangular structures already are. Each round template holds its own
-- wall price per foot and base price, per price list.
--
-- Nothing changes price: every round template starts with the prices its
-- mold has today, on every price list that prices that mold. The old mold
-- prices ("DiameterPriceListEntry") are left in place, unread, so a rolled
-- back deploy still finds them.

-- CreateTable
CREATE TABLE "CircularTemplatePriceListEntry" (
    "id" TEXT NOT NULL,
    "priceListId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "wallPricePerFoot" DECIMAL(12,2) NOT NULL,
    "basePrice" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CircularTemplatePriceListEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CircularTemplatePriceListEntry_templateId_idx" ON "CircularTemplatePriceListEntry"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "CircularTemplatePriceListEntry_priceListId_templateId_key" ON "CircularTemplatePriceListEntry"("priceListId", "templateId");

-- AddForeignKey
ALTER TABLE "CircularTemplatePriceListEntry" ADD CONSTRAINT "CircularTemplatePriceListEntry_priceListId_fkey" FOREIGN KEY ("priceListId") REFERENCES "PriceList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CircularTemplatePriceListEntry" ADD CONSTRAINT "CircularTemplatePriceListEntry_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "StructureTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Carry the prices over. A round template is cast in one mold, the one with
-- its inside diameter (a template that still lists several takes its first,
-- the one the app prices it by). Inactive templates are carried over too.
INSERT INTO "CircularTemplatePriceListEntry"
    ("id", "priceListId", "templateId", "wallPricePerFoot", "basePrice", "createdAt", "updatedAt")
SELECT
    'ctp_' || md5(entry."priceListId" || ':' || template_mold."templateId"),
    entry."priceListId",
    template_mold."templateId",
    entry."wallPricePerFoot",
    entry."basePrice",
    (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
    (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
FROM (
    SELECT DISTINCT ON (diameter."templateId")
        diameter."templateId",
        diameter."insideDiameterFeet"
    FROM "StructureTemplateDiameter" diameter
    JOIN "StructureTemplate" template ON template."id" = diameter."templateId"
    WHERE template."shape" = 'CIRCULAR'
    ORDER BY diameter."templateId", diameter."sortOrder", diameter."insideDiameterFeet", diameter."id"
) template_mold
JOIN "StructureDiameterConfig" mold
    ON mold."insideDiameterFeet" = template_mold."insideDiameterFeet"
JOIN "DiameterPriceListEntry" entry
    ON entry."diameterConfigId" = mold."id";
