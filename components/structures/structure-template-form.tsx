"use client";

import { MAX_STRUCTURE_CASTINGS } from "@/lib/structure-castings";
import Link from "next/link";
import { isActionError, type ActionError } from "@/lib/action-result";
import { randomId } from "@/lib/random-id";
import { useMemo, useState } from "react";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  sheetPdfCoverageSummary,
  useSheetPdfCoverage,
} from "@/components/structures/sheet-pdf-manager";
import {
  Field,
  FieldCards,
  FieldGroup,
  FieldGroups,
  FieldRow,
  fieldBoxClassName,
  fieldCardClassName,
  fieldNoteClassName,
} from "@/components/ui/field";
import {
  type MoldDiameterBasis,
  resolveSheetDiameter,
} from "@/lib/mold-sheet-settings";
import { RECT_WALL_LABELS, type RectWall } from "@/lib/rect-structure";
import {
  sheetPdfFitsTemplate,
  sheetPdfSlabLabel,
  type SheetPdfKind,
} from "@/lib/sheet-pdf";

const RECT_WALL_OPTIONS: RectWall[] = ["UP", "RIGHT", "DOWN", "LEFT"];

type DiameterField = {
  id: string;
  insideDiameterFeet: string;
};

type RectSizeField = {
  id: string;
  insideLengthInches: string;
  insideWidthInches: string;
};

/** "54" → 4'-6" — live hint under the inch inputs. */
function feetInchesHint(inchesText: string): string | null {
  const inches = Number(inchesText);
  if (!Number.isFinite(inches) || inches <= 0) {
    return null;
  }
  const feet = Math.floor(inches / 12);
  const rest = Math.round(inches % 12);
  return `${feet}'-${rest}"`;
}

export type CastingOption = {
  id: string;
  name: string;
  heightFeet: number | null;
};

export type StructureTemplateFormValue = {
  name: string;
  agencyStandard: string;
  /** Prints in the Inspection box of the template's drill sheets. */
  inspection: string;
  shape: "CIRCULAR" | "RECTANGULAR";
  wallThicknessInches: string;
  baseSlabThicknessInches: string;
  topSlabThicknessInches: string;
  castingProductId: string;
  /** The template's other castings, after the first one. Missing = none. */
  extraCastingProductIds?: string[];
  minimumBrickInches: string;
  connectionType: "KOR_N_SEAL" | "CAST_IN" | "GROUTED" | "OTHER";
  sumpMode: "DEFAULT" | "FIXED";
  sumpFixedInches: string;
  openingToJointMinTopInches: string;
  openingToJointMinBottomInches: string;
  /** Circular only: top slab clear opening in whole inches. */
  topSlabOpeningInches: string;
  /** Circular only: the template's prices on the price list shown. */
  circularWallPricePerFoot?: string;
  circularBasePrice?: string;
  rectWallPricePerFoot: string;
  rectMinPricingHeightFeet: string;
  rectTopSlabPrice: string;
  rectBaseSlabPrice: string;
  /** The template's standard discounts, in percent; blank = none. */
  deliveredDiscountPercent?: string;
  pickupDiscountPercent?: string;
  /** Rectangular only: default top-slab access opening structures inherit. */
  rectTopSlabOpeningLengthInches: string;
  rectTopSlabOpeningWidthInches: string;
  rectTopSlabOpeningSide: RectWall;
  /** Rectangular only: inside corner to the middle of off-center steps. */
  rectStepsOffsetInches: string;
  sheetPdfId: string;
  status: "ACTIVE" | "INACTIVE";
  notes: string;
  diameters: DiameterField[];
  rectSizes: RectSizeField[];
};

/** A Sheet PDF the template could print on (Structures → Sheet PDFs). */
export type SheetPdfOption = SheetPdfKind & {
  id: string;
  name: string;
};

/** A registered circular mold (Settings → Structure Molds). */
export type TemplateMoldOption = {
  label: string | null;
  insideDiameterFeet: number;
  wallThicknessInches: number | null;
  maxBaseHeightFeet: number;
  maxRiserHeightFeet: number;
  /** False = keyless mold. */
  hasKey?: boolean;
  /** Which diameter the mold's drill sheets print. */
  sheetDiameterBasis?: MoldDiameterBasis;
};

type StructureTemplateFormProps = {
  /** Returns `{ error }` on failure (shown above the buttons). */
  action: (formData: FormData) => Promise<void | ActionError>;
  cancelHref: string;
  submitLabel: string;
  defaultValue?: StructureTemplateFormValue;
  /** ISO updatedAt of the template when the edit page loaded it — rejects
   * stale saves (optimistic concurrency). */
  expectedUpdatedAt?: string;
  castingOptions: CastingOption[];
  sheetPdfOptions?: SheetPdfOption[];
  /** Circular templates can only offer diameters with a registered mold. */
  moldOptions?: TemplateMoldOption[];
  /** The template's prices read and write this price list's entry. */
  priceListId?: string | null;
  priceListName?: string | null;
  /** Drill sheets using this template: the shape is locked while any do. */
  sheetCount?: number;
};

function uid() {
  return randomId();
}

function createDiameter(): DiameterField {
  return { id: uid(), insideDiameterFeet: "" };
}

