import { describe, expect, it } from "vitest";

import { SHEET_ON_JOB_NOTE } from "@/lib/quotes/saved-sheet-line";
import {
  applySheetChanges,
  findSheetChanges,
} from "@/lib/quotes/quote-sheet-changes";
import {
  formatRectStructureDescription,
  type RectQuoteStructureConfig,
} from "@/lib/quotes/rect-structure-workbook";
import {
  ALL_STRUCTURE_DESCRIPTION_PARTS,
  countedPipesText,
  nameCarriesRectSize,
  resolveStructureDescriptionParts,
  shortRectSize,
  type StructureDescriptionParts,
} from "@/lib/quotes/structure-description";
import {
  applyStructureDescriptionParts,
  isCalculatedStructureDescription,
  legacyStructureDescription,
} from "@/lib/quotes/structure-line-description";
import {
  formatStructureDescription,
  type QuoteStructureConfig,
} from "@/lib/quotes/structure-workbook";
import type { EditableQuoteLineItem } from "@/lib/quotes/types";

function round(patch: Partial<QuoteStructureConfig> = {}): QuoteStructureConfig {
  return {
    templateId: "mh",
    templateName: "5'Ø Storm MH",
    diameterFeet: 5,
    castingProductId: "cover",
    rimElevation: 33.15,
    lowInvertElevation: 28.75,
    bootCount: 1,
    detailLevel: "DRILL_SHEET",
    penetrations: [{ pipeMaterial: "HDPE", pipeSizeInches: 12, qty: 1 }],
    openings: [],
    wallHeightFeet: 2.5,
    totalPrice: 1327.5,
    ...patch,
  };
}

function rectOpening(
  pipeSizeInches: number | null,
  pipeMaterial: string | null,
): RectQuoteStructureConfig["openings"][number] {
  return {
    label: "A",
    wall: "UP",
    kind: "PIPE",
    pipeSizeInches,
    pipeMaterial,
  } as unknown as RectQuoteStructureConfig["openings"][number];
}

function rect(patch: Partial<RectQuoteStructureConfig> = {}): RectQuoteStructureConfig {
  return {
    shape: "RECTANGULAR",
    templateId: "cb",
    templateName: "4'x2'-6\" w/ Footing - 2' Sump",
    insideLengthFeet: 4,
    insideWidthFeet: 2.5,
    castingProductId: "grate",
    rimElevation: 33.1,
    lowInvertElevation: 29.55,
    hasTopSlab: false,
    hasBaseSlab: true,
    baseAttached: true,
    detailLevel: "FULL",
    openings: [rectOpening(12, "HDPE"), rectOpening(12, "HDPE")],
    wallHeightFeet: 4.5,
    totalPrice: 810,
    ...patch,
  };
}

function line(
  number: string,
  structure: QuoteStructureConfig | RectQuoteStructureConfig,
  patch: Partial<EditableQuoteLineItem> = {},
): EditableQuoteLineItem {
  const isRect = (structure as RectQuoteStructureConfig).shape === "RECTANGULAR";
  return {
    id: `line-${number}`,
    lineNumber: 0,
    type: "CONFIGURABLE_STRUCTURE",
    typeLabel: "Configurable Structure",
    item: number,
    description: isRect
      ? formatRectStructureDescription(structure as RectQuoteStructureConfig)
      : formatStructureDescription(structure as QuoteStructureConfig),
    qty: "1",
    unit: "EA",
    unitPrice: (structure.totalPrice ?? 0).toFixed(2),
    weight: "8000",
    yards: "",
    taxable: true,
    statusNote: SHEET_ON_JOB_NOTE,
    ...(isRect
      ? { rectStructureConfig: structure as RectQuoteStructureConfig }
      : { structureConfig: structure as QuoteStructureConfig }),
    ...patch,
  };
}

const only = (patch: Partial<StructureDescriptionParts>): StructureDescriptionParts => ({
  ...ALL_STRUCTURE_DESCRIPTION_PARTS,
  ...patch,
});

