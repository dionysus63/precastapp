import type {
  Contact,
  Customer,
  DeliveryTicket,
  DeliveryTicketLineItem,
  Invoice,
  Job,
  JobBidder,
  JobStructure,
  Quote,
} from "@/app/generated/prisma/client";
import {
  jobStatusLabels,
  type JobBidderContactOption,
  type JobBidderRow,
  type JobBiddingSummary,
  type JobDeliveryLineItem,
  type JobDeliverySiteView,
  type JobDetailView,
  type JobInvoiceableDelivery,
  type JobMasterQuoteOption,
  type JobRelatedDelivery,
  type JobRelatedInvoice,
  type JobRelatedQuote,
  type JobRelatedStructure,
  type JobStatusVariant,
} from "@/components/jobs/job-utils";
import { quoteStatusLabels, type QuoteStatus } from "@/components/quotes/quote-utils";
import { formatDateShort, formatUsd, formatWeightLb } from "@/lib/format";
import { formatPostalAddressLines } from "@/lib/delivery-site";
import {
  invoiceStatusLabel,
  invoiceStatusVariant,
} from "@/lib/invoice-status";
import { jobStatusVariant, quoteStatusVariant } from "@/lib/status-variants";
import {
  deliveryTicketStatusLabels,
  type DeliveryTicketStatus,
} from "@/components/delivery-tickets/delivery-ticket-utils";
import type { ApprovedDrawingSource } from "@/lib/approve-drawing/current";
import { mapStructureForJobList } from "@/lib/job-structure-detail-mapper";

type DeliveryTicketLineItemSummary = Pick<
  DeliveryTicketLineItem,
  | "id"
  | "lineNumber"
  | "itemCode"
  | "description"
  | "quantity"
  | "unit"
  | "totalWeight"
  | "status"
  | "yardLocation"
>;

export type JobWithSummaryRelations = Job & {
  _count: {
    quotes: number;
    bidders: number;
    deliveryTickets: number;
    jobStructures: number;
    invoices: number;
  };
  quotes: Pick<Quote, "id" | "status" | "customerPO" | "updatedAt">[];
  bidders: {
    isWinner: boolean;
    customer: { name: string };
    quotes: Pick<Quote, "sentAt">[];
  }[];
  /** The user who created the job; absent on jobs with no recorded creator. */
  createdBy?: { displayName: string } | null;
};

export type JobBidderWithRelations = JobBidder & {
  customer: Customer & {
    contacts: Contact[];
    contactRoleDefaults: { role: string; contactId: string }[];
  };
  quotes: Quote[];
};

export type JobDeliveryTicketWithLineItems = DeliveryTicket & {
  lineItems?: DeliveryTicketLineItemSummary[];
};

function formatDate(date: Date | null | undefined): string {
  if (!date) {
    return "—";
  }
  return formatDateShort(date);
}