/** The mold's constants, shown read-only under the template's mold pick. */
function moldFacts(mold: TemplateMoldOption): { label: string; value: string }[] {
  const sheetDiameter = resolveSheetDiameter(mold.insideDiameterFeet, mold);
  return [
    { label: "Inside diameter", value: `${mold.insideDiameterFeet}'` },
    {
      label: "Wall thickness",
      value:
        mold.wallThicknessInches != null
          ? `${mold.wallThicknessInches}"`
          : "Not set",
    },
    {
      label: "Sheet shows",
      value:
        sheetDiameter.basis === "OUTSIDE" && sheetDiameter.feet != null
          ? `Outside diameter (${sheetDiameter.feet}' OD)`
          : "Inside diameter (ID)",
    },
    { label: "Key", value: mold.hasKey === false ? "No" : "Yes" },
  ];
}

function moldOptionLabel(mold: TemplateMoldOption): string {
  const sheetDiameter = resolveSheetDiameter(mold.insideDiameterFeet, mold);
  const parts = [
    `${mold.insideDiameterFeet}' ID`,
    sheetDiameter.basis === "OUTSIDE" && sheetDiameter.feet != null
      ? `${sheetDiameter.feet}' OD on sheets`
      : null,
    mold.wallThicknessInches != null
      ? `${mold.wallThicknessInches}" wall`
      : null,
    `base ≤ ${mold.maxBaseHeightFeet}'`,
    `riser ≤ ${mold.maxRiserHeightFeet}'`,
    mold.hasKey === false ? "no key" : null,
  ].filter(Boolean);
  return `${mold.label ? `${mold.label} — ` : ""}${parts.join(" · ")}`;
}


const defaultFormValue: StructureTemplateFormValue = {
  name: "",
  agencyStandard: "",
  inspection: "",
  shape: "CIRCULAR",
  wallThicknessInches: "8",
  baseSlabThicknessInches: "8",
  topSlabThicknessInches: "16",
  castingProductId: "",
  minimumBrickInches: "4",
  connectionType: "KOR_N_SEAL",
  sumpMode: "DEFAULT",
  sumpFixedInches: "",
  openingToJointMinTopInches: "4",
  openingToJointMinBottomInches: "4",
  topSlabOpeningInches: "",
  rectWallPricePerFoot: "",
  rectMinPricingHeightFeet: "",
  rectTopSlabPrice: "",
  rectBaseSlabPrice: "",
  rectTopSlabOpeningLengthInches: "",
  rectTopSlabOpeningWidthInches: "",
  rectTopSlabOpeningSide: "UP",
  rectStepsOffsetInches: "",
  sheetPdfId: "",
  status: "ACTIVE",
  notes: "",
  diameters: [createDiameter()],
  rectSizes: [],
};

