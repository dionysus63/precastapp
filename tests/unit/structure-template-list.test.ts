import { describe, expect, it } from "vitest";
import {
  templateDiameterLabel,
  templateRectSizeLabel,
} from "@/lib/structure-template-list";

describe("templateDiameterLabel", () => {
  it("prints the inside diameter in feet", () => {
    expect(templateDiameterLabel([{ insideDiameterFeet: 4 }])).toBe("4'");
  });

  it("drops the zeros of a database decimal", () => {
    expect(templateDiameterLabel([{ insideDiameterFeet: "5.00" }])).toBe("5'");
    expect(templateDiameterLabel([{ insideDiameterFeet: "4.50" }])).toBe("4.5'");
  });

  it("lists every diameter of an old template that has several", () => {
    expect(
      templateDiameterLabel([
        { insideDiameterFeet: 4 },
        { insideDiameterFeet: 5 },
      ]),
    ).toBe("4', 5'");
  });

  it("prints a dash when there is none", () => {
    expect(templateDiameterLabel([])).toBe("—");
  });
});

describe("templateRectSizeLabel", () => {
  it("prints length by width in inches", () => {
    expect(
      templateRectSizeLabel([{ insideLengthInches: 48, insideWidthInches: 36 }]),
    ).toBe('48" x 36"');
  });

  it("prints a dash when there is none", () => {
    expect(templateRectSizeLabel([])).toBe("—");
  });
});
