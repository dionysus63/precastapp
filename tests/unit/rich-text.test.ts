import { describe, expect, it } from "vitest";
import {
  markedTextToRichText,
  plainTextToRichText,
  richTextToMarkedText,
  richTextToPlainText,
  sanitizeRichText,
} from "@/lib/rich-text";
import { MARK_BOLD, MARK_UNDERLINE } from "@/lib/text-marks";

const B = MARK_BOLD;
const U = MARK_UNDERLINE;

/** Repeatable pseudo-random numbers, so a failure can be run again. */
function randomSource(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("richTextToPlainText", () => {
  it("decodes entities even when the value has no HTML tags", () => {
    expect(richTextToPlainText(`9'-2&quot; x 8'-6&quot;`)).toBe(
      `9'-2" x 8'-6"`,
    );
  });

  it("decodes named and numeric quote entities", () => {
    expect(richTextToPlainText("A &amp; B &#34;test&#x22; &apos;ok&apos;"))
      .toBe(`A & B "test" 'ok'`);
  });
});

describe("richTextToMarkedText", () => {
  it("reads which letters are bold and which are underlined", () => {
    expect(richTextToMarkedText("a<b>bc</b><u>d</u>")).toEqual({
      text: "abcd",
      marks: [0, B, B, U],
    });
    expect(richTextToMarkedText("<strong>a<u>b</u></strong>c")).toEqual({
      text: "abc",
      marks: [B, B | U, 0],
    });
  });

  it("keeps the mark on a decoded character and across a line break", () => {
    expect(richTextToMarkedText("<b>12&quot; pipe<br>x</b> y")).toEqual({
      text: '12" pipe\nx y',
      marks: [B, B, B, B, B, B, B, B, B, B, 0, 0],
    });
  });

  it("gives plain text no marks", () => {
    expect(richTextToMarkedText(`9'-2&quot; x 8'-6&quot;`)).toEqual({
      text: `9'-2" x 8'-6"`,
      marks: new Array(13).fill(0),
    });
    expect(richTextToMarkedText("  ")).toEqual({ text: "", marks: [] });
  });

  it("always reads the same text as richTextToPlainText", () => {
    const pieces = [
      "Valve", "vault", " ", "  ", "<b>", "</b>", "<u>", "</u>", "<strong>",
      "</strong>", "<i>", "</i>", "<br>", "<br/>", "<br><br><br>", "<div>",
      "</div>", "<p>", "</p>", "&quot;", "&amp;", "&amp;lt;", "&lt;", "&gt;",
      "&nbsp;", "&#8243;", "&#x22;", "&apos;", "12\"", "<", ">", "&", "\n",
      "\u00a0", "<span class=\"x\">", "</span>", "H-20", "</u></b>",
    ];
    const random = randomSource(20261224);
    for (let round = 0; round < 3000; round += 1) {
      const count = 1 + Math.floor(random() * 14);
      let value = "";
      for (let index = 0; index < count; index += 1) {
        value += pieces[Math.floor(random() * pieces.length)];
      }
      const marked = richTextToMarkedText(value);
      expect(marked.text).toBe(richTextToPlainText(value));
      expect(marked.marks).toHaveLength(marked.text.length);
    }
  });
});

describe("markedTextToRichText", () => {
  it("stores text with no marks exactly as before", () => {
    for (const text of ["Custom 8' x 12' vault", '12" pipe & frame', "a\nb", "  ", ""]) {
      expect(markedTextToRichText(text, undefined)).toBe(
        sanitizeRichText(plainTextToRichText(text)),
      );
      expect(markedTextToRichText(text, new Array(text.length).fill(0))).toBe(
        sanitizeRichText(plainTextToRichText(text)),
      );
    }
  });

  it("writes bold and underline as tags", () => {
    expect(markedTextToRichText("abcd", [0, B, B, U])).toBe("a<b>bc</b><u>d</u>");
    expect(markedTextToRichText("ab", [B | U, B | U])).toBe("<b><u>ab</u></b>");
    expect(markedTextToRichText('12" a<b', [B, B, B, 0, 0, U, U])).toBe(
      "<b>12&quot;</b> a<u>&lt;b</u>",
    );
  });

  it("closes the tags around a line break", () => {
    expect(markedTextToRichText("ab\ncd", [B, B, B, B, B])).toBe(
      "<b>ab</b><br><b>cd</b>",
    );
  });

  it("gives back the text and marks it was made from", () => {
    const words = ["Custom", "8'", "x", '12"', "vault", "&", "frame", "<3", "H-20", "a"];
    const random = randomSource(7);
    for (let round = 0; round < 1500; round += 1) {
      let text = "";
      const marks: number[] = [];
      const count = 1 + Math.floor(random() * 10);
      for (let index = 0; index < count; index += 1) {
        if (index > 0) {
          const gap = random() < 0.2 ? "\n" : " ";
          text += gap;
          // A line break keeps no mark; a space keeps the one before it.
          marks.push(gap === "\n" ? 0 : (marks[marks.length - 1] ?? 0));
        }
        const word = words[Math.floor(random() * words.length)]!;
        const mark = Math.floor(random() * 4);
        text += word;
        for (let letter = 0; letter < word.length; letter += 1) {
          marks.push(mark);
        }
      }
      const stored = markedTextToRichText(text, marks);
      expect(richTextToMarkedText(stored)).toEqual({ text, marks });
      // The stored form is one the sanitizer leaves alone.
      expect(sanitizeRichText(stored)).toBe(stored);
    }
  });
});
