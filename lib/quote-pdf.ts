import {
  resolveBrowserExecutablePath,
  withBrowserPage,
} from "@/lib/puppeteer-browser";

// Re-exported for backwards compatibility with existing importers.
export { resolveBrowserExecutablePath };

export async function writeQuotePdfFromHtml(html: string, outputPath: string) {
  await withBrowserPage(async (page) => {
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("print");
    await page.pdf({
      path: outputPath,
      format: "Letter",
      printBackground: true,
      margin: {
        top: "0.5in",
        right: "0.5in",
        bottom: "0.5in",
        left: "0.5in",
      },
    });
  });
}

/** Page margins for `renderPdfBytesFromHtml`; a side left out is 0.5in. */
export type PdfPageMargins = {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
};

/**
 * Renders HTML to PDF bytes (no file written) so callers can post-process the
 * document — e.g. append interactive AcroForm pages with pdf-lib. Letter
 * paper with half-inch margins unless `margins` says otherwise.
 */
export async function renderPdfBytesFromHtml(
  html: string,
  margins: PdfPageMargins = {},
): Promise<Uint8Array> {
  return withBrowserPage(async (page) => {
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMediaType("print");
    const bytes = await page.pdf({
      format: "Letter",
      printBackground: true,
      margin: {
        top: margins.top ?? "0.5in",
        right: margins.right ?? "0.5in",
        bottom: margins.bottom ?? "0.5in",
        left: margins.left ?? "0.5in",
      },
    });
    return new Uint8Array(bytes);
  });
}
