import type { QuoteDetailView } from "@/components/quotes/quote-utils";
import { formatSubmittalsStatus } from "@/lib/submittal-package";
import {
  formatDrainRingPoolDescription,
  formatDrainRingStyleLabel,
  type DrainRingStyle,
} from "@/lib/drain-ring-utils";
import {
  QUOTE_DISCOUNT_BASIS_LABELS,
  formatDiscountPercentLabel,
  isQuoteDiscountBasis,
} from "@/lib/pricing/line-discount";
import { canEditQuote } from "@/lib/quotes/edit-rules";
import { OPEN_STATUSES } from "@/lib/quotes/list-summary";
import { canSendQuote } from "@/lib/quotes/send-rules";
import { parseStructureConfigJson, getStructureDrillSheetStatus } from "@/lib/quotes/structure-workbook";
import {
  approvedDrawingInfo,
  type ApprovedDrawingSource,
} from "@/lib/approve-drawing/current";
import { parseRectStructureConfigJson } from "@/lib/quotes/rect-structure-workbook";
import { IN_QUICK_BUILD_NOTE } from "@/lib/quotes/saved-sheet-line";
import { parseCustomStructureConfigJson } from "@/lib/quotes/custom-structure";
import { bootKeyFromConfigJson } from "@/lib/quotes/structure-boots";
import { resolveStructureDescriptionParts } from "@/lib/quotes/structure-description";
import {
  type QuoteFormInitialValues,
  type QuoteLineItemType,
  type QuoteRow,
  type QuoteStatus,
  type QuoteType,
  type QuoteRelatedStructure,
  quoteLineItemTypeLabels,
  quoteStatusLabels,
  quoteTypeLabels,
} from "@/components/quotes/quote-utils";
import {
  structureStatusOptions,
} from "@/components/structures/structure-utils";
import {
  formatQuantity,
  formatUsd,
  formatWeightLb,
  formatYards,
} from "@/lib/format";
import { quoteStatusVariant } from "@/lib/status-variants";
import { stripRevisionSuffix } from "@/lib/quote-number";
import {
  addLocalDays,
  startOfLocalDay,
  toLocalDayInput,
} from "@/lib/date-only";

