import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  StructureTemplateForm,
  type StructureTemplateFormValue,
} from "@/components/structures/structure-template-form";
import { DeleteStructureTemplateButton } from "@/components/structures/delete-structure-template-button";
import {
  updateStructureTemplate,
  duplicateStructureTemplate,
  loadCastingProductOptions,
} from "@/app/structures/actions";
import {
  PriceListSwitcher,
  pickSelectedPriceList,
} from "@/components/structures/price-list-switcher";
import { prisma } from "@/lib/prisma";
import { listPriceListOptions } from "@/lib/price-list-service";
import { formatDiscountPercent } from "@/lib/pricing/discount-groups";

import { BackButton } from "@/components/dashboard/back-button";
type EditStructureTemplatePageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ priceList?: string }>;
};

function decimalToString(value: { toString(): string } | null): string {
  return value === null ? "" : String(value);
}

export default async function EditStructureTemplatePage({
  params,
  searchParams,
}: EditStructureTemplatePageProps) {
  const { id } = await params;
  const { priceList } = await searchParams;

  const [template, castingOptions, sheetPdfs, molds, priceLists] = await Promise.all([
    prisma.structureTemplate.findUnique({
      where: { id },
      include: {
        diameters: { orderBy: { sortOrder: "asc" } },
        rectSizes: { orderBy: { sortOrder: "asc" } },
        extraCastings: {
          orderBy: { position: "asc" },
          select: { castingProductId: true },
        },
        _count: { select: { jobStructures: true } },
      },
    }),
    loadCastingProductOptions(),
    prisma.sheetPdf.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        shape: true,
        hasTopSlab: true,
        hasBaseSlab: true,
      },
    }),
    prisma.structureDiameterConfig.findMany({
      orderBy: { sortOrder: "asc" },
    }),
    listPriceListOptions(),
  ]);

  if (!template) {
    notFound();
  }

  const selectedPriceList = pickSelectedPriceList(priceLists, priceList);
  const circularPriceEntry =
    selectedPriceList && template.shape === "CIRCULAR"
      ? await prisma.circularTemplatePriceListEntry.findUnique({
          where: {
            priceListId_templateId: {
              priceListId: selectedPriceList.id,
              templateId: template.id,
            },
          },
        })
      : null;
  const rectPriceEntry = selectedPriceList
    ? await prisma.rectTemplatePriceListEntry.findUnique({
        where: {
          priceListId_templateId: {
            priceListId: selectedPriceList.id,
            templateId: template.id,
          },
        },
      })
    : null;

  const moldOptions = molds.map((mold) => ({
    label: mold.label,
    insideDiameterFeet: Number(mold.insideDiameterFeet),
    wallThicknessInches:
      mold.wallThicknessInches != null
        ? Number(mold.wallThicknessInches)
        : null,
    maxBaseHeightFeet: Number(mold.maxBaseHeightFeet),
    maxRiserHeightFeet: Number(mold.maxRiserHeightFeet),
    hasKey: mold.hasKey,
    sheetDiameterBasis: mold.sheetDiameterBasis,
  }));

  const defaultValue: StructureTemplateFormValue = {
    name: template.name,
    agencyStandard: template.agencyStandard ?? "",
    inspection: template.inspection ?? "",
    shape: template.shape as "CIRCULAR" | "RECTANGULAR",
    wallThicknessInches: decimalToString(template.wallThicknessInches),
    baseSlabThicknessInches: decimalToString(template.baseSlabThicknessInches),
    topSlabThicknessInches: decimalToString(template.topSlabThicknessInches),
    castingProductId: template.castingProductId ?? "",
    extraCastingProductIds: template.extraCastings.map(
      (extra) => extra.castingProductId,
    ),
    minimumBrickInches: decimalToString(template.minimumBrickInches),
    connectionType: template.connectionType as StructureTemplateFormValue["connectionType"],
    sumpMode: template.sumpMode as "DEFAULT" | "FIXED",
    sumpFixedInches: decimalToString(template.sumpFixedInches),
    openingToJointMinTopInches: decimalToString(
      template.openingToJointMinTopInches,
    ),
    openingToJointMinBottomInches: decimalToString(
      template.openingToJointMinBottomInches,
    ),
    topSlabOpeningInches:
      template.topSlabOpeningInches != null
        ? String(template.topSlabOpeningInches)
        : "",
    circularWallPricePerFoot: circularPriceEntry
      ? String(circularPriceEntry.wallPricePerFoot)
      : "",
    circularBasePrice: circularPriceEntry
      ? String(circularPriceEntry.basePrice)
      : "",
    rectWallPricePerFoot: rectPriceEntry
      ? String(rectPriceEntry.wallPricePerFoot)
      : "",
    rectMinPricingHeightFeet: decimalToString(template.rectMinPricingHeightFeet),
    rectTopSlabOpeningLengthInches: decimalToString(
      template.rectTopSlabOpeningLengthInches,
    ),
    rectTopSlabOpeningWidthInches: decimalToString(
      template.rectTopSlabOpeningWidthInches,
    ),
    rectTopSlabOpeningSide: template.rectTopSlabOpeningSide ?? "UP",
    rectStepsOffsetInches: decimalToString(template.rectStepsOffsetInches),
    rectTopSlabPrice: rectPriceEntry ? String(rectPriceEntry.topSlabPrice) : "",
    rectBaseSlabPrice: rectPriceEntry
      ? String(rectPriceEntry.baseSlabPrice)
      : "",
    // 0 shows as an empty box: no discount.
    deliveredDiscountPercent: template.deliveredDiscountPercent.isZero()
      ? ""
      : formatDiscountPercent(template.deliveredDiscountPercent),
    pickupDiscountPercent: template.pickupDiscountPercent.isZero()
      ? ""
      : formatDiscountPercent(template.pickupDiscountPercent),
    sheetPdfId: template.sheetPdfId ?? "",
    status: template.status as "ACTIVE" | "INACTIVE",
    notes: template.notes ?? "",
    diameters: template.diameters.map((diameter) => ({
      id: diameter.id,
      insideDiameterFeet: decimalToString(diameter.insideDiameterFeet),
    })),
    rectSizes: template.rectSizes.map((size) => ({
      id: size.id,
      insideLengthInches: String(size.insideLengthInches),
      insideWidthInches: String(size.insideWidthInches),
    })),
  };

  const updateAction = updateStructureTemplate.bind(null, template.id);

  return (
    <DashboardShell
      title={`Edit ${template.name}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton href="/structures" label="Back to Structures" />
        <div className="flex flex-wrap items-center gap-3">
          <PriceListSwitcher
            priceLists={priceLists}
            selectedId={selectedPriceList?.id ?? null}
            basePath={`/structures/${template.id}`}
          />
          <form action={duplicateStructureTemplate.bind(null, template.id)}>
            <button
              type="submit"
              title={`Create a copy of ${template.name}`}
              className="inline-flex items-center justify-center rounded-lg btn-plain px-4 py-2 text-xs font-semibold transition-colors"
            >
              Duplicate
            </button>
          </form>
          <DeleteStructureTemplateButton templateId={template.id} />
        </div>
      </div>

      <div className="mt-4">
        <StructureTemplateForm
          key={selectedPriceList?.id ?? "no-list"}
          action={updateAction}
          cancelHref="/structures"
          submitLabel="Save Changes"
          defaultValue={defaultValue}
          expectedUpdatedAt={template.updatedAt.toISOString()}
          castingOptions={castingOptions}
          sheetPdfOptions={sheetPdfs}
          moldOptions={moldOptions}
          priceListId={selectedPriceList?.id ?? null}
          priceListName={selectedPriceList?.name ?? null}
          sheetCount={template._count.jobStructures}
        />
      </div>

      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
        Drill sheets print on the Sheet PDF picked above
        {template.shape === "RECTANGULAR"
          ? ""
          : " (a round template without one falls back to the generated layout)"}
        . Add, replace and save the blank drawings in{" "}
        <Link
          href="/structures/sheet-pdfs"
          className="font-semibold text-slate-800 underline"
        >
          Sheet PDFs
        </Link>
        .
      </div>
    </DashboardShell>
  );
}
