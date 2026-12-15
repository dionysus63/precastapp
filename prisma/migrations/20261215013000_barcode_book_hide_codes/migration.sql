-- Walk-in barcode book: a tick on the Arrange tab that leaves the product
-- codes off the printed pages.
ALTER TABLE "AppSettings" ADD COLUMN "barcodeBookHideCodes" BOOLEAN NOT NULL DEFAULT false;
