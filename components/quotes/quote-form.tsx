"use client";

import { localTodayInput } from "@/lib/date-only";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  createQuote,
  getCustomerForQuoteForm,
  searchProductsForQuoteForm,
  reloadQuoteFormPriceOptions,
  updateQuote,
  type CreateQuoteInput,
  type QuoteSaveDestination,
} from "@/app/quotes/actions";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  isPreviewBesideInputs,
  portraitPreviewDrawerPaneClassName,
  portraitPreviewWideInputsSplitClassName,
  previewDrawerOnlyClassName,
} from "@/components/common/live-pdf-preview";
import { useStoredFlag } from "@/lib/hooks/use-stored-flag";
import { useUnsavedChangesWarning } from "@/lib/hooks/use-unsaved-changes-warning";
import { standardPageWidthClassName } from "@/lib/page-width";
import {
  type EditableQuoteLineItem,
  type QuoteFormCustomerOption,
  type QuoteFormInitialValues,
  type QuoteFormJobOption,
  type QuoteFormPriceListOption,
  type QuoteFormProductOption,
  type QuoteFormServiceOption,
  type QuoteStatus,
  type QuoteType,
  DEFAULT_QUOTE_TAX_RATE,
  DEFAULT_QUOTE_CUSTOMER_NAME,
  calculateQuoteTotals,
  pickDefaultCustomerContact,
  type QuoteFormCustomerContactOption,
  quoteEstimatorFormOptions,
  quoteLineItemTypeLabels,
  quoteTermsFormOptions,
} from "@/components/quotes/quote-utils";
import { BackButton } from "@/components/dashboard/back-button";
import { describeActionFailure, isActionError } from "@/lib/action-result";
import type { OneOffCreatedSheet } from "@/app/quotes/one-off-actions";
import {
  loadQuickBuildChoices,
  loadQuoteLinesForSheets,
  type QuickBuildChoices,
} from "@/app/quotes/quote-sheets-actions";
import { SheetChangesNotice } from "@/components/quotes/quote-form/sheet-changes-notice";
import { AddFromQuickBuildDialog } from "@/components/quotes/quote-form/add-from-quick-build-dialog";
import { QuoteQuickBuild } from "@/components/quotes/quote-form/quote-quick-build";
import { QuoteQuickBuildEdit } from "@/components/quotes/quote-form/quote-quick-build-edit";
import type { OneOffEditSavedSheet } from "@/components/quotes/one-off/one-off-edit-sheets";
import {
  applySheetChanges,
  findSheetChanges,
  hasSheetChanges,
  removedStructureNote,
  removeLineWithCasting,
  renameSavedSheetLines,
  sheetChangesNotes,
} from "@/lib/quotes/quote-sheet-changes";
import {
  isQuickBuildGridLine,
  isSavedSheetLine,
  quickBuildLineNumbers,
} from "@/lib/quotes/saved-sheet-line";
import type { GridStructureChoice } from "@/lib/quotes/quote-from-quick-build";
import { jobQuickBuildLinks } from "@/lib/quotes/quick-build-links";
import {
  addedSheetsNotes,
  mergeSheetLinesIntoQuote,
  replaceWorkbookLineWithSheets,
  replacedWorkbookLineNotes,
  quickBuildChoicesNotOnQuote,
  quoteStructureNumbers,
  type SavedSheetChoice,
} from "@/lib/quotes/quote-add-sheets";
import { isWorkbookStructureLine } from "@/lib/quotes/workbook-line-quick-build";
import type { StagedStockProduct } from "@/components/quotes/stock-product-picker";
import type { ProductTaxonomyCategory } from "@/lib/product-taxonomy";
import type { RingBuilderConfig } from "@/lib/ring-builder-settings";
import {
  clearWorkbookApplyPayload,
  createRowId,
  mergeWorkbookLineItems,
  readWorkbookApplyPayload,
  readWorkbookSession,
} from "@/lib/quotes/structure-workbook";
import type { QuotePipeProductOption } from "@/lib/quotes/types";
import type {
  PipeQuoteProductType,
  PipeUnitPriceEntry,
} from "@/lib/pipe-quote-utils";
import {
  applyLineFieldChange,
  applyPickupNote,
  keepPickupNoteLast,
  applyPipeUnitPrices,
  createBlankLine,
  moveLineByStep,
  moveLineToIndex,
  stagedStockProductsToLineItems,
} from "@/components/quotes/quote-form/line-item-ops";
import {
  buildQuoteLineItemsInput,
  createDefaultCustomStructureRow,
  createLineId,
  productMeasureInputValue,
  renumberLineItems,
  QUOTE_NEEDS_JOB_MESSAGE,
  validateQuoteForm,
  type AddLineModalType,
  type FlashMessage,
} from "@/components/quotes/quote-form/quote-form-utils";
import { useQuoteDeliveryPricing } from "@/components/quotes/quote-form/use-quote-delivery-pricing";
import { useQuoteDiscounts } from "@/components/quotes/quote-form/use-quote-discounts";
import { QuoteDiscountBar } from "@/components/quotes/quote-form/quote-discount-bar";
import { StructureDescriptionBar } from "@/components/quotes/quote-form/structure-description-bar";
import {
  ALL_STRUCTURE_DESCRIPTION_PARTS,
  type StructureDescriptionPart,
  type StructureDescriptionParts,
} from "@/lib/quotes/structure-description";
import { applyBootsPlacement } from "@/lib/quotes/structure-boots";
import { applyStructureDescriptionParts } from "@/lib/quotes/structure-line-description";
import {
  fobAfterDiscountBasisChange,
  fobForDiscountBasis,
  type QuoteDiscountPricing,
} from "@/lib/pricing/line-discount";
import { useCustomStructureBuilder } from "@/components/quotes/quote-form/use-custom-structure-builder";
import { useCustomStructureLineEditor } from "@/components/quotes/quote-form/use-custom-structure-line-editor";
import { QuoteFormLeaveDialog } from "@/components/quotes/quote-form/quote-form-leave-dialog";
import { QuoteFormStickyHeader } from "@/components/quotes/quote-form/quote-form-sticky-header";
import { QuoteLivePreview } from "@/components/quotes/quote-form/quote-live-preview";
import { QuoteLineItemsSection } from "@/components/quotes/quote-form/quote-line-items-section";
import {
  QuoteJobContactFields,
  QuoteMetaFields,
  QuotePricingFields,
} from "@/components/quotes/quote-form/quote-details-fields";
import {
  QuoteDeliveryPricingPanel,
  QuoteNotesTermsSection,
} from "@/components/quotes/quote-form/quote-notes-terms-section";
import { CustomStructureImportDialog } from "@/components/quotes/quote-form/custom-structure-import-dialog";
import { AddCustomStructurePanel } from "@/components/quotes/quote-form/add-custom-structure-panel";
import {
  AddConfigurableStructurePanel,
  AddServicePanel,
  AddStockProductPanel,
} from "@/components/quotes/quote-form/add-line-panels";
import { EditCustomStructureDialog } from "@/components/quotes/quote-form/edit-custom-structure-dialog";

// Client-only and rarely opened, so keep the ring builder out of the main
// quote-form chunk and load it on first use.
const RingBuilderModal = dynamic(
  () =>
    import("@/components/quotes/ring-builder-modal").then(
      (mod) => mod.RingBuilderModal,
    ),
  { ssr: false },
);

const PipeModal = dynamic(
  () => import("@/components/quotes/pipe-modal").then((mod) => mod.PipeModal),
  { ssr: false },
);

type QuoteFormProps = {
  /**
   * Pre-resolved selections so the form renders without catalog queries:
   * the quote's customer/job in edit mode, or the entities referenced by
   * ?jobId / ?customerId on the new-quote page. Everything else is fetched
   * on demand through the typeahead server actions.
   */
  initialCustomer?: QuoteFormCustomerOption | null;
  initialJob?: QuoteFormJobOption | null;
  /**
   * Raw ?customerId query param. Distinguishes an explicitly requested
   * customer (locked against job-driven changes) from one derived from the
   * selected job.
   */
  initialCustomerId?: string;
  initialJobBidderId?: string;
  serviceOptions: QuoteFormServiceOption[];
  priceLists?: QuoteFormPriceListOption[];
  ringBuilderConfig?: RingBuilderConfig;
  ringSlabProducts?: QuoteFormProductOption[];
  pipeProducts?: QuotePipeProductOption[];
  taxonomy?: ProductTaxonomyCategory[];
  /** The standard discount of each product group and its products. */
  discountPricing?: QuoteDiscountPricing;
  quoteId?: string;
  /** The quote being edited, shown on the live preview pane. */
  quoteNumber?: string;
  initialValues?: QuoteFormInitialValues;
  /**
   * A new quote that starts with lines already on it (a job's Quick Build
   * sheets → Create Quote). They are unsaved, so the form starts dirty.
   */
  initialLineItems?: EditableQuoteLineItem[];
  /** What to say above those lines: where they came from, what to check. */
  initialLinesNote?: { info: string; warnings: string[] } | null;
  /** ISO updatedAt of the quote when the edit page loaded it — rejects
   * stale saves (optimistic concurrency). */
  expectedUpdatedAt?: string;
  quoteDefaults?: {
    defaultTaxRate: number;
    defaultLeadTime: string | null;
    defaultExpirationDate: string;
    estimators: string[];
    paymentTerms: string[];
    defaultEstimator?: string | null;
  };
  /** Renders the page's back pill inside the form so leaving with unsaved
   * changes asks to save first (plain Links can't be intercepted). */
  backHref?: string;
  backLabel?: string;
};

