-- A structure can have more than one casting (a grease trap takes two).
-- The first one sets the wall height; "position" keeps their order.
ALTER TABLE "JobStructureCasting" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

-- The castings a template's structures get besides the first one
-- (StructureTemplate.castingProductId).
CREATE TABLE "StructureTemplateCasting" (
    "id" TEXT NOT NULL,
    "structureTemplateId" TEXT NOT NULL,
    "castingProductId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StructureTemplateCasting_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StructureTemplateCasting_structureTemplateId_idx" ON "StructureTemplateCasting"("structureTemplateId");

CREATE INDEX "StructureTemplateCasting_castingProductId_idx" ON "StructureTemplateCasting"("castingProductId");

ALTER TABLE "StructureTemplateCasting" ADD CONSTRAINT "StructureTemplateCasting_structureTemplateId_fkey" FOREIGN KEY ("structureTemplateId") REFERENCES "StructureTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StructureTemplateCasting" ADD CONSTRAINT "StructureTemplateCasting_castingProductId_fkey" FOREIGN KEY ("castingProductId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
