import type { Prisma } from "@/app/generated/prisma/client";
import { parseLocalDay } from "@/lib/date-only";
import { safeFilePart } from "@/lib/drill-sheets-packet";
import {
  parseInvoiceListFilter,
  UNPAID_INVOICE_STATUSES,
  type InvoiceListFilter,
} from "@/lib/invoice-status";

/**
 * The search boxes above the Invoices list: contractor, job, a range of ship
 * dates and a range of totals. They live in the address
 * (`?customer=&job=&from=&to=&min=&max=`) next to the status chip
 * (`?status=`), so a filtered list can be paged, reloaded and linked.
 */
export type InvoiceListSearch = {
  /** Part of the contractor's name. */
  customer: string;
  /** Part of the job's name or its job number. */
  job: string;
  /** First ship date shown, "yyyy-mm-dd". */
  from: string;
  /** Last ship date shown, "yyyy-mm-dd". */
  to: string;
  /** Lowest invoice total shown, as typed ("1500", "1,500.00"). */
  min: string;
  /** Highest invoice total shown. */
  max: string;
};

export const EMPTY_INVOICE_LIST_SEARCH: InvoiceListSearch = {
  customer: "",
  job: "",
  from: "",
  to: "",
  min: "",
  max: "",
};

export const INVOICE_LIST_SEARCH_KEYS = [
  "customer",
  "job",
  "from",
  "to",
  "min",
  "max",
] as const satisfies readonly (keyof InvoiceListSearch)[];

/**
 * The Invoices list shows every invoice in one scrolling list, not in pages
 * of 50. This is only the ceiling that keeps one screen from loading without
 * end: past it the list goes on to a second page.
 */
export const INVOICE_LIST_PAGE_SIZE = 1000;

/** Most invoices one print or download may hold: all are filled in memory. */
export const MAX_SELECTED_INVOICES = 200;

type ParamValue = string | string[] | null | undefined;

function text(value: ParamValue): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").trim();
}

/**
 * A typed dollar amount: "1500", "1,500.50" and "$1,500" all read 1500(.5).
 * Anything that is not a plain amount (or is negative) reads as nothing typed.
 */
export function parseMoneyInput(value: string): number | null {
  const cleaned = value.replace(/[$,\s]/g, "");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) {
    return null;
  }
  const amount = Number(cleaned);
  return Number.isFinite(amount) ? amount : null;
}

/** Reads the search boxes out of the address; junk values read as empty. */
export function parseInvoiceListSearch(
  params: Partial<Record<keyof InvoiceListSearch, ParamValue>>,
): InvoiceListSearch {
  const day = (value: ParamValue) => {
    const raw = text(value);
    return raw && parseLocalDay(raw) ? raw : "";
  };
  const amount = (value: ParamValue) => {
    const raw = text(value);
    return raw && parseMoneyInput(raw) != null ? raw : "";
  };
  return {
    customer: text(params.customer),
    job: text(params.job),
    from: day(params.from),
    to: day(params.to),
    min: amount(params.min),
    max: amount(params.max),
  };
}

export function hasInvoiceListSearch(search: InvoiceListSearch): boolean {
  return INVOICE_LIST_SEARCH_KEYS.some((key) => search[key] !== "");
}

/** The same search as address parameters (empty boxes are left out). */
export function invoiceListSearchParams(
  search: InvoiceListSearch,
): Record<string, string> {
  const params: Record<string, string> = {};
  for (const key of INVOICE_LIST_SEARCH_KEYS) {
    if (search[key]) {
      params[key] = search[key];
    }
  }
  return params;
}

function statusWhere(filter: InvoiceListFilter): Prisma.InvoiceWhereInput {
  switch (filter) {
    case "PRICE_NEEDED":
      return {
        status: { in: [...UNPAID_INVOICE_STATUSES] },
        lineItems: { some: { needsPrice: true } },
      };
    case "OPEN":
      return { status: { in: [...UNPAID_INVOICE_STATUSES] } };
    case "PAID":
      return { status: "PAID" };
    case "VOID":
      return { status: "VOID" };
    default:
      return {};
  }
}