export function QuoteForm({
  initialCustomer = null,
  initialJob = null,
  initialCustomerId,
  initialJobBidderId,
  serviceOptions,
  priceLists = [],
  ringBuilderConfig = [],
  ringSlabProducts = [],
  pipeProducts = [],
  taxonomy = [],
  discountPricing,
  quoteId,
  quoteNumber,
  initialValues,
  initialLineItems,
  initialLinesNote = null,
  expectedUpdatedAt,
  quoteDefaults,
  backHref,
  backLabel,
}: QuoteFormProps) {
  const router = useRouter();
  const isEditing = Boolean(quoteId && initialValues);
  const initialSelectedContact = initialCustomer
    ? pickDefaultCustomerContact(
        initialCustomer.contacts,
        initialCustomer.estimatingContactId,
      )
    : null;
  const baseEstimatorOptions =
    quoteDefaults?.estimators?.length
      ? quoteDefaults.estimators
      : quoteEstimatorFormOptions;
  const defaultEstimator = quoteDefaults?.defaultEstimator?.trim() ?? "";
  const matchedEstimator = defaultEstimator
    ? baseEstimatorOptions.find(
        (option) => option.toLowerCase() === defaultEstimator.toLowerCase(),
      )
    : undefined;
  const estimatorOptions =
    defaultEstimator && !matchedEstimator
      ? [defaultEstimator, ...baseEstimatorOptions]
      : baseEstimatorOptions;
  const paymentTermOptions =
    quoteDefaults?.paymentTerms?.length
      ? quoteDefaults.paymentTerms
      : quoteTermsFormOptions;
  const initialTaxRate = quoteDefaults?.defaultTaxRate ?? DEFAULT_QUOTE_TAX_RATE;
  const initialEstimator =
    matchedEstimator ??
    (defaultEstimator || (estimatorOptions[0] ?? "Nick"));
  const initialLeadTime = quoteDefaults?.defaultLeadTime ?? "";
  const initialExpirationDate = quoteDefaults?.defaultExpirationDate ?? "";
  const initialTerms = paymentTermOptions[0] ?? "";

  const [isPending, startTransition] = useTransition();
  const [isDirty, setIsDirty] = useState(
    () => !initialValues && Boolean(initialLineItems?.length),
  );
  useUnsavedChangesWarning(isDirty);
  // The live quote PDF beside the form; hiding it is remembered per PC.
  const [previewHidden, setPreviewHidden] = useStoredFlag(
    "precastapp:quote-form-preview-hidden",
    false,
  );
  // On a window too narrow for both, the preview opens over the right side
  // of the window when asked for, and closes again without being remembered.
  const [previewDrawerOpen, setPreviewDrawerOpen] = useState(false);
  useEffect(() => {
    if (!previewDrawerOpen) {
      return;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewDrawerOpen]);

  function showPreview() {
    setPreviewHidden(false);
    setPreviewDrawerOpen(!isPreviewBesideInputs());
  }

  function hidePreview() {
    if (isPreviewBesideInputs()) {
      setPreviewHidden(true);
    }
    setPreviewDrawerOpen(false);
  }

  // Back-pill guard: client-side navigation skips beforeunload, so the pill
  // opens this dialog instead when there are unsaved changes.
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [storedLineItems, setStoredLineItems] = useState<EditableQuoteLineItem[]>(
    initialValues?.lineItems ?? initialLineItems ?? [],
  );
  // Which parts the structure line descriptions show: the check boxes above
  // the lines. Kept in a ref too, so the one way lines change (below) reads
  // the boxes as they stand without being rebuilt at every tick.
  const [descriptionParts, setDescriptionParts] =
    useState<StructureDescriptionParts>(
      () =>
        initialValues?.structureDescriptionParts ??
        ALL_STRUCTURE_DESCRIPTION_PARTS,
    );
  const descriptionPartsRef = useRef(descriptionParts);
  // Where the boots of the quote's round structures are priced: inside each
  // structure's line, or on lines of their own (the last check box of that
  // row). A ref too, for the same reason.
  const [bootsOnOwnLines, setBootsOnOwnLines] = useState(
    () => initialValues?.bootsOnOwnLines === true,
  );
  const bootsOnOwnLinesRef = useRef(bootsOnOwnLines);
  // Every change to the lines goes through here, so a line added to a pickup
  // quote lands above its "picked up" note, a structure line that comes
  // in or is updated from its sheet reads the way the check boxes say, and
  // the boots sit where their check box says, counted from the structures.
  const setLineItems = useCallback<Dispatch<SetStateAction<EditableQuoteLineItem[]>>>(
    (update) =>
      setStoredLineItems((current) =>
        applyBootsPlacement(
          applyStructureDescriptionParts(
            keepPickupNoteLast(
              current,
              typeof update === "function" ? update(current) : update,
            ),
            descriptionPartsRef.current,
            "incoming",
          ),
          bootsOnOwnLinesRef.current,
          createRowId,
        ),
      ),
    [],
  );
  /** Boots on their own lines, or back inside the structures. */
  const changeBootsOnOwnLines = useCallback((ownLines: boolean) => {
    bootsOnOwnLinesRef.current = ownLines;
    setBootsOnOwnLines(ownLines);
    setStoredLineItems((current) =>
      applyBootsPlacement(current, ownLines, createRowId),
    );
    setIsDirty(true);
  }, []);
  /** A check box was ticked or cleared: every structure line follows. */
  const changeDescriptionPart = useCallback(
    (part: StructureDescriptionPart, shown: boolean) => {
      const next = { ...descriptionPartsRef.current, [part]: shown };
      descriptionPartsRef.current = next;
      setDescriptionParts(next);
      // Also lines still in the wording of before 2026-12-07; only a
      // description typed by hand stays as it is.
      setStoredLineItems((current) =>
        applyStructureDescriptionParts(current, next, "all"),
      );
      setIsDirty(true);
    },
    [],
  );
  // The same lines with each one's standard discount filled in; everything
  // below reads these.
  const {
    lineItems,
    discountBasis,
    changeDiscountBasis,
    showDiscount,
    setShowDiscount,
    hasDiscountedLine,
  } = useQuoteDiscounts({
    storedLineItems,
    setLineItems,
    pricing: discountPricing,
    initialBasis: initialValues?.discountBasis,
    initialShowDiscount: initialValues?.showDiscount,
  });
  const [planSheetId, setPlanSheetId] = useState<string | null>(null);
  const [customerLocked, setCustomerLocked] = useState(
    Boolean(initialValues?.customerId || initialCustomerId || initialJobBidderId),
  );
  const [jobBidderId, setJobBidderId] = useState(
    initialValues?.jobBidderId ?? initialJobBidderId ?? "",
  );
  const [customerId, setCustomerId] = useState(
    initialValues?.customerId ??
      initialCustomer?.id ??
      initialJob?.customerId ??
      "",
  );
  // Contact options for the picker. Seeded from the server-resolved initial
  // customer and refreshed whenever the user selects a different customer.
  const [selectedCustomer, setSelectedCustomer] =
    useState<QuoteFormCustomerOption | null>(initialCustomer);
  // Sequence number of the latest job-customer lookup (see handleJobSelect).
  const jobCustomerLookupRef = useRef(0);
  const [customerName, setCustomerName] = useState(
    initialValues?.customerName ??
      initialCustomer?.name ??
      initialJob?.customerName ??
      DEFAULT_QUOTE_CUSTOMER_NAME,
  );
  const [jobId, setJobId] = useState(initialValues?.jobId ?? initialJob?.id ?? "");
  // Only the old workbook screens read this back (their return trip).
  const [, setSelectedJobLabel] = useState(initialJob?.label ?? "");
  // Both are the job's own values once a job is picked; a quote saved before
  // every quote needed a job still shows what was typed on it.
  const [jobNumber, setJobNumber] = useState(
    initialJob?.jobNumber ?? initialValues?.jobNumber ?? "",
  );
  const [projectName, setProjectName] = useState(
    initialJob?.projectName ?? initialValues?.projectName ?? "",
  );
  const [scopeLabel, setScopeLabel] = useState(
    initialValues?.scopeLabel ?? "",
  );
  const [projectAddress, setProjectAddress] = useState(
    initialValues?.projectAddress ?? initialJob?.projectAddress ?? "",
  );
  const [contactId, setContactId] = useState(
    initialValues?.contactId ?? initialSelectedContact?.id ?? "",
  );
  const [contactTitle, setContactTitle] = useState(
    initialValues?.contactTitle ?? initialSelectedContact?.title ?? "",
  );
  const [contactName, setContactName] = useState(
    initialValues?.contactName ??
      initialSelectedContact?.name ??
      initialCustomer?.contactName ??
      initialJob?.contactName ??
      "",
  );
  const [contactEmail, setContactEmail] = useState(
    initialValues?.contactEmail ??
      initialSelectedContact?.email ??
      initialCustomer?.contactEmail ??
      initialJob?.contactEmail ??
      "",
  );
  const [contactPhone, setContactPhone] = useState(
    initialValues?.contactPhone ??
      initialSelectedContact?.phone ??
      initialCustomer?.contactPhone ??
      initialJob?.contactPhone ??
      "",
  );

  // Restore state the structure workbook handed back through sessionStorage.
  // This has to run after hydration: reading sessionStorage inside useState
  // initializers would make the client's first render differ from the
  // server-rendered HTML (hydration mismatch), and the payload must be
  // cleared exactly once after a successful merge.
  /* eslint-disable react-hooks/set-state-in-effect -- one-shot post-hydration restore from sessionStorage; see comment above */
  useEffect(() => {
    const payload = readWorkbookApplyPayload(quoteId);
    if (!payload?.lineItems?.length) {
      if (payload?.planSheetId) {
        setPlanSheetId(payload.planSheetId);
        clearWorkbookApplyPayload(quoteId);
      }
      return;
    }
    setLineItems((current) =>
      mergeWorkbookLineItems(current, payload.lineItems),
    );
    if (payload.planSheetId) {
      setPlanSheetId(payload.planSheetId);
    }
    clearWorkbookApplyPayload(quoteId);
  }, [quoteId, setLineItems]);

  useEffect(() => {
    const snapshot = readWorkbookSession(quoteId)?.pendingFormState;
    if (!snapshot) {
      return;
    }

    setCustomerId(snapshot.customerId);
    setCustomerName(snapshot.customerName);
    setCustomerLocked(snapshot.customerLocked);
    setJobId(snapshot.jobId);
    setJobBidderId(snapshot.jobBidderId);
    setSelectedJobLabel(snapshot.selectedJobLabel);
    setJobNumber(snapshot.jobNumber);
    setProjectName(snapshot.projectName);
    setScopeLabel(snapshot.scopeLabel);
    setProjectAddress(snapshot.projectAddress);
    setContactId(snapshot.contactId);
    setContactName(snapshot.contactName);
    setContactEmail(snapshot.contactEmail);
    setContactPhone(snapshot.contactPhone);
    setContactTitle(snapshot.contactTitle);

    if (snapshot.customerId) {
      void getCustomerForQuoteForm(snapshot.customerId).then((customer) => {
        if (customer) {
          setSelectedCustomer(customer);
        }
      });
    }
  }, [quoteId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const [status, setStatus] = useState<QuoteStatus>(
    initialValues?.status ?? "DRAFT",
  );
  const [quoteType, setQuoteType] = useState<QuoteType>(
    initialValues?.quoteType ?? "MIXED",
  );
  const [estimator, setEstimator] = useState(
    initialValues?.estimator || initialEstimator,
  );
  const [bidDueDate, setBidDueDate] = useState(initialValues?.bidDueDate ?? "");
  // New quotes default to today (local time, not UTC — an evening quote
  // shouldn't be dated tomorrow); editing keeps the stored date.
  const [quoteDate, setQuoteDate] = useState(
    initialValues?.quoteDate ?? localTodayInput(),
  );
  const [expirationDate, setExpirationDate] = useState(
    initialValues?.expirationDate || initialExpirationDate,
  );
  const [customerPo, setCustomerPo] = useState(initialValues?.customerPo ?? "");
  const [internalNotes, setInternalNotes] = useState(
    initialValues?.internalNotes ?? "",
  );
  const [customerNotes, setCustomerNotes] = useState(
    initialValues?.customerNotes ?? "",
  );
  const [leadTime, setLeadTime] = useState(
    initialValues?.leadTime || initialLeadTime,
  );
  const [termsAndConditions, setTermsAndConditions] = useState(
    initialValues?.termsAndConditions || initialTerms,
  );
  // F.O.B. follows Delivered / Picked Up: "Our Yard" for pickup, otherwise the
  // price list's own wording or "Jobsite".
  const priceListFob = (listId: string) =>
    priceLists.find((list) => list.id === listId)?.fobDefault ?? null;
  const fobDefaultForPriceList = (listId: string) =>
    fobForDiscountBasis(discountBasis, priceListFob(listId));
  const [priceListId, setPriceListId] = useState(
    () =>
      initialValues?.priceListId ||
      priceLists.find((list) => list.isDefault)?.id ||
      priceLists[0]?.id ||
      "",
  );
  // F.O.B. seeds from the price list's default; switching lists re-seeds it
  // unless the estimator typed something else.
  const [fob, setFob] = useState(
    () => initialValues?.fob || fobDefaultForPriceList(priceListId),
  );

  function handlePriceListChange(nextPriceListId: string) {
    const previousDefault = fobDefaultForPriceList(priceListId);
    setPriceListId(nextPriceListId);
    if (!fob.trim() || fob === previousDefault) {
      setFob(fobDefaultForPriceList(nextPriceListId));
    }
  }
  const [serviceOptionsState, setServiceOptionsState] = useState(serviceOptions);
  const [ringSlabProductsState, setRingSlabProductsState] =
    useState(ringSlabProducts);
  const [pipeProductsState, setPipeProductsState] = useState(pipeProducts);
  const [taxRate, setTaxRate] = useState(
    initialValues?.taxRate ?? String(initialTaxRate),
  );
  const [flashMessage, setFlashMessage] = useState<FlashMessage | null>(null);
  const [addModalType, setAddModalType] = useState<AddLineModalType | null>(
    null,
  );

  const [selectedConfigurableProduct, setSelectedConfigurableProduct] =
    useState<QuoteFormProductOption | null>(null);
  const [structureNumber, setStructureNumber] = useState("MH-1");
  const [structureDescription, setStructureDescription] = useState("");
  const [structureQty, setStructureQty] = useState("1");
  const [structureUnitPrice, setStructureUnitPrice] = useState("");
  const [structureWeight, setStructureWeight] = useState("");
  const [structureYards, setStructureYards] = useState("");

  const {
    editingCustomStructureDraft,
    updateEditingCustomStructureDraft,
    updateEditingCustomStructureDescription,
    updateEditingCustomStructureCostItems,
    openEditCustomStructureLine,
    closeEditCustomStructureLine,
    handleSaveEditedCustomStructure,
  } = useCustomStructureLineEditor({ setLineItems });

  const [ringBuilderModalOpen, setRingBuilderModalOpen] = useState(false);
  const [pipeModalType, setPipeModalType] = useState<PipeQuoteProductType | null>(
    null,
  );

  const [selectedServiceItem, setSelectedServiceItem] = useState(
    serviceOptionsState[0]?.item ?? "Delivery",
  );
  const [serviceDescription, setServiceDescription] = useState(
    serviceOptionsState[0]?.description ?? "",
  );
  const [serviceQty, setServiceQty] = useState("1");
  const [serviceUnit, setServiceUnit] = useState(
    serviceOptionsState[0]?.unit ?? "EA",
  );
  const [serviceUnitPrice, setServiceUnitPrice] = useState(
    String(serviceOptionsState[0]?.defaultUnitPrice ?? 0),
  );

  const taxRatePercent = useMemo(() => {
    const parsed = Number.parseFloat(taxRate.replace(/[^0-9.]/g, ""));
    return Number.isFinite(parsed) ? parsed : DEFAULT_QUOTE_TAX_RATE;
  }, [taxRate]);

  const totals = useMemo(
    () => calculateQuoteTotals(lineItems, taxRatePercent),
    [lineItems, taxRatePercent],
  );

  // Stable wrappers so the typeahead effects don't refire on every render.
  const searchConfigurableProducts = useCallback(
    (query: string) =>
      searchProductsForQuoteForm(query, "CONFIGURABLE", priceListId || null),
    [priceListId],
  );

  useEffect(() => {
    let cancelled = false;

    reloadQuoteFormPriceOptions(priceListId || null)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setServiceOptionsState(result.serviceOptions);
        setRingSlabProductsState(result.ringSlabProducts);
        setPipeProductsState(result.pipeProducts);
      })
      .catch(() => {
        // Keep the last loaded options if the refresh fails.
      });

    return () => {
      cancelled = true;
    };
  }, [priceListId]);

  const {
    deliveryNotes,
    setDeliveryNotes,
    shippingHint,
    shippingStatus,
    deliveryLoadsInput,
    setDeliveryLoadsInput,
    maxLoadLbsInput,
    handleMaxLoadLbsInputChange,
    pricePerLoadInput,
    setPricePerLoadInput,
    deliveryLineId,
    autoDeliveryLoads,
    deliveryTotal,
    runShippingLookup,
    handleAddressSuggestionSelect,
    applyDeliveryLineItem,
  } = useQuoteDeliveryPricing({
    initialDeliveryNotes: initialValues?.deliveryNotes ?? "",
    totalWeight: totals.totalWeight,
    serviceOptions: serviceOptionsState,
    setLineItems,
    setProjectAddress,
  });

  // Structures come from the job's one Quick Build, on the job's own tab:
  // its saved drill sheets, and the structures still in its grid that were
  // marked For Quote there. The quote picks from them.
  const [linesNote, setLinesNote] = useState(initialLinesNote);
  const [savedSheets, setSavedSheets] = useState<SavedSheetChoice[]>([]);
  const [gridStructures, setGridStructures] = useState<GridStructureChoice[]>(
    [],
  );
  const [savedSheetsVersion, setSavedSheetsVersion] = useState(0);
  // An old workbook structure line being redone in Quick Build.
  const [workbookLineEdit, setWorkbookLineEdit] =
    useState<EditableQuoteLineItem | null>(null);
  const [sheetPickerOpen, setSheetPickerOpen] = useState(false);
  const [addingSheets, setAddingSheets] = useState(false);
  const [addSheetsError, setAddSheetsError] = useState<string | null>(null);
  const storedLineItemsRef = useRef(storedLineItems);
  useEffect(() => {
    storedLineItemsRef.current = storedLineItems;
  }, [storedLineItems]);

  useEffect(() => {
    let cancelled = false;
    const load: Promise<QuickBuildChoices | { error: string }> = jobId
      ? loadQuickBuildChoices(jobId, quoteId ?? null, priceListId || null)
      : Promise.resolve({ sheets: [], grid: [] });
    load
      .then((result) => {
        if (cancelled) {
          return;
        }
        const choices = isActionError(result) ? null : result;
        setSavedSheets(choices?.sheets ?? []);
        setGridStructures(choices?.grid ?? []);
      })
      .catch(() => {
        // Without the list Add from Quick Build shows nothing to add.
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, quoteId, priceListId, savedSheetsVersion]);

  // The job's Quick Build is worked on in its own window. Coming back to
  // this one reads it again, so what was marked or changed there shows here
  // (the count on the button, and the Update Quote notice).
  useEffect(() => {
    if (!jobId) {
      return;
    }
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 5000) {
        return;
      }
      last = Date.now();
      setSavedSheetsVersion((version) => version + 1);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [jobId]);

  /**
   * What the job's Quick Build offers that is not on this quote yet: saved
   * sheets and marked grid structures.
   */
  const addableChoices = useMemo(
    () => quickBuildChoicesNotOnQuote(savedSheets, gridStructures, lineItems),
    [savedSheets, gridStructures, lineItems],
  );

  /**
   * Puts those Quick Build structures on the quote (saved sheets by id,
   * structures still in the grid by number): their structure lines, then
   * their castings. Returns what went wrong, or null.
   */
  async function addSheetsToQuote(
    sheetIds: string[],
    gridNumbers: string[] = [],
  ): Promise<string | null> {
    let result: Awaited<ReturnType<typeof loadQuoteLinesForSheets>>;
    try {
      result = await loadQuoteLinesForSheets({
        jobId,
        sheetIds,
        gridNumbers,
        priceListId: priceListId || null,
      });
    } catch (error) {
      return describeActionFailure(
        error,
        "Could not load the structures from Quick Build.",
      );
    }
    if (isActionError(result)) {
      return result.error;
    }
    const incoming = result.lineItems;
    const merge = mergeSheetLinesIntoQuote(storedLineItemsRef.current, incoming);
    setLineItems((current) => mergeSheetLinesIntoQuote(current, incoming).lineItems);
    setLinesNote(addedSheetsNotes(merge, jobNumber));
    setFlashMessage(null);
    setIsDirty(true);
    return null;
  }

  function openQuickBuildPicker() {
    if (!jobId) {
      showFlash("error", QUOTE_NEEDS_JOB_MESSAGE);
      return;
    }
    setAddSheetsError(null);
    // Read the job's Quick Build again: it may have been worked on since.
    setSavedSheetsVersion((version) => version + 1);
    setSheetPickerOpen(true);
  }

  async function handlePickedSheets(picked: {
    sheetIds: string[];
    gridNumbers: string[];
  }) {
    setAddingSheets(true);
    setAddSheetsError(null);
    const error = await addSheetsToQuote(picked.sheetIds, picked.gridNumbers);
    setAddingSheets(false);
    if (error) {
      setAddSheetsError(error);
      return;
    }
    setSheetPickerOpen(false);
  }

  /**
   * Puts freshly saved sheets where the old workbook line was. Returns what
   * went wrong, or null.
   */
  async function replaceWorkbookLine(
    old: EditableQuoteLineItem,
    sheetIds: string[],
  ): Promise<string | null> {
    let result: Awaited<ReturnType<typeof loadQuoteLinesForSheets>>;
    try {
      result = await loadQuoteLinesForSheets({
        jobId,
        sheetIds,
        priceListId: priceListId || null,
      });
    } catch (error) {
      return describeActionFailure(error, "Could not load the saved sheets.");
    }
    if (isActionError(result)) {
      return result.error;
    }
    const incoming = result.lineItems;
    const replaced = replaceWorkbookLineWithSheets(
      storedLineItemsRef.current,
      old.id,
      incoming,
    );
    setLineItems(
      (current) =>
        replaceWorkbookLineWithSheets(current, old.id, incoming).lineItems,
    );
    setLinesNote(replacedWorkbookLineNotes(replaced, old.item, jobNumber));
    setFlashMessage(null);
    setIsDirty(true);
    return null;
  }

  function closeQuickBuild() {
    setWorkbookLineEdit(null);
  }

  async function handleQuickBuildSaved(
    sheets: OneOffCreatedSheet[],
    complete: boolean,
  ) {
    const sheetIds = sheets.map((sheet) => sheet.id);
    const error = workbookLineEdit
      ? await replaceWorkbookLine(workbookLineEdit, sheetIds)
      : await addSheetsToQuote(sheetIds);
    // The job has new saved sheets either way.
    setSavedSheetsVersion((version) => version + 1);
    if (error) {
      closeQuickBuild();
      showFlash(
        "error",
        `${sheets.length === 1 ? "The drill sheet was" : `The ${sheets.length} drill sheets were`} saved on the job, but could not be put on this quote: ${error} Use Add from Quick Build to add ${sheets.length === 1 ? "it" : "them"}.`,
      );
      return;
    }
    if (complete) {
      closeQuickBuild();
    }
  }

  // The quote keeps a copy of each Quick Build structure. These are the
  // saved sheets behind those lines, and the lines the sheets give now, so
  // a sheet changed after the quote was made can be pointed out. A line
  // whose structure has no saved sheet yet follows the structure in the
  // Quick Build grid the same way, by its number.
  const quoteSheetKey = useMemo(() => {
    const numbers = new Set(quickBuildLineNumbers(storedLineItems));
    return savedSheets
      .filter((sheet) => numbers.has(sheet.structureNumber.trim().toLowerCase()))
      .map((sheet) => sheet.id)
      .sort()
      .join(",");
  }, [savedSheets, storedLineItems]);
  const quoteGridKey = useMemo(() => {
    const withSheet = new Set(
      savedSheets.map((sheet) => sheet.structureNumber.trim().toLowerCase()),
    );
    const inGrid = new Set(
      gridStructures.map((structure) =>
        structure.structureNumber.trim().toLowerCase(),
      ),
    );
    return quickBuildLineNumbers(storedLineItems)
      .filter((number) => inGrid.has(number) && !withSheet.has(number))
      .sort()
      .join("\n");
  }, [gridStructures, savedSheets, storedLineItems]);
  const [freshSheetLines, setFreshSheetLines] = useState<
    EditableQuoteLineItem[]
  >([]);
  useEffect(() => {
    if (!jobId || (!quoteSheetKey && !quoteGridKey)) {
      return;
    }
    let cancelled = false;
    loadQuoteLinesForSheets({
      jobId,
      sheetIds: quoteSheetKey ? quoteSheetKey.split(",") : [],
      gridNumbers: quoteGridKey ? quoteGridKey.split("\n") : [],
      priceListId: priceListId || null,
    })
      .then((result) => {
        if (!cancelled && !isActionError(result)) {
          setFreshSheetLines(result.lineItems);
        }
      })
      .catch(() => {
        // Without the sheets' lines there is nothing to point out.
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, priceListId, quoteSheetKey, quoteGridKey, savedSheetsVersion]);

  const sheetChanges = useMemo(
    () => findSheetChanges(storedLineItems, freshSheetLines),
    [storedLineItems, freshSheetLines],
  );
  // "Not Now" hides the notice until the list of changes is a different one.
  const sheetChangesKey = useMemo(
    () => (hasSheetChanges(sheetChanges) ? JSON.stringify(sheetChanges) : ""),
    [sheetChanges],
  );
  const [dismissedSheetChanges, setDismissedSheetChanges] = useState("");

  function takeSheetChanges() {
    const fresh = freshSheetLines;
    const changes = findSheetChanges(storedLineItemsRef.current, fresh);
    setLineItems((current) => applySheetChanges(current, fresh));
    setLinesNote(sheetChangesNotes(changes, jobNumber));
    setFlashMessage(null);
    setIsDirty(true);
  }

  // The edit button of a Quick Build structure line: the quote's sheets in
  // the Quick Build grids, on top of the form.
  const [sheetEdit, setSheetEdit] = useState<{
    sheetIds: string[];
    activeSheetId: string | null;
  } | null>(null);
  const savedSheetsRef = useRef(savedSheets);
  useEffect(() => {
    savedSheetsRef.current = savedSheets;
  }, [savedSheets]);
  const quoteSheetKeyRef = useRef(quoteSheetKey);
  useEffect(() => {
    quoteSheetKeyRef.current = quoteSheetKey;
  }, [quoteSheetKey]);

  const editStructureLine = useCallback(
    (line: EditableQuoteLineItem) => {
      if (isWorkbookStructureLine(line)) {
        if (!jobId) {
          setFlashMessage({ type: "error", text: QUOTE_NEEDS_JOB_MESSAGE });
          return;
        }
        setWorkbookLineEdit(line);
        return;
      }
      if (isQuickBuildGridLine(line)) {
        // Still in the job's Quick Build grid: that is where it is changed.
        // A window of its own, so nothing typed on this quote is lost;
        // coming back here shows what changed as an update to take.
        if (!jobId) {
          setFlashMessage({ type: "error", text: QUOTE_NEEDS_JOB_MESSAGE });
          return;
        }
        window.open(jobQuickBuildLinks(jobId).start, "_blank");
        return;
      }
      if (!isSavedSheetLine(line)) {
        openEditCustomStructureLine(line);
        return;
      }
      const number = line.item.trim().toLowerCase();
      const sheet = savedSheetsRef.current.find(
        (entry) => entry.structureNumber.trim().toLowerCase() === number,
      );
      if (!sheet) {
        setFlashMessage({
          type: "error",
          text: `No saved drill sheet numbered ${line.item.trim() || "like this line"} was found on the job. It may have been renamed or deleted on the job's Quick Build tab.`,
        });
        return;
      }
      setSheetEdit({
        sheetIds: quoteSheetKeyRef.current.split(",").filter(Boolean),
        activeSheetId: sheet.id,
      });
    },
    [jobId, openEditCustomStructureLine, setSheetEdit],
  );

  async function handleSheetEditSaved(
    sheets: OneOffEditSavedSheet[],
    complete: boolean,
  ) {
    const renames = sheets.map((sheet) => ({
      from: sheet.previousNumber,
      to: sheet.structureNumber,
    }));
    let fresh: EditableQuoteLineItem[] | null = null;
    let error: string | null = null;
    try {
      // Only the sheets just saved: a change made elsewhere before stays in
      // the notice for its own Update Quote.
      const result = await loadQuoteLinesForSheets({
        jobId,
        sheetIds: sheets.map((sheet) => sheet.id),
        priceListId: priceListId || null,
      });
      if (isActionError(result)) {
        error = result.error;
      } else {
        fresh = result.lineItems;
      }
    } catch (caught) {
      error = describeActionFailure(caught, "Could not load the saved sheets.");
    }
    // The job's sheets changed either way. What was read from them before
    // is out of date, so nothing is compared until they are read again.
    setFreshSheetLines([]);
    setSavedSheetsVersion((version) => version + 1);
    setLineItems((current) => renameSavedSheetLines(current, renames));
    if (!fresh) {
      setSheetEdit(null);
      showFlash(
        "error",
        `${sheets.length === 1 ? "The drill sheet was" : `The ${sheets.length} drill sheets were`} saved on the job, but the quote's lines could not be updated: ${error}`,
      );
      return;
    }
    const taken = fresh;
    const changes = findSheetChanges(
      renameSavedSheetLines(storedLineItemsRef.current, renames),
      taken,
    );
    setLineItems((current) => applySheetChanges(current, taken));
    setLinesNote(sheetChangesNotes(changes, jobNumber));
    setFlashMessage(null);
    setIsDirty(true);
    if (complete) {
      setSheetEdit(null);
    }
  }

  function applyContactSelection(contact: QuoteFormCustomerContactOption | null) {
    if (!contact) {
      setContactId("");
      setContactTitle("");
      return;
    }

    setContactId(contact.id);
    setContactTitle(contact.title);
    setContactName(contact.name);
    setContactEmail(contact.email);
    setContactPhone(contact.phone);
  }

  function clearContactLinkIfCustomized(
    next: {
      name?: string;
      email?: string;
      phone?: string;
      title?: string;
    },
    linkedContactId: string,
  ) {
    if (!linkedContactId || !selectedCustomer) {
      return;
    }

    const linked = selectedCustomer.contacts.find(
      (contact) => contact.id === linkedContactId,
    );
    if (!linked) {
      setContactId("");
      return;
    }

    const name = next.name ?? contactName;
    const email = next.email ?? contactEmail;
    const phone = next.phone ?? contactPhone;
    const title = next.title ?? contactTitle;

    if (
      name !== linked.name ||
      email !== linked.email ||
      phone !== linked.phone ||
      title !== linked.title
    ) {
      setContactId("");
    }
  }

  function showFlash(type: FlashMessage["type"], text: string) {
    setFlashMessage({ type, text });
  }

  function buildCreateQuoteInput(): CreateQuoteInput {
    return {
      customerId: customerId || null,
      customerName: customerName.trim(),
      jobId: jobId || null,
      jobBidderId: jobBidderId || null,
      jobNumber: jobNumber || null,
      projectName: projectName.trim(),
      scopeLabel: scopeLabel.trim() || null,
      projectAddress: projectAddress.trim() || null,
      contactName: contactName.trim() || null,
      contactEmail: contactEmail.trim() || null,
      contactPhone: contactPhone.trim() || null,
      contactId: contactId || null,
      contactTitle: contactTitle.trim() || null,
      status,
      quoteType,
      estimator: estimator || null,
      quoteDate: quoteDate || null,
      bidDueDate: bidDueDate || null,
      expirationDate: expirationDate || null,
      priceListId: priceListId || null,
      customerPO: customerPo.trim() || null,
      taxRate: taxRatePercent,
      internalNotes: internalNotes.trim() || null,
      customerNotes: customerNotes.trim() || null,
      termsAndConditions: termsAndConditions.trim() || null,
      fob: fob.trim() || null,
      leadTime: leadTime.trim() || null,
      deliveryNotes: deliveryNotes.trim() || null,
      discountBasis,
      showDiscount,
      structureDescriptionParts: descriptionParts,
      bootsOnOwnLines,
      expectedUpdatedAt,
      planSheetId,
      lineItems: buildQuoteLineItemsInput(lineItems),
      totals,
    };
  }

  function handleSaveDraft(afterSave: QuoteSaveDestination = "detail") {
    const validationError = validateQuoteForm({
      customerId,
      customerName,
      jobId,
      lineItems,
      taxRatePercent,
    });
    if (validationError) {
      showFlash("error", validationError);
      return;
    }

    startTransition(async () => {
      const input = buildCreateQuoteInput();
      const result = quoteId
        ? await updateQuote(quoteId, input, afterSave)
        : await createQuote(input, afterSave);
      if (result?.error) {
        showFlash("error", result.error);
      }
    });
  }

  function handleSaveAndPreview() {
    handleSaveDraft("preview");
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    handleSaveDraft();
  }

  function handleCustomerSelect(customer: QuoteFormCustomerOption | null) {
    // A manual pick wins over any job-customer lookup still in flight.
    jobCustomerLookupRef.current += 1;
    setCustomerId(customer?.id ?? "");
    setSelectedCustomer(customer);
    setCustomerLocked(true);
    setJobBidderId("");

    if (!customer) {
      return;
    }

    setCustomerName(customer.name);
    const defaultContact = pickDefaultCustomerContact(
      customer.contacts,
      customer.estimatingContactId,
    );
    if (defaultContact) {
      applyContactSelection(defaultContact);
    } else {
      setContactId("");
      setContactTitle("");
      setContactName(customer.contactName);
      setContactEmail(customer.contactEmail);
      setContactPhone(customer.contactPhone);
    }
  }

  function handleContactPickerChange(value: string) {
    if (!value) {
      setContactId("");
      setContactTitle("");
      return;
    }

    const contact = selectedCustomer?.contacts.find(
      (entry) => entry.id === value,
    );
    if (contact) {
      applyContactSelection(contact);
    }
  }

  function handleJobSelect(job: QuoteFormJobOption | null) {
    // Any newer job pick supersedes an in-flight customer lookup.
    const lookupId = ++jobCustomerLookupRef.current;
    setJobId(job?.id ?? "");

    if (!job) {
      setJobNumber("");
      setProjectName("");
      return;
    }

    setJobNumber(job.jobNumber);
    setProjectName(job.projectName);
    setProjectAddress(job.projectAddress);
    runShippingLookup(job.projectAddress ?? "");

    if (!customerLocked) {
      if (job.customerName) {
        setCustomerName(job.customerName);
      }

      if (job.customerId) {
        setCustomerId(job.customerId);
        // Load the job's customer (with contacts) so the contact picker
        // offers that customer's contacts, matching the old preloaded lookup.
        // Not routed through the save transition: it must not flip the Save
        // button into its pending state.
        // Only the response for the most recent pick may apply, so a slow
        // lookup for an earlier job can't overwrite this job's customer.
        void getCustomerForQuoteForm(job.customerId).then(
          (customer) => {
            if (lookupId === jobCustomerLookupRef.current) {
              setSelectedCustomer(customer);
            }
          },
          () => {
            // Failed lookup: keep the current customer/contacts as they are.
            if (lookupId === jobCustomerLookupRef.current) {
              showFlash(
                "error",
                "Couldn't load the job customer's contacts. Try selecting the job again.",
              );
            }
          },
        );
      }

      if (job.contactName) {
        setContactName(job.contactName);
      }

      if (job.contactEmail) {
        setContactEmail(job.contactEmail);
      }

      if (job.contactPhone) {
        setContactPhone(job.contactPhone);
      }
    }
  }

  function closeAddModal() {
    setAddModalType(null);
  }

  function addLineItems(items: EditableQuoteLineItem[]) {
    setLineItems((current) =>
      renumberLineItems([...current, ...items]),
    );
    closeAddModal();
  }

  const {
    customStructureRows,
    setCustomStructureRows,
    customImport,
    setCustomImport,
    customPasteOpen,
    setCustomPasteOpen,
    customPasteText,
    setCustomPasteText,
    customPasteError,
    setCustomPasteError,
    updateCustomStructureRow,
    updateCustomStructureRowDescription,
    updateCustomStructureRowCostItems,
    duplicateCustomStructureRow,
    customStructureNumbersInUse,
    openCustomStructureImport,
    importCustomStructureCandidates,
    handleCustomStructurePaste,
    handleAddCustomStructure,
  } = useCustomStructureBuilder({ lineItems, jobId, showFlash, addLineItems });

  function openAddModal(type: AddLineModalType) {
    setAddModalType(type);

    if (type === "CONFIGURABLE_STRUCTURE") {
      const product = selectedConfigurableProduct;
      setStructureDescription(
        product ? `${product.description} ${structureNumber}`.trim() : "",
      );
      setStructureUnitPrice(product ? String(product.unitPrice) : "");
      setStructureWeight(product ? productMeasureInputValue(product.weightLb) : "");
      setStructureYards(product ? productMeasureInputValue(product.yards) : "");
    }

    if (type === "CUSTOM_STRUCTURE") {
      setCustomStructureRows([createDefaultCustomStructureRow([])]);
      setCustomPasteOpen(false);
      setCustomPasteText("");
      setCustomPasteError(null);
    }

    if (type === "SERVICE") {
      const service =
        serviceOptionsState.find((entry) => entry.item === selectedServiceItem) ??
        serviceOptionsState[0];
      if (service) {
        setServiceDescription(service.description);
        setServiceUnitPrice(String(service.defaultUnitPrice));
        setServiceUnit(service.unit);
      }
    }
  }

  function handleAddRingBuilderItems(items: EditableQuoteLineItem[]) {
    addLineItems(items);
    setRingBuilderModalOpen(false);
  }

  function handleAddPipeItems(items: EditableQuoteLineItem[]) {
    addLineItems(items);
    setPipeModalType(null);
  }

  function handleAddPipeUnitPrices(entries: PipeUnitPriceEntry[]) {
    setLineItems((current) => applyPipeUnitPrices(current, entries));
    setPipeModalType(null);
  }

  function addLineItem(line: EditableQuoteLineItem) {
    setLineItems((current) =>
      renumberLineItems([...current, { ...line, lineNumber: current.length + 1 }]),
    );
    closeAddModal();
  }

  function addCategoryLine() {
    setLineItems((current) =>
      renumberLineItems([
        ...current,
        createBlankLine("CATEGORY", current.length + 1),
      ]),
    );
  }

  function addNoteLine() {
    setLineItems((current) =>
      renumberLineItems([
        ...current,
        createBlankLine("NOTE", current.length + 1),
      ]),
    );
  }

  function addPageBreakLine() {
    setLineItems((current) =>
      renumberLineItems([
        ...current,
        createBlankLine("PAGE_BREAK", current.length + 1),
      ]),
    );
  }

  function handleAddStockProducts(items: StagedStockProduct[]) {
    if (items.length === 0) {
      return;
    }

    addLineItems(stagedStockProductsToLineItems(items));
  }

  function handleAddConfigurableStructure() {
    const product = selectedConfigurableProduct;
    if (!product) {
      return;
    }

    addLineItem({
      id: createLineId(),
      lineNumber: lineItems.length + 1,
      type: "CONFIGURABLE_STRUCTURE",
      typeLabel: quoteLineItemTypeLabels.CONFIGURABLE_STRUCTURE,
      item: product.code,
      description:
        structureDescription.trim() ||
        `${product.description} ${structureNumber}`.trim(),
      qty: structureQty || "1",
      unit: "EA",
      unitPrice: structureUnitPrice || String(product.unitPrice),
      weight: structureWeight || (product.weightLb > 0 ? String(product.weightLb) : ""),
      yards: structureYards || (product.yards > 0 ? String(product.yards) : ""),
      taxable: true,
      productId: product.id,
      statusNote: "Cut sheet required after award.",
    });
  }

  function handleAddService() {
    const service = serviceOptionsState.find(
      (entry) => entry.item === selectedServiceItem,
    );

    addLineItem({
      id: createLineId(),
      lineNumber: lineItems.length + 1,
      type: service?.lineType ?? "SERVICE",
      typeLabel:
        service?.lineType === "MISC"
          ? quoteLineItemTypeLabels.MISC
          : quoteLineItemTypeLabels.SERVICE,
      item: selectedServiceItem,
      description: serviceDescription,
      qty: serviceQty || "1",
      unit: serviceUnit || "EA",
      unitPrice: serviceUnitPrice || "0",
      weight: "",
      yards: "",
      taxable: true,
      productId: service?.id ?? null,
    });
  }

  // Stable callbacks so the memoized line-items table and its rows skip
  // re-renders while header fields change.
  const updateLineItem = useCallback(
    (id: string, field: keyof EditableQuoteLineItem, value: string | boolean) => {
      setLineItems((current) =>
        current.map((line) =>
          line.id === id ? applyLineFieldChange(line, field, value) : line,
        ),
      );
    },
    [setLineItems],
  );

  // A Quick Build structure takes its castings out of the counts with it.
  const removeLineItem = useCallback((id: string) => {
    const removed = removeLineWithCasting(storedLineItemsRef.current, id);
    setLineItems((current) => removeLineWithCasting(current, id).lineItems);
    if (removed.castings.length > 0) {
      setLinesNote(
        removedStructureNote(
          removed.structureNumber ?? "",
          removed.castings,
          removed.inGrid,
        ),
      );
    }
  }, [setLineItems, setLinesNote]);

  const moveLineItem = useCallback((id: string, direction: "up" | "down") => {
    setLineItems((current) => moveLineByStep(current, id, direction));
  }, [setLineItems]);

  /** Drag-drop / jump-to-position: place the line at an exact index. */
  const moveLineItemToIndex = useCallback((id: string, targetIndex: number) => {
    setLineItems((current) => moveLineToIndex(current, id, targetIndex));
  }, [setLineItems]);

  function handleServiceOptionChange(item: string) {
    setSelectedServiceItem(item);
    const service = serviceOptionsState.find((entry) => entry.item === item);
    if (!service) {
      return;
    }

    setServiceDescription(service.description);
    setServiceUnitPrice(String(service.defaultUnitPrice));
    setServiceUnit(service.unit);
  }

  function handleConfigurableProductChange(
    product: QuoteFormProductOption | null,
  ) {
    setSelectedConfigurableProduct(product);
    if (product) {
      setStructureDescription(
        `${product.description} ${structureNumber}`.trim(),
      );
      setStructureUnitPrice(String(product.unitPrice));
      setStructureWeight(productMeasureInputValue(product.weightLb));
      setStructureYards(productMeasureInputValue(product.yards));
    }
  }

  return (
    // The page is full width for the preview; with the preview hidden the
    // form goes back to the standard column it was laid out for.
    <div className={previewHidden ? standardPageWidthClassName : undefined}>
    <div className="flex flex-wrap items-center justify-between gap-2">
        {backHref ? (
          <BackButton
            href={backHref}
            label={backLabel ?? "Back"}
            onClick={(event) => {
              if (isDirty) {
                event.preventDefault();
                setShowLeaveConfirm(true);
              }
            }}
          />
        ) : (
          <span />
        )}
        {previewHidden || !previewDrawerOpen ? (
          // Hidden by choice: offered at every width. Not hidden: only a
          // narrow window needs it, where the preview waits to be opened.
          <button
            type="button"
            onClick={showPreview}
            className={`rounded-md btn-plain px-3 py-1.5 text-xs font-medium ${
              previewHidden ? "" : previewDrawerOnlyClassName
            }`}
          >
            Show quote preview
          </button>
        ) : null}
    </div>

    {workbookLineEdit && jobId ? (
      <QuoteQuickBuild
        jobId={jobId}
        priceListId={priceListId || null}
        quoteLabel={quoteNumber ? `quote ${quoteNumber}` : "this new quote"}
        quoteStructureNumbers={[...quoteStructureNumbers(lineItems)]}
        workbookLine={workbookLineEdit}
        onSheetsSaved={handleQuickBuildSaved}
        onClose={closeQuickBuild}
      />
    ) : null}

    {sheetEdit && jobId ? (
      <QuoteQuickBuildEdit
        jobId={jobId}
        sheetIds={sheetEdit.sheetIds}
        activeSheetId={sheetEdit.activeSheetId}
        priceListId={priceListId || null}
        quoteLabel={quoteNumber ? `quote ${quoteNumber}` : "this new quote"}
        onSheetsSaved={handleSheetEditSaved}
        onClose={() => setSheetEdit(null)}
      />
    ) : null}

    {sheetPickerOpen ? (
      <AddFromQuickBuildDialog
        // The list may arrive after the dialog opens: start over with it.
        key={addableChoices.map((choice) => choice.key).join("|")}
        choices={addableChoices}
        jobLabel={jobNumber}
        quickBuildHref={jobId ? jobQuickBuildLinks(jobId).start : null}
        adding={addingSheets}
        error={addSheetsError}
        onAdd={(picked) => void handlePickedSheets(picked)}
        onClose={() => setSheetPickerOpen(false)}
      />
    ) : null}

    {showLeaveConfirm && backHref ? (
      <QuoteFormLeaveDialog
        isPending={isPending}
        onKeepEditing={() => setShowLeaveConfirm(false)}
        onDiscard={() => {
          setShowLeaveConfirm(false);
          setIsDirty(false);
          router.push(backHref);
        }}
        onSave={() => {
          setShowLeaveConfirm(false);
          handleSaveDraft();
        }}
      />
    ) : null}

    <div
      className={`mt-4 ${previewHidden ? "" : portraitPreviewWideInputsSplitClassName}`}
    >
    <form
      onSubmit={handleSubmit}
      onChange={() => setIsDirty(true)}
      className="min-w-0"
    >
      {flashMessage ? (
        <div
          className={`mb-4 rounded-lg border px-4 py-3 text-xs ${
            flashMessage.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : flashMessage.type === "error"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-sky-200 bg-sky-50 text-sky-800"
          }`}
        >
          {flashMessage.text}
        </div>
      ) : null}

      {linesNote ? (
        <div className="mb-4 space-y-2" data-quote-lines-note>
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-800">
            {linesNote.info}
          </div>
          {linesNote.warnings.map((warning) => (
            <div
              key={warning}
              className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
            >
              {warning}
            </div>
          ))}
        </div>
      ) : null}

      {sheetChangesKey && sheetChangesKey !== dismissedSheetChanges ? (
        <SheetChangesNotice
          changes={sheetChanges}
          jobNumber={jobNumber}
          onUpdate={takeSheetChanges}
          onDismiss={() => setDismissedSheetChanges(sheetChangesKey)}
        />
      ) : null}

      <QuoteFormStickyHeader
        customerId={customerId}
        customerName={customerName}
        selectedCustomer={selectedCustomer}
        onCustomerSelect={handleCustomerSelect}
        onCustomerNameChange={setCustomerName}
        jobId={jobId}
        initialJob={initialJob}
        onJobSelect={(job) => {
          setSelectedJobLabel(job?.label ?? "");
          handleJobSelect(job);
          if (job) {
            // The "pick a job" message has been answered.
            setFlashMessage((current) =>
              current?.text === QUOTE_NEEDS_JOB_MESSAGE ? null : current,
            );
          }
        }}
        jobNumber={jobNumber}
        projectName={projectName}
        scopeLabel={scopeLabel}
        onScopeLabelChange={setScopeLabel}
        totals={totals}
        isPending={isPending}
        isEditing={isEditing}
        quoteId={quoteId}
        onSaveDraft={handleSaveDraft}
        onSaveAndPreview={handleSaveAndPreview}
      />

      <div className="space-y-4">
          <QuoteLineItemsSection
            onOpenAddModal={openAddModal}
            onOpenRingBuilder={() => setRingBuilderModalOpen(true)}
            onOpenPipeModal={setPipeModalType}
            quickBuildCount={addableChoices.length}
            onOpenQuickBuildPicker={openQuickBuildPicker}
            onAddCategoryLine={addCategoryLine}
            onAddNoteLine={addNoteLine}
            onAddPageBreakLine={addPageBreakLine}
            descriptionPartsBar={
              <StructureDescriptionBar
                parts={descriptionParts}
                onChange={changeDescriptionPart}
                bootsOnOwnLines={bootsOnOwnLines}
                onBootsOnOwnLinesChange={changeBootsOnOwnLines}
              />
            }
            discountBar={
              <QuoteDiscountBar
                discountBasis={discountBasis}
                onDiscountBasisChange={(basis) => {
                  changeDiscountBasis(basis);
                  // Pickup says so on the quote: its F.O.B. and a note line.
                  setLineItems((current) => applyPickupNote(current, basis));
                  setFob((current) =>
                    fobAfterDiscountBasisChange(
                      current,
                      basis,
                      priceListFob(priceListId),
                    ),
                  );
                  setIsDirty(true);
                }}
                showDiscount={showDiscount}
                onShowDiscountChange={setShowDiscount}
                hasDiscountedLine={hasDiscountedLine}
              />
            }
            lineItems={lineItems}
            onUpdateLine={updateLineItem}
            onRemoveLine={removeLineItem}
            onMoveLine={moveLineItem}
            onMoveLineTo={moveLineItemToIndex}
            onEditStructureLine={editStructureLine}
          />

        <div className="grid items-start gap-4 xl:grid-cols-2">
          <SectionCard title="Quote Details">
            <div className="space-y-3">
              <QuoteMetaFields
                isEditing={isEditing}
                status={status}
                onStatusChange={setStatus}
                quoteType={quoteType}
                onQuoteTypeChange={setQuoteType}
                estimator={estimator}
                onEstimatorChange={setEstimator}
                estimatorOptions={estimatorOptions}
                bidDueDate={bidDueDate}
                onBidDueDateChange={setBidDueDate}
                quoteDate={quoteDate}
                onQuoteDateChange={setQuoteDate}
                expirationDate={expirationDate}
                onExpirationDateChange={setExpirationDate}
              />

              <QuoteJobContactFields
                projectAddress={projectAddress}
                onProjectAddressChange={setProjectAddress}
                onAddressSuggestionSelect={handleAddressSuggestionSelect}
                onAddressSettled={() => runShippingLookup(projectAddress)}
                shippingStatus={shippingStatus}
                shippingHint={shippingHint}
                customerId={customerId}
                selectedCustomer={selectedCustomer}
                contactId={contactId}
                onContactPickerChange={handleContactPickerChange}
                clearContactLinkIfCustomized={clearContactLinkIfCustomized}
                contactName={contactName}
                onContactNameChange={setContactName}
                contactEmail={contactEmail}
                onContactEmailChange={setContactEmail}
                contactPhone={contactPhone}
                onContactPhoneChange={setContactPhone}
                contactTitle={contactTitle}
                onContactTitleChange={setContactTitle}
              />

              <QuotePricingFields
                priceLists={priceLists}
                priceListId={priceListId}
                onPriceListChange={handlePriceListChange}
                taxRate={taxRate}
                onTaxRateChange={setTaxRate}
                customerPo={customerPo}
                onCustomerPoChange={setCustomerPo}
              />
            </div>
          </SectionCard>

          <QuoteNotesTermsSection
            internalNotes={internalNotes}
            onInternalNotesChange={setInternalNotes}
            customerNotes={customerNotes}
            onCustomerNotesChange={setCustomerNotes}
            deliveryPricing={
              <QuoteDeliveryPricingPanel
                shippingHint={shippingHint}
                deliveryLoadsInput={deliveryLoadsInput}
                onDeliveryLoadsInputChange={setDeliveryLoadsInput}
                autoDeliveryLoads={autoDeliveryLoads}
                maxLoadLbsInput={maxLoadLbsInput}
                onMaxLoadLbsInputChange={handleMaxLoadLbsInputChange}
                pricePerLoadInput={pricePerLoadInput}
                onPricePerLoadInputChange={setPricePerLoadInput}
                deliveryTotal={deliveryTotal}
                hasDeliveryLine={lineItems.some(
                  (entry) => entry.id === deliveryLineId,
                )}
                onApplyDeliveryLine={applyDeliveryLineItem}
              />
            }
            fob={fob}
            onFobChange={setFob}
            termsAndConditions={termsAndConditions}
            onTermsAndConditionsChange={setTermsAndConditions}
            paymentTermOptions={paymentTermOptions}
            leadTime={leadTime}
            onLeadTimeChange={setLeadTime}
            deliveryNotes={deliveryNotes}
            onDeliveryNotesChange={setDeliveryNotes}
          />
        </div>
      </div>

      {customImport ? (
        <CustomStructureImportDialog
          customImport={customImport}
          setCustomImport={setCustomImport}
          customStructureNumbersInUse={customStructureNumbersInUse}
          onImport={importCustomStructureCandidates}
        />
      ) : null}

      {addModalType ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            className={`rounded-xl border border-slate-200 bg-white shadow-lg ${
              addModalType === "CUSTOM_STRUCTURE"
                ? // As wide as the quote's item table it holds.
                  "flex max-h-[90vh] w-fit max-w-full flex-col"
                : addModalType === "STOCK_PRODUCT"
                  ? "flex max-h-[90vh] w-full max-w-3xl flex-col"
                  : "w-full max-w-lg p-4"
            }`}
          >
            {addModalType === "CUSTOM_STRUCTURE" ? (
              <AddCustomStructurePanel
                jobId={jobId}
                quotePrintsDiscounts={showDiscount && hasDiscountedLine}
                customStructureRows={customStructureRows}
                setCustomStructureRows={setCustomStructureRows}
                onOpenImport={openCustomStructureImport}
                customPasteOpen={customPasteOpen}
                setCustomPasteOpen={setCustomPasteOpen}
                customPasteText={customPasteText}
                setCustomPasteText={setCustomPasteText}
                customPasteError={customPasteError}
                setCustomPasteError={setCustomPasteError}
                onPaste={handleCustomStructurePaste}
                updateCustomStructureRow={updateCustomStructureRow}
                updateCustomStructureRowDescription={
                  updateCustomStructureRowDescription
                }
                updateCustomStructureRowCostItems={
                  updateCustomStructureRowCostItems
                }
                duplicateCustomStructureRow={duplicateCustomStructureRow}
                onCancel={closeAddModal}
                onAdd={handleAddCustomStructure}
              />
            ) : null}

            {addModalType === "STOCK_PRODUCT" ? (
              <AddStockProductPanel
                taxonomy={taxonomy}
                priceListId={priceListId || null}
                onAdd={handleAddStockProducts}
                onCancel={closeAddModal}
              />
            ) : null}

            {addModalType === "CONFIGURABLE_STRUCTURE" ? (
              <AddConfigurableStructurePanel
                selectedConfigurableProduct={selectedConfigurableProduct}
                searchConfigurableProducts={searchConfigurableProducts}
                onProductChange={handleConfigurableProductChange}
                structureNumber={structureNumber}
                onStructureNumberChange={setStructureNumber}
                structureQty={structureQty}
                onStructureQtyChange={setStructureQty}
                structureDescription={structureDescription}
                onStructureDescriptionChange={setStructureDescription}
                structureUnitPrice={structureUnitPrice}
                onStructureUnitPriceChange={setStructureUnitPrice}
                structureWeight={structureWeight}
                onStructureWeightChange={setStructureWeight}
                structureYards={structureYards}
                onStructureYardsChange={setStructureYards}
                onCancel={closeAddModal}
                onAdd={handleAddConfigurableStructure}
              />
            ) : null}

            {addModalType === "SERVICE" ? (
              <AddServicePanel
                serviceOptions={serviceOptionsState}
                selectedServiceItem={selectedServiceItem}
                onServiceOptionChange={handleServiceOptionChange}
                serviceDescription={serviceDescription}
                onServiceDescriptionChange={setServiceDescription}
                serviceQty={serviceQty}
                onServiceQtyChange={setServiceQty}
                serviceUnit={serviceUnit}
                onServiceUnitChange={setServiceUnit}
                serviceUnitPrice={serviceUnitPrice}
                onServiceUnitPriceChange={setServiceUnitPrice}
                onCancel={closeAddModal}
                onAdd={handleAddService}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {editingCustomStructureDraft ? (
        <EditCustomStructureDialog
          draft={editingCustomStructureDraft}
          printsDiscounts={showDiscount && hasDiscountedLine}
          onFieldChange={updateEditingCustomStructureDraft}
          onDescriptionChange={updateEditingCustomStructureDescription}
          onCostItemsChange={updateEditingCustomStructureCostItems}
          onCancel={closeEditCustomStructureLine}
          onSave={handleSaveEditedCustomStructure}
        />
      ) : null}

      {ringBuilderModalOpen ? (
        <RingBuilderModal
          open={ringBuilderModalOpen}
          onClose={() => setRingBuilderModalOpen(false)}
          ringBuilderConfig={ringBuilderConfig}
          ringSlabProducts={ringSlabProductsState}
          priceListId={priceListId || null}
          lineCount={lineItems.length}
          onAddItems={handleAddRingBuilderItems}
          onError={(message) => showFlash("error", message)}
        />
      ) : null}

      {pipeModalType ? (
        <PipeModal
          open={Boolean(pipeModalType)}
          onClose={() => setPipeModalType(null)}
          pipeType={pipeModalType}
          pipeProducts={pipeProductsState}
          lineCount={lineItems.length}
          onAddItems={handleAddPipeItems}
          onAddUnitPrices={handleAddPipeUnitPrices}
          onError={(message) => showFlash("error", message)}
        />
      ) : null}
    </form>
    {previewHidden ? null : (
      <div
        className={portraitPreviewDrawerPaneClassName(previewDrawerOpen)}
        data-preview-drawer={previewDrawerOpen ? "open" : "closed"}
      >
        <QuoteLivePreview
          quoteId={quoteId}
          quoteNumber={quoteNumber}
          fields={{
            customerName,
            projectName,
            jobNumber,
            projectAddress,
            contactName,
            contactEmail,
            contactPhone,
            estimator,
            quoteDate,
            expirationDate,
            customerNotes,
            termsAndConditions,
            fob,
          }}
          lineItems={lineItems}
          taxRatePercent={taxRatePercent}
          showDiscount={showDiscount}
          onHide={hidePreview}
        />
      </div>
    )}
    </div>
    </div>
  );
}
