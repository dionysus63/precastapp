import type { PrismaClient } from "@/app/generated/prisma/client";
import type {
  DeliveryTicketStatus,
  QuoteLineType,
} from "@/app/generated/prisma/client";
import { Prisma } from "@/app/generated/prisma/client";
import {
  deductInventoryForDeliveredTicket,
  reverseInventoryForTicket,
} from "@/lib/inventory-service";
import {
  formatDrainRingStyleLabel,
  type DrainRingStyle,
} from "@/lib/drain-ring-utils";
import {
  type CastingComponentOption,
  type CastingPieceRole,
} from "@/lib/casting-utils";
import {
  resolveEffectiveAssemblyWeight,
  loadCastingComponentOptionsByAssembly,
  loadDerivedAssemblyValues,
} from "@/lib/casting-service";
import { promoteJobStatus } from "@/lib/job-status-workflow";
import { isDeliveryServiceLine } from "@/lib/quotes/money-rules";
import { bootKeyFromConfigJson } from "@/lib/quotes/structure-boots";
import { richTextToPlainText } from "@/lib/rich-text";
import {
  createDiscountRuleLookup,
  isQuoteDiscountBasis,
  structureBootsShare,
  structureTemplateIdFromConfig,
  type QuoteDiscountBasis,
} from "@/lib/pricing/line-discount";
import { quoteLineLoadPrice } from "@/lib/pricing/load-price";
import { loadDiscountPricingForProducts } from "@/lib/pricing/pricing-data";
import {
  formatAdsPipeJointTypeLabel,
  normalizeAdsPipeJointType,
  type AdsPipeJointType,
} from "@/lib/ads-pipe-utils";

type DbClient = PrismaClient | Prisma.TransactionClient;

export const DELIVERED_TICKET_STATUS: DeliveryTicketStatus = "DELIVERED";

export const SCHEDULED_TICKET_STATUSES: DeliveryTicketStatus[] = [
  "SCHEDULED",
  "LOADING",
  "IN_TRANSIT",
];

/** Every non-terminal status. Used when validating new tickets so DRAFT
 * quantities count as committed (status promotion never re-validates lines). */
export const OPEN_TICKET_STATUSES: DeliveryTicketStatus[] = [
  "DRAFT",
  ...SCHEDULED_TICKET_STATUSES,
];

/**
 * Tickets whose quantities should be ignored during aggregation — a single
 * ticket while editing it, or the whole set of planner-managed drafts while
 * re-planning them (their quantities live in the grid instead).
 */
type ExcludeTickets = string | string[] | undefined;

function excludedTicketWhere(exclude: ExcludeTickets) {
  if (!exclude || (Array.isArray(exclude) && exclude.length === 0)) {
    return {};
  }
  return Array.isArray(exclude)
    ? { id: { notIn: exclude } }
    : { id: { not: exclude } };
}

export type DrainRingOption = {
  productId: string;
  productCode: string;
  name: string;
  heightFeet: number;
  drainRingStyle: DrainRingStyle;
  weightEach: number | null;
  currentStock: number | null;
  trackInventory: boolean;
};

export type AdsPipeOption = {
  productId: string;
  productCode: string;
  name: string;
  jointType: AdsPipeJointType;
  jointTypeLabel: string;
  currentStock: number | null;
  weightEach: number | null;
  isSubstitute: boolean;
};

export type StructurePieceOption = {
  pieceId: string;
  name: string;
  weightLbs: number | null;
  deliveredTicketNumber: string | null;
  openTicketNumber: string | null;
};

/**
 * Structure statuses dispatch may plan loads against. Earlier statuses
 * (Not Submitted / Submitted) aren't cleared for production yet; ticket
 * saves enforce the same set server-side.
 */
export const PLANNABLE_STRUCTURE_STATUSES = [
  "APPROVED",
  "IN_PRODUCTION",
  "MADE",
];

export type QuoteLineFulfillment = {
  quoteLineItemId: string;
  lineNumber: number;
  lineType: QuoteLineType;
  itemCode: string;
  description: string | null;
  displayName: string;
  unit: string;
  weightEach: number | null;
  quotedQty: number;
  shippedQty: number;
  remainingQty: number;
  eligible: boolean;
  eligibilityReason: string | null;
  /**
   * Cumulative made count from the Daily Production log for structure
   * quantity lines (null for other line kinds). Dispatch plans ahead freely;
   * this is the "how much physically exists" signal shown alongside.
   */
  madeSoFarQty: number | null;
  jobStructureId: string | null;
  jobStructureStatus: string | null;
  productId: string | null;
  currentStock: number | null;
  isDrainRing: boolean;
  ringDiameterFeet: number | null;
  poolHeightFeet: number | null;
  drainRingStyle: DrainRingStyle;
  drainRingOptions: DrainRingOption[];
  isCastingAssembly: boolean;
  castingComponentOptions: CastingComponentOption[];
  isAdsPipe: boolean;
  adsPipeOptions: AdsPipeOption[];
  isSplitStructure: boolean;
  structurePieceOptions: StructurePieceOption[];
  /** Quote line unit price (per `unit`), as agreed on the quote. */
  quotedUnitPrice: number;
  /**
   * What a unit bills at on a load that leaves this way, when no price is
   * typed on the ticket line: the quoted price, or the list price less the
   * group's standard discount for that way (lib/pricing/load-price.ts).
   * Per `unit`, like quotedUnitPrice.
   */
  loadUnitPrice: { DELIVERED: number; PICKUP: number };
  /** Delivery-charge SERVICE line ("Delivery — Zone 2") — freight, so it
   * stays off customer-pickup tickets. */
  isDeliveryService: boolean;
  /** Galley family total awaiting its End/Middle/CB breakdown — never
   * shippable as-is. */
  isGalleyFamilyTotal?: boolean;
};

/**
 * Quote line (and legacy structure) descriptions are rich text — HTML-escaped
 * with entities like `&quot;` and `<br>` markup. Delivery surfaces are plain
 * text, so decode before anything displays or stores these.
 */
function toPlainDescription(description: string | null): string | null {
  if (!description?.trim()) {
    return null;
  }
  return richTextToPlainText(description) || null;
}

/** Single-line variant for grid labels. */
function toPlainLabel(description: string | null): string | null {
  return toPlainDescription(description)?.replace(/\s+/g, " ").trim() || null;
}

function resolveDisplayName(line: {
  itemCode: string;
  description: string | null;
  product: { name: string } | null;
  jobStructure: { description: string | null; structureNumber: string | null } | null;
}): string {
  if (line.product?.name) {
    return line.product.name;
  }
  const structureDescription = toPlainLabel(
    line.jobStructure?.description ?? null,
  );
  if (structureDescription) {
    return structureDescription;
  }
  if (line.jobStructure?.structureNumber?.trim()) {
    return line.jobStructure.structureNumber.trim();
  }
  const lineDescription = toPlainLabel(line.description);
  if (lineDescription) {
    return lineDescription;
  }
  return line.itemCode;
}

function resolveWeightEach(line: {
  weight: { toString(): string } | null;
  product: { weight: { toString(): string } | null } | null;
  jobStructure: { weight: { toString(): string } | null } | null;
}): number | null {
  if (line.weight != null) {
    return Number(line.weight);
  }
  if (line.product?.weight != null) {
    return Number(line.product.weight);
  }
  if (line.jobStructure?.weight != null) {
    return Number(line.jobStructure.weight);
  }
  return null;
}

