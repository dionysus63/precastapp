import {
  hasMarks,
  MARK_BOLD,
  MARK_UNDERLINE,
  markRuns,
  type MarkedText,
  type TextMarks,
} from "@/lib/text-marks";

const ALLOWED_TAGS = new Set(["b", "strong", "i", "em", "u", "br"]);

type Replacement = string | ((match: string, group: string) => string);

function decodeCodePoint(match: string, encoded: string, radix: number) {
  const codePoint = Number.parseInt(encoded, radix);
  return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : match;
}

/** Applied one after the other, each over the whole text. */
const ENTITY_DECODE_STEPS: Array<[RegExp, Replacement]> = [
  [/&nbsp;/gi, " "],
  [/&amp;/gi, "&"],
  [/&lt;/gi, "<"],
  [/&gt;/gi, ">"],
  [/&quot;/gi, '"'],
  [/&(apos|#39);/gi, "'"],
  [/&#(\d+);/g, (match, decimal) => decodeCodePoint(match, decimal, 10)],
  [/&#x([0-9a-f]+);/gi, (match, hex) => decodeCodePoint(match, hex, 16)],
];

function decodeHtmlEntities(value: string): string {
  let text = value;
  for (const [pattern, replacement] of ENTITY_DECODE_STEPS) {
    text =
      typeof replacement === "string"
        ? text.replace(pattern, replacement)
        : text.replace(pattern, replacement);
  }
  return text;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function isRichText(value: string): boolean {
  return /<\/?[a-z][^>]*>/i.test(value);
}

/** True when the string already carries HTML entities (i.e. came from innerHTML). */
function containsHtmlEntity(value: string): boolean {
  return /&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(value);
}

/**
 * Collapse non-breaking spaces to regular spaces, including the doubly
 * escaped `&amp;nbsp;` forms older sanitizer versions produced.
 */
function normalizeNbsp(value: string): string {
  return value
    .replace(/&(amp;)*nbsp;/gi, " ")
    .replace(/\u00a0/g, " ");
}

export function plainTextToRichText(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized.trim()) {
    return "";
  }

  return escapeHtml(normalized).replace(/\n/g, "<br>");
}

export function sanitizeRichText(value: string): string {
  const trimmed = normalizeNbsp(value).trim();
  if (!trimmed) {
    return "";
  }

  // Only genuinely plain text gets escaped. Strings carrying entities came
  // from innerHTML and are already HTML-encoded — escaping again would turn
  // them into visible text like "&amp;nbsp;".
  if (!isRichText(trimmed) && !containsHtmlEntity(trimmed)) {
    return plainTextToRichText(trimmed);
  }

  let html = trimmed
    .replace(/<\/?(script|style|iframe|object|embed|link|meta)[^>]*>/gi, "")
    .replace(/\s(on\w+|style|class|id)=("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // contentEditable wraps each line after the first in <div>…</div>, so the
  // break belongs before the opening tag; closing tags carry no break.
  html = html
    .replace(/<div[^>]*>/gi, "<br>")
    .replace(/<\/div>/gi, "")
    .replace(/<p[^>]*>/gi, "<br>")
    .replace(/<\/p>/gi, "");

  html = html.replace(/<\/?([a-z0-9]+)[^>]*>/gi, (match, tagName: string) => {
    const tag = tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }

    if (tag === "br") {
      return "<br>";
    }

    const closing = match.startsWith("</");
    return closing ? `</${tag}>` : `<${tag}>`;
  });

  return html
    .replace(/(<br\s*\/?>\s*){3,}/gi, "<br><br>")
    .replace(/^(<br\s*\/?>\s*)+/gi, "")
    .replace(/(<br\s*\/?>\s*)+$/gi, "")
    .trim();
}

export function richTextToPlainText(value: string): string {
  const trimmed = normalizeNbsp(value).trim();
  if (!trimmed) {
    return "";
  }

  if (!isRichText(trimmed)) {
    return decodeHtmlEntities(trimmed)
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");
  }

  const withBreaks = trimmed
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<div[^>]*>/gi, "\n")
    .replace(/<\/div>/gi, "")
    .replace(/<p[^>]*>/gi, "\n")
    .replace(/<\/p>/gi, "");

  const withoutTags = withBreaks.replace(/<\/?[^>]+>/g, "");
  return decodeHtmlEntities(withoutTags)
    .replace(/\u00a0/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function richTextHasContent(value: string): boolean {
  return richTextToPlainText(value).trim().length > 0;
}

/** `replace` on text that carries marks: what is put in takes the marks of what it replaces. */
function replaceMarked(
  source: MarkedText,
  pattern: RegExp,
  replacement: Replacement,
): MarkedText {
  let text = "";
  const marks: number[] = [];
  let last = 0;
  for (const match of source.text.matchAll(pattern)) {
    const at = match.index;
    text += source.text.slice(last, at);
    for (let index = last; index < at; index += 1) {
      marks.push(source.marks[index] ?? 0);
    }
    const put =
      typeof replacement === "string"
        ? replacement
        : replacement(match[0], match[1] ?? "");
    text += put;
    for (let index = 0; index < put.length; index += 1) {
      marks.push(source.marks[at] ?? 0);
    }
    last = at + match[0].length;
  }
  text += source.text.slice(last);
  for (let index = last; index < source.text.length; index += 1) {
    marks.push(source.marks[index] ?? 0);
  }
  return { text, marks };
}

/**
 * Rich text as plain text plus which characters are bold or underlined.
 * `text` is always exactly what richTextToPlainText gives (the same steps in
 * the same order); italics are not kept.
 */
export function richTextToMarkedText(value: string): MarkedText {
  const trimmed = normalizeNbsp(value).trim();
  if (!trimmed) {
    return { text: "", marks: [] };
  }

  if (!isRichText(trimmed)) {
    const text = decodeHtmlEntities(trimmed)
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");
    return { text, marks: new Array<number>(text.length).fill(0) };
  }

  const withBreaks = trimmed
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<div[^>]*>/gi, "\n")
    .replace(/<\/div>/gi, "")
    .replace(/<p[^>]*>/gi, "\n")
    .replace(/<\/p>/gi, "");

  // The tags come out here, as in richTextToPlainText; what sat between an
  // opening and a closing <b>, <strong> or <u> keeps a mark for it.
  let marked: MarkedText = { text: "", marks: [] };
  let bold = 0;
  let underline = 0;
  let last = 0;
  const append = (piece: string) => {
    const entry = (bold > 0 ? MARK_BOLD : 0) | (underline > 0 ? MARK_UNDERLINE : 0);
    marked.text += piece;
    for (let index = 0; index < piece.length; index += 1) {
      marked.marks.push(entry);
    }
  };
  for (const match of withBreaks.matchAll(/<\/?[^>]+>/g)) {
    append(withBreaks.slice(last, match.index));
    last = match.index + match[0].length;
    const tag = /^<(\/?)([a-z0-9]+)/i.exec(match[0]);
    const name = tag?.[2]?.toLowerCase();
    const step = tag?.[1] ? -1 : 1;
    if (name === "b" || name === "strong") {
      bold = Math.max(0, bold + step);
    } else if (name === "u") {
      underline = Math.max(0, underline + step);
    }
  }
  append(withBreaks.slice(last));

  for (const [pattern, replacement] of ENTITY_DECODE_STEPS) {
    marked = replaceMarked(marked, pattern, replacement);
  }
  marked = replaceMarked(marked, /\u00a0/g, " ");
  marked = replaceMarked(marked, /\n{3,}/g, "\n\n");

  const start = marked.text.length - marked.text.trimStart().length;
  const end = marked.text.trimEnd().length;
  return end > start
    ? { text: marked.text.slice(start, end), marks: marked.marks.slice(start, end) }
    : { text: "", marks: [] };
}

/**
 * Plain text and its marks as the rich text a line stores. Text with no
 * marks comes out exactly as `sanitizeRichText(plainTextToRichText(text))`.
 */
export function markedTextToRichText(
  text: string,
  marks: TextMarks | null | undefined,
): string {
  if (!hasMarks(marks)) {
    return sanitizeRichText(plainTextToRichText(text));
  }

  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (end <= start) {
    return "";
  }

  let html = "";
  for (const run of markRuns(text.slice(start, end), marks!.slice(start, end))) {
    // A line break carries no mark of its own: tags close before it.
    const bold = (run.marks & MARK_BOLD) !== 0;
    const underline = (run.marks & MARK_UNDERLINE) !== 0;
    const open = `${bold ? "<b>" : ""}${underline ? "<u>" : ""}`;
    const close = `${underline ? "</u>" : ""}${bold ? "</b>" : ""}`;
    html += run.text
      .split("\n")
      .map((piece) => (piece ? `${open}${escapeHtml(piece)}${close}` : ""))
      .join("<br>");
  }
  return sanitizeRichText(html);
}
