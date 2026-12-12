import { AppPermission } from "@/app/generated/prisma/client";
import { BackButton } from "@/components/dashboard/back-button";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { BarcodeBookPanel } from "@/components/walk-ins/barcode-book-panel";
import { requirePermission } from "@/lib/auth/session";
import { loadBarcodeBookScreen } from "@/lib/barcode-book/book-screen";

/**
 * Walk-Ins → Barcode Book: print the book the dispatcher scans from, a
 * chapter per product group, and see what changed since it was printed.
 */
export default async function BarcodeBookPage() {
  await requirePermission(AppPermission.DELIVERY_VIEW);
  const screen = await loadBarcodeBookScreen();

  return (
    <DashboardShell title="Barcode Book">
      <div className="space-y-4">
        <BackButton href="/walk-ins" label="Back to Walk-Ins" />
        <BarcodeBookPanel initial={screen} />
      </div>
    </DashboardShell>
  );
}
