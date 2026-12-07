// What a structure line of a quote says, by the parts the quote shows.
//
// A structure line keeps the calculation it came from (its stored config),
// so its description can be written again when a check box above the quote's
// lines is ticked or cleared. A description the estimator typed is never
// written over: a line counts as "as calculated" only while its description
// is one of the wordings the app itself writes for that line.
//
// Pure, so the rules are unit-testable.

import { castingsByOthersNote } from "@/lib/casting-by-others";
import { formatFeetInchesShort } from "@/lib/drill-sheet";
import {
  formatRectStructureDescription,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import {
  everyStructureDescriptionParts,
  type StructureDescriptionParts,
} from "@/lib/quotes/structure-description";
import {
  formatStructureDescription,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";
import { allStructureCastings } from "@/lib/structure-castings";

type AnyStructureConfig = QuoteStructureConfig | RectQuoteStructureConfig;

function isRectConfig(
  config: AnyStructureConfig,
): config is RectQuoteStructureConfig {
  return (config as RectQuoteStructureConfig).shape === "RECTANGULAR";
}

/** The calculation a structure line carries, or null for any other line. */
export function structureLineConfig(
  line: Pick<EditableQuoteLineItem, "structureConfig" | "rectStructureConfig">,
): AnyStructureConfig | null {
  return line.rectStructureConfig ?? line.structureConfig ?? null;
}

/** The description the app writes for a calculation, with these parts. */
export function describeStructureConfig(
  config: AnyStructureConfig,
  parts?: StructureDescriptionParts,
): string {
  return isRectConfig(config)
    ? formatRectStructureDescription(config, parts)
    : formatStructureDescription(config, parts);
}

function byOthersNote(config: AnyStructureConfig): string {
  return castingsByOthersNote(
    allStructureCastings(
      config.castingProductId,
      config.castingByOthers,
      config.extraCastings,
    ),
  );
}

/**
 * The wording before 2026-12-07, long dashes and all. Only read, never
 * written: a quote saved with it is still told apart from a typed one.
 */
export function legacyStructureDescription(config: AnyStructureConfig): string {
  const byOthers = byOthersNote(config);
  if (isRectConfig(config)) {
    const size = `${formatFeetInchesShort(config.insideLengthFeet)} x ${formatFeetInchesShort(config.insideWidthFeet)}`;
    const slabs =
      config.hasTopSlab && config.hasBaseSlab
        ? "Top + Base"
        : config.hasTopSlab
          ? "Top Slab, Open Bottom"
          : config.hasBaseSlab
            ? "No Top Slab"
            : "Open Top + Bottom";
    const wall =
      config.wallHeightFeet != null
        ? ` — ${config.wallHeightFeet.toFixed(1)}' wall`
        : "";
    const pipeSummary = config.openings
      .filter((opening) => opening.pipeSizeInches != null)
      .map((opening) =>
        `${opening.pipeSizeInches}" ${opening.pipeMaterial ?? ""}`.trim(),
      )
      .join(", ");
    return `${size} ${config.templateName ?? "Rect Structure"} (${slabs}) — Rim ${config.rimElevation.toFixed(2)}' / Inv ${config.lowInvertElevation.toFixed(2)}'${wall}${pipeSummary ? ` — Pipes: ${pipeSummary}` : ""}${byOthers ? ` — ${byOthers}` : ""}`;
  }
  const wall =
    config.wallHeightFeet != null
      ? `${config.wallHeightFeet.toFixed(1)}' wall`
      : "";
  const pipes = (config.penetrations ?? [])
    .map(
      (penetration) =>
        `${penetration.qty}×${penetration.pipeSizeInches}" ${penetration.pipeMaterial}`,
    )
    .join(", ");
  const base =
    `${config.templateName ?? "Structure"} — Rim ${config.rimElevation.toFixed(2)}' / Inv ${config.lowInvertElevation.toFixed(2)}'${wall ? ` — ${wall}` : ""}`.trim();
  const described = pipes ? `${base} — Pipes: ${pipes}` : base;
  return byOthers ? `${described} — ${byOthers}` : described;
}

/**
 * Whether a description is one the app wrote for this calculation, with any
 * of the parts shown or hidden. `legacy` also takes the wording of before
 * 2026-12-07.
 */
export function isCalculatedStructureDescription(
  description: string,
  config: AnyStructureConfig,
  options: { legacy?: boolean } = {},
): boolean {
  const text = description.trim();
  if (
    everyStructureDescriptionParts().some(
      (parts) => describeStructureConfig(config, parts).trim() === text,
    )
  ) {
    return true;
  }
  return options.legacy === true && legacyStructureDescription(config).trim() === text;
}

/**
 * The lines with their structure descriptions written for these parts.
 * Returns the same array when nothing changes.
 *
 * - "incoming" is for lines as they arrive or are updated from a sheet:
 *   only a description in the full wording, which is how every line is
 *   handed over, is rewritten. A line the estimator is typing in is left
 *   alone, also when what they typed happens to match a shorter wording.
 * - "all" is for a check box ticked or cleared: every description the app
 *   wrote follows, whichever parts it showed and also in the wording of
 *   before 2026-12-07. Only a typed description stays.
 */
export function applyStructureDescriptionParts(
  lineItems: EditableQuoteLineItem[],
  parts: StructureDescriptionParts,
  which: "incoming" | "all",
): EditableQuoteLineItem[] {
  let changed = false;
  const next = lineItems.map((line) => {
    const config = structureLineConfig(line);
    if (!config || line.type !== "CONFIGURABLE_STRUCTURE") {
      return line;
    }
    const wanted = describeStructureConfig(config, parts);
    const text = line.description.trim();
    if (text === wanted.trim()) {
      return line;
    }
    const rewrite =
      which === "incoming"
        ? text === describeStructureConfig(config).trim()
        : isCalculatedStructureDescription(text, config, { legacy: true });
    if (!rewrite) {
      return line;
    }
    changed = true;
    return { ...line, description: wanted };
  });
  return changed ? next : lineItems;
}

/** Whether the quote has a line the check boxes can speak for. */
export function hasCalculatedStructureLine(
  lineItems: EditableQuoteLineItem[],
): boolean {
  return lineItems.some((line) => {
    const config = structureLineConfig(line);
    return (
      config != null &&
      line.type === "CONFIGURABLE_STRUCTURE" &&
      isCalculatedStructureDescription(line.description, config, { legacy: true })
    );
  });
}
