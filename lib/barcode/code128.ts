/**
 * Code 128 barcodes (the striped kind), drawn by the app itself.
 *
 * The walk-in barcode book prints one for every product code. Only code
 * set B is used: it holds every character a keyboard types (letters in both
 * cases, digits, punctuation, the space), and that is all a product code is.
 * The barcode comes out a little wider for long runs of digits than it would
 * with set C, which the book's columns have room for.
 *
 * A barcode is given as its bar and space widths in modules, starting with a
 * bar: "211214..." is a 2-wide bar, a 1-wide space, a 1-wide bar and so on.
 */

/** Bar/space widths of the symbols with values 0 to 102. */
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213",
  "122312", "132212", "221213", "221312", "231212", "112232", "122132",
  "122231", "113222", "123122", "123221", "223211", "221132", "221231",
  "213212", "223112", "312131", "311222", "321122", "321221", "312212",
  "322112", "322211", "212123", "212321", "232121", "111323", "131123",
  "131321", "112313", "132113", "132311", "211313", "231113", "231311",
  "112133", "112331", "132131", "113123", "113321", "133121", "313121",
  "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111",
  "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114",
  "413111", "241112", "134111", "111242", "121142", "121241", "114212",
  "124112", "124211", "411212", "421112", "421211", "212141", "214121",
  "412121", "111143", "111341", "131141", "114113", "114311", "411113",
  "411311", "113141", "114131", "311141", "411131",
] as const;

const START_B_VALUE = 104;
const START_B_PATTERN = "211214";
const STOP_PATTERN = "2331112";

/** Clear space a scanner needs on each side of the bars, in modules. */
export const CODE128_QUIET_ZONE_MODULES = 10;

/** Whether every character fits code set B (the printable ASCII ones). */
export function canEncodeCode128(text: string): boolean {
  if (text.length === 0) {
    return false;
  }
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 || code > 126) {
      return false;
    }
  }
  return true;
}

/**
 * The barcode for `text` as bar and space widths, or null when the text has
 * a character a barcode of this kind cannot hold (an accented letter, Ø, a
 * tab). The quiet zones are not included.
 */
export function encodeCode128(text: string): string | null {
  if (!canEncodeCode128(text)) {
    return null;
  }
  let checksum = START_B_VALUE;
  let widths = START_B_PATTERN;
  for (let index = 0; index < text.length; index += 1) {
    const value = text.charCodeAt(index) - 32;
    checksum += value * (index + 1);
    widths += PATTERNS[value];
  }
  return widths + PATTERNS[checksum % 103] + STOP_PATTERN;
}

/** How many modules wide a barcode is, quiet zones not counted. */
export function code128ModuleCount(widths: string): number {
  let total = 0;
  for (const width of widths) {
    total += Number(width);
  }
  return total;
}

/**
 * The bars as an SVG path in a box `code128ModuleCount(widths)` wide and 1
 * high: stretch it to any size with `preserveAspectRatio="none"`.
 */
export function code128SvgPath(widths: string): string {
  let path = "";
  let x = 0;
  for (let index = 0; index < widths.length; index += 1) {
    const width = Number(widths[index]);
    if (index % 2 === 0) {
      path += `M${x} 0h${width}v1h-${width}z`;
    }
    x += width;
  }
  return path;
}
