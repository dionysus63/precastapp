import type { ReactNode } from "react";

/*
 * THE APP'S FORM FIELD LAYOUT ("fitted boxes").
 *
 * Nick's rule of 2026-12-06 for every form built from now on, picked from
 * four mockups after the structure template page left a one-character value
 * (Minimum Brick) in a box as wide as a long dropdown:
 *
 *   1. A box is only as wide as what goes in it. Pick one of the sizes below;
 *      never stretch fields into equal columns (no `grid-cols-4` of inputs).
 *   2. The unit sits beside the box (`prefix="$"`, `suffix="%"`, `suffix="in"`),
 *      not in the label.
 *   3. Fields flow from the left and wrap. Related fields sit under a bold
 *      group title with a thin line under it; what the whole group shares
 *      (a price list name) is said once, in the title.
 *   4. A group that is one big text box (Notes) gets the bold title and no
 *      line.
 *   5. Cards sit side by side when both fit and drop under each other when
 *      they do not. Wrap a form's cards in <FieldCards> and give each card
 *      `fieldCardClassName(size)`. Cards on one row share its width and are
 *      the same height. Keep the reading order: left to right, then down.
 *
 * Use:
 *
 *   <FieldGroups>
 *     <FieldGroup title="Discount">
 *       <Field label="Delivered" suffix="%">
 *         <input className={fieldBoxClassName("xs")} … />
 *       </Field>
 *     </FieldGroup>
 *   </FieldGroups>
 *
 * A card that is a single group needs no title: put the fields in a
 * <FieldRow>.
 */

/**
 * The widths a field may have. They grow with the user's Text Size, so a
 * value that fits at Normal still fits at Extra Large.
 *
 *   xs    64px   up to 3 digits: percent, inches, feet, a state
 *   sm    88px   money, a job number, a ZIP
 *   md    160px  a date, a phone number, a short dropdown
 *   lg    240px  a longer dropdown, a person's name, a city
 *   xl    320px  a product or customer dropdown
 *   wide  448px  a record's name, an address, an email
 *   full  the whole row: notes
 */
export type FieldSize = "xs" | "sm" | "md" | "lg" | "xl" | "wide" | "full";

const fieldWidthClassName: Record<FieldSize, string> = {
  xs: "w-[calc(4rem*var(--text-scale))]",
  sm: "w-[calc(5.5rem*var(--text-scale))]",
  md: "w-[calc(10rem*var(--text-scale))]",
  lg: "w-[calc(15rem*var(--text-scale))]",
  xl: "w-[calc(20rem*var(--text-scale))]",
  wide: "w-[calc(28rem*var(--text-scale))]",
  full: "w-full",
};

const fieldBoxLookClassName =
  "block max-w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus-visible:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/30 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-slate-100 disabled:text-slate-500";

/** Classes for an `<input>`, `<select>` or `<textarea>` of the given size. */
export function fieldBoxClassName(size: FieldSize): string {
  return `${fieldBoxLookClassName} ${fieldWidthClassName[size]}`;
}

export const fieldLabelClassName =
  "whitespace-nowrap text-xsm font-medium text-slate-700";

/** Small grey text under a field or a group. */
export const fieldNoteClassName = "text-xs text-slate-500";

const fieldGroupTitleBaseClassName = "text-sm font-bold text-slate-900";

export const fieldGroupTitleClassName = `${fieldGroupTitleBaseClassName} mb-2.5 border-b border-slate-500 pb-1`;

/** The title of a group that is one big text box (Notes): no line. */
export const fieldGroupTitlePlainClassName = `${fieldGroupTitleBaseClassName} mb-1.5`;

/**
 * How much of a row a card asks for before it is allowed to sit beside
 * another card. Whatever is left on the row is shared out, so a row of cards
 * always ends at the right edge.
 *
 *   narrow  352px  a few short fields
 *   medium  576px  a long dropdown, or two groups
 *   wide    832px  several groups in a line
 *   full    always a row of its own
 */
export type FieldCardSize = "narrow" | "medium" | "wide" | "full";

const fieldCardSizeClassName: Record<FieldCardSize, string> = {
  narrow: "flex-[1_1_22rem]",
  medium: "flex-[1_1_36rem]",
  wide: "flex-[1_1_52rem]",
  full: "basis-full",
};

/** Classes for a card (SectionCard `className`) inside <FieldCards>. */
export function fieldCardClassName(size: FieldCardSize): string {
  return `min-w-0 max-w-full ${fieldCardSizeClassName[size]}`;
}

/** The cards of one form: side by side when they fit, else stacked. */
export function FieldCards({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-stretch gap-3 ${className}`}>
      {children}
    </div>
  );
}

/** The groups of one card, flowing from the left and wrapping. */
export function FieldGroups({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start gap-x-8 gap-y-5 ${className}`}>
      {children}
    </div>
  );
}

/** One row of fields. Labels are one line each, so the boxes line up. */
export function FieldRow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start gap-3 ${className}`}>
      {children}
    </div>
  );
}

type FieldGroupProps = {
  /** Bold title over the group. Text, or a label holding a checkbox. */
  title: ReactNode;
  /** The group's name for screen readers when `title` is not plain text. */
  label?: string;
  /** false for a group that is one big text box (Notes). */
  line?: boolean;
  /** Small grey text under the fields. */
  note?: ReactNode;
  children: ReactNode;
  /** Replaces the group's own `max-w-full`, e.g. "w-full max-w-3xl". */
  className?: string;
};

/** Related fields under one bold title. */
export function FieldGroup({
  title,
  label,
  line = true,
  note,
  children,
  className = "max-w-full",
}: FieldGroupProps) {
  return (
    <div
      role="group"
      aria-label={label ?? (typeof title === "string" ? title : undefined)}
      className={`min-w-0 ${className}`}
    >
      <div
        className={
          line ? fieldGroupTitleClassName : fieldGroupTitlePlainClassName
        }
      >
        {title}
      </div>
      <FieldRow>{children}</FieldRow>
      {note ? <p className={`mt-1.5 ${fieldNoteClassName}`}>{note}</p> : null}
    </div>
  );
}

type FieldProps = {
  label: ReactNode;
  /**
   * The control's id. Give it when the field holds more than one control, or
   * a button; without it the label wraps the control.
   */
  htmlFor?: string;
  /** Unit before the box: "$". */
  prefix?: ReactNode;
  /** Unit after the box: "%", "in", "ft". */
  suffix?: ReactNode;
  /** A few words under the box. Longer text belongs in the group's note. */
  hint?: ReactNode;
  children: ReactNode;
  /** Replaces the field's own `max-w-full`, e.g. "w-full max-w-2xl". */
  className?: string;
};

const fieldControlRowClassName =
  "flex items-center gap-1.5 text-sm text-slate-600";

/** A label over its box, with the unit beside the box. */
export function Field({
  label,
  htmlFor,
  prefix,
  suffix,
  hint,
  children,
  className = "max-w-full",
}: FieldProps) {
  const control = (
    <span className={fieldControlRowClassName}>
      {prefix}
      {children}
      {suffix}
    </span>
  );
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      {htmlFor ? (
        <>
          <label htmlFor={htmlFor} className={`mb-1 ${fieldLabelClassName}`}>
            {label}
          </label>
          {control}
        </>
      ) : (
        <label className="flex flex-col gap-1">
          <span className={fieldLabelClassName}>{label}</span>
          {control}
        </label>
      )}
      {/* w-0 min-w-full: the hint wraps to the field, never widens it. */}
      {hint ? (
        <p className="mt-1 w-0 min-w-full text-2xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}
