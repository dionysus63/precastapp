type SectionCardProps = {
  title: string;
  /** Small grey number after the title ("Loads 3"). */
  count?: number;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
  /** Anchor id so in-page links can scroll to this card. */
  id?: string;
  /** Extra classes for the card itself, e.g. its share of a row of cards. */
  className?: string;
};

export function SectionCard({
  title,
  count,
  description,
  action,
  children,
  noPadding = false,
  id,
  className = "",
}: SectionCardProps) {
  return (
    <section
      id={id}
      className={`overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm scroll-mt-4 ${className}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {title}
            {count !== undefined ? (
              <span className="ml-1.5 font-normal tabular-nums text-slate-500">
                {count.toLocaleString()}
              </span>
            ) : null}
          </h3>
          {description ? (
            <p className="mt-0.5 text-xs text-slate-500">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className={noPadding ? undefined : "p-4"}>{children}</div>
    </section>
  );
}
