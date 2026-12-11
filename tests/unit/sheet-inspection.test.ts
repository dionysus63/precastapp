import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { RectSheetPreviewMeta } from "@/components/drill-sheets/rect-sheet-preview";
import {
  buildDrillSheetDetail,
  type DrillSheetWithDetail,
} from "@/lib/drill-sheet-detail";
import {
  buildDrillSheetFieldMap,
  listTemplatePdfFields,
} from "@/lib/drill-sheet-template-pdf";
import {
  computeRectStructure,
  type RectTemplateConfig,
} from "@/lib/rect-structure";
import {
  buildRectSheetFieldMap,
  fillRectSheetTemplatePdf,
} from "@/lib/rect-template-pdf";
import { RECT_SHEET_TEMPLATE_FIELD_NAMES } from "@/lib/rect-template-pdf-fields";
import {
  INSPECTION_FIELD,
  inspectionPlaceholder,
  sheetInspection,
} from "@/lib/sheet-inspection";
import {
  buildNestedCreate,
  parseTemplateData,
} from "@/lib/structure-template-payload";

// A template can carry the inspection of its drill sheets. A sheet with its
// own keeps it; a sheet without one prints the template's, read when the PDF
// is made.

describe("which inspection a sheet prints", () => {
  it("is the sheet's own when it has one", () => {
    expect(sheetInspection("Town of Islip", "NYSDOT")).toBe("Town of Islip");
  });

  it("is the template's when the sheet has none", () => {
    expect(sheetInspection("", "NYSDOT")).toBe("NYSDOT");
    expect(sheetInspection(null, "NYSDOT")).toBe("NYSDOT");
    expect(sheetInspection("   ", " NYSDOT ")).toBe("NYSDOT");
  });

  it("is blank when neither has one", () => {
    expect(sheetInspection(null, null)).toBe("");
    expect(sheetInspection("", undefined)).toBe("");
  });

  it("greys the template's inspection into an empty box", () => {
    expect(inspectionPlaceholder("NYSDOT")).toBe("NYSDOT");
    expect(inspectionPlaceholder("  ")).toBeUndefined();
    expect(inspectionPlaceholder(null)).toBeUndefined();
  });
});

describe("the template page", () => {
  const typed = {
    name: "DOT Type G",
    shape: "RECTANGULAR",
    wallThicknessInches: "8",
    baseSlabThicknessInches: "8",
    topSlabThicknessInches: "8",
    minimumBrickInches: "0",
    openingToJointMinTopInches: "0",
    openingToJointMinBottomInches: "0",
    rectSizes: [{ insideLengthInches: "48", insideWidthInches: "48" }],
  };

  it("keeps the inspection typed on a template", () => {
    const payload = parseTemplateData({ ...typed, inspection: "  NYSDOT " });
    expect(payload.inspection).toBe("NYSDOT");
    expect(buildNestedCreate(payload).inspection).toBe("NYSDOT");
  });

  it("stores none when the box is left empty", () => {
    expect(parseTemplateData({ ...typed, inspection: " " }).inspection).toBeNull();
    expect(parseTemplateData(typed).inspection).toBeNull();
  });
});

describe("a saved round sheet", () => {
  const sheet = (
    ownInspection: string | null,
    templateInspection: string | null,
  ) =>
    ({
      id: "s1",
      structureNumber: "MH-1",
      weight: null,
      structureTemplate: {
        name: "Storm 4' MH",
        agencyStandard: null,
        inspection: templateInspection,
        shape: "CIRCULAR",
        topSlabOpeningInches: null,
        sheetPdf: null,
      },
      castings: [],
      openings: [],
      sections: [
        { role: "BASE", heightFeet: 4, label: null, hasBottomKey: false, hasTopKey: true },
      ],
      calc: {
        rimElevation: 110,
        lowestInvertFeet: 100,
        sumpFeet: 0.25,
        castingHeightFeet: 0.5,
        topSlabThicknessFeet: 0.6667,
        wallHeightFeet: 4,
        brickFeet: 0.33,
        hasKey: true,
        totalHeightFeet: 6,
        baseSlabThicknessFeet: 0.6667,
        wallPrice: 0,
        bootsPrice: 0,
        totalPrice: 0,
        errorMessage: null,
        contractorName: null,
        projectName: null,
        sheetDate: null,
        insideDiameterFeet: 4,
        hasSteps: false,
        inspection: ownInspection,
        approvedBy: null,
        useBase: null,
        useRiser: null,
        brickAdjustment: null,
      },
    }) as unknown as DrillSheetWithDetail;

  const printed = (own: string | null, template: string | null) => {
    const detail = buildDrillSheetDetail(sheet(own, template), []);
    if (!detail) {
      throw new Error("no detail");
    }
    return buildDrillSheetFieldMap(detail.meta, detail.result).inspection;
  };

  it("prints its template's inspection when it has none of its own", () => {
    expect(printed(null, "NYSDOT")).toBe("NYSDOT");
  });

  it("follows the template when the template changes", () => {
    expect(printed(null, "SCDPW")).toBe("SCDPW");
  });

  it("keeps an inspection typed on the sheet", () => {
    expect(printed("Town of Islip", "NYSDOT")).toBe("Town of Islip");
  });

  it("leaves the box empty when neither has one", () => {
    expect(printed(null, null)).toBe("");
  });
});