export type QuoteRecord = {
  id: string;
  quoteNumber: string;
  revisionNumber: number;
  originalQuoteId: string | null;
  jobId: string | null;
  customerId: string | null;
  jobNumber: string | null;
  customerName: string;
  projectName: string;
  scopeLabel?: string | null;
  projectAddress: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactId: string | null;
  contactTitle: string | null;
  status: string;
  quoteType: string;
  estimator: string | null;
  quoteDate: Date | null;
  bidDueDate: Date | null;
  expirationDate: Date | null;
  customerPO: string | null;
  subtotal: { toString(): string };
  discountAmount: { toString(): string };
  deliveryAmount: { toString(): string };
  taxableAmount: { toString(): string };
  taxRate: { toString(): string };
  salesTax: { toString(): string };
  total: { toString(): string };
  totalWeight: { toString(): string };
  totalYards: { toString(): string };
  internalNotes: string | null;
  customerNotes: string | null;
  termsAndConditions: string | null;
  fob: string | null;
  leadTime: string | null;
  deliveryNotes: string | null;
  /** "DELIVERED" or "PICKUP": which standard discount the lines took. */
  discountBasis?: string;
  /** False prints the quote without the discount column. */
  showDiscount?: boolean;
  /** The quote's check boxes for structure line descriptions. */
  showStructureRimInvert?: boolean;
  showStructureWallHeight?: boolean;
  showStructurePipes?: boolean;
  /** The quote lists boots on lines of their own. */
  bootsOnOwnLines?: boolean;
  priceListId: string | null;
  sentAt: Date | null;
  jobBidderId: string | null;
  masterQuoteId?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type QuoteLineItemRecord = {
  id: string;
  lineNumber: number;
  lineType: string;
  productId: string | null;
  itemCode: string;
  description: string | null;
  quantity: { toString(): string };
  unit: string;
  unitPrice: { toString(): string };
  /** Price before the discount; null when the line has none. */
  listPrice?: { toString(): string } | null;
  discountPercent?: { toString(): string } | null;
  discountTyped?: boolean;
  weight: { toString(): string } | null;
  yards: { toString(): string } | null;
  taxable: boolean;
  total: { toString(): string };
  statusNote: string | null;
  notes: string | null;
  isDrainRing?: boolean;
  ringDiameterFeet?: { toString(): string } | null;
  poolHeightFeet?: { toString(): string } | null;
  drainRingStyle?: DrainRingStyle;
  galleyFamilyCode?: string | null;
  structureConfigJson?: unknown;
  jobStructureId?: string | null;
  product?: {
    id?: string;
    productCode: string;
    name: string;
    trackInventory?: boolean;
    currentStockQuantity?: number;
    documents?: {
      id: string;
      documentName: string;
      documentType: string;
      filePath: string;
    }[];
  } | null;
};

export type QuoteRevisionSummary = {
  id: string;
  quoteNumber: string;
  revisionNumber: number;
  status: string;
  createdAt: Date;
};

export type QuoteDetailSiblingSummary = {
  id: string;
  customerName: string;
  quoteNumber: string;
  status: string;
  total: { toString(): string };
};

export type QuoteDetailRecord = QuoteRecord & {
  lineItems: QuoteLineItemRecord[];
  createdBy?: { displayName: string } | null;
  jobBidder?: { customer: { name: string } } | null;
  priceList?: { name: string } | null;
  jobStructures?: Array<{
    id: string;
    jobId: string | null;
    structureTemplateId?: string | null;
    structureNumber: string | null;
    description: string | null;
    status: string;
    needsSubmittal: boolean;
    _count?: { documents: number };
    job?: { id: string; folderPath: string | null } | null;
    calc?: ApprovedDrawingSource["calc"];
    approvedDrawings?: ApprovedDrawingSource["approvedDrawings"];
  }>;
  revisionFamily?: QuoteRevisionSummary[];
};

const structureStatusLabels: Record<string, string> = Object.fromEntries(
  structureStatusOptions.map((option) => [option.value, option.label]),
);

/** Drill-sheet status chip for rectangular structure lines. */
function rectStructureStatus(
  line: { structureConfigJson?: unknown },
  hasDrillSheet: boolean,
) {
  const config = parseRectStructureConfigJson(line.structureConfigJson);
  if (!config) {
    return null;
  }
  if (hasDrillSheet) {
    return "created" as const;
  }
  return config.detailLevel === "FULL"
    ? ("ready" as const)
    : ("quote_only" as const);
}

function mapQuoteRelatedStructure(
  structure: NonNullable<QuoteDetailRecord["jobStructures"]>[number],
  quoteJobId: string | null,
): QuoteRelatedStructure {
  const jobId = structure.jobId ?? structure.job?.id ?? quoteJobId ?? "";

  return {
    id: structure.id,
    structureNumber: structure.structureNumber ?? "—",
    description: structure.description ?? "—",
    status: structure.status,
    statusLabel: structureStatusLabels[structure.status] ?? structure.status,
    needsSubmittal: structure.needsSubmittal,
    documentCount: structure._count?.documents ?? 0,
    jobId,
    folderPath: structure.job?.folderPath ?? null,
    drillSheetId: structure.structureTemplateId ? structure.id : null,
    approvedDrawing: approvedDrawingInfo(structure),
  };
}

function formatQuoteDateLong(date: Date | null | undefined) {
  if (!date) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatQuoteDate(date: Date | null | undefined) {
  if (!date) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  }).format(date);
}

function toQuoteFormDateValue(date: Date | null | undefined): string {
  if (!date) {
    return "";
  }

  return toLocalDayInput(date);
}

function toQuoteFormNumberValue(
  value: { toString(): string } | null | undefined,
): string {
  if (!value) {
    return "";
  }

  const parsed = Number.parseFloat(value.toString());
  return Number.isFinite(parsed) ? String(parsed) : "";
}

function formatLineNotes(
  statusNote: string | null | undefined,
  notes: string | null | undefined,
) {
  const parts = [statusNote, notes].filter(
    (part): part is string => Boolean(part?.trim()),
  );

  return parts.length > 0 ? parts.join(" · ") : "—";
}

