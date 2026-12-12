import { describe, expect, it } from "vitest";
import {
  applySiblingOrder,
  cleanGroupName,
  compareProductCodes,
  groupPathName,
  groupsInDisplayOrder,
  idsBetween,
  isGroupNameTaken,
  moveRowsToSlot,
  moveTickedDown,
  moveTickedToBottom,
  moveTickedToTop,
  moveTickedUp,
  sameOrder,
  siblingOrderAfterMove,
} from "@/lib/product-groups/group-editing";

const groups = [
  { id: "drain", name: "Drainage", parentId: null },
  { id: "septic", name: "Septic", parentId: null },
  { id: "rings", name: "Rings", parentId: "drain" },
  { id: "domes", name: "Domes", parentId: "drain" },
  { id: "cast", name: "Castings", parentId: null },
];

const set = (...ids: string[]) => new Set(ids);

describe("product codes", () => {
  it("sorts the way people read them", () => {
    expect(
      ["DR-101", "DR-41", "dr-62", "DOME-4"].sort(compareProductCodes),
    ).toEqual(["DOME-4", "DR-41", "dr-62", "DR-101"]);
  });
});

describe("group names", () => {
  it("drops outer and doubled spaces", () => {
    expect(cleanGroupName("  Septic   Tanks ")).toBe("Septic Tanks");
  });

  it("finds a taken name beside the group, capitals ignored", () => {
    expect(isGroupNameTaken(groups, null, " septic ")).toBe(true);
    expect(isGroupNameTaken(groups, "drain", "RINGS")).toBe(true);
  });

  it("lets the same name live under another parent, and a group keep its own", () => {
    expect(isGroupNameTaken(groups, null, "Rings")).toBe(false);
    expect(isGroupNameTaken(groups, "septic", "Rings")).toBe(false);
    expect(isGroupNameTaken(groups, null, "septic", "septic")).toBe(false);
  });

  it("names a sub-group with its group in front", () => {
    expect(groupPathName(groups, "rings")).toBe("Drainage / Rings");
    expect(groupPathName(groups, "cast")).toBe("Castings");
    expect(groupPathName(groups, "gone")).toBe("");
  });
});

describe("group order", () => {
  it("lists each group with its sub-groups under it", () => {
    expect(groupsInDisplayOrder(groups).map((group) => group.id)).toEqual([
      "drain",
      "rings",
      "domes",
      "septic",
      "cast",
    ]);
  });

  it("moves a group among the groups beside it only", () => {
    expect(siblingOrderAfterMove(groups, "cast", "up")).toEqual([
      "drain",
      "cast",
      "septic",
    ]);
    expect(siblingOrderAfterMove(groups, "rings", "down")).toEqual([
      "domes",
      "rings",
    ]);
  });

  it("stops at the ends", () => {
    expect(siblingOrderAfterMove(groups, "drain", "up")).toBeNull();
    expect(siblingOrderAfterMove(groups, "domes", "down")).toBeNull();
    expect(siblingOrderAfterMove(groups, "gone", "up")).toBeNull();
  });

  it("puts the new sibling order into the saved order", () => {
    const next = applySiblingOrder(groups, ["cast", "drain", "septic"]);
    expect(next.map((group) => group.id)).toEqual([
      "cast",
      "drain",
      "rings",
      "domes",
      "septic",
    ]);
  });
});

describe("moving ticked rows", () => {
  const list = ["a", "b", "c", "d", "e"];

  it("moves each ticked row one place up", () => {
    expect(moveTickedUp(list, set("c"))).toEqual(["a", "c", "b", "d", "e"]);
    expect(moveTickedUp(list, set("b", "d"))).toEqual(["b", "a", "d", "c", "e"]);
  });

  it("keeps a ticked block at the top where it is", () => {
    expect(moveTickedUp(list, set("a", "b"))).toEqual(list);
    expect(moveTickedUp(list, set("a", "c"))).toEqual(["a", "c", "b", "d", "e"]);
  });

  it("moves each ticked row one place down", () => {
    expect(moveTickedDown(list, set("c"))).toEqual(["a", "b", "d", "c", "e"]);
    expect(moveTickedDown(list, set("d", "e"))).toEqual(list);
  });

  it("moves a ticked block together", () => {
    expect(moveTickedUp(list, set("c", "d"))).toEqual(["a", "c", "d", "b", "e"]);
    expect(moveTickedDown(list, set("b", "c"))).toEqual(["a", "d", "b", "c", "e"]);
  });

  it("sends ticked rows to the top or the bottom in their order", () => {
    expect(moveTickedToTop(list, set("d", "b"))).toEqual(["b", "d", "a", "c", "e"]);
    expect(moveTickedToBottom(list, set("d", "b"))).toEqual(["a", "c", "e", "b", "d"]);
  });

  it("changes nothing when nothing is ticked", () => {
    expect(moveTickedUp(list, set())).toEqual(list);
    expect(moveTickedToTop(list, set())).toEqual(list);
  });
});

describe("dragging rows", () => {
  const list = ["a", "b", "c", "d", "e"];

  it("drops one row above another", () => {
    expect(moveRowsToSlot(list, set("d"), 1)).toEqual(["a", "d", "b", "c", "e"]);
    expect(moveRowsToSlot(list, set("a"), 3)).toEqual(["b", "c", "a", "d", "e"]);
  });

  it("drops at the very top and under the last row", () => {
    expect(moveRowsToSlot(list, set("c"), 0)).toEqual(["c", "a", "b", "d", "e"]);
    expect(moveRowsToSlot(list, set("c"), 5)).toEqual(["a", "b", "d", "e", "c"]);
    expect(moveRowsToSlot(list, set("c"), 99)).toEqual(["a", "b", "d", "e", "c"]);
  });

  it("moves several rows together, keeping their order", () => {
    expect(moveRowsToSlot(list, set("a", "d"), 3)).toEqual(["b", "c", "a", "d", "e"]);
    expect(moveRowsToSlot(list, set("b", "e"), 0)).toEqual(["b", "e", "a", "c", "d"]);
  });

  it("leaves the list alone when a row is dropped on itself", () => {
    expect(moveRowsToSlot(list, set("c"), 2)).toEqual(list);
    expect(moveRowsToSlot(list, set("c"), 3)).toEqual(list);
  });
});

describe("shift click", () => {
  const ids = ["a", "b", "c", "d", "e"];

  it("gives the rows between two clicks, either way round", () => {
    expect(idsBetween(ids, "b", "d")).toEqual(["b", "c", "d"]);
    expect(idsBetween(ids, "d", "b")).toEqual(["b", "c", "d"]);
  });

  it("falls back to the clicked row when the first click is gone", () => {
    expect(idsBetween(ids, "gone", "c")).toEqual(["c"]);
    expect(idsBetween(ids, "a", "gone")).toEqual([]);
  });
});

describe("sameOrder", () => {
  it("compares ids and their order", () => {
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameOrder(["a"], ["a", "b"])).toBe(false);
  });
});