/**
 * What the database is asked for: the status chip and every search box that
 * has something in it, all of which must match.
 *
 * - Contractor and job match any part of the name, in any letter case; job
 *   also matches the job number.
 * - The dates are ship dates, the ticket's delivery date that the list shows
 *   (the "Ship Date" printed on the ticket), and both ends are included. An
 *   invoice whose ticket has no ship date is left out of a date range.
 * - The amounts are invoice totals (tax included), both ends included.
 */
export function buildInvoiceListWhere(
  filter: InvoiceListFilter,
  search: InvoiceListSearch = EMPTY_INVOICE_LIST_SEARCH,
): Prisma.InvoiceWhereInput {
  const conditions: Prisma.InvoiceWhereInput[] = [];
  const status = statusWhere(filter);
  if (Object.keys(status).length > 0) {
    conditions.push(status);
  }

  if (search.customer) {
    conditions.push({
      customerName: { contains: search.customer, mode: "insensitive" },
    });
  }
  if (search.job) {
    conditions.push({
      OR: [
        { projectName: { contains: search.job, mode: "insensitive" } },
        { jobNumber: { contains: search.job, mode: "insensitive" } },
      ],
    });
  }

  const from = search.from ? parseLocalDay(search.from) : null;
  const to = search.to ? parseLocalDay(search.to) : null;
  if (from || to) {
    const range: Prisma.DateTimeNullableFilter = {};
    if (from) {
      range.gte = from;
    }
    if (to) {
      range.lte = new Date(
        to.getFullYear(),
        to.getMonth(),
        to.getDate(),
        23,
        59,
        59,
        999,
      );
    }
    conditions.push({ deliveryTicket: { is: { deliveryDate: range } } });
  }

  const min = search.min ? parseMoneyInput(search.min) : null;
  const max = search.max ? parseMoneyInput(search.max) : null;
  if (min != null || max != null) {
    const range: Prisma.DecimalFilter = {};
    if (min != null) {
      range.gte = min;
    }
    if (max != null) {
      range.lte = max;
    }
    conditions.push({ total: range });
  }

  if (conditions.length === 0) {
    return {};
  }
  return conditions.length === 1 ? conditions[0]! : { AND: conditions };
}

/**
 * The column headers that sort the list when clicked: the invoice number, the
 * ship date, the contractor and the job. They live in the address too
 * (`?sort=ship&dir=desc`), so a sorted list can be paged, filtered and linked.
 */
export const INVOICE_LIST_SORT_COLUMNS = [
  "invoice",
  "ship",
  "customer",
  "job",
] as const;

export type InvoiceListSortColumn = (typeof INVOICE_LIST_SORT_COLUMNS)[number];

export type InvoiceListSortDirection = "asc" | "desc";

/** Null is the list as it opens: the invoice made last comes first. */
export type InvoiceListSort = {
  column: InvoiceListSortColumn;
  direction: InvoiceListSortDirection;
} | null;

/** Reads `?sort=&dir=`; an unknown column reads as not sorted. */
export function parseInvoiceListSort(
  sort: ParamValue,
  dir: ParamValue,
): InvoiceListSort {
  const column = INVOICE_LIST_SORT_COLUMNS.find(
    (candidate) => candidate === text(sort),
  );
  if (!column) {
    return null;
  }
  return { column, direction: text(dir) === "desc" ? "desc" : "asc" };
}

/**
 * What a click on a column header asks for: A to Z (oldest first) on a new
 * column, the other way round on the column the list is sorted by already.
 */
export function nextInvoiceListSort(
  current: InvoiceListSort,
  column: InvoiceListSortColumn,
): NonNullable<InvoiceListSort> {
  return {
    column,
    direction:
      current?.column === column && current.direction === "asc"
        ? "desc"
        : "asc",
  };
}

