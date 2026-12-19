"use client";

import Link from "next/link";
import { isActionError, type ActionError } from "@/lib/action-result";
import { castingNameForSheet } from "@/lib/casting-by-others";
import {
  compactExtraCastings,
  namedExtraCastings,
  templateExtraCastings,
  type ExtraCasting,
} from "@/lib/structure-castings";
import { ExtraCastingsField } from "@/components/drill-sheets/extra-castings-field";
import { formatSheetDateInput } from "@/lib/date-only";
import { randomId } from "@/lib/random-id";
import { inspectionPlaceholder, sheetInspection } from "@/lib/sheet-inspection";
import { useMemo, useState } from "react";
import { SectionCard } from "@/components/dashboard/section-card";
import {
  structureInputClassName,
  structureTableInputClassName,
} from "@/components/structures/structure-utils";
import {
  DrillSheetPreview,
  type DrillSheetPreviewMeta,
} from "@/components/drill-sheets/drill-sheet-preview";
import {
  computeDrillSheet,
  formatWallHeightAdjust,
  type DrillSheetInput,
  type PipeConnectionType,
} from "@/lib/drill-sheet";
import type { DrillSheetFormValues } from "@/lib/drill-sheet-detail";
import {
  type MoldDiameterBasis,
  resolveSheetDiameter,
} from "@/lib/mold-sheet-settings";

import {
  tableBodyClassName,
  tableCellClassName,
  tableClassName,
  tableFlushWrapperClassName,
  tableHeaderCellClassName,
} from "@/lib/table-styles";
export type DrillSheetTemplateOption = {
  id: string;
  name: string;
  agencyStandard: string | null;
  /**
   * The template's inspection: what a sheet prints while its own Inspection
   * box is empty (lib/sheet-inspection.ts). Missing = none.
   */
  inspection?: string | null;
  wallThicknessInches: number;
  baseSlabThicknessInches: number;
  topSlabThicknessInches: number;
  minimumBrickInches: number;
  connectionType: PipeConnectionType;
  sumpMode: "DEFAULT" | "FIXED";
  sumpFixedInches: number | null;
  openingToJointMinTopInches: number;
  openingToJointMinBottomInches: number;
  /** Top slab clear opening in whole inches — printed on the drill sheet. */
  topSlabOpeningInches: number | null;
  defaultCastingProductId: string | null;
  /**
   * The template's other castings, after the default one (a grease trap
   * takes two). A new structure starts with all of them. Missing = none.
   */
  defaultExtraCastingProductIds?: string[];
  defaultCastingHeightFeet: number | null;
  diameters: { id: string; insideDiameterFeet: number }[];
  /** The template's own prices on the price list in use (0 when it has none). */
  wallPricePerFoot: number;
  basePrice: number;
  /** Minimum billed wall height in feet, the same on every price list. Missing or 0 = none. */
  minPricingHeightFeet?: number;
  /** No price entry on any list — priced at 0 until the template is priced. */
  priceMissing?: boolean;
  /** Prices came from the default list, not the requested one. */
  priceUsedFallback?: boolean;
};

export type DrillSheetCastingOption = {
  id: string;
  name: string;
  heightFeet: number | null;
};

export type DrillSheetJobOption = {
  id: string;
  label: string;
};

type PipeOpeningSizeOption = {
  pipeMaterial: string;
  pipeSizeInches: number;
  pipeType: string;
  hasBoot: boolean;
  holeDiameterInches: number;
  pipeWallThicknessInches: number;
  bootModel: string | null;
  pricePerBoot: number | null;
};

type DiameterConfigOption = {
  label: string | null;
  insideDiameterFeet: number;
  wallThicknessInches: number | null;
  maxBaseHeightFeet: number;
  maxRiserHeightFeet: number;
  keyHeightFeet: number;
  hasKey?: boolean;
  sheetDiameterBasis?: MoldDiameterBasis;
};

type OpeningField = {
  id: string;
  label: string;
  /** Combined material/type description, e.g. "PVC SDR35". */
  pipeMaterial: string;
  pipeSizeInches: string;
  invertElevation: string;
  angle: string;
  connectionType: PipeConnectionType | "";
};

