import Link from "next/link";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  RectOpeningSizesForm,
  type RectOpeningRow,
} from "@/components/structures/rect-opening-sizes-form";
import { saveRectOpeningSizes } from "@/app/structures/rect-openings/actions";
import { prisma } from "@/lib/prisma";

import { BackButton } from "@/components/dashboard/back-button";

// An opening is not charged for (only a boot is, and a rectangular opening
// has none), so this catalog holds sizes only and no price list is picked.
export default async function RectOpeningSizesPage() {
  const entries = await prisma.rectOpeningSize.findMany({
    orderBy: { sortOrder: "asc" },
  });

  const defaultRows: RectOpeningRow[] = entries.map((entry) => ({
    id: entry.id,
    pipeMaterial: entry.pipeMaterial,
    pipeSizeInches: String(entry.pipeSizeInches),
    openingWidthInches: String(entry.openingWidthInches),
    openingHeightInches: String(entry.openingHeightInches),
    pipeWallThicknessInches:
      Number(entry.pipeWallThicknessInches) > 0
        ? String(entry.pipeWallThicknessInches)
        : "",
  }));

  return (
    <DashboardShell
      title="Rect Structure Openings"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton href="/structures" label="Back to Structures" />
        <Link
          href="/structures/import"
          className="inline-flex items-center justify-center rounded-lg btn-plain px-3 py-1.5 text-xs font-semibold transition-colors"
        >
          Bulk Import
        </Link>
      </div>

      <div className="mt-4">
        <RectOpeningSizesForm
          action={saveRectOpeningSizes}
          defaultRows={defaultRows}
        />
      </div>
    </DashboardShell>
  );
}
