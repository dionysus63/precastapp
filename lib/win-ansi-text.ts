/**
 * Text the PDF's standard fonts can print. Kept free of pdf-lib so the quote
 * form can use it in the browser (see lib/quote-text-wrap.ts).
 */

/**
 * Characters outside Windows-1252 that show up in real data — engineering
 * marks from Excel/Word, fractions, arrows — mapped to their plain-text
 * spelling. pdf-lib's standard fonts (Helvetica) can only encode WinAnsi:
 * anything else throws "WinAnsi cannot encode", which failed the whole
 * quote/invoice/ticket PDF (or left a drill-sheet field blank).
 */
const WINANSI_REPLACEMENTS: Record<string, string> = {
  "′": "'", // prime (feet)
  "″": '"', // double prime (inches)
  "‴": "'''",
  "‵": "'",
  "‶": '"',
  "−": "-", // minus sign
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "―": "-",
  "⁃": "-",
  "⁄": "/", // fraction slash (NFKD of ⅝ is 5⁄8)
  "∕": "/",
  "≤": "<=",
  "≥": ">=",
  "≠": "!=",
  "≈": "~",
  "←": "<-",
  "→": "->",
  "↑": "^",
  "↓": "v",
  "↔": "<->",
  "⇒": "=>",
  // Check vs cross must stay distinguishable.
  "✓": "(ok)",
  "✔": "(ok)",
  "✅": "(ok)",
  "✗": "(x)",
  "✘": "(x)",
  "❌": "(x)",
  "•": "•", // bullet is in WinAnsi; listed so it never falls to "?"
  "∙": "•",
  "●": "•",
  "◦": "-",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅕": "1/5",
  "⅙": "1/6",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
  "⁰": "0",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "₀": "0",
  "₁": "1",
  "₂": "2",
  "₃": "3",
  "∅": "0",
  "⌀": "dia.",
  "Φ": "dia.",
  "№": "No.",
  "™": "™",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  "　": " ",
};

/** Windows-1252 code points above Latin-1's printable range (0x80–0x9F). */
const CP1252_HIGH = new Set(
  "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ",
);

function isWinAnsi(char: string): boolean {
  const code = char.codePointAt(0)!;
  return (
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff) ||
    CP1252_HIGH.has(char)
  );
}

/**
 * Text that pdf-lib's standard (WinAnsi) fonts can always encode. Common
 * characters are spelled out (″ → ", − → -, ⅝ → 5/8, ≤ → <=); accented
 * letters outside Latin-1 lose the accent; invisible formatting characters
 * are dropped; anything else (emoji, CJK) becomes "?" so the PDF still
 * builds and the gap is visible.
 */
export function toWinAnsiText(value: string): string {
  let out = "";
  for (const char of value.normalize("NFC")) {
    if (isWinAnsi(char) && WINANSI_REPLACEMENTS[char] === undefined) {
      out += char;
      continue;
    }
    const mapped = WINANSI_REPLACEMENTS[char];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    // Zero-width spaces/joiners, variation selectors, combining marks.
    if (/[\p{Cf}\p{Mn}\p{Me}]/u.test(char)) {
      continue;
    }
    const decomposed = [...char.normalize("NFKD")]
      .filter((part) => !/\p{Mn}/u.test(part))
      .map((part) =>
        isWinAnsi(part) ? part : (WINANSI_REPLACEMENTS[part] ?? null),
      );
    if (decomposed.length > 0 && decomposed.every((part) => part !== null)) {
      out += decomposed.join("");
      continue;
    }
    out += "?";
  }
  return out;
}