type PreviewNumericField =
  | "rim"
  | `${string}-invert`
  | `${string}-pipeSize`
  | `${string}-angle`;

type CommittedOpeningNumbers = {
  invertElevation: number | null;
  pipeSizeInches: number | null;
  angleDegrees: number | null;
};

type CommittedPreviewNumbers = {
  rimElevation: number | null;
  openings: Record<string, CommittedOpeningNumbers>;
};

type DrillSheetFormProps = {
  /** Returns `{ error }` on failure (shown above the buttons). */
  action: (formData: FormData) => Promise<void | ActionError>;
  templates: DrillSheetTemplateOption[];
  castings: DrillSheetCastingOption[];
  jobs: DrillSheetJobOption[];
  pipeOpeningSizes: PipeOpeningSizeOption[];
  diameterConfigs: DiameterConfigOption[];
  initialValues?: DrillSheetFormValues;
  /** Preselect the job (e.g. arriving from a job's Production tab). */
  defaultJobId?: string;
  /** ISO updatedAt of the sheet when the edit page loaded it — rejects
   * stale saves (optimistic concurrency). */
  expectedUpdatedAt?: string;
  cancelHref?: string;
  submitLabel?: string;
};

function uid() {
  return randomId();
}

function parseNum(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function emptyCommittedOpening(): CommittedOpeningNumbers {
  return {
    invertElevation: null,
    pipeSizeInches: null,
    angleDegrees: null,
  };
}

function buildCommittedPreview(
  rim: string,
  openingRows: OpeningField[],
): CommittedPreviewNumbers {
  return {
    rimElevation: parseNum(rim),
    openings: Object.fromEntries(
      openingRows.map((opening) => [
        opening.id,
        {
          invertElevation: parseNum(opening.invertElevation),
          pipeSizeInches: parseNum(opening.pipeSizeInches),
          angleDegrees: parseNum(opening.angle),
        },
      ]),
    ),
  };
}

function previewNum(
  fieldKey: PreviewNumericField,
  raw: string,
  committed: number | null,
  focusedField: PreviewNumericField | null,
): number | null {
  if (focusedField === fieldKey) {
    return committed;
  }
  return parseNum(raw);
}

function createOpening(label: string): OpeningField {
  return {
    id: uid(),
    label,
    pipeMaterial: "",
    pipeSizeInches: "",
    invertElevation: "",
    angle: "",
    connectionType: "",
  };
}

function initialOpenings(
  initialValues: DrillSheetFormValues | undefined,
): OpeningField[] {
  if (initialValues && initialValues.openings.length > 0) {
    return initialValues.openings.map((opening) => ({ id: uid(), ...opening }));
  }
  return [createOpening("A"), createOpening("B")];
}

function initFormState(initialValues: DrillSheetFormValues | undefined) {
  const openingRows = initialOpenings(initialValues);
  return {
    openings: openingRows,
    committedPreview: buildCommittedPreview(
      initialValues?.rimElevation ?? "",
      openingRows,
    ),
  };
}

const connectionOptions: { value: PipeConnectionType | ""; label: string }[] = [
  { value: "", label: "Template default" },
  { value: "KOR_N_SEAL", label: "Kor-N-Seal Boot" },
  { value: "CAST_IN", label: "Cast-In" },
  { value: "GROUTED", label: "Grouted" },
  { value: "OTHER", label: "Other" },
];

export function DrillSheetForm({
  action,
  templates,
  castings,
  jobs,
  pipeOpeningSizes,
  diameterConfigs,
  initialValues,
  defaultJobId,
  expectedUpdatedAt,
  cancelHref = "/drill-sheets",
  submitLabel = "Save Drill Sheet",
}: DrillSheetFormProps) {
  const [initialForm] = useState(() => initFormState(initialValues));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState(
    initialValues?.templateId ?? templates[0]?.id ?? "",
  );
  const selectedTemplate = templates.find((t) => t.id === templateId);
  const [diameterId, setDiameterId] = useState(
    initialValues?.diameterId ?? selectedTemplate?.diameters[0]?.id ?? "",
  );
  const [castingId, setCastingId] = useState(
    initialValues?.castingProductId ??
      selectedTemplate?.defaultCastingProductId ??
      "",
  );
  const [castingByOthers, setCastingByOthers] = useState(
    initialValues?.castingByOthers === true,
  );
  // A saved sheet keeps its own castings; a new one starts with its
  // template's.
  const [extraCastings, setExtraCastings] = useState<ExtraCasting[]>(() =>
    initialValues
      ? (initialValues.extraCastings ?? [])
      : templateExtraCastings(selectedTemplate),
  );
  const [jobId, setJobId] = useState(
    initialValues?.jobId ?? defaultJobId ?? "",
  );
  const [manholeNumber, setManholeNumber] = useState(
    initialValues?.manholeNumber ?? "",
  );
  const [contractor, setContractor] = useState(initialValues?.contractor ?? "");
  const [project, setProject] = useState(initialValues?.project ?? "");
  const [date, setDate] = useState(initialValues?.date ?? "");
  const [hasSteps, setHasSteps] = useState(initialValues?.hasSteps ?? false);
  const [inspection, setInspection] = useState(initialValues?.inspection ?? "");
  const [approvedBy, setApprovedBy] = useState(initialValues?.approvedBy ?? "");
  const [useBase, setUseBase] = useState(initialValues?.useBase ?? "");
  const [useRiser, setUseRiser] = useState(initialValues?.useRiser ?? "");
  const [brickAdjustment, setBrickAdjustment] = useState(
    initialValues?.brickAdjustment ?? "",
  );
  const [rimElevation, setRimElevation] = useState(
    initialValues?.rimElevation ?? "",
  );
  // Set with the up/down arrows in Quick Build; this form carries it along.
  const wallHeightAdjustInches = initialValues?.wallHeightAdjustInches ?? 0;
  const [openings, setOpenings] = useState<OpeningField[]>(initialForm.openings);
  const [committedPreview, setCommittedPreview] =
    useState<CommittedPreviewNumbers>(initialForm.committedPreview);
  const [focusedNumericField, setFocusedNumericField] =
    useState<PreviewNumericField | null>(null);

  const selectedDiameter = selectedTemplate?.diameters.find(
    (d) => d.id === diameterId,
  );
  const diameterConfig = diameterConfigs.find(
    (config) =>
      selectedDiameter &&
      Math.abs(config.insideDiameterFeet - selectedDiameter.insideDiameterFeet) <
        1e-6,
  );
  const moldSheetDiameter = resolveSheetDiameter(
    selectedDiameter?.insideDiameterFeet ?? null,
    diameterConfig,
  );

  const selectedCasting = castings.find((c) => c.id === castingId);
  const castingHeightFeet =
    selectedCasting?.heightFeet ??
    selectedTemplate?.defaultCastingHeightFeet ??
    0;

  function handleTemplateChange(nextId: string) {
    setTemplateId(nextId);
    const nextTemplate = templates.find((t) => t.id === nextId);
    setDiameterId(nextTemplate?.diameters[0]?.id ?? "");
    if (!castingId && nextTemplate?.defaultCastingProductId) {
      setCastingId(nextTemplate.defaultCastingProductId);
    }
    setExtraCastings(templateExtraCastings(nextTemplate));
  }

  const payloadJson = useMemo(
    () =>
      JSON.stringify({
        templateId,
        diameterId,
        castingProductId: castingId || null,
        castingByOthers: Boolean(castingId) && castingByOthers,
        extraCastings: castingId ? compactExtraCastings(extraCastings) : [],
        jobId: jobId || null,
        manholeNumber,
        contractor,
        project,
        date,
        hasSteps,
        inspection,
        approvedBy,
        useBase,
        useRiser,
        brickAdjustment,
        rimElevation,
        wallHeightAdjustInches,
        openings: openings.map((o) => ({
          label: o.label,
          pipeMaterial: o.pipeMaterial,
          pipeSizeInches: o.pipeSizeInches,
          invertElevation: o.invertElevation,
          angle: o.angle,
          connectionType: o.connectionType,
        })),
      }),
    [
      wallHeightAdjustInches,
      templateId,
      diameterId,
      castingId,
      castingByOthers,
      extraCastings,
      jobId,
      manholeNumber,
      contractor,
      project,
      date,
      hasSteps,
      inspection,
      approvedBy,
      useBase,
      useRiser,
      brickAdjustment,
      rimElevation,
      openings,
    ],
  );

  const previewResult = useMemo(() => {
    if (!selectedTemplate || !selectedDiameter || !diameterConfig) {
      return null;
    }
    const input: DrillSheetInput = {
      rimElevation: previewNum(
        "rim",
        rimElevation,
        committedPreview.rimElevation,
        focusedNumericField,
      ),
      castingHeightFeet,
      wallHeightAdjustInches,
      diameter: diameterConfig,
      template: {
        wallThicknessInches: selectedTemplate.wallThicknessInches,
        baseSlabThicknessInches: selectedTemplate.baseSlabThicknessInches,
        topSlabThicknessInches: selectedTemplate.topSlabThicknessInches,
        minimumBrickInches: selectedTemplate.minimumBrickInches,
        connectionType: selectedTemplate.connectionType,
        sumpMode: selectedTemplate.sumpMode,
        sumpFixedInches: selectedTemplate.sumpFixedInches,
        openingToJointMinTopInches: selectedTemplate.openingToJointMinTopInches,
        openingToJointMinBottomInches:
          selectedTemplate.openingToJointMinBottomInches,
        wallPricePerFoot: selectedTemplate.wallPricePerFoot,
        basePrice: selectedTemplate.basePrice,
        minPricingHeightFeet: selectedTemplate.minPricingHeightFeet,
      },
      pipeOpeningSizes,
      openings: openings.map((o) => {
        const committed =
          committedPreview.openings[o.id] ?? emptyCommittedOpening();
        return {
          label: o.label,
          pipeMaterial: o.pipeMaterial,
          pipeSizeInches: previewNum(
            `${o.id}-pipeSize`,
            o.pipeSizeInches,
            committed.pipeSizeInches,
            focusedNumericField,
          ),
          invertElevation: previewNum(
            `${o.id}-invert`,
            o.invertElevation,
            committed.invertElevation,
            focusedNumericField,
          ),
          angleDegrees: previewNum(
            `${o.id}-angle`,
            o.angle,
            committed.angleDegrees,
            focusedNumericField,
          ),
          connectionType: o.connectionType || null,
        };
      }),
    };
    return computeDrillSheet(input);
  }, [
    selectedTemplate,
    selectedDiameter,
    diameterConfig,
    rimElevation,
    castingHeightFeet,
    wallHeightAdjustInches,
    pipeOpeningSizes,
    openings,
    committedPreview,
    focusedNumericField,
  ]);

  const previewMeta: DrillSheetPreviewMeta = {
    templateName: selectedTemplate?.name ?? "",
    manholeNumber,
    contractor,
    project,
    // The field holds yyyy-mm-dd; the sheet prints mm-dd-yyyy.
    date: formatSheetDateInput(date),
    castingName: castingNameForSheet(
      selectedCasting?.name,
      castingByOthers,
      namedExtraCastings(extraCastings, castings),
    ),
    insideDiameterFeet: selectedDiameter?.insideDiameterFeet ?? null,
    sheetDiameter: moldSheetDiameter,
    hasSteps,
    inspection: sheetInspection(inspection, selectedTemplate?.inspection),
    approvedBy,
    useBase,
    useRiser,
    brickAdjustment,
    topSlabOpeningInches: selectedTemplate?.topSlabOpeningInches ?? null,
  };

  function updateOpening(
    id: string,
    field: keyof Omit<OpeningField, "id">,
    value: string,
  ) {
    setOpenings((rows) =>
      rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
  }

  function commitNumericField(field: PreviewNumericField, raw: string) {
    if (field === "rim") {
      setCommittedPreview((prev) => ({
        ...prev,
        rimElevation: parseNum(raw),
      }));
      return;
    }

    const match = field.match(/^(.+)-(invert|pipeSize|angle)$/);
    if (!match) {
      return;
    }
    const [, openingId, kind] = match;
    const parsed = parseNum(raw);
    setCommittedPreview((prev) => ({
      ...prev,
      openings: {
        ...prev.openings,
        [openingId]: {
          ...(prev.openings[openingId] ?? emptyCommittedOpening()),
          ...(kind === "invert"
            ? { invertElevation: parsed }
            : kind === "pipeSize"
              ? { pipeSizeInches: parsed }
              : { angleDegrees: parsed }),
        },
      },
    }));
  }

  function handleNumericFocus(field: PreviewNumericField) {
    setFocusedNumericField(field);
  }

  function handleNumericBlur(field: PreviewNumericField, raw: string) {
    commitNumericField(field, raw);
    setFocusedNumericField(null);
  }

  function handleNumericKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.currentTarget.blur();
    }
  }

  function addOpening() {
    const next = createOpening(String.fromCharCode(65 + openings.length));
    setOpenings((rows) => [...rows, next]);
    setCommittedPreview((prev) => ({
      ...prev,
      openings: {
        ...prev.openings,
        [next.id]: emptyCommittedOpening(),
      },
    }));
  }

  function removeOpening(openingId: string) {
    setOpenings((rows) => rows.filter((row) => row.id !== openingId));
    setCommittedPreview((prev) => {
      const nextOpenings = { ...prev.openings };
      delete nextOpenings[openingId];
      return { ...prev, openings: nextOpenings };
    });
    setFocusedNumericField((current) =>
      current?.startsWith(`${openingId}-`) ? null : current,
    );
  }

  function flushPreviewNumbers() {
    setCommittedPreview(buildCommittedPreview(rimElevation, openings));
    setFocusedNumericField(null);
  }

  const materialOptions = [
    ...new Set(
      pipeOpeningSizes.map((e) =>
        [e.pipeMaterial, e.pipeType]
          .map((part) => part.trim())
          .filter(Boolean)
          .join(" "),
      ),
    ),
  ];

  return (
    <form
      action={async (formData) => {
        setSaveError(null);
        const result = await action(formData);
        if (isActionError(result)) {
          setSaveError(result.error);
        }
      }}
      className="space-y-4"
      onSubmit={flushPreviewNumbers}
    >
      <input type="hidden" name="payload" value={payloadJson} />
      {expectedUpdatedAt ? (
        <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />
      ) : null}

      <SectionCard title="Structure Setup">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Template *
            </label>
            <select
              required
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className={structureInputClassName}
            >
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Diameter *
            </label>
            <select
              required
              value={diameterId}
              // The template's mold sets the diameter; the pick only opens up
              // when a saved sheet no longer matches its template.
              disabled={
                selectedTemplate?.diameters.length === 1 &&
                selectedTemplate.diameters[0].id === diameterId
              }
              title="Set by the template's mold"
              onChange={(e) => setDiameterId(e.target.value)}
              className={`${structureInputClassName} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600`}
            >
              {diameterId === "" ? (
                <option value="" disabled>
                  — Pick a diameter —
                </option>
              ) : null}
              {selectedTemplate?.diameters.map((diameter) => (
                <option key={diameter.id} value={diameter.id}>
                  {diameter.insideDiameterFeet}&apos; ID
                </option>
              ))}
            </select>
            {diameterId === "" &&
            initialValues?.unmatchedDiameterFeet != null &&
            templateId === initialValues.templateId ? (
              <p className="mt-1 text-2xs text-amber-700">
                This sheet was built at {initialValues.unmatchedDiameterFeet}&apos;
                ID, but its template is now a different size. Pick the
                diameter to recompute it with.
              </p>
            ) : null}
            {!diameterConfig ? (
              diameterId ? (
                <p className="mt-1 text-2xs text-amber-700">
                  No mold configured in Settings for this size.
                </p>
              ) : null
            ) : (
              <p className="mt-1 text-2xs text-slate-500">
                {diameterConfig.label ? `${diameterConfig.label} · ` : "Mold: "}
                {diameterConfig.wallThicknessInches != null
                  ? `${diameterConfig.wallThicknessInches}" wall · `
                  : ""}
                max base {diameterConfig.maxBaseHeightFeet}&apos; · max riser{" "}
                {diameterConfig.maxRiserHeightFeet}&apos;
                {diameterConfig.hasKey === false ? " · no key" : ""}
                {moldSheetDiameter.basis === "OUTSIDE" &&
                moldSheetDiameter.feet != null
                  ? ` · sheet shows ${moldSheetDiameter.feet}' OD`
                  : ""}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Casting
            </label>
            <select
              value={castingId}
              onChange={(e) => setCastingId(e.target.value)}
              className={structureInputClassName}
            >
              <option value="">— Select —</option>
              {castings.map((casting) => (
                <option key={casting.id} value={casting.id}>
                  {casting.name}
                  {casting.heightFeet != null ? ` (${casting.heightFeet}')` : ""}
                </option>
              ))}
            </select>
            {castingId ? (
              <label className="mt-1 flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={castingByOthers}
                  onChange={(e) => setCastingByOthers(e.target.checked)}
                />
                Casting by others (not on the quote)
              </label>
            ) : null}
            {castingId ? (
              <ExtraCastingsField
                castings={castings}
                value={extraCastings}
                onChange={setExtraCastings}
                selectClassName={structureInputClassName}
              />
            ) : null}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Job (optional)
            </label>
            <select
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className={structureInputClassName}
            >
              <option value="">— None —</option>
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Structure #
            </label>
            <input
              type="text"
              value={manholeNumber}
              onChange={(e) => setManholeNumber(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Rim Elevation *
            </label>
            <input
              type="number"
              step="0.01"
              value={rimElevation}
              onChange={(e) => setRimElevation(e.target.value)}
              onFocus={() => handleNumericFocus("rim")}
              onBlur={(e) => handleNumericBlur("rim", e.target.value)}
              onKeyDown={handleNumericKeyDown}
              className={structureInputClassName}
            />
            {wallHeightAdjustInches !== 0 ? (
              <p className="mt-1 text-2xs font-medium text-sky-700">
                Wall moved {formatWallHeightAdjust(wallHeightAdjustInches)} by
                hand in Quick Build. Change it there with the arrows.
              </p>
            ) : null}
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Project Info">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Contractor
            </label>
            <input
              type="text"
              value={contractor}
              onChange={(e) => setContractor(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Project
            </label>
            <input
              type="text"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Inspection
            </label>
            <input
              type="text"
              value={inspection}
              onChange={(e) => setInspection(e.target.value)}
              placeholder={inspectionPlaceholder(selectedTemplate?.inspection)}
              title={
                selectedTemplate?.inspection
                  ? "Empty prints the template's inspection. Type here to print something else on this sheet."
                  : undefined
              }
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Approved By
            </label>
            <input
              type="text"
              value={approvedBy}
              onChange={(e) => setApprovedBy(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Use (Base Section)
            </label>
            <input
              type="text"
              value={useBase}
              onChange={(e) => setUseBase(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Use / Riser
            </label>
            <input
              type="text"
              value={useRiser}
              onChange={(e) => setUseRiser(e.target.value)}
              className={structureInputClassName}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Brick Adjustment
            </label>
            <input
              type="text"
              value={brickAdjustment}
              onChange={(e) => setBrickAdjustment(e.target.value)}
              placeholder={'e.g. 8"'}
              className={structureInputClassName}
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={hasSteps}
                onChange={(e) => setHasSteps(e.target.checked)}
              />
              Has steps
            </label>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Pipe Penetrations"
        action={
          <button
            type="button"
            onClick={addOpening}
            className="rounded-lg btn-plain px-3 py-1.5 text-2xs font-semibold"
          >
            Add Opening
          </button>
        }
        noPadding
      >
        <div className={tableFlushWrapperClassName}>
          <table className={tableClassName}>
            <thead>
              <tr>
                <th className={tableHeaderCellClassName}>Label</th>
                <th className={tableHeaderCellClassName}>Invert</th>
                <th className={tableHeaderCellClassName}>Size (in)</th>
                <th className={tableHeaderCellClassName}>Material / Type</th>
                <th className={tableHeaderCellClassName}>Angle</th>
                <th className={tableHeaderCellClassName}>Connection</th>
                <th className={tableHeaderCellClassName}></th>
              </tr>
            </thead>
            <tbody className={tableBodyClassName}>
              {openings.map((opening) => (
                <tr key={opening.id}>
                  <td className={tableCellClassName}>
                    <input
                      type="text"
                      value={opening.label}
                      onChange={(e) =>
                        updateOpening(opening.id, "label", e.target.value)
                      }
                      className={structureTableInputClassName}
                    />
                  </td>
                  <td className={tableCellClassName}>
                    <input
                      type="number"
                      step="0.01"
                      value={opening.invertElevation}
                      onChange={(e) =>
                        updateOpening(opening.id, "invertElevation", e.target.value)
                      }
                      onFocus={() =>
                        handleNumericFocus(`${opening.id}-invert`)
                      }
                      onBlur={(e) =>
                        handleNumericBlur(
                          `${opening.id}-invert`,
                          e.target.value,
                        )
                      }
                      onKeyDown={handleNumericKeyDown}
                      className={structureTableInputClassName}
                    />
                  </td>
                  <td className={tableCellClassName}>
                    <input
                      type="number"
                      step="0.01"
                      value={opening.pipeSizeInches}
                      onChange={(e) =>
                        updateOpening(opening.id, "pipeSizeInches", e.target.value)
                      }
                      onFocus={() =>
                        handleNumericFocus(`${opening.id}-pipeSize`)
                      }
                      onBlur={(e) =>
                        handleNumericBlur(
                          `${opening.id}-pipeSize`,
                          e.target.value,
                        )
                      }
                      onKeyDown={handleNumericKeyDown}
                      className={structureTableInputClassName}
                    />
                  </td>
                  <td className={tableCellClassName}>
                    <input
                      type="text"
                      list="pipe-materials"
                      value={opening.pipeMaterial}
                      onChange={(e) =>
                        updateOpening(opening.id, "pipeMaterial", e.target.value)
                      }
                      className={structureTableInputClassName}
                    />
                  </td>
                  <td className={tableCellClassName}>
                    <input
                      type="number"
                      step="1"
                      value={opening.angle}
                      onChange={(e) =>
                        updateOpening(opening.id, "angle", e.target.value)
                      }
                      onFocus={() => handleNumericFocus(`${opening.id}-angle`)}
                      onBlur={(e) =>
                        handleNumericBlur(`${opening.id}-angle`, e.target.value)
                      }
                      onKeyDown={handleNumericKeyDown}
                      placeholder="90"
                      className={structureTableInputClassName}
                    />
                  </td>
                  <td className={tableCellClassName}>
                    <select
                      value={opening.connectionType}
                      onChange={(e) =>
                        updateOpening(
                          opening.id,
                          "connectionType",
                          e.target.value,
                        )
                      }
                      className={structureTableInputClassName}
                    >
                      {connectionOptions.map((opt) => (
                        <option key={opt.value || "default"} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`${tableCellClassName} py-1.5 text-right`}>
                    {openings.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => removeOpening(opening.id)}
                        className="text-2xs font-medium text-red-600 hover:text-red-800"
                      >
                        Remove
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <datalist id="pipe-materials">
          {materialOptions.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </SectionCard>

      {previewResult ? (
        <SectionCard title="Live Preview" noPadding>
          <DrillSheetPreview meta={previewMeta} result={previewResult} />
        </SectionCard>
      ) : null}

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
          disabled={!diameterConfig}
          className="rounded-lg btn-main px-4 py-2 text-xs font-semibold disabled:opacity-50"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
