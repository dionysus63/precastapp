"use client";

import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { CustomStructureCostBreakdown } from "@/components/quotes/custom-structure-cost-breakdown";
import {
  PdfWrappedTextarea,
  useQuoteTextMeasures,
  type TextMarkFormatting,
  type TextMarkHandle,
} from "@/components/quotes/quote-form/pdf-wrapped-textarea";
import {
  customStructureRowPrices,
  type CustomStructureRow,
  type CustomStructureRowField,
} from "@/components/quotes/quote-form/quote-form-utils";
import {
  formatQuoteCurrency,
  parseQuoteNumber,
} from "@/components/quotes/quote-utils";
import {
  formatDiscountPercentLabel,
  normalizeDiscountPercent,
} from "@/lib/pricing/line-discount";
import {
  DISCOUNT_TABLE_COLUMNS,
  FONT_SIZE,
  LINE_HEIGHT,
  QUOTE_CELL_INSET,
  quoteDescriptionTextWidth,
  quoteItemTextWidth,
  STANDARD_TABLE_COLUMNS,
  TABLE_HEADER_BOTTOM_Y,
  TABLE_HEADER_FONT_SIZE,
  TABLE_HEADER_TOP_Y,
  TABLE_LEFT_X,
  TABLE_RIGHT_X,
  type QuoteTableColumns,
} from "@/lib/quote-pdf-layout";
import { createDefaultCostItem } from "@/lib/quotes/custom-structure";
import type { CustomStructureCostItem } from "@/lib/quotes/types";
import type { MarkedTextMeasure } from "@/lib/quote-text-wrap";
import { selectedClassName } from "@/lib/selected-styles";
import { MARK_BOLD, MARK_UNDERLINE, type TextMarks } from "@/lib/text-marks";

/**
 * One point of the quote PDF on screen. The table below is the PDF's own item
 * table at this scale: same column widths, same font size, same line height.
 * It follows the Text Size setting like the rest of the app.
 */
const SCREEN_POINT = "calc(0.1rem * var(--text-scale, 1))";

/** A length in PDF points as a CSS length. */
function pt(points: number): string {
  return `calc(var(--pt) * ${Math.round(points * 100) / 100})`;
}

/** Arial has Helvetica's letter widths, and every office PC has it. */
const PDF_FONT_FAMILY = "Arial, Helvetica, sans-serif";

/**
 * A touch under the PDF's 9 points, so a line the PDF fits never runs past
 * the edge of its box however the screen rounds its letters. The line ends
 * do not come from this: they come from the PDF's own measurements.
 */
const SCREEN_FONT_POINTS = FONT_SIZE - 0.2;

const GRAY_BAND = "#d9d9d9";

const cellClassName = "flex min-w-0 border-l border-black first:border-l-0";

/**
 * A cell that is typed in: tinted to its full height, with the text starting
 * on the first line as the PDF prints it. Clicking anywhere in it types.
 */
const fieldCellClassName = `${cellClassName} cursor-text bg-sky-50 ring-1 ring-inset ring-sky-300 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-600`;

/** The box inside such a cell. */
const fieldClassName =
  "min-w-0 flex-1 self-start bg-transparent text-black outline-none placeholder:text-slate-500";

const stripLabelClassName =
  "text-3xs font-semibold uppercase tracking-wide text-slate-600";

const stripInputClassName =
  "rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs text-slate-900";

const stripButtonClassName = "rounded btn-plain px-2 py-0.5 text-2xs font-semibold";

/** The B and U buttons over the table. */
const markButtonClassName =
  "h-6 w-7 rounded border text-xs disabled:cursor-not-allowed disabled:opacity-40";

function columnList(columns: QuoteTableColumns) {
  return [
    { key: "item", label: "Item #", column: columns.item },
    { key: "qty", label: "Qty", column: columns.qty },
    { key: "description", label: "Description", column: columns.description },
    ...(columns.listPrice
      ? [{ key: "listPrice", label: "List Price", column: columns.listPrice }]
      : []),
    ...(columns.discount
      ? [{ key: "discount", label: "Disc %", column: columns.discount }]
      : []),
    {
      key: "unitPrice",
      label: columns.listPrice ? "Net Price" : "Unit Price",
      column: columns.unitPrice,
    },
    { key: "total", label: "Total", column: columns.total },
  ];
}

