import { describe, expect, it } from "vitest";
import {
  MARK_BOLD,
  MARK_UNDERLINE,
  markRuns,
  marksAfterEdit,
  marksOfRange,
  toggleMarkInRange,
} from "@/lib/text-marks";

const B = MARK_BOLD;
const U = MARK_UNDERLINE;

describe("toggleMarkInRange", () => {
  it("puts the mark on the whole stretch when part of it has none", () => {
    expect(toggleMarkInRange("abcd", [B, 0, 0, 0], 0, 3, B)).toEqual([B, B, B, 0]);
  });

  it("takes the mark off when the whole stretch has it", () => {
    expect(toggleMarkInRange("abcd", [B, B | U, B, 0], 0, 3, B)).toEqual([0, U, 0, 0]);
  });

  it("does not let a plain space or line break keep bold from coming off", () => {
    // "ab cd" with both words bold and the space between them plain.
    expect(toggleMarkInRange("ab cd", [B, B, 0, B, B], 0, 5, B)).toEqual([0, 0, 0, 0, 0]);
    expect(toggleMarkInRange("ab\ncd", [U, U, 0, U, U], 0, 5, U)).toEqual([0, 0, 0, 0, 0]);
  });

  it("counts a space for underline: a gap in the line shows", () => {
    expect(toggleMarkInRange("ab cd", [U, U, 0, U, U], 0, 5, U)).toEqual([U, U, U, U, U]);
  });
});

describe("marksOfRange", () => {
  it("names the marks every picked character carries", () => {
    expect(marksOfRange("abc", [B | U, B, B], 0, 3)).toBe(B);
    expect(marksOfRange("abc", [B | U, B, 0], 0, 3)).toBe(0);
    expect(marksOfRange("abc", [B | U, B | U, 0], 0, 2)).toBe(B | U);
  });
});

describe("marksAfterEdit", () => {
  it("gives typed text the marks of the character before it", () => {
    // "ab" bold, then "c" typed at the end.
    expect(marksAfterEdit("ab", [B, B], "abc", 3)).toEqual([B, B, B]);
    // typed between a bold and a plain letter
    expect(marksAfterEdit("ab", [B, 0], "aXb", 2)).toEqual([B, B, 0]);
  });

  it("gives text typed at the very start the marks of what follows", () => {
    expect(marksAfterEdit("ab", [U, U], "Xab", 1)).toEqual([U, U, U]);
  });

  it("uses the marks switched on for the next letters", () => {
    expect(marksAfterEdit("ab", [0, 0], "abc", 3, B)).toEqual([0, 0, B]);
    expect(marksAfterEdit("ab", [B, B], "abc", 3, 0)).toEqual([B, B, 0]);
  });

  it("goes by the caret when the same letter sits on both sides", () => {
    // "bb": plain then bold. A "b" typed between them belongs to the first.
    expect(marksAfterEdit("bb", [0, B], "bbb", 2)).toEqual([0, 0, B]);
    // Backspace after the first "b": the bold one is what stays.
    expect(marksAfterEdit("bb", [0, B], "b", 0)).toEqual([B]);
    // Delete in front of the second: the plain one stays.
    expect(marksAfterEdit("bb", [0, B], "b", 1)).toEqual([0]);
  });

  it("keeps the marks on both sides of a deleted stretch", () => {
    expect(marksAfterEdit("abcdef", [B, B, 0, 0, U, U], "abef", 2)).toEqual([B, B, U, U]);
  });

  it("gives text typed over a picked stretch the marks of its first letter", () => {
    expect(marksAfterEdit("abcd", [0, B, B, 0], "aXYd", 3)).toEqual([0, B, B, 0]);
  });
});

describe("markRuns", () => {
  it("cuts the text where the marks change", () => {
    expect(markRuns("abcde", [0, B, B, B | U, 0])).toEqual([
      { text: "a", marks: 0 },
      { text: "bc", marks: B },
      { text: "d", marks: B | U },
      { text: "e", marks: 0 },
    ]);
  });
});
