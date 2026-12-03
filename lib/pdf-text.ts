import {
  layoutMultilineText,
  type PDFFont,
  type PDFTextField,
} from "pdf-lib";
import { toWinAnsiText } from "@/lib/win-ansi-text";

export { toWinAnsiText };

const TF_SIZE = /\/[^\s/]+\s+(\d+(?:\.\d+)?)\s+Tf/g;

function lastFontSize(da: string | undefined): number | undefined {
  if (!da) {
    return undefined;
  }
  let size: number | undefined;
  for (const match of da.matchAll(TF_SIZE)) {
    size = Number(match[1]);
  }
  return size;
}

function replaceLastFontSize(da: string, size: number): string {
  const matches = [...da.matchAll(TF_SIZE)];
  const last = matches[matches.length - 1];
  if (!last || last.index === undefined) {
    return da;
  }
  const replaced = last[0].replace(/(\d+(?:\.\d+)?)(\s+Tf)$/, `${size}$2`);
  return da.slice(0, last.index) + replaced + da.slice(last.index + last[0].length);
}

/**
 * Shrink a filled field's font until its text fits the widget — a single
 * line by width, a multi-line field by wrapped height (pdf-lib's own
 * layout, so the measurement matches what it draws). Without this, filled
 * values were silently clipped at the widget edge. Auto-size ("0 Tf")
 * fields already fit and are left alone.
 *
 * The size is written where pdf-lib reads it: a widget's own /DA wins over
 * the field's, so widget-level sizes are rewritten in place.
 */
export function fitPdfFieldFontSize(
  field: PDFTextField,
  font: PDFFont,
  minFontSize = 5,
): void {
  const widget = field.acroField.getWidgets()[0];
  const text = field.getText() ?? "";
  if (!widget || !text) {
    return;
  }

  const widgetSize = lastFontSize(widget.getDefaultAppearance());
  const fieldSize = lastFontSize(field.acroField.getDefaultAppearance());
  const authoredSize = widgetSize ?? fieldSize;
  if (!authoredSize) {
    return;
  }

  const rect = widget.getRectangle();
  const borderWidth = widget.getBorderStyle()?.getWidth() ?? 0;
  const inset = borderWidth + 1;
  const bounds = {
    x: inset,
    y: inset,
    width: rect.width - inset * 2,
    height: rect.height - inset * 2,
  };
  if (bounds.width <= 0 || bounds.height <= 0) {
    return;
  }

  const multiline = field.isMultiline();
  const fits = (size: number) => {
    if (!multiline) {
      return font.widthOfTextAtSize(text, size) <= bounds.width;
    }
    const layout = layoutMultilineText(text, {
      alignment: field.getAlignment(),
      fontSize: size,
      font,
      bounds,
    });
    return (
      layout.lines.length * layout.lineHeight <= bounds.height &&
      layout.lines.every((line) => line.width <= bounds.width)
    );
  };

  let size = authoredSize;
  while (size > minFontSize && !fits(size)) {
    size = Math.max(minFontSize, size - 0.5);
  }
  if (size === authoredSize) {
    return;
  }

  let wroteWidget = false;
  for (const entry of field.acroField.getWidgets()) {
    const da = entry.getDefaultAppearance();
    if (lastFontSize(da) !== undefined) {
      entry.setDefaultAppearance(replaceLastFontSize(da!, size));
      wroteWidget = true;
    }
  }
  if (!wroteWidget || fieldSize !== undefined) {
    try {
      field.setFontSize(size);
    } catch {
      // No field-level /DA to carry a size; the widget one was updated.
    }
  }
}

/**
 * Fill a template text field safely: WinAnsi-encodable text, no authoring
 * maxLength crash (the form is flattened, so the cap only ever threw), and
 * — when a measuring font is given — shrink-to-fit instead of clipping.
 */
export function setPdfFieldText(
  field: PDFTextField,
  value: string,
  options: { font?: PDFFont; fit?: boolean; minFontSize?: number } = {},
): void {
  const text = toWinAnsiText(value);
  const maxLength = field.getMaxLength();
  if (maxLength !== undefined && text.length > maxLength) {
    field.setMaxLength(undefined);
  }
  field.setText(text);
  if (options.font && options.fit !== false) {
    fitPdfFieldFontSize(field, options.font, options.minFontSize);
  }
}