function deriveOriginalQuoteNumber(quote: QuoteDetailRecord) {
  if (quote.revisionNumber === 0) {
    return quote.quoteNumber;
  }

  return stripRevisionSuffix(quote.quoteNumber);
}

function mapRevisionHistory(
  quote: QuoteDetailRecord,
  family: QuoteRevisionSummary[],
) {
  return family.map((entry) => {
    const status = entry.status as QuoteStatus;
    const statusLabel = quoteStatusLabels[status] ?? entry.status;
    const isCurrent = entry.id === quote.id;
    return {
      id: entry.id,
      label: `${entry.quoteNumber} — ${statusLabel}${isCurrent ? " (this quote)" : ""}`,
      isCurrent,
    };
  });
}

function deriveSupersededBy(
  quote: QuoteDetailRecord,
  family: QuoteRevisionSummary[],
) {
  const successor = family
    .filter((entry) => entry.revisionNumber > quote.revisionNumber)
    .sort((a, b) => a.revisionNumber - b.revisionNumber)[0];

  if (!successor) {
    return null;
  }

  return {
    id: successor.id,
    quoteNumber: successor.quoteNumber,
    revision: `R${successor.revisionNumber}`,
  };
}

function mapLineTypeLabel(lineType: string) {
  return (
    quoteLineItemTypeLabels[lineType as keyof typeof quoteLineItemTypeLabels] ??
    lineType
  );
}

function formatQuoteLineDescription(line: QuoteLineItemRecord): string {
  if (line.isDrainRing && line.ringDiameterFeet && line.poolHeightFeet) {
    const diameter = Number(line.ringDiameterFeet);
    const poolHeight = Number(line.poolHeightFeet);
    const quantity = Number(line.quantity);
    const poolCount =
      poolHeight > 0 ? Math.round((quantity / poolHeight) * 100) / 100 : 0;
    if (Number.isFinite(diameter) && Number.isFinite(poolHeight) && poolCount > 0) {
      return formatDrainRingPoolDescription({
        poolCount,
        poolHeight,
        diameter,
        style: line.drainRingStyle ?? "DRAIN",
      });
    }
  }

  const description = line.description?.trim();
  if (description) {
    return description;
  }

  return "—";
}

function formatQuoteLineTypeLabel(line: QuoteLineItemRecord): string {
  if (line.isDrainRing) {
    const style = formatDrainRingStyleLabel(line.drainRingStyle ?? "DRAIN");
    return `Ring (${style})`;
  }

  if (line.galleyFamilyCode && !line.productId) {
    return "Galley Total";
  }

  return mapLineTypeLabel(line.lineType);
}

export type QuoteListRecord = Pick<
  QuoteRecord,
  | "id"
  | "quoteNumber"
  | "revisionNumber"
  | "jobId"
  | "jobNumber"
  | "projectName"
  | "scopeLabel"
  | "customerName"
  | "quoteType"
  | "status"
  | "bidDueDate"
  | "total"
  | "estimator"
  | "updatedAt"
  | "quoteDate"
  | "createdAt"
>;

/** Urgency flag for open quotes: overdue, or bid due within the next 7 days. */
function bidDueUrgencyFor(
  status: QuoteStatus,
  bidDueDate: Date | null,
): QuoteRow["bidDueUrgency"] {
  if (!bidDueDate || !OPEN_STATUSES.includes(status)) {
    return null;
  }
  const today = startOfLocalDay();
  if (bidDueDate < today) {
    return "overdue";
  }
  const weekEnd = addLocalDays(today, 7);
  return bidDueDate <= weekEnd ? "soon" : null;
}

