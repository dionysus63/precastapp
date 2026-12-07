"use server";

import { revalidatePath } from "next/cache";
import { Prisma, AppPermission } from "@/app/generated/prisma/client";
import { requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { returnActionError } from "@/lib/server/action-errors";

type RectOpeningPayload = {
  /** Existing catalog row id, so a material rename keeps the row. */
  id: string | null;
  /** Combined material/type description, e.g. "PVC SDR35". */
  pipeMaterial: string;
  pipeSizeInches: number;
  openingWidthInches: number;
  openingHeightInches: number;
  pipeWallThicknessInches: number;
};

function decimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(String(value));
}

function parseRectOpeningsPayload(formData: FormData): RectOpeningPayload[] {
  const raw = String(formData.get("payload") ?? "").trim();
  if (!raw) {
    throw new Error("Missing rectangular opening data.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid rectangular opening data.");
  }

  const rows = Array.isArray(parsed) ? parsed : [];
  const result: RectOpeningPayload[] = [];

  for (const item of rows) {
    const row = item as Record<string, unknown>;
    const pipeMaterial = String(row.pipeMaterial ?? "").trim();
    const pipeSizeInches = Number(row.pipeSizeInches);
    const openingWidthInches = Number(row.openingWidthInches);
    const openingHeightInches = Number(row.openingHeightInches);

    if (
      !pipeMaterial ||
      !Number.isFinite(pipeSizeInches) ||
      pipeSizeInches <= 0 ||
      !Number.isFinite(openingWidthInches) ||
      openingWidthInches <= 0 ||
      !Number.isFinite(openingHeightInches) ||
      openingHeightInches <= 0
    ) {
      continue;
    }

    const wallRaw = Number(row.pipeWallThicknessInches);
    const pipeWallThicknessInches =
      Number.isFinite(wallRaw) && wallRaw > 0 ? wallRaw : 0;

    result.push({
      id: String(row.id ?? "").trim() || null,
      pipeMaterial,
      pipeSizeInches,
      openingWidthInches,
      openingHeightInches,
      pipeWallThicknessInches,
    });
  }

  return result;
}

/**
 * Errors come back as `{ error }` (see returnActionError); a save that went
 * through comes back as `{ success }`, the message the page shows.
 */
export async function saveRectOpeningSizes(formData: FormData) {
  await requirePermission(AppPermission.STRUCTURES_MANAGE);
  return returnActionError(() => saveRectOpeningSizesOrThrow(formData));
}

async function saveRectOpeningSizesOrThrow(formData: FormData) {
  const entries = parseRectOpeningsPayload(formData);

  const keys = new Set<string>();
  for (const entry of entries) {
    const key = `${entry.pipeMaterial.toLowerCase()}|${entry.pipeSizeInches}`;
    if (keys.has(key)) {
      throw new Error(
        `Duplicate entry for ${entry.pipeSizeInches}" ${entry.pipeMaterial}.`,
      );
    }
    keys.add(key);
  }

  // Upsert by id, then by material/size, so catalog ids stay stable through
  // a settings save (including a material rename). An opening is not charged
  // for (only a boot is, and a rectangular opening has none), so no price is
  // saved here; prices typed before that rule are left where they are.
  await prisma.$transaction(async (tx) => {
    const existing = await tx.rectOpeningSize.findMany();
    const existingById = new Map(existing.map((row) => [row.id, row]));
    const existingByKey = new Map(
      existing.map((row) => [
        `${row.pipeMaterial.trim().toLowerCase()}|${Number(row.pipeSizeInches)}`,
        row,
      ]),
    );

    const claimed = new Set<string>();
    const matches = entries.map((entry) => {
      const key = `${entry.pipeMaterial.toLowerCase()}|${entry.pipeSizeInches}`;
      const byId = entry.id ? existingById.get(entry.id) : undefined;
      const match =
        byId && !claimed.has(byId.id) ? byId : existingByKey.get(key);
      if (!match || claimed.has(match.id)) {
        return null;
      }
      claimed.add(match.id);
      return match;
    });

    // Remove dropped rows first so a renamed row can take over their key.
    await tx.rectOpeningSize.deleteMany({
      where: { id: { notIn: [...claimed] } },
    });

    for (const [index, entry] of entries.entries()) {
      const data = {
        pipeMaterial: entry.pipeMaterial,
        pipeSizeInches: decimal(entry.pipeSizeInches),
        openingWidthInches: decimal(entry.openingWidthInches),
        openingHeightInches: decimal(entry.openingHeightInches),
        pipeWallThicknessInches: decimal(entry.pipeWallThicknessInches),
        sortOrder: index,
      };
      const current = matches[index];
      if (current) {
        await tx.rectOpeningSize.update({ where: { id: current.id }, data });
      } else {
        await tx.rectOpeningSize.create({ data });
      }
    }
  });

  revalidatePath("/structures");
  revalidatePath("/structures/rect-openings");
  // No redirect: the form reloads the page itself and shows this as a toast
  // (a redirect back to the same page doesn't refresh on the office LAN —
  // see lib/reload-after-action).
  return { success: "Rect Structure Openings saved." };
}
