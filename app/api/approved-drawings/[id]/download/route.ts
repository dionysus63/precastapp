import { NextResponse } from "next/server";
import { AppPermission } from "@/app/generated/prisma/client";
import {
  approvedDrawingJobCopyName,
  readApprovedDrawing,
} from "@/lib/approve-drawing/storage";
import { requirePermission } from "@/lib/auth/session";
import { contentDisposition, fileRouteErrorResponse } from "@/lib/http-responses";
import { withDatabaseRetry } from "@/lib/prisma";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/**
 * A structure's approved drawing as filed by Approve Drawing: shown in the
 * browser, or a file to save with `?save=1`.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    await requirePermission(AppPermission.PRODUCTION_VIEW);
    const { id } = await context.params;
    const file = await withDatabaseRetry((prisma) =>
      prisma.approvedDrawingFile.findUnique({
        where: { id },
        select: {
          filePath: true,
          jobStructure: { select: { id: true, structureNumber: true } },
        },
      }),
    );
    if (!file) {
      return new NextResponse("Approved drawing not found.", { status: 404 });
    }
    const bytes = await readApprovedDrawing(file.filePath);
    const save = new URL(request.url).searchParams.get("save") === "1";
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(
          save ? "attachment" : "inline",
          approvedDrawingJobCopyName(file.jobStructure),
        ),
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return fileRouteErrorResponse(error, "Approved drawing");
  }
}