export function mapQuoteToRow(quote: QuoteListRecord): QuoteRow {
  const status = quote.status as QuoteStatus;
  const quoteType = quote.quoteType as QuoteType;

  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    revision: `R${quote.revisionNumber}`,
    jobId: quote.jobId,
    jobNumber: quote.jobNumber ?? "—",
    projectName: quote.projectName,
    scopeLabel: quote.scopeLabel?.trim() || null,
    customer: quote.customerName,
    quoteType,
    quoteTypeLabel: quoteTypeLabels[quoteType] ?? quote.quoteType,
    status,
    statusLabel: quoteStatusLabels[status] ?? quote.status,
    statusVariant: quoteStatusVariant(quote.status),
    bidDueDate: formatQuoteDate(quote.bidDueDate),
    bidDueUrgency: bidDueUrgencyFor(status, quote.bidDueDate),
    total: formatUsd(quote.total),
    estimator: quote.estimator ?? "—",
    lastUpdated: formatQuoteDateLong(quote.updatedAt),
    year: quote.quoteDate?.getFullYear() ?? quote.createdAt.getFullYear(),
  };
}

export function mapQuoteToDetailView(
  quote: QuoteDetailRecord,
  siblingQuotes?: QuoteDetailSiblingSummary[],
  /**
   * Drill sheets already saved on the quote's job that no quote has yet, by
   * structure number in lower case. A structure line with that number
   * takes the sheet over when the quote is won, so it shows as having its
   * drill sheet instead of asking for one to be created.
   */
  jobSheetIdsByNumber?: Map<string, string>,
): QuoteDetailView {
  const status = quote.status as QuoteStatus;
  const taxRateNumber = Number.parseFloat(quote.taxRate.toString());
  const revisionFamily = quote.revisionFamily ?? [
    {
      id: quote.id,
      quoteNumber: quote.quoteNumber,
      revisionNumber: quote.revisionNumber,
      status: quote.status,
      createdAt: quote.createdAt,
    },
  ];
  const supersededBy = deriveSupersededBy(quote, revisionFamily);
  const scopeLabel = quote.scopeLabel?.trim() || null;
  const customerTabs =
    siblingQuotes && siblingQuotes.length > 1
      ? siblingQuotes.map((sibling) => {
          const siblingStatus = sibling.status as QuoteStatus;
          return {
            id: sibling.id,
            customerName: sibling.customerName,
            quoteNumber: sibling.quoteNumber,
            statusLabel:
              quoteStatusLabels[siblingStatus] ?? sibling.status,
            statusVariant: quoteStatusVariant(sibling.status),
            total: formatUsd(sibling.total),
            isCurrent: sibling.id === quote.id,
          };
        })
      : [];

  const drillSheetStructureIds = new Set(
    (quote.jobStructures ?? [])
      .filter((structure) => structure.structureTemplateId)
      .map((structure) => structure.id),
  );
  /** The drill sheet a structure line has, or will take over; else null. */
  const drillSheetIdFor = (line: {
    jobStructureId?: string | null;
    itemCode: string;
  }): string | null => {
    if (line.jobStructureId) {
      return drillSheetStructureIds.has(line.jobStructureId)
        ? line.jobStructureId
        : null;
    }
    return jobSheetIdsByNumber?.get(line.itemCode.trim().toLowerCase()) ?? null;
  };

  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    originalQuote: deriveOriginalQuoteNumber(quote),
    title: scopeLabel
      ? `Quote ${quote.quoteNumber} — ${scopeLabel}`
      : `Quote ${quote.quoteNumber}`,
    subtitle: scopeLabel
      ? `${quote.projectName} — ${quote.customerName} (${scopeLabel})`
      : `${quote.projectName} — ${quote.customerName}`,
    status,
    statusLabel: quoteStatusLabels[status] ?? quote.status,
    statusVariant: quoteStatusVariant(quote.status),
    total: formatUsd(quote.total),
    bidDueDate: formatQuoteDate(quote.bidDueDate),
    revision: `R${quote.revisionNumber}`,
    estimator: quote.estimator ?? "—",
    createdBy: quote.createdBy?.displayName ?? "—",
    jobId: quote.jobId,
    jobNumber: quote.jobNumber ?? "—",
    projectName: quote.projectName,
    scopeLabel,
    projectAddress: quote.projectAddress?.trim() || "—",
    customer: quote.customerName,
    contactName: quote.contactName?.trim() || "—",
    contactEmail: quote.contactEmail?.trim() || "—",
    contactEmailAddress: quote.contactEmail?.trim() ?? "",
    contactPhone: quote.contactPhone?.trim() || "—",
    contactTitle: quote.contactTitle?.trim() || "—",
    quoteDate: formatQuoteDate(quote.quoteDate),
    sentAt: formatQuoteDate(quote.sentAt),
    bidListContractor: quote.jobBidder?.customer.name ?? null,
    expirationDate: formatQuoteDate(quote.expirationDate),
    priceList: quote.priceList?.name ?? "—",
    taxRate: `${Number.isFinite(taxRateNumber) ? taxRateNumber : 0}%`,
    taxRatePercent: Number.isFinite(taxRateNumber) ? taxRateNumber : 0,
    customerPo: quote.customerPO?.trim() || "—",
    customerNotes: quote.customerNotes?.trim() || "—",
    internalNotes: quote.internalNotes?.trim() || "—",
    deliveryNotes: quote.deliveryNotes?.trim() || "—",
    leadTime: quote.leadTime?.trim() || "—",
    terms: quote.termsAndConditions?.trim() || "—",
    fob: quote.fob?.trim() || "Factory",
    discountBasisLabel:
      QUOTE_DISCOUNT_BASIS_LABELS[
        isQuoteDiscountBasis(quote.discountBasis)
          ? quote.discountBasis
          : "DELIVERED"
      ],
    showDiscount: quote.showDiscount !== false,
    lineItems: quote.lineItems.map((line) => ({
      id: line.id,
      lineNumber: line.lineNumber,
      type: line.lineType as QuoteDetailView["lineItems"][number]["type"],
      typeLabel: formatQuoteLineTypeLabel(line),
      item: line.itemCode,
      description: formatQuoteLineDescription(line),
      qty: formatQuantity(line.quantity),
      unit: line.unit,
      unitPrice: formatUsd(line.unitPrice),
      ...mapLineDiscountForDetail(line),
      weight: formatWeightLb(line.weight),
      qtyOnHand:
        line.product?.trackInventory &&
        typeof line.product.currentStockQuantity === "number"
          ? line.product.currentStockQuantity.toLocaleString("en-US")
          : "—",
      taxable: line.taxable,
      total: formatUsd(line.total),
      statusNotes: formatLineNotes(line.statusNote, line.notes),
      structureDrillSheetStatus:
        line.lineType === "CONFIGURABLE_STRUCTURE"
          ? (getStructureDrillSheetStatus(
              parseStructureConfigJson(line.structureConfigJson),
              drillSheetIdFor(line) != null,
            ) ?? rectStructureStatus(line, drillSheetIdFor(line) != null))
          : null,
      jobStructureId: line.jobStructureId ?? drillSheetIdFor(line),
      inQuickBuild:
        line.lineType === "CONFIGURABLE_STRUCTURE" &&
        line.statusNote === IN_QUICK_BUILD_NOTE &&
        !drillSheetIdFor(line),
      costBreakdown:
        line.lineType === "CUSTOM_STRUCTURE"
          ? parseCustomStructureConfigJson(line.structureConfigJson)
          : null,
    })),
    // Won-quote linking creates placeholder structures (no template); a line
    // stays "ready" until its structure is an actual drill sheet.
    drillSheetReadyCount: quote.lineItems.filter((line) => {
      if (line.lineType !== "CONFIGURABLE_STRUCTURE") {
        return false;
      }
      if (drillSheetIdFor(line)) {
        return false;
      }
      // Still in the job's Quick Build grid: its sheet is made there.
      if (line.statusNote === IN_QUICK_BUILD_NOTE) {
        return false;
      }
      const config = parseStructureConfigJson(line.structureConfigJson);
      if (config?.detailLevel === "DRILL_SHEET") {
        return true;
      }
      const rectConfig = parseRectStructureConfigJson(line.structureConfigJson);
      return rectConfig?.detailLevel === "FULL";
    }).length,
    inQuickBuildCount: quote.lineItems.filter(
      (line) =>
        line.lineType === "CONFIGURABLE_STRUCTURE" &&
        line.statusNote === IN_QUICK_BUILD_NOTE &&
        !drillSheetIdFor(line),
    ).length,
    summary: {
      subtotal: formatUsd(quote.subtotal),
      discount: formatUsd(quote.discountAmount),
      delivery: formatUsd(quote.deliveryAmount),
      taxableAmount: formatUsd(quote.taxableAmount),
      salesTax: formatUsd(quote.salesTax),
      total: formatUsd(quote.total),
      totalWeight: formatWeightLb(quote.totalWeight),
      totalYards: formatYards(quote.totalYards),
    },
    revisionHistory: mapRevisionHistory(quote, revisionFamily),
    canRevise: (status === "SENT" || status === "WON") && !supersededBy,
    canEdit: canEditQuote(status, supersededBy),
    canSend: canSendQuote(status, supersededBy),
    // Won quotes anchor job structures/progress — revise or mark Lost instead.
    canDelete: status !== "WON",
    supersededBy,
    relatedStructures: (quote.jobStructures ?? []).map((structure) =>
      mapQuoteRelatedStructure(structure, quote.jobId),
    ),
    relatedRecords: {
      jobNumber: quote.jobNumber ?? "—",
      customer: quote.customerName,
      structures:
        (quote.jobStructures?.length ?? 0) > 0
          ? `${quote.jobStructures!.length} linked`
          : "Not linked",
      documents: "0",
      submittals: formatSubmittalsStatus(quote),
      invoice: "Not created",
      deliveryTickets: "None",
    },
    customerTabs,
  };
}