export function StructureTemplateForm({
  action,
  cancelHref,
  submitLabel,
  defaultValue,
  expectedUpdatedAt,
  castingOptions,
  sheetPdfOptions = [],
  moldOptions = [],
  priceListId = null,
  priceListName = null,
  sheetCount = 0,
}: StructureTemplateFormProps) {
  const sheetsLocked = sheetCount > 0;
  const initial = defaultValue ?? defaultFormValue;
  const [name, setName] = useState(initial.name);
  const [agencyStandard, setAgencyStandard] = useState(initial.agencyStandard);
  const [inspection, setInspection] = useState(initial.inspection);
  const [shape, setShape] = useState(initial.shape);
  const [wallThicknessInches, setWallThicknessInches] = useState(
    initial.wallThicknessInches,
  );
  const [baseSlabThicknessInches, setBaseSlabThicknessInches] = useState(
    initial.baseSlabThicknessInches,
  );
  const [topSlabThicknessInches, setTopSlabThicknessInches] = useState(
    initial.topSlabThicknessInches,
  );
  const [castingProductId, setCastingProductId] = useState(
    initial.castingProductId,
  );
  const [extraCastingProductIds, setExtraCastingProductIds] = useState<
    string[]
  >(initial.extraCastingProductIds ?? []);
  const [minimumBrickInches, setMinimumBrickInches] = useState(
    initial.minimumBrickInches,
  );
  const [connectionType, setConnectionType] = useState(initial.connectionType);
  const [sumpMode, setSumpMode] = useState(initial.sumpMode);
  const [sumpFixedInches, setSumpFixedInches] = useState(
    initial.sumpFixedInches,
  );
  const [openingToJointMinTopInches, setOpeningToJointMinTopInches] =
    useState(initial.openingToJointMinTopInches);
  const [openingToJointMinBottomInches, setOpeningToJointMinBottomInches] =
    useState(initial.openingToJointMinBottomInches);
  const [topSlabOpeningInches, setTopSlabOpeningInches] = useState(
    initial.topSlabOpeningInches,
  );
  const [circularWallPricePerFoot, setCircularWallPricePerFoot] = useState(
    initial.circularWallPricePerFoot ?? "",
  );
  const [circularBasePrice, setCircularBasePrice] = useState(
    initial.circularBasePrice ?? "",
  );
  const [rectWallPricePerFoot, setRectWallPricePerFoot] = useState(
    initial.rectWallPricePerFoot,
  );
  const [rectMinPricingHeightFeet, setRectMinPricingHeightFeet] = useState(
    initial.rectMinPricingHeightFeet,
  );
  const [rectTopSlabPrice, setRectTopSlabPrice] = useState(
    initial.rectTopSlabPrice,
  );
  const [rectBaseSlabPrice, setRectBaseSlabPrice] = useState(
    initial.rectBaseSlabPrice,
  );
  const [deliveredDiscountPercent, setDeliveredDiscountPercent] = useState(
    initial.deliveredDiscountPercent ?? "",
  );
  const [pickupDiscountPercent, setPickupDiscountPercent] = useState(
    initial.pickupDiscountPercent ?? "",
  );
  const [rectTopSlabOpeningLengthInches, setRectTopSlabOpeningLengthInches] =
    useState(initial.rectTopSlabOpeningLengthInches);
  const [rectTopSlabOpeningWidthInches, setRectTopSlabOpeningWidthInches] =
    useState(initial.rectTopSlabOpeningWidthInches);
  const [rectTopSlabOpeningSide, setRectTopSlabOpeningSide] =
    useState<RectWall>(initial.rectTopSlabOpeningSide);
  const [rectStepsOffsetInches, setRectStepsOffsetInches] = useState(
    initial.rectStepsOffsetInches,
  );
  const [sheetPdfId, setSheetPdfId] = useState(initial.sheetPdfId);
  const [status, setStatus] = useState(initial.status);
  const [notes, setNotes] = useState(initial.notes);
  // A round template is cast in exactly one mold; the mold is its diameter.
  const [moldDiameterFeet, setMoldDiameterFeet] = useState(
    initial.diameters[0]?.insideDiameterFeet ?? "",
  );
  const extraDiameterCount = Math.max(0, initial.diameters.length - 1);
  // Rectangular slabs are explicit checkboxes (stored as thickness 0 = none).
  const [hasTopSlab, setHasTopSlab] = useState(
    defaultValue ? Number(initial.topSlabThicknessInches) > 0 : true,
  );
  const [hasBaseSlab, setHasBaseSlab] = useState(
    defaultValue ? Number(initial.baseSlabThicknessInches) > 0 : true,
  );
  // A rectangular template is one mold/form: exactly one inside footprint.
  // Legacy templates with several preset rows seed from the first.
  const [rectLengthInches, setRectLengthInches] = useState(
    initial.rectSizes[0]?.insideLengthInches ?? "",
  );
  const [rectWidthInches, setRectWidthInches] = useState(
    initial.rectSizes[0]?.insideWidthInches ?? "",
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const isRect = shape === "RECTANGULAR";
  // Round structures always have both slabs.
  const topSlabOn = !isRect || hasTopSlab;
  const baseSlabOn = !isRect || hasBaseSlab;
  const selectedMold =
    moldDiameterFeet === ""
      ? null
      : (moldOptions.find(
          (mold) =>
            Math.abs(mold.insideDiameterFeet - Number(moldDiameterFeet)) < 1e-6,
        ) ?? null);
  // Changing the mold would silently resize every sheet already built.
  const moldLocked = sheetsLocked && initial.diameters.length === 1;
  const rectSizeLocked = sheetsLocked && initial.rectSizes.length > 0;
  const lockedByText = `${sheetCount} drill sheet${sheetCount === 1 ? " uses" : "s use"} this template`;
  // A Sheet PDF is drawn for one shape and, when rectangular, one slab
  // combination: only the ones that fit this template are offered. A pick
  // that stops fitting (the shape or a slab changed) is simply not sent, and
  // comes back if the change is undone.
  const sheetPdfKind: SheetPdfKind = {
    shape,
    hasTopSlab: topSlabOn,
    hasBaseSlab: baseSlabOn,
  };
  const fittingSheetPdfs = sheetPdfOptions.filter((option) =>
    sheetPdfFitsTemplate(option, sheetPdfKind),
  );
  const selectedSheetPdfId = fittingSheetPdfs.some(
    (option) => option.id === sheetPdfId,
  )
    ? sheetPdfId
    : "";
  const unfitSheetPdf = selectedSheetPdfId
    ? null
    : (sheetPdfOptions.find((option) => option.id === sheetPdfId) ?? null);
  const sheetPdfCoverage = useSheetPdfCoverage(selectedSheetPdfId || null);
  const sheetPdfKindText = isRect
    ? `rectangular Sheet PDFs drawn for ${sheetPdfSlabLabel(topSlabOn, baseSlabOn)}`
    : "round Sheet PDFs";

  const payloadJson = useMemo(() => {
    return JSON.stringify({
      name,
      agencyStandard,
      inspection,
      shape,
      wallThicknessInches,
      baseSlabThicknessInches,
      topSlabThicknessInches,
      hasTopSlab: topSlabOn,
      hasBaseSlab: baseSlabOn,
      castingProductId: castingProductId || null,
      extraCastingProductIds: castingProductId
        ? extraCastingProductIds.filter((id) => id !== "")
        : [],
      minimumBrickInches,
      connectionType,
      sumpMode,
      sumpFixedInches: sumpMode === "FIXED" ? sumpFixedInches : null,
      openingToJointMinTopInches,
      openingToJointMinBottomInches,
      topSlabOpeningInches: topSlabOpeningInches || null,
      circularWallPricePerFoot: circularWallPricePerFoot || null,
      circularBasePrice: circularBasePrice || null,
      rectWallPricePerFoot: rectWallPricePerFoot || null,
      rectMinPricingHeightFeet: rectMinPricingHeightFeet || null,
      rectTopSlabPrice: rectTopSlabPrice || null,
      rectBaseSlabPrice: rectBaseSlabPrice || null,
      deliveredDiscountPercent,
      pickupDiscountPercent,
      rectTopSlabOpeningLengthInches: rectTopSlabOpeningLengthInches || null,
      rectTopSlabOpeningWidthInches: rectTopSlabOpeningWidthInches || null,
      rectTopSlabOpeningSide,
      rectStepsOffsetInches: rectStepsOffsetInches || null,
      sheetPdfId: selectedSheetPdfId || null,
      status,
      notes,
      diameters:
        moldDiameterFeet === ""
          ? []
          : [{ insideDiameterFeet: moldDiameterFeet }],
      rectSizes: [
        {
          insideLengthInches: rectLengthInches,
          insideWidthInches: rectWidthInches,
        },
      ],
    });
  }, [
    name,
    agencyStandard,
    inspection,
    shape,
    wallThicknessInches,
    baseSlabThicknessInches,
    topSlabThicknessInches,
    castingProductId,
    extraCastingProductIds,
    minimumBrickInches,
    connectionType,
    sumpMode,
    sumpFixedInches,
    openingToJointMinTopInches,
    openingToJointMinBottomInches,
    topSlabOpeningInches,
    circularWallPricePerFoot,
    circularBasePrice,
    rectWallPricePerFoot,
    rectMinPricingHeightFeet,
    rectTopSlabPrice,
    rectBaseSlabPrice,
    deliveredDiscountPercent,
    pickupDiscountPercent,
    rectTopSlabOpeningLengthInches,
    rectTopSlabOpeningWidthInches,
    rectTopSlabOpeningSide,
    rectStepsOffsetInches,
    selectedSheetPdfId,
    status,
    notes,
    moldDiameterFeet,
    topSlabOn,
    baseSlabOn,
    rectLengthInches,
    rectWidthInches,
  ]);

  // Sits at the end of the last casting's row.
  const addCastingButton = castingProductId ? (
    <button
      type="button"
      data-template-add-casting
      disabled={extraCastingProductIds.length >= MAX_STRUCTURE_CASTINGS - 1}
      onClick={() => setExtraCastingProductIds((current) => [...current, ""])}
      className="ml-1.5 rounded-md border border-dashed border-slate-400 bg-white px-2.5 py-1.5 text-xsm font-semibold leading-5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
    >
      + Add Casting
    </button>
  ) : null;

  // Said once per group or slab, not in every price label.
  const priceLabel = priceListName ? `Price, ${priceListName}` : "Price";

  return (
    <form
      action={async (formData) => {
        setSaveError(null);
        const result = await action(formData);
        if (isActionError(result)) {
          setSaveError(result.error);
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="payload" value={payloadJson} />
      {priceListId ? (
        <input type="hidden" name="priceListId" value={priceListId} />
      ) : null}
      {expectedUpdatedAt ? (
        <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
      ) : null}

      <FieldCards>
        <SectionCard
          title="Template Details"
          className={fieldCardClassName("full")}
        >
          <FieldRow>
            <Field label="Template Name *">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Suffolk County Sanitary Manhole"
                className={fieldBoxClassName("wide")}
              />
            </Field>
            <Field label="Agency / Standard">
              <input
                type="text"
                value={agencyStandard}
                onChange={(e) => setAgencyStandard(e.target.value)}
                className={fieldBoxClassName("lg")}
              />
            </Field>
            <Field
              label="Inspection"
              htmlFor="template-inspection"
              hint="Prints on this template's drill sheets."
            >
              <input
                id="template-inspection"
                type="text"
                value={inspection}
                onChange={(e) => setInspection(e.target.value)}
                className={fieldBoxClassName("lg")}
              />
            </Field>
            <Field label="Shape">
              <select
                value={shape}
                onChange={(e) => {
                  const nextShape = e.target.value as "CIRCULAR" | "RECTANGULAR";
                  setShape(nextShape);
                }}
                disabled={sheetsLocked}
                className={fieldBoxClassName("md")}
              >
                <option value="CIRCULAR">Circular</option>
                <option value="RECTANGULAR">Rectangular</option>
              </select>
            </Field>
            <Field label="Status">
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "ACTIVE" | "INACTIVE")
                }
                className={fieldBoxClassName("md")}
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </Field>
          </FieldRow>
          {sheetsLocked ? (
            <p className={`mt-2 ${fieldNoteClassName}`}>
              The shape is locked: {lockedByText}. Duplicate it to make a
              different shape.
            </p>
          ) : null}
        </SectionCard>

        {isRect ? (
          <SectionCard
            title="Size"
            description="Every structure on this template is this size inside."
            className={fieldCardClassName("narrow")}
          >
            <FieldRow>
              <Field
                label="Inside Length *"
                suffix="in"
                hint={feetInchesHint(rectLengthInches)}
              >
                <input
                  type="number"
                  min="1"
                  step="1"
                  required={isRect}
                  disabled={rectSizeLocked}
                  value={rectLengthInches}
                  onChange={(e) => setRectLengthInches(e.target.value)}
                  placeholder="48"
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              <Field
                label="Inside Width *"
                suffix="in"
                hint={feetInchesHint(rectWidthInches)}
              >
                <input
                  type="number"
                  min="1"
                  step="1"
                  required={isRect}
                  disabled={rectSizeLocked}
                  value={rectWidthInches}
                  onChange={(e) => setRectWidthInches(e.target.value)}
                  placeholder="48"
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              <Field label="Wall Thickness" suffix="in">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={wallThicknessInches}
                  onChange={(e) => setWallThicknessInches(e.target.value)}
                  className={fieldBoxClassName("xs")}
                />
              </Field>
            </FieldRow>
            {rectSizeLocked ? (
              <p className={`mt-2 ${fieldNoteClassName}`}>
                The inside size is locked: {lockedByText}. Duplicate it to make
                another size.
              </p>
            ) : null}
          </SectionCard>
        ) : (
          <SectionCard
            title="Size"
            description="One mold per template. The mold sets the diameter."
            className={fieldCardClassName("medium")}
          >
            <div className="space-y-3">
              <div>
                <Field
                  label="Mold *"
                  htmlFor="template-mold"
                  className="w-full max-w-2xl"
                >
                  <select
                    id="template-mold"
                    required={!isRect}
                    value={moldDiameterFeet}
                    onChange={(e) => setMoldDiameterFeet(e.target.value)}
                    disabled={moldLocked}
                    className={fieldBoxClassName("full")}
                  >
                    <option value="">— Select mold —</option>
                    {moldOptions.map((mold) => (
                      <option
                        key={mold.insideDiameterFeet}
                        value={String(mold.insideDiameterFeet)}
                      >
                        {moldOptionLabel(mold)}
                      </option>
                    ))}
                    {moldDiameterFeet !== "" && !selectedMold ? (
                      <option value={moldDiameterFeet}>
                        {moldDiameterFeet}&apos; ID — no mold configured
                      </option>
                    ) : null}
                  </select>
                </Field>
                {moldOptions.length === 0 ? (
                  <p className="mt-1 text-xs text-amber-700">
                    No molds configured yet. Add them in Settings → Structure
                    Molds first.
                  </p>
                ) : null}
                {moldDiameterFeet !== "" && !selectedMold ? (
                  <p className="mt-1 text-xs text-amber-700">
                    No mold registered for {moldDiameterFeet}&apos;. Add it in
                    Settings → Structure Molds or pick another mold.
                  </p>
                ) : null}
                {moldLocked ? (
                  <p className={`mt-1 ${fieldNoteClassName}`}>
                    Locked: {lockedByText}. Duplicate it to use another mold.
                  </p>
                ) : null}
                {extraDiameterCount > 0 ? (
                  <p className="mt-1 text-xs text-amber-700">
                    This template used to offer {extraDiameterCount + 1}{" "}
                    diameters. Saving keeps only the mold picked here.
                  </p>
                ) : null}
              </div>
              {selectedMold ? (
                <dl className="flex w-fit max-w-full flex-wrap overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                  {moldFacts(selectedMold).map((fact) => (
                    <div
                      key={fact.label}
                      className="border-r border-slate-200 px-3 py-1.5 last:border-r-0"
                    >
                      <dt className="text-2xs text-slate-500">{fact.label}</dt>
                      <dd className="text-sm font-semibold text-slate-900">
                        {fact.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              <p className={fieldNoteClassName}>
                These values come from the mold (Settings → Structure Molds) and
                are read-only here. For another size, duplicate the template and
                pick a different mold.
              </p>
            </div>
          </SectionCard>
        )}

        {isRect ? (
          <SectionCard
            title="Steps"
            description="Each structure picks where its steps go. This sets how far from the corner they sit when they are toward one end of a wall."
            className={fieldCardClassName("narrow")}
          >
            <FieldRow>
              <Field
                label="Steps From Corner"
                htmlFor="template-steps-from-corner"
                suffix="in"
              >
                <input
                  id="template-steps-from-corner"
                  type="number"
                  min="0"
                  step="0.5"
                  value={rectStepsOffsetInches}
                  onChange={(e) => setRectStepsOffsetInches(e.target.value)}
                  placeholder="12"
                  className={fieldBoxClassName("xs")}
                />
              </Field>
            </FieldRow>
            <p className={`mt-2 ${fieldNoteClassName}`}>
              Measured from the inside corner to the middle of the steps, and
              printed on the drill sheet. Steps in the middle of a wall do not
              use it.
            </p>
          </SectionCard>
        ) : null}

        <SectionCard
          title="Slabs"
          description={
            isRect
              ? "Check a slab to include it. Every structure on this template gets the same slabs."
              : "Round structures always have both slabs."
          }
          className={fieldCardClassName(isRect ? "wide" : "narrow")}
        >
          <FieldGroups>
            <FieldGroup
              label="Top slab"
              title={
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={topSlabOn}
                    disabled={!isRect || sheetsLocked}
                    onChange={(e) => {
                      setHasTopSlab(e.target.checked);
                      if (
                        e.target.checked &&
                        !(Number(topSlabThicknessInches) > 0)
                      ) {
                        setTopSlabThicknessInches("");
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Top Slab
                </label>
              }
              note={isRect && !topSlabOn ? "No top slab. Open top." : undefined}
            >
              <Field
                label={isRect ? "Thickness" : "Thickness, incl. key"}
                suffix="in"
              >
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Top slab thickness (in)"
                  required={topSlabOn}
                  disabled={!topSlabOn}
                  value={topSlabOn ? topSlabThicknessInches : ""}
                  onChange={(e) => setTopSlabThicknessInches(e.target.value)}
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              {isRect ? (
                <>
                  <Field label={priceLabel} prefix="$">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label="Top Slab Price ($)"
                      disabled={!topSlabOn}
                      value={topSlabOn ? rectTopSlabPrice : ""}
                      onChange={(e) => setRectTopSlabPrice(e.target.value)}
                      placeholder={topSlabOn ? "300.00" : ""}
                      className={fieldBoxClassName("sm")}
                    />
                  </Field>
                  <Field label="Opening Length" suffix="in">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      aria-label="Top Slab Opening Length (in)"
                      disabled={!topSlabOn}
                      value={topSlabOn ? rectTopSlabOpeningLengthInches : ""}
                      onChange={(e) =>
                        setRectTopSlabOpeningLengthInches(e.target.value)
                      }
                      placeholder={topSlabOn ? "30" : ""}
                      className={fieldBoxClassName("xs")}
                    />
                  </Field>
                  <Field label="Opening Width" suffix="in">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      aria-label="Top Slab Opening Width (in)"
                      disabled={!topSlabOn}
                      value={topSlabOn ? rectTopSlabOpeningWidthInches : ""}
                      onChange={(e) =>
                        setRectTopSlabOpeningWidthInches(e.target.value)
                      }
                      placeholder={topSlabOn ? "30" : ""}
                      className={fieldBoxClassName("xs")}
                    />
                  </Field>
                  <Field label="Opening Touches Wall">
                    <select
                      disabled={!topSlabOn}
                      value={rectTopSlabOpeningSide}
                      onChange={(e) =>
                        setRectTopSlabOpeningSide(e.target.value as RectWall)
                      }
                      className={fieldBoxClassName("md")}
                    >
                      {RECT_WALL_OPTIONS.map((wall) => (
                        <option key={wall} value={wall}>
                          {RECT_WALL_LABELS[wall]} wall
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              ) : (
                <Field label="Opening" suffix="in">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    aria-label="Top Slab Opening (in)"
                    value={topSlabOpeningInches}
                    onChange={(e) => setTopSlabOpeningInches(e.target.value)}
                    placeholder="30"
                    className={fieldBoxClassName("xs")}
                  />
                </Field>
              )}
            </FieldGroup>

            <FieldGroup
              label="Base slab"
              title={
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={baseSlabOn}
                    disabled={!isRect || sheetsLocked}
                    onChange={(e) => {
                      setHasBaseSlab(e.target.checked);
                      if (
                        e.target.checked &&
                        !(Number(baseSlabThicknessInches) > 0)
                      ) {
                        setBaseSlabThicknessInches("");
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Base Slab
                </label>
              }
              note={
                isRect && !baseSlabOn ? "No base slab. Open bottom." : undefined
              }
            >
              <Field label="Thickness" suffix="in">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Base slab thickness (in)"
                  required={baseSlabOn}
                  disabled={!baseSlabOn}
                  value={baseSlabOn ? baseSlabThicknessInches : ""}
                  onChange={(e) => setBaseSlabThicknessInches(e.target.value)}
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              {isRect ? (
                <Field label={priceLabel} prefix="$">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Base Slab Price ($)"
                    disabled={!baseSlabOn}
                    value={baseSlabOn ? rectBaseSlabPrice : ""}
                    onChange={(e) => setRectBaseSlabPrice(e.target.value)}
                    placeholder={baseSlabOn ? "200.00" : ""}
                    className={fieldBoxClassName("sm")}
                  />
                </Field>
              ) : null}
            </FieldGroup>
          </FieldGroups>

          {isRect ? (
            <p className={`mt-3 ${fieldNoteClassName}`}>
              {sheetsLocked
                ? `Slabs are locked: ${lockedByText}. Duplicate it to add or remove a slab.`
                : "To sell the same box with different slabs, duplicate the template and change the checkboxes on the copy."}{" "}
              The opening runs along the inside length; structures inherit it
              unless they enter their own. Blank leaves the sheet&apos;s top
              slab box empty.
            </p>
          ) : (
            <p className={`mt-3 ${fieldNoteClassName}`}>
              The top slab opening is whole inches and prints on the drill
              sheet. Blank leaves the sheet&apos;s opening box empty.
            </p>
          )}
        </SectionCard>

        <SectionCard
          title="Sheet PDF"
          description={`The blank fillable drawing these drill sheets print on. Only ${sheetPdfKindText} are listed.`}
          className={fieldCardClassName("medium")}
        >
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <Field label="Sheet PDF" htmlFor="template-sheet-pdf">
              <select
                id="template-sheet-pdf"
                value={selectedSheetPdfId}
                onChange={(e) => setSheetPdfId(e.target.value)}
                className={fieldBoxClassName("wide")}
              >
                <option value="">— None —</option>
                {fittingSheetPdfs.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </Field>
            {sheetPdfCoverage ? (
              <p className="pb-2 text-xs font-semibold" aria-live="polite">
                {sheetPdfCoverage.status === "loading" ? (
                  <span className="font-normal text-slate-400">
                    Checking fields…
                  </span>
                ) : sheetPdfCoverage.status === "error" ? (
                  <span className="text-red-700">
                    Field check: {sheetPdfCoverage.message}
                  </span>
                ) : sheetPdfCoverageSummary(sheetPdfCoverage).ok ? (
                  <span className="text-emerald-700">
                    Field check: all fields matched
                  </span>
                ) : (
                  <span
                    className="text-amber-700"
                    title={`Missing: ${sheetPdfCoverage.missing.join(", ")}`}
                  >
                    Field check:{" "}
                    {sheetPdfCoverageSummary(sheetPdfCoverage).text.toLowerCase()}
                  </span>
                )}
              </p>
            ) : null}
            {/* A new tab, so edits made on this form are not lost. */}
            <Link
              href="/structures/sheet-pdfs"
              target="_blank"
              className="pb-2 text-xs font-semibold text-sky-800 underline hover:text-sky-950"
            >
              Manage Sheet PDFs
            </Link>
          </div>
          {unfitSheetPdf ? (
            <p className="mt-2 text-xs text-slate-600">
              &ldquo;{unfitSheetPdf.name}&rdquo; is not drawn for this
              template&apos;s {isRect ? "slabs" : "shape"}, so it is no longer
              picked.
            </p>
          ) : null}
          {fittingSheetPdfs.length === 0 ? (
            <p
              role="status"
              className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              There are no {sheetPdfKindText} yet. Add one under{" "}
              <Link
                href="/structures/sheet-pdfs"
                target="_blank"
                className="font-semibold underline"
              >
                Sheet PDFs
              </Link>
              , then pick it here.{" "}
              {isRect
                ? "Until then this template's drill sheets cannot print."
                : "Until then this template's drill sheets print on the generated layout."}
            </p>
          ) : !selectedSheetPdfId ? (
            <p
              role="status"
              className={
                isRect
                  ? "mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                  : "mt-2 text-xs text-slate-500"
              }
            >
              {isRect
                ? "No Sheet PDF is picked. This template's drill sheets cannot print until one is."
                : "No Sheet PDF is picked: this template's drill sheets print on the generated layout."}
            </p>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Pricing and Other Settings"
          className={fieldCardClassName("full")}
        >
          <FieldGroups>
            <FieldGroup title={priceLabel}>
              {!isRect ? (
                <>
                  <Field
                    label="Wall per Vertical Foot"
                    htmlFor="template-wall-price"
                    prefix="$"
                  >
                    <input
                      id="template-wall-price"
                      type="number"
                      min="0"
                      step="0.01"
                      value={circularWallPricePerFoot}
                      onChange={(e) => setCircularWallPricePerFoot(e.target.value)}
                      placeholder="185.00"
                      className={fieldBoxClassName("sm")}
                    />
                  </Field>
                  <Field
                    label="Minimum Billed Height"
                    htmlFor="template-min-billed-height"
                    suffix="ft"
                  >
                    <input
                      id="template-min-billed-height"
                      type="number"
                      min="0"
                      step="0.5"
                      value={rectMinPricingHeightFeet}
                      onChange={(e) => setRectMinPricingHeightFeet(e.target.value)}
                      placeholder="4"
                      className={fieldBoxClassName("xs")}
                    />
                  </Field>
                  <Field label="Base" htmlFor="template-base-price" prefix="$">
                    <input
                      id="template-base-price"
                      type="number"
                      min="0"
                      step="0.01"
                      value={circularBasePrice}
                      onChange={(e) => setCircularBasePrice(e.target.value)}
                      placeholder="620.00"
                      className={fieldBoxClassName("sm")}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <Field label="Wall per Vertical Foot" prefix="$">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={rectWallPricePerFoot}
                      onChange={(e) => setRectWallPricePerFoot(e.target.value)}
                      placeholder="250.00"
                      className={fieldBoxClassName("sm")}
                    />
                  </Field>
                  <Field
                    label="Minimum Billed Height"
                    htmlFor="template-min-billed-height"
                    suffix="ft"
                  >
                    <input
                      id="template-min-billed-height"
                      type="number"
                      min="0"
                      step="0.5"
                      value={rectMinPricingHeightFeet}
                      onChange={(e) => setRectMinPricingHeightFeet(e.target.value)}
                      placeholder="4"
                      className={fieldBoxClassName("xs")}
                    />
                  </Field>
                </>
              )}
            </FieldGroup>

            <FieldGroup title="Discount">
              <Field
                label="Delivered"
                htmlFor="template-delivered-discount"
                suffix="%"
              >
                <input
                  id="template-delivered-discount"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={deliveredDiscountPercent}
                  onChange={(e) => setDeliveredDiscountPercent(e.target.value)}
                  placeholder="0"
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              <Field
                label="Picked Up"
                htmlFor="template-pickup-discount"
                suffix="%"
              >
                <input
                  id="template-pickup-discount"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={pickupDiscountPercent}
                  onChange={(e) => setPickupDiscountPercent(e.target.value)}
                  placeholder="0"
                  className={fieldBoxClassName("xs")}
                />
              </Field>
            </FieldGroup>

            <FieldGroup title="Drill Sheet">
              {!isRect ? (
                <Field label="Connection Type">
                  <select
                    value={connectionType}
                    onChange={(e) =>
                      setConnectionType(
                        e.target.value as StructureTemplateFormValue["connectionType"],
                      )
                    }
                    className={fieldBoxClassName("md")}
                  >
                    <option value="KOR_N_SEAL">Kor-N-Seal Boot</option>
                    <option value="CAST_IN">Cast-In</option>
                    <option value="GROUTED">Grouted</option>
                    <option value="OTHER">Other</option>
                  </select>
                </Field>
              ) : null}
              <Field label="Minimum Brick" suffix="in">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={minimumBrickInches}
                  onChange={(e) => setMinimumBrickInches(e.target.value)}
                  className={fieldBoxClassName("xs")}
                />
              </Field>
              <Field label="Sump Mode">
                <select
                  value={sumpMode}
                  onChange={(e) =>
                    setSumpMode(e.target.value as "DEFAULT" | "FIXED")
                  }
                  className={fieldBoxClassName("lg")}
                >
                  <option value="DEFAULT">Default (centered in hole)</option>
                  <option value="FIXED">Fixed distance</option>
                </select>
              </Field>
              {sumpMode === "FIXED" ? (
                <Field label="Fixed Sump" suffix="in">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sumpFixedInches}
                    onChange={(e) => setSumpFixedInches(e.target.value)}
                    className={fieldBoxClassName("xs")}
                  />
                </Field>
              ) : null}
            </FieldGroup>

            {!isRect ? (
              <FieldGroup title="Opening to Joint Minimum">
                <Field label="Top" suffix="in">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Opening-to-Joint Min Top (in)"
                    value={openingToJointMinTopInches}
                    onChange={(e) =>
                      setOpeningToJointMinTopInches(e.target.value)
                    }
                    className={fieldBoxClassName("xs")}
                  />
                </Field>
                <Field label="Bottom" suffix="in">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Opening-to-Joint Min Bottom (in)"
                    value={openingToJointMinBottomInches}
                    onChange={(e) =>
                      setOpeningToJointMinBottomInches(e.target.value)
                    }
                    className={fieldBoxClassName("xs")}
                  />
                </Field>
              </FieldGroup>
            ) : null}

            <FieldGroup
              title="Castings"
              note="A new structure starts with every casting listed here. The first one sets the wall height."
            >
              <div data-template-castings className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-4 shrink-0 text-sm font-semibold text-slate-700">
                    1
                  </span>
                  <select
                    id="template-casting-1"
                    aria-label="Casting 1"
                    value={castingProductId}
                    onChange={(e) => setCastingProductId(e.target.value)}
                    className={fieldBoxClassName("xl")}
                  >
                    <option value="">— Select —</option>
                    {castingOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.heightFeet != null ? ` (${c.heightFeet}')` : ""}
                      </option>
                    ))}
                  </select>
                  {extraCastingProductIds.length === 0 ? addCastingButton : null}
                </div>
                {castingProductId
                  ? extraCastingProductIds.map((extraId, index) => (
                      <div
                        key={index}
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <span className="w-4 shrink-0 text-sm font-semibold text-slate-700">
                          {index + 2}
                        </span>
                        <select
                          aria-label={`Casting ${index + 2}`}
                          value={extraId}
                          onChange={(e) =>
                            setExtraCastingProductIds((current) =>
                              current.map((id, idIndex) =>
                                idIndex === index ? e.target.value : id,
                              ),
                            )
                          }
                          className={fieldBoxClassName("xl")}
                        >
                          <option value="">— Select —</option>
                          {extraId &&
                          !castingOptions.some((c) => c.id === extraId) ? (
                            <option value={extraId}>(no longer offered)</option>
                          ) : null}
                          {castingOptions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                              {c.heightFeet != null ? ` (${c.heightFeet}')` : ""}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraCastingProductIds((current) =>
                              current.filter((_, idIndex) => idIndex !== index),
                            )
                          }
                          className="mx-1 shrink-0 text-xs font-medium text-slate-600 underline hover:text-slate-900"
                        >
                          Remove
                        </button>
                        {index === extraCastingProductIds.length - 1
                          ? addCastingButton
                          : null}
                      </div>
                    ))
                  : null}
              </div>
            </FieldGroup>

            <FieldGroup title="Notes" line={false} className="w-full max-w-3xl">
              <textarea
                rows={2}
                aria-label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={fieldBoxClassName("full")}
              />
            </FieldGroup>
          </FieldGroups>
        </SectionCard>
      </FieldCards>

      {saveError ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          {saveError}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <Link
          href={cancelHref}
          className="rounded-lg btn-plain px-4 py-2 text-xs font-semibold"
        >
          Cancel
        </Link>
        <button
          type="submit"
          className="rounded-lg btn-main px-4 py-2 text-xs font-semibold"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