/** Walk previousLineItemId chains; map each current line id to [self, ...ancestors]. */
async function buildQuoteLineLineageMap(
  client: DbClient,
  currentLineIds: string[],
): Promise<Map<string, string[]>> {
  if (currentLineIds.length === 0) {
    return new Map();
  }

  const prevById = new Map<string, string | null>();
  const pending = new Set(currentLineIds);

  while (pending.size > 0) {
    const batch = [...pending];
    pending.clear();

    const rows = await client.quoteLineItem.findMany({
      where: { id: { in: batch } },
      select: { id: true, previousLineItemId: true },
    });

    for (const row of rows) {
      prevById.set(row.id, row.previousLineItemId);
      if (row.previousLineItemId && !prevById.has(row.previousLineItemId)) {
        pending.add(row.previousLineItemId);
      }
    }
  }

  const lineage = new Map<string, string[]>();
  for (const lineId of currentLineIds) {
    const chain: string[] = [];
    const seen = new Set<string>();
    let current: string | null = lineId;
    while (current && !seen.has(current)) {
      seen.add(current);
      chain.push(current);
      current = prevById.get(current) ?? null;
    }
    lineage.set(lineId, chain);
  }

  return lineage;
}

function allLineageIds(lineageMap: Map<string, string[]>): string[] {
  return [...new Set([...lineageMap.values()].flat())];
}

/**
 * Every line id in the quote's revision lineage (ancestors included) mapped
 * to the quote's CURRENT line id. Delivery tickets created before a quote
 * revision still reference superseded line ids; callers resolve those
 * references to the live lines through this map.
 */
/**
 * Every quote id in this quote's revision family (the original plus all its
 * revisions), the given quote first. Saved load plans follow revisions with
 * this: a plan parked against a superseded revision is found, its row keys
 * remapped through the line alias map, and re-homed on the current quote.
 */
export async function getQuoteLineageQuoteIds(
  client: DbClient,
  quoteId: string,
): Promise<string[]> {
  const quote = await client.quote.findUnique({
    where: { id: quoteId },
    select: { id: true, originalQuoteId: true },
  });
  if (!quote) {
    return [quoteId];
  }
  const rootId = quote.originalQuoteId ?? quote.id;
  const family = await client.quote.findMany({
    where: { OR: [{ id: rootId }, { originalQuoteId: rootId }] },
    select: { id: true },
  });
  const ids = new Set<string>([quoteId]);
  for (const row of family) {
    ids.add(row.id);
  }
  return [...ids];
}

export async function buildQuoteLineAliasMap(
  client: DbClient,
  quoteId: string,
): Promise<Map<string, string>> {
  const lines = await client.quoteLineItem.findMany({
    where: { quoteId },
    select: { id: true },
  });
  const lineageMap = await buildQuoteLineLineageMap(
    client,
    lines.map((line) => line.id),
  );

  const alias = new Map<string, string>();
  for (const [currentId, chain] of lineageMap) {
    for (const id of chain) {
      alias.set(id, currentId);
    }
  }
  return alias;
}

function rollUpDecimalTotals(
  lineageMap: Map<string, string[]>,
  rawTotals: Map<string, Prisma.Decimal>,
): Map<string, Prisma.Decimal> {
  const rolled = new Map<string, Prisma.Decimal>();
  for (const [currentId, chain] of lineageMap) {
    let sum = new Prisma.Decimal(0);
    for (const id of chain) {
      sum = sum.add(rawTotals.get(id) ?? new Prisma.Decimal(0));
    }
    rolled.set(currentId, sum);
  }
  return rolled;
}

function rollUpNumberTotals(
  lineageMap: Map<string, string[]>,
  rawTotals: Map<string, number>,
): Map<string, number> {
  const rolled = new Map<string, number>();
  for (const [currentId, chain] of lineageMap) {
    let sum = 0;
    for (const id of chain) {
      sum += rawTotals.get(id) ?? 0;
    }
    rolled.set(currentId, sum);
  }
  return rolled;
}

export async function getShippedQuantityForQuoteLine(
  client: DbClient,
  quoteLineItemId: string,
  excludeTicketId?: string | string[],
): Promise<Prisma.Decimal> {
  const lineageMap = await buildQuoteLineLineageMap(client, [quoteLineItemId]);
  const quantities = await loadShippedQuantitiesByQuoteLineId(
    client,
    lineageMap,
    excludeTicketId,
  );
  return quantities.get(quoteLineItemId) ?? new Prisma.Decimal(0);
}

/**
 * Feet shipped against a drain-ring quote line: sum of ring height x count
 * across DELIVERED tickets. Each delivery line is an individual ring SKU.
 */
export async function getShippedFeetForDrainRingLine(
  client: DbClient,
  quoteLineItemId: string,
  excludeTicketId?: string | string[],
): Promise<number> {
  const lineageMap = await buildQuoteLineLineageMap(client, [quoteLineItemId]);
  const feetByLineId = await loadShippedFeetByQuoteLineId(
    client,
    lineageMap,
    excludeTicketId,
  );
  return feetByLineId.get(quoteLineItemId) ?? 0;
}

async function loadShippedQuantitiesByQuoteLineId(
  client: DbClient,
  lineageMap: Map<string, string[]>,
  excludeTicketId?: string | string[],
  ticketStatuses: readonly DeliveryTicketStatus[] = [DELIVERED_TICKET_STATUS],
): Promise<Map<string, Prisma.Decimal>> {
  const quoteLineItemIds = allLineageIds(lineageMap);
  if (quoteLineItemIds.length === 0) {
    return new Map();
  }

  const grouped = await client.deliveryTicketLineItem.groupBy({
    by: ["quoteLineItemId"],
    where: {
      quoteLineItemId: { in: quoteLineItemIds },
      deliveryTicket: {
        status: { in: [...ticketStatuses] },
        ...excludedTicketWhere(excludeTicketId),
      },
    },
    _sum: { quantity: true },
  });

  const rawTotals = new Map<string, Prisma.Decimal>();
  for (const row of grouped) {
    if (!row.quoteLineItemId) {
      continue;
    }
    rawTotals.set(
      row.quoteLineItemId,
      row._sum.quantity ?? new Prisma.Decimal(0),
    );
  }

  return rollUpDecimalTotals(lineageMap, rawTotals);
}

async function loadShippedFeetByQuoteLineId(
  client: DbClient,
  lineageMap: Map<string, string[]>,
  excludeTicketId?: string | string[],
  ticketStatuses: readonly DeliveryTicketStatus[] = [DELIVERED_TICKET_STATUS],
): Promise<Map<string, number>> {
  const quoteLineItemIds = allLineageIds(lineageMap);
  if (quoteLineItemIds.length === 0) {
    return new Map();
  }

  // groupBy cannot join product, so group per (line, product) and fetch
  // the distinct product heights in a second query.
  const grouped = await client.deliveryTicketLineItem.groupBy({
    by: ["quoteLineItemId", "productId"],
    where: {
      quoteLineItemId: { in: quoteLineItemIds },
      deliveryTicket: {
        status: { in: [...ticketStatuses] },
        ...excludedTicketWhere(excludeTicketId),
      },
    },
    _sum: { quantity: true },
  });

  const productIds = [
    ...new Set(
      grouped
        .map((row) => row.productId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const products =
    productIds.length > 0
      ? await client.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, heightFeet: true },
        })
      : [];
  const heightByProductId = new Map(
    products.map((product) => [product.id, product.heightFeet]),
  );

  const rawTotals = new Map<string, number>();
  for (const row of grouped) {
    if (!row.quoteLineItemId) {
      continue;
    }
    const rawHeight = row.productId
      ? heightByProductId.get(row.productId)
      : null;
    const heightFeet = rawHeight != null ? Number(rawHeight) : 0;
    const quantity = row._sum.quantity ?? new Prisma.Decimal(0);
    const current = rawTotals.get(row.quoteLineItemId) ?? 0;
    rawTotals.set(
      row.quoteLineItemId,
      current + heightFeet * Number(quantity),
    );
  }

  return rollUpNumberTotals(lineageMap, rawTotals);
}

function drainRingCatalogKey(
  ringDiameterFeet: Prisma.Decimal | null,
  drainRingStyle: DrainRingStyle,
): string {
  return `${ringDiameterFeet?.toString() ?? ""}:${drainRingStyle}`;
}

