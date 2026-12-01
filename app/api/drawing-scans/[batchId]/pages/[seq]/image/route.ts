import { NextResponse } from "next/server";
import { AppPermission } from "@/app/generated/prisma/client";
import { readDrawingSource } from "@/lib/approve-drawing/storage";
import { parseDrawingPages } from "@/lib/approve-drawing/types";
import { requirePermission } from "@/lib/auth/session";
import { fileRouteErrorResponse } from "@/lib/http-responses";
import { parsePdfZoomParam } from "@/lib/preview-zoom";
import { withDatabaseRetry } from "@/lib/prisma";
import { renderPdfPageImage } from "@/lib/ticket-scan/reader";

type RouteContext = {
  params: Promise<{ batchId: string; seq: string }>;
};

/**
 * One dropped page on Approve Drawing, as a picture for the preview, turned
 * upright the way the page's row says.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    await requirePermission(AppPermission.PRODUCTION_VIEW);
    const { batchId, seq: seqRaw } = await context.params;
    const seq = Number(seqRaw);
    if (!Number.isInteger(seq) || seq < 1) {
      return new NextResponse("Page not found.", { status: 404 });
    }

    const batch = await withDatabaseRetry((prisma) =>
      prisma.drawingScanBatch.findUnique({
        where: { id: batchId },
        select: { pagesJson: true },
      }),
    );
    const page = batch
      ? parseDrawingPages(batch.pagesJson).find((entry) => entry.seq === seq)
      : undefined;
    if (!page) {
      return new NextResponse(
        "This page is no longer here. It was approved or removed.",
        { status: 404 },
      );
    }

    const bytes = await readDrawingSource(batchId, page.sourceId);
    const image = await renderPdfPageImage(bytes, page.sourcePage, {
      rotation: page.rotation,
      // A zoomed preview asks for a picture sharp enough for its size.
      zoom: parsePdfZoomParam(new URL(request.url).searchParams.get("zoom")),
    });
    return new NextResponse(new Uint8Array(image.bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(image.bytes.length),
        // The address carries the page's turn, so a turned page is a new address.
        "Cache-Control": "private, max-age=600",
      },
    });
  } catch (error) {
    return fileRouteErrorResponse(error, "Drawing page picture");
  }
}