describe("the wording of a structure line", () => {
  it("reads a circular structure in one short line", () => {
    expect(formatStructureDescription(round())).toBe(
      "5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall, 12\" HDPE",
    );
  });

  it("says a rectangular size once when the template name has it", () => {
    expect(formatRectStructureDescription(rect())).toBe(
      "4'x2'-6\" w/ Footing - 2' Sump (No Top Slab), Rim 33.10, Inv 29.55, 4.5' Wall, (2) 12\" HDPE",
    );
  });

  it("puts the short size in front of a name that does not have it", () => {
    expect(
      formatRectStructureDescription(
        rect({
          templateName: "Type A Catch Basin",
          hasTopSlab: true,
          openings: [rectOpening(15, "RCP")],
        }),
      ),
    ).toBe(
      "4'x2'-6\" Type A Catch Basin (Top + Base), Rim 33.10, Inv 29.55, 4.5' Wall, 15\" RCP",
    );
  });

  it("counts equal pipes the same way on both shapes", () => {
    expect(
      formatStructureDescription(
        round({
          penetrations: [
            { pipeMaterial: "HDPE", pipeSizeInches: 12, qty: 2 },
            { pipeMaterial: "RCP", pipeSizeInches: 15, qty: 1 },
          ],
        }),
      ),
    ).toContain('(2) 12" HDPE, 15" RCP');
    expect(
      formatRectStructureDescription(
        rect({
          openings: [
            rectOpening(12, "HDPE"),
            rectOpening(15, "RCP"),
            rectOpening(12, "HDPE"),
            rectOpening(null, null),
          ],
        }),
      ),
    ).toContain('(2) 12" HDPE, 15" RCP');
  });

  it("leaves out a part that has nothing to say", () => {
    expect(
      formatStructureDescription(round({ penetrations: [], wallHeightFeet: undefined })),
    ).toBe("5'Ø Storm MH, Rim 33.15, Inv 28.75");
  });

  it("hides the parts a quote does not show, and always keeps what the price covers", () => {
    const byOthers = rect({ castingByOthers: true });
    expect(formatRectStructureDescription(byOthers, only({ pipes: false }))).toBe(
      "4'x2'-6\" w/ Footing - 2' Sump (No Top Slab), Rim 33.10, Inv 29.55, 4.5' Wall, Casting by others",
    );
    expect(
      formatRectStructureDescription(byOthers, {
        rimInvert: false,
        wallHeight: false,
        pipes: false,
      }),
    ).toBe("4'x2'-6\" w/ Footing - 2' Sump (No Top Slab), Casting by others");
    expect(formatStructureDescription(round(), only({ rimInvert: false }))).toBe(
      "5'Ø Storm MH, 2.5' Wall, 12\" HDPE",
    );
    expect(formatStructureDescription(round(), only({ wallHeight: false }))).toBe(
      "5'Ø Storm MH, Rim 33.15, Inv 28.75, 12\" HDPE",
    );
  });
});

describe("pieces of the wording", () => {
  it("counts pipes", () => {
    expect(countedPipesText([])).toBe("");
    expect(countedPipesText([{ sizeInches: 12, material: "HDPE" }])).toBe('12" HDPE');
    expect(
      countedPipesText([
        { sizeInches: 12, material: "HDPE", qty: 1 },
        { sizeInches: 12, material: "HDPE", qty: 2 },
        { sizeInches: 18, material: null },
      ]),
    ).toBe('(3) 12" HDPE, 18"');
  });

  it("writes a size short", () => {
    expect(shortRectSize(4, 2.5)).toBe("4'x2'-6\"");
    expect(shortRectSize(4, 4)).toBe("4'x4'");
    expect(shortRectSize(0.5, 10.25)).toBe("6\"x10'-3\"");
  });

  it("finds the size in a template name however it is written", () => {
    for (const name of [
      "4'x2'-6\" w/ Footing - 2' Sump",
      "4'-0\" x 2'-6\" CB",
      "CB 4 x 2.5",
      "2'6\" X 4' Catch Basin",
      "48\" x 30\" Box",
      "48x30 Box",
      "4’×2’-6” Box",
    ]) {
      expect(nameCarriesRectSize(name, 4, 2.5), name).toBe(true);
    }
    for (const name of [
      "Type A Catch Basin",
      "4'x4' CB",
      "14'x2'-6\" Vault",
      "4x4 - 2' Sump",
      "4' Storm MH",
      "",
    ]) {
      expect(nameCarriesRectSize(name, 4, 2.5), name).toBe(false);
    }
    // The inches after a foot count need an inch mark: 4x4 here, not 4'-2".
    expect(nameCarriesRectSize("4x4 - 2' Sump", 4, 4)).toBe(true);
    expect(nameCarriesRectSize(null, 4, 2.5)).toBe(false);
  });

  it("reads a setting that was never saved as shown", () => {
    expect(resolveStructureDescriptionParts(undefined)).toEqual(
      ALL_STRUCTURE_DESCRIPTION_PARTS,
    );
    expect(resolveStructureDescriptionParts({ pipes: false, wallHeight: null })).toEqual(
      { rimInvert: true, wallHeight: true, pipes: false },
    );
  });
});

