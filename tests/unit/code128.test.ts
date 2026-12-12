import { describe, expect, it } from "vitest";
import {
  canEncodeCode128,
  code128ModuleCount,
  code128SvgPath,
  encodeCode128,
} from "@/lib/barcode/code128";

describe("Code 128 encoder", () => {
  // Bar and space widths as an independent barcode library (bwip-js) gives
  // them for the same text in code set B.
  it("matches a reference encoder", () => {
    expect(encodeCode128("R10-SD-2")).toBe(
      "2112142311311232211231221221322131131123131221322232111411222331112",
    );
    expect(encodeCode128("Mh-1 x")).toBe(
      "2112141131231224111221321232212122224212112221222331112",
    );
    expect(encodeCode128("NEW-WALK-IN-TICKETa")).toBe(
      "2112141133211321133113211221323113211113231321311123311221322313111133211221322133112313111313211123311321132133111211244211122331112",
    );
  });

  it("is 11 modules a character plus start, check and stop", () => {
    for (const text of ["ABC", "R10-SD-2", "CB 24 X 36", "4824"]) {
      const widths = encodeCode128(text);
      expect(widths).not.toBeNull();
      expect(code128ModuleCount(widths ?? "")).toBe(11 * text.length + 35);
    }
  });

  it("refuses what a barcode cannot hold", () => {
    expect(encodeCode128("")).toBeNull();
    expect(encodeCode128("10'Ø")).toBeNull();
    expect(encodeCode128("A\tB")).toBeNull();
    expect(canEncodeCode128("café")).toBe(false);
    expect(canEncodeCode128("r10-sd-2 ~")).toBe(true);
  });

  it("draws one box per bar, the first at the left edge", () => {
    const path = code128SvgPath("211214");
    expect(path).toBe("M0 0h2v1h-2zM3 0h1v1h-1zM6 0h1v1h-1z");
  });
});
