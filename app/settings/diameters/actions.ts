"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  Prisma,
  AppPermission,
  MoldDiameterBasis,
} from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { returnActionError } from "@/lib/server/action-errors";

type DiameterConfigPayload = {
  label: string | null;
  insideDiameterFeet: number;
  wallThicknessInches: number | null;
  maxBaseHeightFeet: number;
  maxRiserHeightFeet: number;
  keyHeightFeet: number;
  /** False = keyless mold; keyHeightFeet is kept but ignored by the calc. */
  hasKey: boolean;
  sheetDiameterBasis: MoldDiameterBasis;
};

function decimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(String(value));
}

function parseDiameterConfigPayload(formData: FormData): DiameterConfigPayload[] {
  const raw = String(formData.get("payload") ?? "").trim();
  if (!raw) {
    throw new Error("Missing diameter config data.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid diameter config data.");
  }

  const rows = Array.isArray(parsed) ? parsed : [];
  const result: DiameterConfigPayload[] = [];

  for (const item of rows) {
    const row = item as Record<string, unknown>;
    const label = String(row.label ?? "").trim() || null;
    const insideDiameterFeet = Number(row.insideDiameterFeet);
    const wallRaw = String(row.wallThicknessInches ?? "").trim();
    const wallThicknessInches = wallRaw === "" ? null : Number(wallRaw);
    const maxBaseHeightFeet = Number(row.maxBaseHeightFeet);
    const maxRiserHeightFeet = Number(row.maxRiserHeightFeet);
    // A keyless mold's key height is hidden in the grid and ignored by the
    // calc; whatever was there is kept so switching the key back on restores
    // it, and a blank or bad value can't drop the row.
    const hasKey = row.hasKey !== false;
    const rawKeyHeight = Number(row.keyHeightFeet);
    const keyHeightFeet =
      hasKey || (Number.isFinite(rawKeyHeight) && rawKeyHeight >= 0)
        ? rawKeyHeight
        : 0;
    const sheetDiameterBasis =
      row.sheetDiameterBasis === MoldDiameterBasis.OUTSIDE
        ? MoldDiameterBasis.OUTSIDE
        : MoldDiameterBasis.INSIDE;

    if (
      !Number.isFinite(insideDiameterFeet) ||
      insideDiameterFeet <= 0 ||
      !Number.isFinite(maxBaseHeightFeet) ||
      maxBaseHeightFeet <= 0 ||
      !Number.isFinite(maxRiserHeightFeet) ||
      maxRiserHeightFeet <= 0 ||
      !Number.isFinite(keyHeightFeet) ||
      keyHeightFeet < 0
    ) {
      continue;
    }

    if (
      wallThicknessInches != null &&
      (!Number.isFinite(wallThicknessInches) || wallThicknessInches <= 0)
    ) {
      throw new Error(
        `Wall thickness for ${insideDiameterFeet}' must be a positive number of inches (or blank).`,
      );
    }

    if (
      sheetDiameterBasis === MoldDiameterBasis.OUTSIDE &&
      wallThicknessInches == null
    ) {
      throw new Error(
        `Enter a wall thickness for ${label ?? `${insideDiameterFeet}'`} — drill sheets can't show its outside diameter without one.`,
      );
    }

    result.push({
      label,
      insideDiameterFeet,
      wallThicknessInches,
      maxBaseHeightFeet,
      maxRiserHeightFeet,
      keyHeightFeet,
      hasKey,
      sheetDiameterBasis,
    });
  }

  return result;
}

/** Errors come back as `{ error }` (see returnActionError). */
export async function saveStructureDiameterConfigs(formData: FormData) {
  await requirePermission(AppPermission.SETTINGS_MANAGE);
  return returnActionError(() => saveStructureDiameterConfigsOrThrow(formData));
}

async function saveStructureDiameterConfigsOrThrow(formData: FormData) {
  const entries = parseDiameterConfigPayload(formData);

  const keys = new Set<number>();
  for (const entry of entries) {
    if (keys.has(entry.insideDiameterFeet)) {
      throw new Error(`Duplicate diameter ${entry.insideDiameterFeet}'.`);
    }
    keys.add(entry.insideDiameterFeet);
  }

  // Upsert by inside diameter so config ids stay stable for anything that
  // refers to a mold. A mold holds no prices: round structures are priced by
  // their template (Pricing → Structures).
  await prisma.$transaction(async (tx) => {
    const existing = await tx.structureDiameterConfig.findMany();
    const existingByDiameter = new Map(
      existing.map((config) => [Number(config.insideDiameterFeet), config]),
    );

    const keptIds = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      const geometry = {
        label: entry.label,
        wallThicknessInches:
          entry.wallThicknessInches != null
            ? decimal(entry.wallThicknessInches)
            : null,
        maxBaseHeightFeet: decimal(entry.maxBaseHeightFeet),
        maxRiserHeightFeet: decimal(entry.maxRiserHeightFeet),
        keyHeightFeet: decimal(entry.keyHeightFeet),
        hasKey: entry.hasKey,
        sheetDiameterBasis: entry.sheetDiameterBasis,
        sortOrder: index,
      };
      const current = existingByDiameter.get(entry.insideDiameterFeet);
      const config = current
        ? await tx.structureDiameterConfig.update({
            where: { id: current.id },
            data: geometry,
          })
        : await tx.structureDiameterConfig.create({
            data: {
              ...geometry,
              insideDiameterFeet: decimal(entry.insideDiameterFeet),
            },
          });
      keptIds.add(config.id);
    }

    // Molds removed from the grid go away entirely.
    await tx.structureDiameterConfig.deleteMany({
      where: { id: { notIn: [...keptIds] } },
    });
  });

  revalidatePath("/settings");
  revalidatePath("/settings/diameters");
  redirect("/settings/diameters?success=1");
}
