import { FONT_SIZE } from "@/lib/quote-pdf-layout";
import type { MarkedTextMeasure, TextMeasure } from "@/lib/quote-text-wrap";

let loading: Promise<MarkedTextMeasure> | null = null;

/**
 * Width of a piece of text in the quote table's fonts (Helvetica and
 * Helvetica Bold at the table's 9 points), in points: the very figures the
 * PDF fill wraps by, from the same font tables. pdf-lib is fetched on first
 * use, so the quote form only pays for it when a box that wraps like the PDF
 * is opened.
 *
 * The text must already be WinAnsi (see normalizeTextForWrap).
 */
export function loadQuoteTextMeasures(): Promise<MarkedTextMeasure> {
  loading ??= import("pdf-lib").then(
    ({ StandardFontEmbedder, StandardFonts }) => {
      // The embedder names its fonts by the same strings StandardFonts holds.
      type FontName = Parameters<typeof StandardFontEmbedder.for>[0];
      const helvetica = StandardFontEmbedder.for(
        StandardFonts.Helvetica as unknown as FontName,
      );
      const helveticaBold = StandardFontEmbedder.for(
        StandardFonts.HelveticaBold as unknown as FontName,
      );
      return {
        regular: (text: string) => helvetica.widthOfTextAtSize(text, FONT_SIZE),
        bold: (text: string) =>
          helveticaBold.widthOfTextAtSize(text, FONT_SIZE),
      };
    },
  );
  return loading;
}

/** The regular font's measure alone. */
export function loadQuoteTextMeasure(): Promise<TextMeasure> {
  return loadQuoteTextMeasures().then((measures) => measures.regular);
}