/** List price and discount for the quote page; both null with no discount. */
function mapLineDiscountForDetail(
  line: Pick<QuoteLineItemRecord, "listPrice" | "discountPercent">,
): { listPrice: string | null; discount: string | null } {
  const discount = formatDiscountPercentLabel(line.discountPercent?.toString());
  if (!discount || line.listPrice == null) {
    return { listPrice: null, discount: null };
  }
  return { listPrice: formatUsd(line.listPrice), discount };
}

export function mapQuoteToFormInitialValues(
  quote: QuoteDetailRecord,
): QuoteFormInitialValues {
  const taxRateNumber = Number.parseFloat(quote.taxRate.toString());

  return {
    quoteNumber: quote.quoteNumber,
    customerId: quote.customerId ?? "",
    customerName: quote.customerName,
    jobId: quote.jobId ?? "",
    jobBidderId: quote.jobBidderId ?? "",
    jobNumber: quote.jobNumber ?? "",
    projectName: quote.projectName,
    scopeLabel: quote.scopeLabel?.trim() ?? "",
    projectAddress: quote.projectAddress?.trim() ?? "",
    contactId: quote.contactId ?? "",
    contactTitle: quote.contactTitle?.trim() ?? "",
    contactName: quote.contactName?.trim() ?? "",
    contactEmail: quote.contactEmail?.trim() ?? "",
    contactPhone: quote.contactPhone?.trim() ?? "",
    status: quote.status as QuoteStatus,
    quoteType: quote.quoteType as QuoteType,
    estimator: quote.estimator?.trim() ?? "",
    quoteDate: toQuoteFormDateValue(quote.quoteDate),
    bidDueDate: toQuoteFormDateValue(quote.bidDueDate),
    expirationDate: toQuoteFormDateValue(quote.expirationDate),
    customerPo: quote.customerPO?.trim() ?? "",
    priceListId: quote.priceListId ?? "",
    taxRate: Number.isFinite(taxRateNumber) ? String(taxRateNumber) : "0",
    internalNotes: quote.internalNotes?.trim() ?? "",
    customerNotes: quote.customerNotes?.trim() ?? "",
    leadTime: quote.leadTime?.trim() ?? "",
    deliveryNotes: quote.deliveryNotes?.trim() ?? "",
    termsAndConditions: quote.termsAndConditions?.trim() ?? "",
    fob: quote.fob?.trim() ?? "",
    discountBasis: quote.discountBasis === "PICKUP" ? "PICKUP" : "DELIVERED",
    showDiscount: quote.showDiscount ?? true,
    structureDescriptionParts: resolveStructureDescriptionParts({
      rimInvert: quote.showStructureRimInvert,
      wallHeight: quote.showStructureWallHeight,
      pipes: quote.showStructurePipes,
    }),
    bootsOnOwnLines: quote.bootsOnOwnLines === true,
    lineItems: quote.lineItems.map((line) => ({
      id: line.id,
      lineNumber: line.lineNumber,
      type: line.lineType as QuoteLineItemType,
      typeLabel: formatQuoteLineTypeLabel(line),
      item: line.itemCode,
      description: line.description?.trim() ?? "",
      qty: toQuoteFormNumberValue(line.quantity),
      unit: line.unit,
      // The form edits the list price; a line with no discount has none
      // stored and its unit price is the list price.
      unitPrice: toQuoteFormNumberValue(line.listPrice ?? line.unitPrice),
      // Always set, so a saved line keeps the discount it was saved with
      // instead of picking up today's standard discount.
      discountPercent:
        line.discountPercent != null
          ? toQuoteFormNumberValue(line.discountPercent)
          : "",
      discountTyped: line.discountTyped ?? false,
      weight: line.weight ? toQuoteFormNumberValue(line.weight) : "",
      yards: line.yards ? toQuoteFormNumberValue(line.yards) : "",
      taxable: line.taxable,
      productId: line.productId,
      statusNote: line.statusNote,
      isDrainRing: line.isDrainRing ?? false,
      ringDiameterFeet: line.ringDiameterFeet
        ? Number.parseFloat(line.ringDiameterFeet.toString())
        : null,
      poolHeightFeet: line.poolHeightFeet
        ? Number.parseFloat(line.poolHeightFeet.toString())
        : null,
      drainRingStyle: (line.drainRingStyle ?? "DRAIN") as DrainRingStyle,
      galleyFamilyCode:
        line.galleyFamilyCode && !line.productId
          ? line.galleyFamilyCode
          : null,
      structureConfig:
        line.lineType === "CONFIGURABLE_STRUCTURE"
          ? parseStructureConfigJson(line.structureConfigJson)
          : null,
      rectStructureConfig:
        line.lineType === "CONFIGURABLE_STRUCTURE"
          ? parseRectStructureConfigJson(line.structureConfigJson)
          : null,
      costBreakdown:
        line.lineType === "CUSTOM_STRUCTURE"
          ? parseCustomStructureConfigJson(line.structureConfigJson)
          : null,
      bootKey:
        line.lineType === "MISC"
          ? bootKeyFromConfigJson(line.structureConfigJson)
          : null,
    })),
  };
}

