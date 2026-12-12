import { describe, expect, it } from "vitest";
import { sortProductsByGroupOrder } from "@/lib/product-group-order";

type Row = {
  code: string;
  groupMemberships?: { groupId: string; sortOrder: number }[];
};

const row = (code: string, ...places: [string, number][]): Row => ({
  code,
  groupMemberships: places.map(([groupId, sortOrder]) => ({
    groupId,
    sortOrder,
  })),
});

const codes = (rows: Row[]) => rows.map((entry) => entry.code);

describe("sortProductsByGroupOrder", () => {
  it("lists one group in the order set on it", () => {
    const rows = [row("A", ["rings", 2]), row("B", ["rings", 0]), row("C", ["rings", 1])];
    expect(codes(sortProductsByGroupOrder(rows, ["rings"]))).toEqual(["B", "C", "A"]);
  });

  it("keeps each sub-group together instead of shuffling them by position", () => {
    // Catalog order (by code) puts the domes before the rings.
    const rows = [
      row("DOME-4", ["domes", 0]),
      row("DOME-6", ["domes", 1]),
      row("DR-41", ["rings", 0]),
      row("DR-42", ["rings", 1]),
      row("DR-43", ["rings", 2]),
    ];
    expect(
      codes(sortProductsByGroupOrder(rows, ["drainage", "rings", "domes"])),
    ).toEqual(["DR-41", "DR-42", "DR-43", "DOME-4", "DOME-6"]);
  });

  it("lists what sits straight in the picked group before its sub-groups", () => {
    const rows = [
      row("DR-41", ["rings", 0]),
      row("FABRIC", ["drainage", 1]),
      row("STONE", ["drainage", 0]),
    ];
    expect(
      codes(sortProductsByGroupOrder(rows, ["drainage", "rings"])),
    ).toEqual(["STONE", "FABRIC", "DR-41"]);
  });

  it("lists a product of two sub-groups once, at its earliest place", () => {
    const rows = [
      row("RISER", ["domes", 0], ["rings", 5]),
      row("DR-41", ["rings", 0]),
      row("DOME-4", ["domes", 1]),
    ];
    expect(
      codes(sortProductsByGroupOrder(rows, ["drainage", "rings", "domes"])),
    ).toEqual(["DR-41", "RISER", "DOME-4"]);
  });

  it("ignores memberships of groups outside the filter and keeps ties in place", () => {
    const rows = [
      row("B", ["rings", 0], ["septic", 0]),
      row("A", ["rings", 0]),
      row("C"),
    ];
    expect(codes(sortProductsByGroupOrder(rows, ["rings"]))).toEqual(["B", "A", "C"]);
  });
});
