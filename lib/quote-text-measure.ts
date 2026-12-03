import { FONT_SIZE } from "@/lib/quote-pdf-layout";
import type { TextMeasure } from "@/lib/quote-text-wrap";

let loading: Promise<TextMeasure> | null = null;

/**
 * Width of a piece of text in the quote table's font (Helvetica at the
 * table's 9 points), in points: the very figure the PDF fill wraps by, from
 * the same font tables. pdf-lib is fetched on first use, so the quote form
 * only pays for it when a box that wraps like the PDF is opened.
 *
 * The text must already be WinAnsi (see normalizeTextForWrap).
 */
export function loadQuoteTextMeasure(): Promise<TextMeasure> {
  loading ??= import("pdf-lib").then(
    ({ StandardFontEmbedder, StandardFonts }) => {
      // The embedder names its fonts by the same strings StandardFonts holds.
      const helvetica = StandardFontEmbedder.for(
        StandardFonts.Helvetica as unknown as Parameters<
          typeof StandardFontEmbedder.for
        >[0],
      );
      return (text: string) => helvetica.widthOfTextAtSize(text, FONT_SIZE);
    },
  );
  return loading;
}
