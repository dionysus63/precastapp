import Link from "next/link";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { SectionCard } from "@/components/dashboard/section-card";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { duplicateStructureTemplate } from "@/app/structures/actions";
import { castingNameForSheet } from "@/lib/casting-by-others";
import { standardPageWidthClassName } from "@/lib/page-width";
import { prisma } from "@/lib/prisma";
import {
  templateDiameterLabel,
  templateRectSizeLabel,
} from "@/lib/structure-template-list";
import {
  tableBodyClassName,
  tableCellBordersClassName,
  tableCellClassName,
  tableClassName,
  tableFlushWrapperClassName,
  tableHeaderCellClassName,
  tableRowClassName,
} from "@/lib/table-styles";

type TemplateRow = {
  id: string;
  name: string;
  agencyStandard: string | null;
  size: string;
  casting: string;
  active: boolean;
};

const cellClassName = `${tableCellClassName} whitespace-nowrap`;

export default async function StructuresPage() {
  const [templates, pipeOpeningCount, rectOpeningCount] = await Promise.all([
    prisma.structureTemplate.findMany({
      orderBy: { name: "asc" },
      include: {
        castingProduct: { select: { name: true } },
        extraCastings: {
          orderBy: { position: "asc" },
          select: { castingProduct: { select: { name: true } } },
        },
        diameters: {
          orderBy: { sortOrder: "asc" },
          select: { insideDiameterFeet: true },
        },
        rectSizes: {
          orderBy: { sortOrder: "asc" },
          select: { insideLengthInches: true, insideWidthInches: true },
        },
      },
    }),
    prisma.pipeOpeningSize.count(),
    prisma.rectOpeningSize.count(),
  ]);

  const circularRows: TemplateRow[] = [];
  const rectRows: TemplateRow[] = [];
  for (const template of templates) {
    const isCircular = template.shape === "CIRCULAR";
    (isCircular ? circularRows : rectRows).push({
      id: template.id,
      name: template.name,
      agencyStandard: template.agencyStandard,
      size: isCircular
        ? templateDiameterLabel(template.diameters)
        : templateRectSizeLabel(template.rectSizes),
      casting: castingNameForSheet(
        template.castingProduct?.name,
        false,
        template.extraCastings.map((extra) => ({
          name: extra.castingProduct.name,
        })),
      ),
      active: template.status === "ACTIVE",
    });
  }

  return (
    // Full width so the two tables can sit side by side on a wide screen;
    // the buttons keep their place at the end of the standard column.
    <DashboardShell title="Structures" width="full">
      <div
        className={`${standardPageWidthClassName} mb-4 flex flex-wrap justify-end gap-2`}
      >
        <Link
          href="/structures/pipe-openings"
          className="inline-flex items-center justify-center rounded-lg btn-plain px-4 py-2 text-xs font-semibold transition-colors"
        >
          Round Structure Openings ({pipeOpeningCount})
        </Link>
        <Link
          href="/structures/rect-openings"
          className="inline-flex items-center justify-center rounded-lg btn-plain px-4 py-2 text-xs font-semibold transition-colors"
        >
          Rect Structure Openings ({rectOpeningCount})
        </Link>
        <Link
          href="/structures/sheet-pdfs"
          className="inline-flex items-center justify-center rounded-lg btn-plain px-4 py-2 text-xs font-semibold transition-colors"
        >
          Sheet PDFs
        </Link>
        <Link
          href="/structures/import"
          className="inline-flex items-center justify-center rounded-lg btn-plain px-4 py-2 text-xs font-semibold transition-colors"
        >
          Bulk Import
        </Link>
        <Link
          href="/structures/new"
          className="inline-flex items-center justify-center rounded-lg btn-main px-4 py-2 text-xs font-semibold transition-colors"
        >
          New Template
        </Link>
      </div>

      {/* One table per shape: side by side when both fit, else circular
          first with rectangular under it. Each card is as wide as its table. */}
      <div className="flex flex-wrap items-start gap-3">
        <TemplatesTable
          title="Circular Templates"
          sizeLabel="Diameter"
          emptyText="No circular templates yet."
          rows={circularRows}
        />
        <TemplatesTable
          title="Rectangular Templates"
          sizeLabel="Inside Size"
          emptyText="No rectangular templates yet."
          rows={rectRows}
        />
      </div>
    </DashboardShell>
  );
}

function TemplatesTable({
  title,
  sizeLabel,
  emptyText,
  rows,
}: {
  title: string;
  /** Heading of the size column: what a size is for this shape. */
  sizeLabel: string;
  emptyText: string;
  rows: TemplateRow[];
}) {
  return (
    <SectionCard
      title={title}
      count={rows.length}
      noPadding
      className="min-w-0 max-w-full"
    >
      <div className={tableFlushWrapperClassName}>
        <table className={tableClassName}>
          <thead>
            <tr>
              <th className={tableHeaderCellClassName}>Name</th>
              <th className={tableHeaderCellClassName}>Agency / Standard</th>
              <th className={tableHeaderCellClassName}>{sizeLabel}</th>
              <th className={tableHeaderCellClassName}>Casting</th>
              <th className={tableHeaderCellClassName}>Status</th>
              <th className={tableHeaderCellClassName}>Actions</th>
            </tr>
          </thead>
          <tbody className={tableBodyClassName}>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className={`${tableCellBordersClassName} whitespace-nowrap px-4 py-8 text-sm text-slate-500`}
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className={tableRowClassName}>
                  <td className={`${cellClassName} font-medium text-slate-900`}>
                    {row.name}
                  </td>
                  <td className={`${cellClassName} text-slate-600`}>
                    {row.agencyStandard ?? "—"}
                  </td>
                  <td className={`${cellClassName} text-slate-600`}>
                    {row.size}
                  </td>
                  <td className={`${cellClassName} text-slate-600`}>
                    {row.casting || "—"}
                  </td>
                  <td className={cellClassName}>
                    <StatusBadge
                      label={row.active ? "Active" : "Inactive"}
                      variant={row.active ? "success" : "neutral"}
                    />
                  </td>
                  <td className={cellClassName}>
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/structures/${row.id}`}
                        className="inline-flex rounded-md btn-plain px-2 py-1 text-2xs font-medium"
                      >
                        Edit
                      </Link>
                      <form
                        action={duplicateStructureTemplate.bind(null, row.id)}
                      >
                        <button
                          type="submit"
                          title={`Create a copy of ${row.name}`}
                          className="inline-flex rounded-md btn-plain px-2 py-1 text-2xs font-medium"
                        >
                          Duplicate
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