function isQuoteLineDrainRing(line: {
  isDrainRing: boolean;
  ringDiameterFeet: Prisma.Decimal | null;
  poolHeightFeet: Prisma.Decimal | null;
  productId: string | null;
}): boolean {
  return (
    line.isDrainRing ||
    (line.ringDiameterFeet != null &&
      line.poolHeightFeet != null &&
      line.productId == null)
  );
}

function isQuoteLineCastingAssembly(line: {
  productId: string | null;
  product?: { castingRole?: string | null; castingSoldAsUnit?: boolean } | null;
}): boolean {
  return (
    line.product?.castingRole === "ASSEMBLY" &&
    !line.product?.castingSoldAsUnit
  );
}

async function loadShippedCastingSetsByQuoteLineId(
  client: DbClient,
  castingLines: Array<{
    id: string;
    productId: string | null;
  }>,
  lineageMap: Map<string, string[]>,
  excludeTicketId?: string | string[],
  ticketStatuses: readonly DeliveryTicketStatus[] = [DELIVERED_TICKET_STATUS],
): Promise<Map<string, number>> {
  if (castingLines.length === 0) {
    return new Map();
  }

  const lineIds = allLineageIds(
    new Map(
      castingLines.map((line) => [line.id, lineageMap.get(line.id) ?? [line.id]]),
    ),
  );
  const assemblyIds = [
    ...new Set(
      castingLines
        .map((line) => line.productId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  // Sequential awaits: `client` may be a transaction client, which is pinned
  // to a single pg connection — concurrent queries on it are unsupported
  // (deprecated in pg 8, removed in pg 9).
  const deliveryLines = await client.deliveryTicketLineItem.groupBy({
    by: ["quoteLineItemId", "productId"],
    where: {
      quoteLineItemId: { in: lineIds },
      deliveryTicket: {
        status: { in: [...ticketStatuses] },
        ...excludedTicketWhere(excludeTicketId),
      },
    },
    _sum: { quantity: true },
  });
  const bomRows = await client.productCastingComponent.findMany({
    where: { assemblyId: { in: assemblyIds } },
    select: {
      assemblyId: true,
      componentId: true,
      pieceRole: true,
      quantity: true,
    },
  });

  const bomByAssembly = new Map<
    string,
    Array<{ componentId: string; pieceRole: CastingPieceRole; quantity: number }>
  >();
  for (const row of bomRows) {
    const items = bomByAssembly.get(row.assemblyId) ?? [];
    items.push({
      componentId: row.componentId,
      pieceRole: row.pieceRole,
      quantity: row.quantity,
    });
    bomByAssembly.set(row.assemblyId, items);
  }

  const totals = new Map<string, number>();
  for (const line of castingLines) {
    if (!line.productId) {
      continue;
    }
    const bom = bomByAssembly.get(line.productId) ?? [];
    if (bom.length === 0) {
      totals.set(line.id, 0);
      continue;
    }

    const chain = lineageMap.get(line.id) ?? [line.id];
    const chainDeliveries = deliveryLines.filter(
      (entry) =>
        entry.quoteLineItemId != null &&
        chain.includes(entry.quoteLineItemId),
    );

    const shippedByComponent = new Map<string, number>();
    for (const entry of chainDeliveries) {
      if (!entry.productId) {
        continue;
      }
      shippedByComponent.set(
        entry.productId,
        (shippedByComponent.get(entry.productId) ?? 0) +
          Number(entry._sum.quantity ?? new Prisma.Decimal(0)),
      );
    }

    let sets = Number.POSITIVE_INFINITY;
    for (const row of bom) {
      const shipped = shippedByComponent.get(row.componentId) ?? 0;
      sets = Math.min(sets, Math.floor(shipped / row.quantity));
    }
    // Whole-set ticket lines carry the assembly product itself with quantity
    // already in sets; legacy per-piece lines contribute via the BOM min.
    const directSets = Math.floor(shippedByComponent.get(line.productId) ?? 0);
    totals.set(line.id, directSets + (Number.isFinite(sets) ? sets : 0));
  }

  return totals;
}

async function loadDrainRingCatalogByLine(
  client: DbClient,
  drainRingLines: Array<{
    ringDiameterFeet: Prisma.Decimal | null;
    drainRingStyle: string | null;
  }>,
): Promise<Map<string, DrainRingOption[]>> {
  const combos = new Map<
    string,
    { ringDiameterFeet: Prisma.Decimal; drainRingStyle: DrainRingStyle }
  >();

  for (const line of drainRingLines) {
    if (!line.ringDiameterFeet) {
      continue;
    }
    const drainRingStyle = (line.drainRingStyle ?? "DRAIN") as DrainRingStyle;
    combos.set(drainRingCatalogKey(line.ringDiameterFeet, drainRingStyle), {
      ringDiameterFeet: line.ringDiameterFeet,
      drainRingStyle,
    });
  }

  if (combos.size === 0) {
    return new Map();
  }

  const ringProducts = await client.product.findMany({
    where: {
      isDrainRing: true,
      status: "ACTIVE",
      OR: [...combos.values()].map((combo) => ({
        ringDiameterFeet: combo.ringDiameterFeet,
        drainRingStyle: combo.drainRingStyle,
      })),
    },
    orderBy: { heightFeet: "asc" },
    select: {
      id: true,
      productCode: true,
      name: true,
      heightFeet: true,
      drainRingStyle: true,
      ringDiameterFeet: true,
      weight: true,
      currentStockQuantity: true,
      trackInventory: true,
    },
  });

  const catalog = new Map<string, DrainRingOption[]>();
  for (const product of ringProducts) {
    if (product.heightFeet == null || product.ringDiameterFeet == null) {
      continue;
    }
    const key = drainRingCatalogKey(
      product.ringDiameterFeet,
      product.drainRingStyle as DrainRingStyle,
    );
    const options = catalog.get(key) ?? [];
    options.push({
      productId: product.id,
      productCode: product.productCode,
      name: product.name,
      heightFeet: Number(product.heightFeet),
      drainRingStyle: product.drainRingStyle as DrainRingStyle,
      weightEach: product.weight != null ? Number(product.weight) : null,
      currentStock: product.trackInventory
        ? product.currentStockQuantity
        : null,
      trackInventory: product.trackInventory,
    });
    catalog.set(key, options);
  }

  return catalog;
}

function needsAdsPipeSubstitute(
  line: {
    lineType: QuoteLineType;
    product: {
      productType: string;
      pipeJointType: string | null;
      trackInventory: boolean;
      currentStockQuantity: number;
    } | null;
  },
  remainingQty: number,
): boolean {
  if (line.lineType !== "STOCK_PRODUCT" || !line.product) {
    return false;
  }
  if (line.product.productType !== "ADS_PIPE") {
    return false;
  }
  if (normalizeAdsPipeJointType(line.product.pipeJointType) !== "ST") {
    return false;
  }
  if (!line.product.trackInventory) {
    return false;
  }
  return line.product.currentStockQuantity < remainingQty;
}

async function loadAdsPipeCatalogByLine(
  client: DbClient,
  adsPipeLines: Array<{
    product: {
      id: string;
      pipeDiameterInches: Prisma.Decimal | null;
      pipeLengthFeet: Prisma.Decimal | null;
      pipeJointType: string | null;
    } | null;
  }>,
): Promise<Map<string, AdsPipeOption[]>> {
  const combos = new Map<
    string,
    {
      pipeDiameterInches: Prisma.Decimal;
      pipeLengthFeet: Prisma.Decimal;
      quotedProductId: string;
      quotedJointType: AdsPipeJointType;
    }
  >();

  for (const line of adsPipeLines) {
    const product = line.product;
    if (
      !product?.pipeDiameterInches ||
      !product.pipeLengthFeet ||
      !product.pipeJointType
    ) {
      continue;
    }
    const quotedJointType = normalizeAdsPipeJointType(product.pipeJointType);
    if (!quotedJointType) {
      continue;
    }
    combos.set(product.id, {
      pipeDiameterInches: product.pipeDiameterInches,
      pipeLengthFeet: product.pipeLengthFeet,
      quotedProductId: product.id,
      quotedJointType,
    });
  }

  if (combos.size === 0) {
    return new Map();
  }

  const pipeProducts = await client.product.findMany({
    where: {
      productType: "ADS_PIPE",
      status: "ACTIVE",
      OR: [...combos.values()].map((combo) => ({
        pipeDiameterInches: combo.pipeDiameterInches,
        pipeLengthFeet: combo.pipeLengthFeet,
      })),
    },
    orderBy: [{ pipeJointType: "asc" }, { productCode: "asc" }],
    select: {
      id: true,
      productCode: true,
      name: true,
      pipeJointType: true,
      pipeDiameterInches: true,
      pipeLengthFeet: true,
      weight: true,
      currentStockQuantity: true,
      trackInventory: true,
    },
  });

  const catalog = new Map<string, AdsPipeOption[]>();

  for (const [quotedProductId, combo] of combos) {
    const options: AdsPipeOption[] = [];
    for (const product of pipeProducts) {
      if (
        product.pipeDiameterInches == null ||
        product.pipeLengthFeet == null
      ) {
        continue;
      }
      if (
        product.pipeDiameterInches.toString() !==
          combo.pipeDiameterInches.toString() ||
        product.pipeLengthFeet.toString() !== combo.pipeLengthFeet.toString()
      ) {
        continue;
      }
      const jointType = normalizeAdsPipeJointType(product.pipeJointType);
      if (!jointType) {
        continue;
      }
      options.push({
        productId: product.id,
        productCode: product.productCode,
        name: product.name,
        jointType,
        jointTypeLabel: formatAdsPipeJointTypeLabel(jointType),
        weightEach: product.weight != null ? Number(product.weight) : null,
        currentStock: product.trackInventory
          ? product.currentStockQuantity
          : null,
        isSubstitute:
          combo.quotedJointType === "ST" &&
          jointType === "WT" &&
          product.id !== quotedProductId,
      });
    }
    catalog.set(quotedProductId, options);
  }

  return catalog;
}

/**
 * Shared preamble for fulfillment/scheduled aggregation: fetches the quote
 * with full line-item includes, builds the lineage map, and categorizes lines
 * (drain ring / casting assembly / standard) exactly once.
 */
async function loadQuoteFulfillmentContext(client: DbClient, quoteId: string) {
  const quote = await client.quote.findUnique({
    where: { id: quoteId },
    include: {
      lineItems: {
        orderBy: { lineNumber: "asc" },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              weight: true,
              currentStockQuantity: true,
              trackInventory: true,
              productType: true,
              pipeDiameterInches: true,
              pipeLengthFeet: true,
              pipeJointType: true,
              castingRole: true,
              castingSoldAsUnit: true,
              manufacturerCode: true,
            },
          },
          jobStructure: {
            select: {
              id: true,
              status: true,
              description: true,
              structureNumber: true,
              structureTemplateId: true,
              weight: true,
              pieces: {
                orderBy: { sortOrder: "asc" },
                select: {
                  id: true,
                  name: true,
                  weightLbs: true,
                  sortOrder: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!quote) {
    return null;
  }

  const lineIds = quote.lineItems.map((line) => line.id);
  const lineageMap = await buildQuoteLineLineageMap(client, lineIds);
  const drainRingLines = quote.lineItems.filter((line) => isQuoteLineDrainRing(line));
  const castingAssemblyLines = quote.lineItems.filter((line) =>
    isQuoteLineCastingAssembly(line),
  );
  // Structure lines whose structure has been split into named shipping
  // pieces. Tracked per piece, so they are excluded from the standard
  // quantity aggregation (their qty-1 piece lines would inflate it).
  const splitStructureLines = quote.lineItems.filter(
    (line) =>
      (line.lineType === "CONFIGURABLE_STRUCTURE" ||
        line.lineType === "CUSTOM_STRUCTURE") &&
      (line.jobStructure?.pieces.length ?? 0) > 0,
  );
  const splitStructureLineIds = new Set(splitStructureLines.map((line) => line.id));
  const adsPipeSubstituteLines = quote.lineItems.filter((line) => {
    if (isQuoteLineDrainRing(line) || isQuoteLineCastingAssembly(line)) {
      return false;
    }
    const remainingQty = Number(line.quantity);
    return needsAdsPipeSubstitute(line, remainingQty);
  });
  const standardLineIds = quote.lineItems
    .filter(
      (line) =>
        !isQuoteLineDrainRing(line) &&
        !isQuoteLineCastingAssembly(line) &&
        !splitStructureLineIds.has(line.id) &&
        !adsPipeSubstituteLines.some((candidate) => candidate.id === line.id),
    )
    .map((line) => line.id);

  const standardLineage = new Map<string, string[]>();
  for (const id of standardLineIds) {
    const chain = lineageMap.get(id);
    if (chain) {
      standardLineage.set(id, chain);
    }
  }

  return {
    quote,
    lineageMap,
    drainRingLines,
    castingAssemblyLines,
    adsPipeSubstituteLines,
    splitStructureLineIds,
    standardLineage,
  };
}

type QuoteFulfillmentContext = NonNullable<
  Awaited<ReturnType<typeof loadQuoteFulfillmentContext>>
>;

type PieceUsage = {
  deliveredTicketNumber: string | null;
  openTicketNumber: string | null;
};

/**
 * Which delivery ticket (open or delivered) currently claims each structure
 * piece. A piece lives on at most one ticket; delivered wins for display.
 */
async function loadStructurePieceUsage(
  client: DbClient,
  pieceIds: string[],
  exclude: ExcludeTickets,
): Promise<Map<string, PieceUsage>> {
  if (pieceIds.length === 0) {
    return new Map();
  }
  const lines = await client.deliveryTicketLineItem.findMany({
    where: {
      jobStructurePieceId: { in: pieceIds },
      deliveryTicket: {
        status: { in: [...OPEN_TICKET_STATUSES, DELIVERED_TICKET_STATUS] },
        ...excludedTicketWhere(exclude),
      },
    },
    select: {
      jobStructurePieceId: true,
      deliveryTicket: { select: { ticketNumber: true, status: true } },
    },
  });

  const usage = new Map<string, PieceUsage>();
  for (const line of lines) {
    if (!line.jobStructurePieceId) continue;
    const entry = usage.get(line.jobStructurePieceId) ?? {
      deliveredTicketNumber: null,
      openTicketNumber: null,
    };
    if (line.deliveryTicket.status === DELIVERED_TICKET_STATUS) {
      entry.deliveredTicketNumber = line.deliveryTicket.ticketNumber;
    } else {
      entry.openTicketNumber = line.deliveryTicket.ticketNumber;
    }
    usage.set(line.jobStructurePieceId, entry);
  }
  return usage;
}

export async function getQuoteLineFulfillment(
  client: DbClient,
  quoteId: string,
  excludeTicketId?: string | string[],
): Promise<QuoteLineFulfillment[]> {
  const context = await loadQuoteFulfillmentContext(client, quoteId);
  if (!context) {
    return [];
  }
  return buildFulfillmentFromContext(client, context, excludeTicketId);
}

async function buildFulfillmentFromContext(
  client: DbClient,
  context: QuoteFulfillmentContext,
  excludeTicketId?: string | string[],
): Promise<QuoteLineFulfillment[]> {
  const {
    quote,
    lineageMap,
    drainRingLines,
    castingAssemblyLines,
    adsPipeSubstituteLines,
    splitStructureLineIds,
    standardLineage,
  } = context;

  const allSplitPieceIds = quote.lineItems
    .filter((line) => splitStructureLineIds.has(line.id))
    .flatMap((line) => line.jobStructure?.pieces.map((piece) => piece.id) ?? []);
  const pieceUsage = await loadStructurePieceUsage(
    client,
    allSplitPieceIds,
    excludeTicketId,
  );

  // Sequential awaits: `client` may be a transaction client (single pinned
  // connection; no concurrent queries — see loadCastingSetUsage).
  const shippedQuantities = await loadShippedQuantitiesByQuoteLineId(
    client,
    standardLineage,
    excludeTicketId,
  );
  const shippedFeet = await loadShippedFeetByQuoteLineId(
    client,
    lineageMap,
    excludeTicketId,
  );
  const drainRingCatalog = await loadDrainRingCatalogByLine(
    client,
    drainRingLines,
  );
  const shippedCastingSets = await loadShippedCastingSetsByQuoteLineId(
    client,
    castingAssemblyLines.map((line) => ({
      id: line.id,
      productId: line.productId,
    })),
    lineageMap,
    excludeTicketId,
  );
  const adsPipeCatalog = await loadAdsPipeCatalogByLine(
    client,
    adsPipeSubstituteLines,
  );

  const uniqueAssemblyProductIds = [
    ...new Set(
      castingAssemblyLines
        .map((line) => line.productId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  // Single batched query instead of one query per assembly.
  const optionsByProductId = await loadCastingComponentOptionsByAssembly(
    client,
    uniqueAssemblyProductIds,
  );
  const derivedAssemblyValues = await loadDerivedAssemblyValues(
    client,
    uniqueAssemblyProductIds,
  );
  const castingOptionsByLineId = new Map<string, CastingComponentOption[]>();
  for (const line of castingAssemblyLines) {
    if (line.productId) {
      castingOptionsByLineId.set(line.id, optionsByProductId.get(line.productId) ?? []);
    }
  }

  // Daily Production made counts for non-split structure quantity lines —
  // dispatch plans ahead freely, but sees how much physically exists.
  const structureIdsForMadeCounts = [
    ...new Set(
      quote.lineItems
        .filter(
          (line) =>
            (line.lineType === "CONFIGURABLE_STRUCTURE" ||
              line.lineType === "CUSTOM_STRUCTURE") &&
            line.jobStructureId &&
            !splitStructureLineIds.has(line.id),
        )
        .map((line) => line.jobStructureId!),
    ),
  ];
  const madeSums =
    structureIdsForMadeCounts.length > 0
      ? await client.dailyProductionStructureLine.groupBy({
          by: ["jobStructureId"],
          where: { jobStructureId: { in: structureIdsForMadeCounts } },
          _sum: { quantityMade: true },
        })
      : [];
  const madeSoFarByStructure = new Map(
    madeSums.map((row) => [
      row.jobStructureId,
      Number(row._sum.quantityMade ?? 0),
    ]),
  );

  // How each line bills by the way a load leaves: a line on the standard
  // discount of its group, or of its template for a structure, takes the
  // delivered or the pickup discount; an awarded price or a service bills as
  // quoted either way.
  const discountPricing = await loadDiscountPricingForProducts(
    quote.lineItems
      .map((line) => line.productId)
      .filter((id): id is string => Boolean(id)),
    client,
  );
  const standardDiscount = createDiscountRuleLookup(discountPricing);
  const quoteBasis: QuoteDiscountBasis = isQuoteDiscountBasis(quote.discountBasis)
    ? quote.discountBasis
    : "DELIVERED";

  const result: QuoteLineFulfillment[] = [];

  for (const line of quote.lineItems) {
    // Presentation-only quote lines: nothing to ship, nothing to plan.
    if (line.lineType === "NOTE" || line.lineType === "PAGE_BREAK") {
      continue;
    }
    const quotedUnitPrice = Number(line.unitPrice);
    const loadPriceLine = {
      productId: line.productId,
      galleyFamilyCode: line.galleyFamilyCode,
      isDrainRing: isQuoteLineDrainRing(line),
      structureTemplateId:
        line.jobStructure?.structureTemplateId ??
        structureTemplateIdFromConfig(line.structureConfigJson),
      bootsShare: structureBootsShare(
        line.structureConfigJson,
        line.listPrice != null ? Number(line.listPrice) : quotedUnitPrice,
      ),
      isStructureBoot: bootKeyFromConfigJson(line.structureConfigJson) != null,
      unitPrice: quotedUnitPrice,
      listPrice: line.listPrice != null ? Number(line.listPrice) : null,
      discountPercent:
        line.discountPercent != null ? Number(line.discountPercent) : null,
      discountTyped: line.discountTyped,
    };
    const loadUnitPrice = {
      DELIVERED: quoteLineLoadPrice(
        loadPriceLine,
        quoteBasis,
        "DELIVERED",
        standardDiscount,
      ).unitPrice,
      PICKUP: quoteLineLoadPrice(
        loadPriceLine,
        quoteBasis,
        "PICKUP",
        standardDiscount,
      ).unitPrice,
    };
    const isDeliveryService = isDeliveryServiceLine(
      line.lineType,
      line.itemCode,
      line.description,
    );

    // Galley family totals never ship as-is: the quote's End/Middle/CB
    // breakdown replaces them with real product lines first.
    if (line.galleyFamilyCode && !line.productId) {
      const quotedQty = Number(line.quantity);
      result.push({
        quoteLineItemId: line.id,
        lineNumber: line.lineNumber,
        lineType: line.lineType,
        itemCode: line.itemCode,
        description: toPlainDescription(line.description),
        displayName: resolveDisplayName(line),
        unit: line.unit || "EA",
        weightEach: resolveWeightEach(line),
        quotedQty,
        shippedQty: 0,
        remainingQty: quotedQty,
        eligible: false,
        eligibilityReason:
          "Break down into End / Middle / CB on the quote first",
        madeSoFarQty: null,
        jobStructureId: null,
        jobStructureStatus: null,
        productId: null,
        currentStock: null,
        isDrainRing: false,
        ringDiameterFeet: null,
        poolHeightFeet: null,
        drainRingStyle: "DRAIN",
        drainRingOptions: [],
        isCastingAssembly: false,
        castingComponentOptions: [],
        isAdsPipe: false,
        adsPipeOptions: [],
        isSplitStructure: false,
        structurePieceOptions: [],
        quotedUnitPrice,
        loadUnitPrice,
        isDeliveryService,
        isGalleyFamilyTotal: true,
      });
      continue;
    }

    if (isQuoteLineDrainRing(line)) {
      const diameter = line.ringDiameterFeet
        ? Number(line.ringDiameterFeet)
        : null;
      const drainRingStyle = (line.drainRingStyle ?? "DRAIN") as DrainRingStyle;

      const drainRingOptions =
        drainRingCatalog.get(
          drainRingCatalogKey(line.ringDiameterFeet, drainRingStyle),
        ) ?? [];

      const quotedQty = Number(line.quantity);
      const shippedQty = shippedFeet.get(line.id) ?? 0;
      const remainingQty = Math.max(0, quotedQty - shippedQty);

      let eligible = remainingQty > 0;
      let eligibilityReason: string | null = null;
      if (remainingQty <= 0) {
        eligible = false;
        eligibilityReason = "Fully shipped";
      } else if (drainRingOptions.length === 0) {
        eligible = false;
        eligibilityReason = diameter
          ? `No active ${diameter}' ${formatDrainRingStyleLabel(drainRingStyle).toLowerCase()} rings in catalog`
          : "No ring diameter set";
      } else {
        const hasStock = drainRingOptions.some(
          (option) =>
            !option.trackInventory ||
            (option.currentStock != null && option.currentStock > 0),
        );
        if (!hasStock) {
          eligible = true;
          eligibilityReason = "No rings in stock";
        }
      }

      result.push({
        quoteLineItemId: line.id,
        lineNumber: line.lineNumber,
        lineType: line.lineType,
        itemCode: line.itemCode,
        description: toPlainDescription(line.description),
        displayName: resolveDisplayName(line),
        unit: line.unit || "LF",
        weightEach: resolveWeightEach(line),
        quotedQty,
        shippedQty,
        remainingQty,
        eligible,
        eligibilityReason,
        madeSoFarQty: null,
        jobStructureId: line.jobStructureId,
        jobStructureStatus: null,
        productId: null,
        currentStock: null,
        isDrainRing: true,
        ringDiameterFeet: diameter,
        poolHeightFeet: line.poolHeightFeet
          ? Number(line.poolHeightFeet)
          : null,
        drainRingStyle,
        drainRingOptions,
        isCastingAssembly: false,
        castingComponentOptions: [],
        isAdsPipe: false,
        adsPipeOptions: [],
        isSplitStructure: false,
        structurePieceOptions: [],
        quotedUnitPrice,
        loadUnitPrice,
        isDeliveryService,
      });
      continue;
    }

    if (isQuoteLineCastingAssembly(line)) {
      const castingComponentOptions =
        castingOptionsByLineId.get(line.id) ?? [];
      const quotedQty = Number(line.quantity);
      const shippedQty = shippedCastingSets.get(line.id) ?? 0;
      const remainingQty = Math.max(0, quotedQty - shippedQty);

      let eligible = remainingQty > 0;
      let eligibilityReason: string | null = null;
      if (remainingQty <= 0) {
        eligible = false;
        eligibilityReason = "Fully shipped";
      } else if (castingComponentOptions.length === 0) {
        eligible = false;
        eligibilityReason = "No BOM components linked to this casting";
      } else {
        const hasStock = castingComponentOptions.some(
          (option) =>
            !option.trackInventory ||
            (option.currentStock != null && option.currentStock > 0),
        );
        if (!hasStock) {
          eligible = true;
          eligibilityReason = "No casting pieces in stock";
        }
      }

      const derived = line.productId
        ? derivedAssemblyValues.get(line.productId)
        : undefined;
      // Line/product weight wins; a parts-mode assembly whose weight is blank
      // or 0 falls back to the combined parts weight.
      const assemblyWeight =
        resolveWeightEach(line) ||
        (line.product
          ? resolveEffectiveAssemblyWeight(line.product, derived)
          : null);

      result.push({
        quoteLineItemId: line.id,
        lineNumber: line.lineNumber,
        lineType: line.lineType,
        itemCode: line.itemCode,
        description: toPlainDescription(line.description),
        displayName: resolveDisplayName(line),
        unit: line.unit || "EA",
        weightEach: assemblyWeight,
        quotedQty,
        shippedQty,
        remainingQty,
        eligible,
        eligibilityReason,
        madeSoFarQty: null,
        jobStructureId: line.jobStructureId,
        jobStructureStatus: null,
        productId: line.productId,
        currentStock: null,
        isDrainRing: false,
        ringDiameterFeet: null,
        poolHeightFeet: null,
        drainRingStyle: "DRAIN",
        drainRingOptions: [],
        isCastingAssembly: true,
        castingComponentOptions,
        isAdsPipe: false,
        adsPipeOptions: [],
        isSplitStructure: false,
        structurePieceOptions: [],
        quotedUnitPrice,
        loadUnitPrice,
        isDeliveryService,
      });
      continue;
    }

    if (splitStructureLineIds.has(line.id) && line.jobStructure) {
      const structurePieceOptions: StructurePieceOption[] =
        line.jobStructure.pieces.map((piece) => {
          const usage = pieceUsage.get(piece.id);
          return {
            pieceId: piece.id,
            name: piece.name,
            weightLbs: piece.weightLbs != null ? Number(piece.weightLbs) : null,
            deliveredTicketNumber: usage?.deliveredTicketNumber ?? null,
            openTicketNumber: usage?.openTicketNumber ?? null,
          };
        });

      const deliveredCount = structurePieceOptions.filter(
        (option) => option.deliveredTicketNumber,
      ).length;
      const claimedCount = structurePieceOptions.filter(
        (option) => option.deliveredTicketNumber || option.openTicketNumber,
      ).length;

      const quotedQty = Number(line.quantity);
      const shippedQty =
        deliveredCount === structurePieceOptions.length ? quotedQty : 0;
      const remainingQty = Math.max(0, quotedQty - shippedQty);

      let eligible = true;
      let eligibilityReason: string | null = null;
      if (remainingQty <= 0 || line.jobStructure.status === "SHIPPED") {
        eligible = false;
        eligibilityReason = "Fully shipped";
      } else if (line.jobStructure.status !== "MADE") {
        eligible = false;
        eligibilityReason = `Structure status: ${line.jobStructure.status}`;
      } else if (claimedCount === structurePieceOptions.length) {
        eligible = false;
        eligibilityReason = "All pieces are scheduled or shipped";
      }

      result.push({
        quoteLineItemId: line.id,
        lineNumber: line.lineNumber,
        lineType: line.lineType,
        itemCode: line.itemCode,
        description: toPlainDescription(line.description),
        displayName: resolveDisplayName(line),
        unit: line.unit || "EA",
        weightEach: resolveWeightEach(line),
        quotedQty,
        shippedQty,
        remainingQty,
        eligible,
        eligibilityReason,
        madeSoFarQty: null,
        jobStructureId: line.jobStructureId,
        jobStructureStatus: line.jobStructure.status,
        productId: line.productId,
        currentStock: null,
        isDrainRing: false,
        ringDiameterFeet: null,
        poolHeightFeet: null,
        drainRingStyle: "DRAIN",
        drainRingOptions: [],
        isCastingAssembly: false,
        castingComponentOptions: [],
        isAdsPipe: false,
        adsPipeOptions: [],
        isSplitStructure: true,
        structurePieceOptions,
        quotedUnitPrice,
        loadUnitPrice,
        isDeliveryService,
      });
      continue;
    }

    const shipped = shippedQuantities.get(line.id) ?? new Prisma.Decimal(0);
    const quotedQty = Number(line.quantity);
    const shippedQty = Number(shipped);
    const remainingQty = Math.max(0, quotedQty - shippedQty);

    if (needsAdsPipeSubstitute(line, remainingQty)) {
      const adsPipeOptions =
        (line.productId ? adsPipeCatalog.get(line.productId) : null) ?? [];

      let eligible = remainingQty > 0;
      let eligibilityReason: string | null = null;
      if (remainingQty <= 0) {
        eligible = false;
        eligibilityReason = "Fully shipped";
      } else if (adsPipeOptions.length === 0) {
        eligible = false;
        eligibilityReason = "No matching ADS pipe SKUs in catalog";
      } else {
        const hasStock = adsPipeOptions.some(
          (option) =>
            option.currentStock == null || option.currentStock > 0,
        );
        if (!hasStock) {
          eligible = true;
          eligibilityReason = "No ADS pipe in stock";
        }
      }

      result.push({
        quoteLineItemId: line.id,
        lineNumber: line.lineNumber,
        lineType: line.lineType,
        itemCode: line.itemCode,
        description: toPlainDescription(line.description),
        displayName: resolveDisplayName(line),
        unit: line.unit,
        weightEach: resolveWeightEach(line),
        quotedQty,
        shippedQty,
        remainingQty,
        eligible,
        eligibilityReason,
        madeSoFarQty: null,
        jobStructureId: line.jobStructureId,
        jobStructureStatus: null,
        productId: line.productId,
        currentStock: line.product?.trackInventory
          ? line.product.currentStockQuantity
          : null,
        isDrainRing: false,
        ringDiameterFeet: null,
        poolHeightFeet: null,
        drainRingStyle: "DRAIN",
        drainRingOptions: [],
        isCastingAssembly: false,
        castingComponentOptions: [],
        isAdsPipe: true,
        adsPipeOptions,
        isSplitStructure: false,
        structurePieceOptions: [],
        quotedUnitPrice,
        loadUnitPrice,
        isDeliveryService,
      });
      continue;
    }

    let eligible = remainingQty > 0;
    let eligibilityReason: string | null = null;
    let madeSoFarQty: number | null = null;

    if (remainingQty <= 0) {
      eligible = false;
      eligibilityReason = "Fully shipped";
    } else if (line.lineType === "STOCK_PRODUCT") {
      if (line.product?.trackInventory) {
        const stock = line.product.currentStockQuantity;
        if (stock < remainingQty) {
          eligible = true;
          eligibilityReason = `Low stock (${stock} on hand)`;
        }
      }
    } else if (
      line.lineType === "CONFIGURABLE_STRUCTURE" ||
      line.lineType === "CUSTOM_STRUCTURE"
    ) {
      if (!line.jobStructure) {
        eligible = false;
        eligibilityReason = "No job structure linked";
      } else if (
        line.jobStructure.status === "SHIPPED" &&
        shippedQty > 0
      ) {
        // Marked SHIPPED by a partial delivery (an earlier rule shipped the
        // whole structure on its first delivered ticket) while units remain:
        // the structure is made, so the rest can still go out.
        madeSoFarQty = quotedQty;
      } else if (
        !PLANNABLE_STRUCTURE_STATUSES.includes(line.jobStructure.status)
      ) {
        // Not yet cleared for production — dispatch plans ahead freely once
        // a structure is Approved, informed by the made-so-far count.
        eligible = false;
        eligibilityReason = `Structure status: ${line.jobStructure.status}`;
      } else {
        madeSoFarQty =
          line.jobStructure.status === "MADE"
            ? quotedQty
            : (madeSoFarByStructure.get(line.jobStructureId ?? "") ?? 0);
      }
    }

    result.push({
      quoteLineItemId: line.id,
      lineNumber: line.lineNumber,
      lineType: line.lineType,
      itemCode: line.itemCode,
      description: toPlainDescription(line.description),
      displayName: resolveDisplayName(line),
      unit: line.unit,
      weightEach: resolveWeightEach(line),
      quotedQty,
      shippedQty,
      remainingQty,
      eligible,
      eligibilityReason,
      madeSoFarQty,
      jobStructureId: line.jobStructureId,
      jobStructureStatus: line.jobStructure?.status ?? null,
      productId: line.productId,
      currentStock: line.product?.trackInventory
        ? line.product.currentStockQuantity
        : null,
      isDrainRing: false,
      ringDiameterFeet: null,
      poolHeightFeet: null,
      drainRingStyle: "DRAIN",
      drainRingOptions: [],
      isCastingAssembly: false,
      castingComponentOptions: [],
      isAdsPipe: false,
      adsPipeOptions: [],
      isSplitStructure: false,
      structurePieceOptions: [],
      quotedUnitPrice,
      loadUnitPrice,
      isDeliveryService,
    });
  }

  return result;
}

/**
 * Scheduled (not yet delivered) quantities per quote line on open tickets.
 * Uses the same units as shipped: LF for drain rings, EA sets for castings, EA otherwise.
 */
export async function getQuoteLineScheduledQuantities(
  client: DbClient,
  quoteId: string,
  excludeTicketId?: string | string[],
  ticketStatuses: readonly DeliveryTicketStatus[] = SCHEDULED_TICKET_STATUSES,
): Promise<Map<string, number>> {
  const context = await loadQuoteFulfillmentContext(client, quoteId);
  if (!context) {
    return new Map();
  }
  return buildScheduledFromContext(client, context, excludeTicketId, ticketStatuses);
}

async function buildScheduledFromContext(
  client: DbClient,
  context: QuoteFulfillmentContext,
  excludeTicketId: string | string[] | undefined,
  ticketStatuses: readonly DeliveryTicketStatus[],
): Promise<Map<string, number>> {
  const { quote, lineageMap, castingAssemblyLines, standardLineage } = context;

  // Sequential awaits: `client` may be a transaction client (single pinned
  // connection; no concurrent queries — see loadCastingSetUsage).
  const scheduledQuantities = await loadShippedQuantitiesByQuoteLineId(
    client,
    standardLineage,
    excludeTicketId,
    ticketStatuses,
  );
  const scheduledFeet = await loadShippedFeetByQuoteLineId(
    client,
    lineageMap,
    excludeTicketId,
    ticketStatuses,
  );
  const scheduledCastingSets = await loadShippedCastingSetsByQuoteLineId(
    client,
    castingAssemblyLines.map((line) => ({
      id: line.id,
      productId: line.productId,
    })),
    lineageMap,
    excludeTicketId,
    ticketStatuses,
  );

  const result = new Map<string, number>();
  for (const line of quote.lineItems) {
    if (isQuoteLineDrainRing(line)) {
      result.set(line.id, scheduledFeet.get(line.id) ?? 0);
    } else if (isQuoteLineCastingAssembly(line)) {
      result.set(line.id, scheduledCastingSets.get(line.id) ?? 0);
    } else {
      const scheduled = scheduledQuantities.get(line.id) ?? new Prisma.Decimal(0);
      result.set(line.id, Number(scheduled));
    }
  }

  return result;
}

/**
 * Fulfillment (delivered) and scheduled quantities in one pass: runs the
 * shared quote/lineage/categorization preamble once, then both aggregation
 * sets concurrently. Prefer this when a caller needs both.
 */
export async function getQuoteLineFulfillmentAndScheduled(
  client: DbClient,
  quoteId: string,
  excludeTicketId?: string | string[],
  scheduledStatuses: readonly DeliveryTicketStatus[] = SCHEDULED_TICKET_STATUSES,
): Promise<{
  fulfillment: QuoteLineFulfillment[];
  scheduled: Map<string, number>;
}> {
  const context = await loadQuoteFulfillmentContext(client, quoteId);
  if (!context) {
    return { fulfillment: [], scheduled: new Map() };
  }

  // Sequential awaits: `client` may be a transaction client (single pinned
  // connection; no concurrent queries — see loadCastingSetUsage).
  const fulfillment = await buildFulfillmentFromContext(
    client,
    context,
    excludeTicketId,
  );
  const scheduled = await buildScheduledFromContext(
    client,
    context,
    excludeTicketId,
    scheduledStatuses,
  );

  return { fulfillment, scheduled };
}

const CANCELLED_TICKET_DELIVER_ERROR =
  "This ticket was cancelled — it can't be marked delivered. Reload to see its current status.";

/**
 * Mark ticket DELIVERED: deduct stock, ship structures, set timestamps.
 * Refuses a CANCELLED ticket.
 */
export async function markDeliveryTicketDelivered(
  client: PrismaClient,
  deliveryTicketId: string,
  options?: { signedBy?: string | null; verifiedBy?: string | null },
): Promise<void> {
  const ticket = await client.deliveryTicket.findUnique({
    where: { id: deliveryTicketId },
    include: {
      lineItems: {
        include: { jobStructure: true },
      },
    },
  });

  if (!ticket) {
    throw new Error("Delivery ticket not found.");
  }

  // Fast path: skip opening a transaction when already delivered. The
  // authoritative guard is the conditional update inside the transaction below.
  if (ticket.status === "DELIVERED") {
    return;
  }
  if (ticket.status === "CANCELLED") {
    throw new Error(CANCELLED_TICKET_DELIVER_ERROR);
  }

  const deliveredAt = new Date();

  await client.$transaction(async (tx) => {
    // Atomic compare-and-set: only one concurrent caller can flip the ticket
    // out of a live state. The losing transaction sees count === 0 (after the
    // winner commits) and stops, so stock is never deducted twice. CANCELLED
    // is excluded too: a stale page must not deliver a cancelled ticket.
    const claimed = await tx.deliveryTicket.updateMany({
      where: {
        id: deliveryTicketId,
        status: { notIn: ["DELIVERED", "CANCELLED"] },
      },
      data: {
        status: "DELIVERED",
        deliveredAt,
        signedBy: options?.signedBy ?? ticket.signedBy,
      },
    });

    if (claimed.count === 0) {
      const current = await tx.deliveryTicket.findUnique({
        where: { id: deliveryTicketId },
        select: { status: true },
      });
      if (current?.status === "CANCELLED") {
        throw new Error(CANCELLED_TICKET_DELIVER_ERROR);
      }
      return;
    }

    // Safety net: a planner draft delivered straight from DRAFT still gets
    // its number before anything downstream (invoices) needs it.
    const { ensureTicketNumberAssigned } = await import(
      "@/lib/delivery-ticket-number"
    );
    await ensureTicketNumberAssigned(tx, deliveryTicketId);

    // Product hitting the site means the job is underway: promote earlier
    // pipeline stages to ACTIVE (never overrides ON_HOLD/COMPLETE/etc.).
    if (ticket.jobId) {
      await promoteJobStatus(tx, ticket.jobId, "DELIVERY_DELIVERED");
    }

    // Whole-structure lines, keyed by structure: the quote lines each one
    // ships against (empty for an extra line added outside the quote).
    const wholeStructureQuoteLines = new Map<string, Set<string>>();
    const pieceStructureIds = new Set<string>();
    for (const line of ticket.lineItems) {
      if (
        line.jobStructureId &&
        (line.lineType === "CONFIGURABLE_STRUCTURE" ||
          line.lineType === "CUSTOM_STRUCTURE")
      ) {
        if (line.jobStructurePieceId) {
          pieceStructureIds.add(line.jobStructureId);
        } else {
          const quoteLines =
            wholeStructureQuoteLines.get(line.jobStructureId) ?? new Set();
          if (line.quoteLineItemId) {
            quoteLines.add(line.quoteLineItemId);
          }
          wholeStructureQuoteLines.set(line.jobStructureId, quoteLines);
        }
      }
    }

    // A structure quoted as a quantity (10 wall panels on one line) ships
    // over several loads: it flips to SHIPPED only once the delivered total
    // across tickets (this one included — its claim above is visible inside
    // the transaction) covers the quoted quantity. Otherwise it stays as it
    // was, so the remaining units can still be scheduled.
    for (const [jobStructureId, quoteLineIds] of wholeStructureQuoteLines) {
      let fullyDelivered = quoteLineIds.size === 0;
      for (const quoteLineItemId of quoteLineIds) {
        const quoteLine = await tx.quoteLineItem.findUnique({
          where: { id: quoteLineItemId },
          select: { quantity: true },
        });
        if (!quoteLine) {
          fullyDelivered = true;
          continue;
        }
        const shipped = await getShippedQuantityForQuoteLine(
          tx,
          quoteLineItemId,
        );
        if (shipped.gte(quoteLine.quantity)) {
          fullyDelivered = true;
        }
      }
      if (fullyDelivered) {
        await tx.jobStructure.update({
          where: { id: jobStructureId },
          data: { status: "SHIPPED", shippedDate: deliveredAt },
        });
      }
    }

    // A split structure ships piecemeal: it flips to SHIPPED only when every
    // piece has a line on a delivered ticket (this ticket's claim above is
    // visible inside the transaction).
    for (const jobStructureId of pieceStructureIds) {
      const undeliveredPieces = await tx.jobStructurePiece.count({
        where: {
          jobStructureId,
          deliveryTicketLineItems: {
            none: { deliveryTicket: { status: DELIVERED_TICKET_STATUS } },
          },
        },
      });
      if (undeliveredPieces === 0) {
        await tx.jobStructure.update({
          where: { id: jobStructureId },
          data: { status: "SHIPPED", shippedDate: deliveredAt },
        });
      }
    }

    await deductInventoryForDeliveredTicket(
      tx,
      deliveryTicketId,
      deliveredAt,
      options?.verifiedBy,
    );
  });
}

/**
 * Thrown when undoing a delivery would delete its unpaid invoice and the
 * caller has not said that is intended. Screens catch it, ask the user, and
 * call again with `removeUnpaidInvoice`.
 */
export class UndoDeliveryNeedsInvoiceRemovalError extends Error {
  constructor(public readonly invoiceNumber: string) {
    super(
      `Invoice ${invoiceNumber} bills this delivery. Undoing the delivery deletes that invoice too. Undo it from the status dropdown on the Delivery Hub, which asks first.`,
    );
    this.name = "UndoDeliveryNeedsInvoiceRemovalError";
  }
}

/**
 * Undo a delivery: back to SCHEDULED (delivered by mistake / not actually
 * delivered) or straight to CANCELLED. Restores the deducted stock, reopens
 * the lines so a re-delivery deducts again, and puts shipped structures back
 * to MADE.
 *
 * The invoice follows the delivery: it was made when the ticket was marked
 * delivered, so undoing the delivery removes it — but only an UNPAID one, and
 * only when the caller passes `removeUnpaidInvoice` (the user confirmed).
 * A paid invoice blocks the undo (void it first); a voided one is kept as the
 * record it is. Marking the ticket delivered again makes a fresh invoice.
 */
export async function undoTicketDelivery(
  client: PrismaClient,
  deliveryTicketId: string,
  to: "SCHEDULED" | "CANCELLED",
  createdBy?: string | null,
  options: { removeUnpaidInvoice?: boolean } = {},
): Promise<{ removedInvoiceNumber: string | null }> {
  return client.$transaction(async (tx) => {
    // Compare-and-set: only a ticket that is still DELIVERED is undone, once.
    const claimed = await tx.deliveryTicket.updateMany({
      where: { id: deliveryTicketId, status: "DELIVERED" },
      data: {
        status: to,
        deliveredAt: null,
        // Scan In's "Delivered, No Signed Copy" was said about the delivery
        // being undone: the ticket goes back on the Still Out list.
        closedWithoutSignedCopyAt: null,
        closedWithoutSignedCopyBy: null,
      },
    });
    if (claimed.count === 0) {
      throw new Error("Only delivered tickets can be undone.");
    }

    let removedInvoiceNumber: string | null = null;
    const invoice = await tx.invoice.findUnique({
      where: { deliveryTicketId },
      select: { id: true, invoiceNumber: true, status: true },
    });
    if (invoice?.status === "PAID") {
      throw new Error(
        `Invoice ${invoice.invoiceNumber} for this delivery is paid. Void the invoice first, then undo the delivery.`,
      );
    }
    if (invoice && invoice.status !== "VOID") {
      if (options.removeUnpaidInvoice !== true) {
        throw new UndoDeliveryNeedsInvoiceRemovalError(invoice.invoiceNumber);
      }
      // Still conditional on being unpaid: a payment recorded between the
      // read above and this delete must never be wiped out.
      const deleted = await tx.invoice.deleteMany({
        where: { id: invoice.id, status: { in: ["DRAFT", "SENT"] } },
      });
      if (deleted.count === 0) {
        throw new Error(
          `Invoice ${invoice.invoiceNumber} changed just now. Reload and try again.`,
        );
      }
      removedInvoiceNumber = invoice.invoiceNumber;
    }

    await reverseInventoryForTicket(tx, deliveryTicketId, new Date(), createdBy);

    // Structures this ticket shipped go back to the yard. A split structure
    // was SHIPPED only once every piece delivered, so losing this ticket's
    // pieces un-ships it too.
    const structureLines = await tx.deliveryTicketLineItem.findMany({
      where: {
        deliveryTicketId,
        jobStructureId: { not: null },
        lineType: { in: ["CONFIGURABLE_STRUCTURE", "CUSTOM_STRUCTURE"] },
      },
      select: { jobStructureId: true },
    });
    const structureIds = [
      ...new Set(structureLines.map((line) => line.jobStructureId!)),
    ];
    if (structureIds.length > 0) {
      await tx.jobStructure.updateMany({
        where: { id: { in: structureIds }, status: "SHIPPED" },
        data: { status: "MADE", shippedDate: null },
      });
    }

    return { removedInvoiceNumber };
  });
}