export function mapProductToQuoteFormOption(
  product: {
  id: string;
  productCode: string;
  name: string;
  description: string | null;
  productCategory: { name: string };
  subcategory?: { name: string } | null;
  unit: string;
  weight: { toString(): string } | null;
  yards: { toString(): string } | null;
  taxable: boolean;
  castingRole?: string | null;
  castingSoldAsUnit?: boolean;
  castingSupplier?: { origin: "DOMESTIC" | "IMPORTED" } | null;
},
  unitPrice?: { toString(): string } | null,
) {
  const isCastingAssembly =
    product.castingRole === "ASSEMBLY" && !product.castingSoldAsUnit;
  const isCastingComponent = product.castingRole === "COMPONENT";
  const subcategory = product.subcategory?.name?.trim() || "";
  // The description column is optional (bulk imports leave it empty), so the
  // product name is the fallback — never the subcategory, which turned rows
  // into "Traffic Rated" instead of "60x84 Utility Vault".
  const description = product.description?.trim() || product.name;
  return {
    id: product.id,
    code: product.productCode,
    name: product.name,
    description,
    category: product.productCategory.name,
    subcategory,
    unit: product.unit,
    unitPrice: unitPrice
      ? Number.parseFloat(unitPrice.toString())
      : 0,
    weightLb: product.weight
      ? Number.parseFloat(product.weight.toString())
      : 0,
    yards: product.yards ? Number.parseFloat(product.yards.toString()) : 0,
    taxable: product.taxable,
    isCastingAssembly,
    isCastingComponent,
    castingOrigin: product.castingSupplier?.origin ?? null,
    castingSoldAsUnit: product.castingSoldAsUnit ?? false,
  };
}
