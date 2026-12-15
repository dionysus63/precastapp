-- Walk-Ins → Barcode Book → Arrange: the book's own order of a chapter's
-- products and the products that start a new page.
ALTER TABLE "ProductGroupMember" ADD COLUMN "bookSortOrder" INTEGER;
ALTER TABLE "ProductGroupMember" ADD COLUMN "bookPageBreak" BOOLEAN NOT NULL DEFAULT false;
