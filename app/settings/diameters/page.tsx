import Link from "next/link";
import { SectionCard } from "@/components/dashboard/section-card";
import { SettingsFeedback } from "@/components/settings/settings-form-fields";
import {
  StructureDiameterConfigForm,
  type DiameterConfigRow,
} from "@/components/settings/structure-diameter-config-form";
import { SettingsShell } from "@/components/settings/settings-shell";
import { saveStructureDiameterConfigs } from "@/app/settings/diameters/actions";
import { prisma } from "@/lib/prisma";

type StructureDiametersSettingsPageProps = {
  searchParams: Promise<{
    success?: string;
    error?: string;
  }>;
};

export default async function StructureDiametersSettingsPage({
  searchParams,
}: StructureDiametersSettingsPageProps) {
  const params = await searchParams;
  const configs = await prisma.structureDiameterConfig.findMany({
    orderBy: { sortOrder: "asc" },
  });

  const defaultRows: DiameterConfigRow[] = configs.map((config) => {
    return {
      id: config.id,
      label: config.label ?? "",
      insideDiameterFeet: String(config.insideDiameterFeet),
      wallThicknessInches:
        config.wallThicknessInches != null
          ? String(config.wallThicknessInches)
          : "",
      maxBaseHeightFeet: String(config.maxBaseHeightFeet),
      maxRiserHeightFeet: String(config.maxRiserHeightFeet),
      keyHeightFeet: String(config.keyHeightFeet),
      hasKey: config.hasKey,
      sheetDiameterBasis: config.sheetDiameterBasis,
    };
  });

  return (
    <SettingsShell
      title="Structure Molds"
    >
      <SettingsFeedback
        error={params.error ? decodeURIComponent(params.error) : null}
        success={params.success ? "Settings saved." : null}
      />

      <SectionCard
        title="Mold Registry"
        description="A mold holds the size and pour limits. Round structure prices belong to the template."
        action={
          <Link
            href="/pricing?tab=structures"
            className="rounded-lg btn-plain px-3 py-1.5 text-2xs font-semibold"
          >
            Template Prices
          </Link>
        }
      >
        <StructureDiameterConfigForm
          action={saveStructureDiameterConfigs}
          defaultRows={defaultRows}
        />
      </SectionCard>
    </SettingsShell>
  );
}