describe("the wording of before 2026-12-07", () => {
  it("is still known, so an old quote's lines do not look typed", () => {
    expect(legacyStructureDescription(round())).toBe(
      "5'Ø Storm MH — Rim 33.15' / Inv 28.75' — 2.5' wall — Pipes: 1×12\" HDPE",
    );
    expect(legacyStructureDescription(rect())).toBe(
      "4'-0\" x 2'-6\" 4'x2'-6\" w/ Footing - 2' Sump (No Top Slab) — Rim 33.10' / Inv 29.55' — 4.5' wall — Pipes: 12\" HDPE, 12\" HDPE",
    );
    expect(
      isCalculatedStructureDescription(legacyStructureDescription(rect()), rect()),
    ).toBe(false);
    expect(
      isCalculatedStructureDescription(legacyStructureDescription(rect()), rect(), {
        legacy: true,
      }),
    ).toBe(true);
  });
});

describe("the quote's check boxes", () => {
  const noPipes = only({ pipes: false });

  it("rewrite every structure line the app described", () => {
    const lines = [line("A-1", rect()), line("A-4", round())];
    const hidden = applyStructureDescriptionParts(lines, noPipes, "all");
    expect(hidden.map((entry) => entry.description)).toEqual([
      "4'x2'-6\" w/ Footing - 2' Sump (No Top Slab), Rim 33.10, Inv 29.55, 4.5' Wall",
      "5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall",
    ]);
    // Ticked again: back to the full wording.
    const shown = applyStructureDescriptionParts(
      hidden,
      ALL_STRUCTURE_DESCRIPTION_PARTS,
      "all",
    );
    expect(shown.map((entry) => entry.description)).toEqual(
      lines.map((entry) => entry.description),
    );
  });

  it("leave a typed description, and any line that is not a structure, alone", () => {
    const typed = line("A-1", rect(), { description: "Special catch basin per detail 4" });
    const note: EditableQuoteLineItem = {
      ...line("A-9", round()),
      type: "NOTE",
      structureConfig: undefined,
      description: "Price is for material picked up",
    };
    const lines = [typed, note];
    expect(applyStructureDescriptionParts(lines, noPipes, "all")).toBe(lines);
  });

  it("also rewrite a line still in the old wording", () => {
    const old = line("A-4", round(), {
      description: legacyStructureDescription(round()),
    });
    expect(
      applyStructureDescriptionParts([old], noPipes, "all")[0].description,
    ).toBe("5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall");
  });

  it("change a line that comes in from a sheet, but not one being typed in", () => {
    // A line arrives in the full wording and takes the quote's boxes.
    expect(
      applyStructureDescriptionParts([line("A-4", round())], noPipes, "incoming")[0]
        .description,
    ).toBe("5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall");
    // With pipes shown, the estimator cuts the pipes off by hand: what is
    // left matches the shorter wording and must not snap back.
    const cut = line("A-4", round(), {
      description: "5'Ø Storm MH, Rim 33.15, Inv 28.75, 2.5' Wall",
    });
    const lines = [cut];
    expect(
      applyStructureDescriptionParts(lines, ALL_STRUCTURE_DESCRIPTION_PARTS, "incoming"),
    ).toBe(lines);
    // An old quote's line is not touched by an edit elsewhere on the quote.
    const old = [line("A-4", round(), { description: legacyStructureDescription(round()) })];
    expect(applyStructureDescriptionParts(old, noPipes, "incoming")).toBe(old);
  });
});

describe("a sheet changed after the quote hid a part", () => {
  it("does not take the shorter description for a typed one", () => {
    const before = round();
    const after = round({ rimElevation: 34.15, wallHeightFeet: 3.5, totalPrice: 1400 });
    const noPipes = only({ pipes: false });
    const current = applyStructureDescriptionParts(
      [line("A-4", before)],
      noPipes,
      "all",
    );
    const fresh = [line("A-4", after)];
    const changes = findSheetChanges(current, fresh);
    expect(changes.structures).toHaveLength(1);
    expect(changes.structures[0].descriptionKept).toBe(false);
    // The form writes the updated line for the quote's boxes again.
    const updated = applyStructureDescriptionParts(
      applySheetChanges(current, fresh),
      noPipes,
      "incoming",
    );
    expect(updated[0].description).toBe(
      "5'Ø Storm MH, Rim 34.15, Inv 28.75, 3.5' Wall",
    );
    expect(findSheetChanges(updated, fresh).structures).toHaveLength(0);
  });

  it("updates a line still in the old wording, and keeps a typed one", () => {
    const before = round();
    const after = round({ rimElevation: 34.15, wallHeightFeet: 3.5, totalPrice: 1400 });
    const fresh = [line("A-4", after)];
    const old = [line("A-4", before, { description: legacyStructureDescription(before) })];
    expect(applySheetChanges(old, fresh)[0].description).toBe(
      formatStructureDescription(after),
    );
    const typed = [line("A-4", before, { description: "Storm manhole, see sheet C-4" })];
    const changes = findSheetChanges(typed, fresh);
    expect(changes.structures[0].descriptionKept).toBe(true);
    expect(applySheetChanges(typed, fresh)[0].description).toBe(
      "Storm manhole, see sheet C-4",
    );
  });
});