/**
 * The order the database is asked for.
 *
 * - Invoice: by number, read as the year and the count inside it, so I10000
 *   comes after I9999.
 * - Ship date: the ticket's delivery date; invoices whose ticket has no ship
 *   date come last either way. A day's invoices run in number order.
 * - Contractor: by contractor name, then job name, then invoice number.
 * - Job: by job name, then contractor name, then invoice number.
 *
 * Every order ends on the invoice number, which no two invoices share, so
 * paging never repeats or skips a row.
 */
export function buildInvoiceListOrderBy(
  sort: InvoiceListSort,
): Prisma.InvoiceOrderByWithRelationInput[] {
  if (!sort) {
    return [{ createdAt: "desc" }, { id: "desc" }];
  }
  const { direction } = sort;
  switch (sort.column) {
    case "invoice":
      return [{ year: direction }, { sequenceNumber: direction }];
    case "ship":
      return [
        {
          deliveryTicket: {
            deliveryDate: { sort: direction, nulls: "last" },
          },
        },
        { year: direction },
        { sequenceNumber: direction },
      ];
    case "customer":
      return [
        { customerName: direction },
        { projectName: direction },
        { year: "asc" },
        { sequenceNumber: "asc" },
      ];
    case "job":
      return [
        { projectName: direction },
        { customerName: direction },
        { year: "asc" },
        { sequenceNumber: "asc" },
      ];
  }
}

/** The whole view an address asks for: its status chip, search and order. */
export function parseInvoiceListView(
  params: Partial<
    Record<keyof InvoiceListSearch | "status" | "sort" | "dir", ParamValue>
  >,
): {
  filter: InvoiceListFilter;
  search: InvoiceListSearch;
  sort: InvoiceListSort;
} {
  return {
    filter: parseInvoiceListFilter(text(params.status)),
    search: parseInvoiceListSearch(params),
    sort: parseInvoiceListSort(params.sort, params.dir),
  };
}

/**
 * The invoice ids named by `?ids=a,b,c`: trimmed, without repeats, in the
 * order given. Null when there are none or more than one print can hold.
 */
export function parseSelectedInvoiceIds(value: string | null): string[] | null {
  const ids = [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id)),
    ),
  ];
  if (ids.length === 0 || ids.length > MAX_SELECTED_INVOICES) {
    return null;
  }
  return ids;
}

/** One PDF of the invoices that are ticked; `download` saves it as a file. */
export function selectedInvoicesPdfUrl(
  ids: readonly string[],
  options: { download?: boolean } = {},
): string {
  const query = new URLSearchParams({ ids: ids.join(",") });
  if (options.download) {
    query.set("download", "1");
  }
  return `/api/invoices/selected/pdf?${query.toString()}`;
}

/** What the file name needs to know about each invoice in the PDF. */
export type SelectedInvoiceForFileName = {
  invoiceNumber: string;
  customerName: string;
};

/**
 * The file name of that PDF: "invoice-I10212.pdf" for one invoice. Several
 * invoices of one contractor are "Acme Paving - Invoices.pdf", so the file
 * says whose they are once it sits in an email or a folder; invoices of
 * more than one contractor (or with no contractor on them) are plain
 * "Invoices.pdf".
 */
export function selectedInvoicesFileName(
  invoices: readonly SelectedInvoiceForFileName[],
): string {
  if (invoices.length <= 1) {
    return `invoice-${invoices[0]?.invoiceNumber ?? "selected"}.pdf`;
  }
  // By invoice number, so the screen and the server pick the same spelling.
  const sorted = [...invoices].sort((a, b) =>
    a.invoiceNumber.localeCompare(b.invoiceNumber),
  );
  const contractors = new Map<string, string>();
  for (const invoice of sorted) {
    const name = safeFilePart(invoice.customerName ?? "", 80);
    // "ACME Paving" and "Acme  Paving" are the same contractor.
    if (!contractors.has(name.toLowerCase())) {
      contractors.set(name.toLowerCase(), name);
    }
  }
  const [contractor] = contractors.values();
  if (contractors.size !== 1 || !contractor) {
    return "Invoices.pdf";
  }
  return `${contractor} - Invoices.pdf`;
}