/** Shows `format(value)` until the box is clicked into, then what was typed. */
function FormattedCellInput({
  value,
  onChange,
  format,
  ariaLabel,
  className,
  style,
}: {
  value: string;
  onChange: (value: string) => void;
  format: (value: string) => string;
  ariaLabel: string;
  className: string;
  style: CSSProperties;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      type="text"
      value={focused ? value : format(value)}
      onChange={(event) => onChange(event.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      aria-label={ariaLabel}
      className={className}
      style={style}
    />
  );
}

function formatMoneyBox(value: string): string {
  return value.trim() ? formatQuoteCurrency(parseQuoteNumber(value)) : "";
}

/** A figure the table works out, printed in its cell as the PDF prints it. */
function FigureCell({
  children,
  note,
  style,
}: {
  children: ReactNode;
  note?: ReactNode;
  style: CSSProperties;
}) {
  return (
    <div className="min-w-0 flex-1 text-right" style={style}>
      {children}
      {note ? (
        <div className="font-sans text-3xs leading-tight text-slate-600">
          {note}
        </div>
      ) : null}
    </div>
  );
}

function CustomStructureQuoteRow({
  row,
  columns,
  measures,
  onMarksActive,
  onFieldChange,
  onDescriptionChange,
  onCostItemsChange,
  onDuplicate,
  onRemove,
}: {
  row: CustomStructureRow;
  columns: QuoteTableColumns;
  measures: MarkedTextMeasure | null;
  onMarksActive: TextMarkFormatting["onActive"];
  onFieldChange: (field: CustomStructureRowField, value: string) => void;
  onDescriptionChange: (description: string, marks: TextMarks) => void;
  onCostItemsChange: (costItems: CustomStructureCostItem[]) => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
}) {
  const [costOpen, setCostOpen] = useState(row.costItems.length > 0);
  const hasCostLines = row.costItems.length > 0;
  const prices = customStructureRowPrices(row);
  const discount = normalizeDiscountPercent(row.discountPercent);
  const label = row.structureNumber.trim() || "structure";
  const printsDiscounts = Boolean(columns.listPrice);

  const inset = pt(QUOTE_CELL_INSET);
  const pad = pt(2);
  const figureStyle: CSSProperties = { padding: `${pad} ${inset}` };
  const moneyInputStyle: CSSProperties = {
    padding: `${pad} ${inset}`,
    textAlign: "right",
  };

  // The price before any discount: typed, or the total of the cost lines.
  const listPriceCell = hasCostLines ? (
    <div className={cellClassName}>
      <FigureCell style={figureStyle} note="from cost lines">
        {formatQuoteCurrency(prices.listPrice)}
      </FigureCell>
    </div>
  ) : (
    <label className={fieldCellClassName}>
      <FormattedCellInput
        value={row.unitPrice}
        onChange={(value) => onFieldChange("unitPrice", value)}
        format={formatMoneyBox}
        ariaLabel={`${printsDiscounts ? "List price" : "Unit price"} of ${label}`}
        className={fieldClassName}
        style={moneyInputStyle}
      />
    </label>
  );

  return (
    <div className="border-t border-black" data-custom-structure-row>
      <div
        className="grid text-black"
        style={{
          gridTemplateColumns: columnList(columns)
            .map((entry) => pt(entry.column.width))
            .join(" "),
          fontFamily: PDF_FONT_FAMILY,
          fontSize: pt(SCREEN_FONT_POINTS),
          lineHeight: pt(LINE_HEIGHT),
        }}
      >
        <label className={fieldCellClassName}>
          <PdfWrappedTextarea
            value={row.structureNumber}
            onChange={(value) => onFieldChange("structureNumber", value)}
            measure={measures?.regular ?? null}
            maxWidth={quoteItemTextWidth(columns)}
            singleParagraph
            ariaLabel="Structure number"
            className={fieldClassName}
            style={{ padding: `${pad} ${pad} ${pad} ${inset}` }}
          />
        </label>
        <label className={fieldCellClassName}>
          <input
            type="text"
            value={row.qty}
            onChange={(event) => onFieldChange("qty", event.target.value)}
            aria-label={`Quantity of ${label}`}
            className={fieldClassName}
            style={{ padding: `${pad} ${pad}`, textAlign: "center" }}
          />
        </label>
        <label className={fieldCellClassName}>
          <PdfWrappedTextarea
            value={row.description}
            onChange={onDescriptionChange}
            measure={measures?.regular ?? null}
            maxWidth={quoteDescriptionTextWidth(columns)}
            formatting={{
              marks: row.descriptionMarks,
              boldMeasure: measures?.bold ?? null,
              onActive: onMarksActive,
            }}
            placeholder="Description"
            ariaLabel={`Description of ${label}`}
            className={fieldClassName}
            style={{ padding: `${pad} 0 ${pad} ${inset}` }}
          />
        </label>
        {printsDiscounts ? (
          <>
            {listPriceCell}
            <label className={fieldCellClassName}>
              <FormattedCellInput
                value={row.discountPercent ?? ""}
                onChange={(value) => onFieldChange("discountPercent", value)}
                format={formatDiscountPercentLabel}
                ariaLabel={`Discount percent of ${label}`}
                className={fieldClassName}
                style={{ padding: `${pad} ${pad}`, textAlign: "center" }}
              />
            </label>
            <div className={cellClassName}>
              <FigureCell style={figureStyle}>
                {formatQuoteCurrency(prices.netPrice)}
              </FigureCell>
            </div>
          </>
        ) : discount > 0 ? (
          // A discount on a quote that hides its discount columns: the PDF
          // prints the price after it.
          <div className={cellClassName}>
            <FigureCell
              style={figureStyle}
              note={`${formatQuoteCurrency(prices.listPrice)} less ${formatDiscountPercentLabel(discount)}`}
            >
              {formatQuoteCurrency(prices.netPrice)}
            </FigureCell>
          </div>
        ) : (
          listPriceCell
        )}
        <div className={cellClassName}>
          <FigureCell style={figureStyle}>
            {formatQuoteCurrency(prices.total)}
          </FigureCell>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-slate-400 bg-slate-100 px-2 py-1.5 text-slate-900"
        data-office-strip
      >
        <span className={stripLabelClassName}>Not printed</span>
        <label className="flex items-center gap-1.5">
          <span className={stripLabelClassName}>Weight (lb)</span>
          <input
            type="text"
            value={row.weight}
            onChange={(event) => onFieldChange("weight", event.target.value)}
            className={`${stripInputClassName} w-20`}
          />
        </label>
        <label className="flex items-center gap-1.5">
          <span className={stripLabelClassName}>Yards</span>
          <input
            type="text"
            value={row.yards}
            onChange={(event) => onFieldChange("yards", event.target.value)}
            className={`${stripInputClassName} w-14`}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            if (!hasCostLines) {
              onCostItemsChange([createDefaultCostItem()]);
              setCostOpen(true);
            } else {
              setCostOpen((open) => !open);
            }
          }}
          aria-expanded={hasCostLines && costOpen}
          className={stripButtonClassName}
        >
          {hasCostLines
            ? `${costOpen ? "Hide cost lines" : "Cost lines"} (${row.costItems.length}): ${formatQuoteCurrency(prices.listPrice)}`
            : "+ Cost lines"}
        </button>
        {onDuplicate || onRemove ? (
          <span className="ml-auto flex gap-1.5">
            {onDuplicate ? (
              <button
                type="button"
                onClick={onDuplicate}
                className={stripButtonClassName}
              >
                Duplicate
              </button>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                onClick={onRemove}
                className={`${stripButtonClassName} text-red-700`}
              >
                Remove
              </button>
            ) : null}
          </span>
        ) : null}
      </div>

      {hasCostLines && costOpen ? (
        <div className="bg-slate-100 px-2 pb-2">
          <CustomStructureCostBreakdown
            items={row.costItems}
            onChange={onCostItemsChange}
          />
          <p className="mt-1 text-2xs text-slate-600">
            The total of the cost lines is the structure&apos;s{" "}
            {printsDiscounts ? "list price" : "unit price"} on the quote.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Custom structures typed straight into the quote's own item table: the
 * columns, widths, font and line ends of the printed quote, with a gray strip
 * under each structure for what never prints (weight, yards, cost lines).
 *
 * `printsDiscounts` picks the table the quote prints: the standard one, or
 * the one with List Price, Disc % and Net Price, whose description column is
 * narrower.
 *
 * The B and U buttons over the table make the words picked in a description
 * bold or underlined, as the quote then prints them.
 */
export function CustomStructureQuoteTable({
  rows,
  printsDiscounts,
  onFieldChange,
  onDescriptionChange,
  onCostItemsChange,
  onDuplicate,
  onRemove,
}: {
  rows: CustomStructureRow[];
  printsDiscounts: boolean;
  onFieldChange: (
    id: string,
    field: CustomStructureRowField,
    value: string,
  ) => void;
  /** A description as typed, with which of its characters are bold or underlined. */
  onDescriptionChange: (
    id: string,
    description: string,
    marks: TextMarks,
  ) => void;
  onCostItemsChange: (id: string, costItems: CustomStructureCostItem[]) => void;
  onDuplicate?: (id: string) => void;
  /** Left out when a structure cannot be taken away (the last one, an edit). */
  onRemove?: (id: string) => void;
}) {
  const measures = useQuoteTextMeasures();
  const columns = printsDiscounts
    ? DISCOUNT_TABLE_COLUMNS
    : STANDARD_TABLE_COLUMNS;
  const headed = columnList(columns);

  // The description box that has the caret, and the marks in effect there
  // (null while no description has it: the buttons then have nothing to do).
  const activeBox = useRef<TextMarkHandle | null>(null);
  const [activeMarks, setActiveMarks] = useState<number | null>(null);
  const handleMarksActive = useCallback(
    (handle: TextMarkHandle | null, marks: number) => {
      activeBox.current = handle;
      setActiveMarks(handle ? marks : null);
    },
    [],
  );
  const markButtons = [
    { mark: MARK_BOLD, label: "Bold", letter: "B", look: "font-bold" },
    { mark: MARK_UNDERLINE, label: "Underline", letter: "U", look: "underline" },
  ];

  return (
    <div className="overflow-x-auto">
      <div
        className="mb-1.5 flex flex-wrap items-center gap-1.5"
        data-mark-buttons
      >
        {markButtons.map((button) => {
          const on = activeMarks !== null && (activeMarks & button.mark) !== 0;
          return (
            <button
              key={button.label}
              type="button"
              aria-label={button.label}
              aria-pressed={on}
              title={`${button.label} (Ctrl+${button.letter})`}
              disabled={activeMarks === null}
              // Keeps the caret, and what is picked, in the description.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => activeBox.current?.toggle(button.mark)}
              className={`${markButtonClassName} ${button.look} ${
                on ? selectedClassName : "btn-plain"
              }`}
            >
              {button.letter}
            </button>
          );
        })}
        <span className="text-2xs text-slate-600">
          Pick words in a description, then B for bold or U for underline.
        </span>
      </div>
      <div
        className="box-content border border-black bg-white"
        style={
          {
            "--pt": SCREEN_POINT,
            width: pt(TABLE_RIGHT_X - TABLE_LEFT_X),
          } as CSSProperties
        }
        data-custom-structure-table={printsDiscounts ? "discount" : "standard"}
      >
        <div
          className="grid text-center font-bold text-black"
          style={{
            gridTemplateColumns: headed
              .map((entry) => pt(entry.column.width))
              .join(" "),
            background: GRAY_BAND,
            fontFamily: PDF_FONT_FAMILY,
            fontSize: pt(TABLE_HEADER_FONT_SIZE),
            lineHeight: pt(TABLE_HEADER_TOP_Y - TABLE_HEADER_BOTTOM_Y),
          }}
        >
          {headed.map((entry) => (
            <div key={entry.key} className={cellClassName}>
              <span className="flex-1">{entry.label}</span>
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <CustomStructureQuoteRow
            key={row.id}
            row={row}
            columns={columns}
            measures={measures}
            onMarksActive={handleMarksActive}
            onFieldChange={(field, value) => onFieldChange(row.id, field, value)}
            onDescriptionChange={(description, marks) =>
              onDescriptionChange(row.id, description, marks)
            }
            onCostItemsChange={(costItems) =>
              onCostItemsChange(row.id, costItems)
            }
            onDuplicate={onDuplicate ? () => onDuplicate(row.id) : undefined}
            onRemove={onRemove ? () => onRemove(row.id) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