function deliveryStatusVariant(status: string): JobStatusVariant {
  switch (status) {
    case "DELIVERED":
      return "success";
    case "SCHEDULED":
    case "IN_TRANSIT":
      return "info";
    case "LOADING":
      return "warning";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function formatProjectAddress(job: Job): string {
  const parts = [
    job.projectAddress,
    [job.city, job.state].filter(Boolean).join(", "),
    job.zip,
  ].filter((part) => part && part.trim() !== "");

  return parts.join(", ") || "—";
}

function buildDeliverySiteView(job: Job): JobDeliverySiteView {
  const deliveryAddress = job.deliveryAddress ?? "";
  const siteContactName = job.siteContactName ?? "";
  const siteContactPhone = job.siteContactPhone ?? "";
  const siteContactEmail = job.siteContactEmail ?? "";
  return {
    deliveryAddress,
    siteContactName,
    siteContactPhone,
    siteContactEmail,
    projectAddressLines: formatPostalAddressLines(
      job.projectAddress,
      job.city,
      job.state,
      job.zip,
    ),
    jobContact: {
      name: job.contactName ?? "",
      phone: job.contactPhone ?? "",
      email: job.contactEmail ?? "",
    },
  };
}

function mapQuote(quote: Quote & { masterQuoteId?: string | null }): JobRelatedQuote {
  const status = quote.status as QuoteStatus;
  const groupKey = quote.masterQuoteId ?? quote.id;
  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    projectName: quote.projectName,
    scopeLabel: quote.scopeLabel?.trim() || null,
    customerName: quote.customerName,
    masterQuoteId: quote.masterQuoteId ?? null,
    groupKey,
    isMaster: !quote.masterQuoteId,
    statusLabel: quoteStatusLabels[status] ?? quote.status,
    statusVariant: quoteStatusVariant(quote.status),
    total: formatUsd(quote.total ?? 0),
    lastUpdated: formatDate(quote.updatedAt),
  };
}

function mapBidderContact(contact: Contact): JobBidderContactOption {
  return {
    id: contact.id,
    name: contact.name,
    title: contact.title ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    isPrimary: contact.isPrimary,
  };
}

function defaultContactIdForBidder(
  contacts: JobBidderContactOption[],
  estimatingDefaultId: string | null,
) {
  return (
    (estimatingDefaultId &&
      contacts.find((contact) => contact.id === estimatingDefaultId)?.id) ||
    (contacts.find((contact) => contact.isPrimary)?.id ??
      contacts[0]?.id ??
      null)
  );
}

function mapBidder(bidder: JobBidderWithRelations): JobBidderRow {
  const quote = bidder.quotes[0] ?? null;
  const quoteStatus = quote ? (quote.status as QuoteStatus) : null;
  const contacts = bidder.customer.contacts.map(mapBidderContact);
  // Bid invitations go to whoever prices work for the contractor.
  const estimatingDefaultId =
    bidder.customer.contactRoleDefaults.find((d) => d.role === "ESTIMATING")
      ?.contactId ?? null;
  const defaultContactId = defaultContactIdForBidder(
    contacts,
    estimatingDefaultId,
  );
  const selectedContact =
    contacts.find((contact) => contact.id === defaultContactId) ?? null;

  return {
    id: bidder.id,
    customerId: bidder.customerId,
    customerName: bidder.customer.name,
    contactName: quote?.contactName ?? selectedContact?.name ?? "—",
    contactEmail: quote?.contactEmail ?? selectedContact?.email ?? "—",
    contactPhone:
      quote?.contactPhone ??
      selectedContact?.phone ??
      bidder.customer.phone ??
      "—",
    contacts,
    defaultContactId,
    isWinner: bidder.isWinner,
    quoteId: quote?.id ?? null,
    quoteNumber: quote?.quoteNumber ?? null,
    quoteStatus,
    quoteStatusLabel: quoteStatus
      ? (quoteStatusLabels[quoteStatus] ?? quote.status)
      : null,
    quoteStatusVariant: quote ? quoteStatusVariant(quote.status) : "neutral",
    sentAt: quote?.sentAt ? formatDate(quote.sentAt) : null,
  };
}

type JobBidderSummaryInput = {
  isWinner: boolean;
  customerName: string;
  hasSentQuote: boolean;
};

function buildBiddingSummary(
  job: Job,
  bidders: JobBidderSummaryInput[],
): JobBiddingSummary {
  const quotesSentCount = bidders.filter(
    (bidder) => bidder.hasSentQuote,
  ).length;
  const isAwarded = Boolean(job.awardedDate) || job.status === "AWARDED";
  const winner = bidders.find((bidder) => bidder.isWinner);

  let summaryText: string;
  if (isAwarded && winner) {
    summaryText = `Awarded to ${winner.customerName} on ${formatDate(job.awardedDate)}`;
  } else if (isAwarded && job.customerName) {
    summaryText = `Awarded to ${job.customerName} on ${formatDate(job.awardedDate)}`;
  } else if (bidders.length === 0) {
    summaryText = "No contractors on bid list yet";
  } else {
    summaryText = `${bidders.length} bidder${bidders.length === 1 ? "" : "s"} · ${quotesSentCount} quote${quotesSentCount === 1 ? "" : "s"} sent · Awaiting award`;
  }

  return {
    bidderCount: bidders.length,
    quotesSentCount,
    summaryText,
    isAwarded,
  };
}

const MASTER_QUOTE_STATUSES = new Set([
  "DRAFT",
  "IN_REVIEW",
  "SENT",
  "REVISED",
]);

export function mapJobMasterQuoteOptions(
  quotes: (Quote & { _count?: { lineItems: number } })[],
): JobMasterQuoteOption[] {
  return quotes
    .filter(
      (quote) =>
        !quote.jobBidderId &&
        (quote._count?.lineItems ?? 0) > 0 &&
        MASTER_QUOTE_STATUSES.has(quote.status),
    )
    .map((quote) => ({
      id: quote.id,
      quoteNumber: quote.quoteNumber,
      scopeLabel: quote.scopeLabel?.trim() || null,
      lineItemCount: quote._count?.lineItems ?? 0,
    }));
}

function deliveryItemStatusVariant(status: string): JobStatusVariant {
  switch (status) {
    case "DELIVERED":
    case "LOADED":
    case "READY":
      return "success";
    case "LOADING":
      return "info";
    case "NOT_READY":
      return "warning";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function mapDeliveryLineItem(
  line: DeliveryTicketLineItemSummary,
): JobDeliveryLineItem {
  return {
    id: line.id,
    lineNumber: line.lineNumber,
    itemCode: line.itemCode,
    description: line.description ?? "—",
    quantity: Number(line.quantity).toLocaleString("en-US", {
      maximumFractionDigits: 4,
    }),
    unit: line.unit,
    totalWeight: formatWeightLb(line.totalWeight),
    yardLocation: line.yardLocation ?? "—",
    statusLabel: line.status.replace(/_/g, " "),
    statusVariant: deliveryItemStatusVariant(line.status),
  };
}

function mapDelivery(ticket: JobDeliveryTicketWithLineItems): JobRelatedDelivery {
  const status = ticket.status as DeliveryTicketStatus;
  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber ?? "Planned",
    customLine: ticket.customLine,
    projectName: ticket.projectName,
    statusLabel: deliveryTicketStatusLabels[status] ?? ticket.status,
    statusVariant: deliveryStatusVariant(ticket.status),
    deliveryDate: formatDate(ticket.deliveryDate),
    lastUpdated: formatDate(ticket.updatedAt),
    lineItems: (ticket.lineItems ?? []).map(mapDeliveryLineItem),
  };
}

function mapStructure(
  structure: JobStructure &
    ApprovedDrawingSource & { _count?: { documents: number } },
): JobRelatedStructure {
  return mapStructureForJobList(structure);
}

function mapInvoice(
  invoice: Invoice & { deliveryTicket?: { ticketNumber: string | null } | null },
): JobRelatedInvoice {
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    ticketNumber: invoice.deliveryTicket?.ticketNumber ?? "—",
    statusLabel: invoiceStatusLabel(invoice.status),
    statusVariant: invoiceStatusVariant(invoice.status),
    total: formatUsd(invoice.total),
    invoiceDate: formatDate(invoice.invoiceDate),
  };
}

export function mapJobQuotes(quotes: Quote[]): JobRelatedQuote[] {
  return quotes.map(mapQuote);
}

export function mapJobBidders(
  bidders: JobBidderWithRelations[],
): JobBidderRow[] {
  return bidders.map(mapBidder);
}

export function mapJobDeliveries(
  tickets: JobDeliveryTicketWithLineItems[],
): JobRelatedDelivery[] {
  return tickets.map(mapDelivery);
}

export function mapJobInvoiceableDeliveries(
  tickets: Pick<
    DeliveryTicket,
    "id" | "ticketNumber" | "projectName" | "deliveryDate"
  >[],
): JobInvoiceableDelivery[] {
  return tickets.map((ticket) => ({
    id: ticket.id,
    // Invoiceable tickets are delivered, hence always numbered.
    ticketNumber: ticket.ticketNumber ?? "—",
    projectName: ticket.projectName,
    deliveryDate: formatDate(ticket.deliveryDate),
  }));
}

export function mapJobStructures(
  structures: (JobStructure &
    ApprovedDrawingSource & { _count?: { documents: number } })[],
): JobRelatedStructure[] {
  return structures.map(mapStructure);
}

export function mapJobInvoices(
  invoices: (Invoice & { deliveryTicket?: { ticketNumber: string | null } | null })[],
): JobRelatedInvoice[] {
  return invoices.map(mapInvoice);
}

export function mapJobToDetailView(job: JobWithSummaryRelations): JobDetailView {
  const biddingSummary = buildBiddingSummary(
    job,
    job.bidders.map((bidder) => ({
      isWinner: bidder.isWinner,
      customerName: bidder.customer.name,
      hasSentQuote: Boolean(bidder.quotes[0]?.sentAt),
    })),
  );

  // The customer's PO lives on a quote (one source of truth — it flows to
  // ticket and invoice PDFs from there). The header chip edits the won
  // quote's PO, falling back to the latest quote before award.
  const poQuote =
    [...job.quotes]
      .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
      .find((quote) => quote.status === "WON") ??
    [...job.quotes].sort(
      (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
    )[0] ??
    null;

  return {
    id: job.id,
    jobNumber: job.jobNumber,
    projectName: job.projectName,
    customer: job.customerName,
    customerId: job.customerId,
    status: jobStatusLabels[job.status] ?? job.status,
    statusValue: job.status,
    statusVariant: jobStatusVariant(job.status),
    year: job.year,
    projectAddress: formatProjectAddress(job),
    contactName: job.contactName ?? "—",
    contactEmail: job.contactEmail ?? "—",
    contactPhone: job.contactPhone ?? "—",
    bidDate: formatDate(job.bidDate),
    awardedDate: formatDate(job.awardedDate),
    folderPath: job.folderPath,
    poQuoteId: poQuote?.id ?? null,
    customerPO: poQuote?.customerPO ?? "",
    nysdotContractNumber: job.nysdotContractNumber ?? "",
    notes: job.notes ?? "—",
    createdAt: formatDate(job.createdAt),
    createdByName: job.createdBy?.displayName ?? "—",
    updatedAt: formatDate(job.updatedAt),
    biddingSummary,
    deliverySite: buildDeliverySiteView(job),
    counts: {
      quotes: job._count.quotes,
      bidders: job._count.bidders,
      deliveries: job._count.deliveryTickets,
      structures: job._count.jobStructures,
      invoices: job._count.invoices,
    },
  };
}
