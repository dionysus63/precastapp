import { AppPermission } from "@/app/generated/prisma/client";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ApproveDrawingScreen } from "@/components/production/approve-drawing/approve-drawing-screen";
import { loadApproveDrawingView } from "@/lib/approve-drawing/view";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withDatabaseRetry } from "@/lib/prisma";

/**
 * Production → Approve Drawing: drop the PDF of the approved drill sheets;
 * every page finds its structure by the code printed on the sheet.
 */
export default async function ApproveDrawingPage() {
  const user = await getCurrentUser();
  const canApprove = user
    ? await hasPermission(user, AppPermission.PRODUCTION_MANAGE)
    : false;
  const view = await withDatabaseRetry((client) =>
    loadApproveDrawingView(client, { canApprove }),
  );

  return (
    <DashboardShell
      title="Approve Drawing"
      // A sheet of paper sits beside the grid.
      width="full"
    >
      <ApproveDrawingScreen initialView={view} />
    </DashboardShell>
  );
}