describe("a rectangular sheet", () => {
  const TEMPLATE: RectTemplateConfig = {
    wallThicknessInches: 8,
    baseSlabThicknessInches: 8,
    topSlabThicknessInches: 8,
    minimumBrickInches: 4,
    sumpMode: "FIXED",
    sumpFixedInches: 24,
    wallPricePerFoot: 0,
    minPricingHeightFeet: 0,
    topSlabPrice: 0,
    baseSlabPrice: 0,
    topSlabOpeningLengthInches: null,
    topSlabOpeningWidthInches: null,
    topSlabOpeningSide: null,
  };
  const result = computeRectStructure({
    rimElevation: 103.4,
    castingHeightFeet: 0.42,
    insideLengthFeet: 4,
    insideWidthFeet: 3,
    baseAttached: true,
    template: TEMPLATE,
    openingSizes: [],
    openings: [],
    sectionHeightsFeet: [],
    jointKeys: [],
    topSlabOpening: null,
  });
  const meta: RectSheetPreviewMeta = {
    structureNumber: "CB-12",
    contractor: "ABC Paving",
    project: "Route 25 Drainage",
    templateName: "DOT - Type G",
    castingName: null,
  };

  async function pdfWithFields(names: string[]) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([792, 612]);
    const form = doc.getForm();
    names.forEach((name, index) => {
      form.createTextField(name).addToPage(page, {
        x: 40,
        y: 560 - index * 30,
        width: 200,
        height: 18,
      });
    });
    return doc.save();
  }

  it("hands the drawing its inspection", () => {
    expect(
      buildRectSheetFieldMap({ ...meta, inspection: "NYSDOT" }, result)[
        INSPECTION_FIELD
      ],
    ).toBe("NYSDOT");
    expect(buildRectSheetFieldMap(meta, result)[INSPECTION_FIELD]).toBe("");
  });

  it("fills an inspection blank on a drawing that has one", async () => {
    const filled = await fillRectSheetTemplatePdf(
      await pdfWithFields(["contractor", INSPECTION_FIELD]),
      buildRectSheetFieldMap({ ...meta, inspection: "NYSDOT" }, result),
      result,
    );
    const form = (await PDFDocument.load(filled)).getForm();
    expect(form.getTextField(INSPECTION_FIELD).getText()).toBe("NYSDOT");
  });

  it("still fills a drawing that has no inspection blank", async () => {
    const filled = await fillRectSheetTemplatePdf(
      await pdfWithFields(["contractor"]),
      buildRectSheetFieldMap({ ...meta, inspection: "NYSDOT" }, result),
      result,
    );
    const form = (await PDFDocument.load(filled)).getForm();
    expect(form.getTextField("contractor").getText()).toBe("ABC Paving");
  });

  it("never reports the inspection blank as missing or unknown", async () => {
    expect(RECT_SHEET_TEMPLATE_FIELD_NAMES).not.toContain(INSPECTION_FIELD);

    const withBlank = await listTemplatePdfFields(
      await pdfWithFields(["contractor", INSPECTION_FIELD]),
      ["contractor"],
    );
    expect(withBlank.matched).toEqual(["contractor", INSPECTION_FIELD]);
    expect(withBlank.unmatched).toEqual([]);

    const without = await listTemplatePdfFields(
      await pdfWithFields(["contractor"]),
      ["contractor"],
    );
    expect(without.missingFromPdf).toEqual([]);
  });
});
