import { describe, expect, it } from "vitest";

import {
  castingNameForSheet,
  castingsByOthersNote,
} from "@/lib/casting-by-others";
import {
  MAX_STRUCTURE_CASTINGS,
  allStructureCastings,
  compactExtraCastings,
  extraCastingsKey,
  namedExtraCastings,
  parseExtraCastings,
  sameExtraCastings,
  suppliedCastingIds,
  templateExtraCastings,
} from "@/lib/structure-castings";

describe("parseExtraCastings", () => {
  it("reads a saved list and drops what is not a casting", () => {
    expect(
      parseExtraCastings([
        { castingProductId: " cover ", byOthers: true },
        { castingProductId: "" },
        null,
        "cover",
        { castingProductId: "grate" },
      ]),
    ).toEqual([
      { castingProductId: "cover", byOthers: true },
      { castingProductId: "grate", byOthers: false },
    ]);
    expect(parseExtraCastings(undefined)).toEqual([]);
    expect(parseExtraCastings("cover")).toEqual([]);
  });

  it("stops at the most a structure can carry", () => {
    const many = Array.from({ length: 10 }, () => ({ castingProductId: "cover" }));
    expect(parseExtraCastings(many)).toHaveLength(MAX_STRUCTURE_CASTINGS - 1);
  });
});

describe("a structure's castings", () => {
  it("lists the first casting, then the extra ones", () => {
    expect(
      allStructureCastings("cover", true, [
        { castingProductId: "grate", byOthers: false },
      ]),
    ).toEqual([
      { castingProductId: "cover", byOthers: true },
      { castingProductId: "grate", byOthers: false },
    ]);
  });

  it("has none without a first casting", () => {
    expect(
      allStructureCastings("", false, [{ castingProductId: "grate", byOthers: false }]),
    ).toEqual([]);
    expect(allStructureCastings(null, false, undefined)).toEqual([]);
  });

  it("names the ones we supply, twice when the same one is on twice", () => {
    expect(
      suppliedCastingIds(
        allStructureCastings("cover", false, [
          { castingProductId: "cover", byOthers: false },
          { castingProductId: "grate", byOthers: true },
        ]),
      ),
    ).toEqual(["cover", "cover"]);
  });

  it("moves a later casting up when an earlier slot is cleared", () => {
    expect(
      compactExtraCastings([
        { castingProductId: "", byOthers: true },
        null,
        { castingProductId: "grate", byOthers: true },
      ]),
    ).toEqual([{ castingProductId: "grate", byOthers: true }]);
  });

  it("tells when the list changed", () => {
    const one = [{ castingProductId: "cover", byOthers: false }];
    expect(sameExtraCastings(one, [{ castingProductId: "cover", byOthers: false }])).toBe(true);
    expect(sameExtraCastings(one, [{ castingProductId: "cover", byOthers: true }])).toBe(false);
    expect(sameExtraCastings(undefined, [])).toBe(true);
    expect(sameExtraCastings(one, undefined)).toBe(false);
    expect(extraCastingsKey([{ castingProductId: "", byOthers: false }])).toBe("");
  });

  it("starts a new structure with its template's other castings", () => {
    expect(
      templateExtraCastings({ defaultExtraCastingProductIds: ["cover", "grate"] }),
    ).toEqual([
      { castingProductId: "cover", byOthers: false },
      { castingProductId: "grate", byOthers: false },
    ]);
    expect(templateExtraCastings({})).toEqual([]);
    expect(templateExtraCastings(null)).toEqual([]);
  });
});

describe("the casting on a drill sheet", () => {
  const options = [
    { id: "cover", name: "1040 Frame & Cover" },
    { id: "grate", name: "1040 Frame & Grate" },
  ];

  it("prints one casting as before", () => {
    expect(castingNameForSheet("1040 Frame & Cover", false)).toBe("1040 Frame & Cover");
    expect(castingNameForSheet("1040 Frame & Cover", true)).toBe(
      "1040 Frame & Cover (by others)",
    );
    expect(castingNameForSheet("", false)).toBe("");
    expect(castingNameForSheet(null, true)).toBe("");
  });

  it("prints two of the same with a count", () => {
    expect(
      castingNameForSheet(
        "1040 Frame & Cover",
        false,
        namedExtraCastings([{ castingProductId: "cover", byOthers: false }], options),
      ),
    ).toBe("(2) 1040 Frame & Cover");
  });

  it("prints different ones one after the other, each with who supplies it", () => {
    expect(
      castingNameForSheet(
        "1040 Frame & Cover",
        false,
        namedExtraCastings(
          [
            { castingProductId: "grate", byOthers: true },
            { castingProductId: "cover", byOthers: false },
            { castingProductId: "gone", byOthers: false },
          ],
          options,
        ),
      ),
    ).toBe("(2) 1040 Frame & Cover, 1040 Frame & Grate (by others)");
  });
});

describe("castingsByOthersNote", () => {
  it("says nothing when we supply them all", () => {
    expect(castingsByOthersNote([])).toBe("");
    expect(castingsByOthersNote([{ byOthers: false }, { byOthers: false }])).toBe("");
  });

  it("keeps the one-casting wording", () => {
    expect(castingsByOthersNote([{ byOthers: true }])).toBe("Casting by others");
  });

  it("says how many of several", () => {
    expect(castingsByOthersNote([{ byOthers: true }, { byOthers: false }])).toBe(
      "1 of 2 castings by others",
    );
    expect(castingsByOthersNote([{ byOthers: true }, { byOthers: true }])).toBe(
      "Castings by others",
    );
  });
});
