import { AppPermission } from "@/app/generated/prisma/client";
import { BackButton } from "@/components/dashboard/back-button";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { TabBar, TabLink } from "@/components/ui/tabs";
import { BarcodeBookArrangePanel } from "@/components/walk-ins/barcode-book-arrange";
import { BarcodeBookPanel } from "@/components/walk-ins/barcode-book-panel";
import { hasPermission } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { loadBarcodeBookArrange } from "@/lib/barcode-book/book-arrange";
import { loadBarcodeBookScreen } from "@/lib/barcode-book/book-screen";
import { parseStringParam, type RawSearchParams } from "@/lib/list-params";
import { standardPageWidthClassName } from "@/lib/page-width";

const BOOK_HREF = "/walk-ins/barcode-book";
const ARRANGE_TAB = "arrange";

/**
 * Walk-Ins → Barcode Book. Print: the book the dispatcher scans from, a
 * chapter per product group, and what changed since it was printed.
 * Arrange: the order of the chapters and of the products in each, and where
 * a new page starts. Arranging takes the permission of Settings → Product
 * Groups; without it there is only the Print screen and no tabs.
 */
export default async function BarcodeBookPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission(AppPermission.DELIVERY_VIEW);
  const params = await searchParams;
  const canArrange = await hasPermission(user, AppPermission.SETTINGS_MANAGE);
  const arranging = canArrange && parseStringParam(params.tab) === ARRANGE_TAB;

  return (
    // The Arrange tab shows the chapter's PDF beside its grid.
    <DashboardShell title="Barcode Book" width={arranging ? "full" : "standard"}>
      <div className="space-y-4">
        <div className={`space-y-4 ${standardPageWidthClassName}`}>
          <BackButton href="/walk-ins" label="Back to Walk-Ins" />
          {canArrange ? (
            <TabBar label="Barcode Book sections">
              <TabLink href={BOOK_HREF} active={!arranging}>
                Print
              </TabLink>
              <TabLink
                href={`${BOOK_HREF}?tab=${ARRANGE_TAB}`}
                active={arranging}
              >
                Arrange
              </TabLink>
            </TabBar>
          ) : null}
        </div>
        {arranging ? (
          <BarcodeBookArrangePanel initial={await loadBarcodeBookArrange()} />
        ) : (
          <div className={`space-y-4 ${standardPageWidthClassName}`}>
            <BarcodeBookPanel initial={await loadBarcodeBookScreen()} />
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
