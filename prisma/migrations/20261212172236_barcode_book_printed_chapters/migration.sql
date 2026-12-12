-- CreateTable
CREATE TABLE "BarcodeBookPrintedChapter" (
    "chapterKey" TEXT NOT NULL,
    "chapterName" TEXT NOT NULL,
    "contentJson" JSONB NOT NULL,
    "printedAt" TIMESTAMP(3) NOT NULL,
    "printedByName" TEXT,

    CONSTRAINT "BarcodeBookPrintedChapter_pkey" PRIMARY KEY ("chapterKey")
);
