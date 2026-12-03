import {
  normalizeScanRotation,
  scanSourceLetter,
  type ScanBox,
  type ScanRotation,
} from "@/lib/ticket-scan/types";

/**
 * Production → Approve Drawing: the shapes stored on a DrawingScanBatch row
 * and the readers that turn its JSON columns back into them. No Node imports
 * here: the screen imports this file too.
 *
 * There is at most one batch, the signed drill sheet pages that are not
 * approved yet. Approve files the pages it dealt with and takes them off the
 * batch; the batch goes once no page is left waiting.
 */

/** One dropped PDF, kept in storage/drawing-scans/<batch id>/ until its pages are done. */
export type DrawingScanSource = {
  /** Also the stored file's name: "<id>.pdf". */
  id: string;
  /** "A", "B" …: in front of the page number when there is more than one file. */
  letter: string;
  fileName: string;
  pageCount: number;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string | null;
};

/** What a drill sheet page's scan code says (lib/drill-sheet-scan-code.ts). */
export type DrawingPageCode = {
  /** Last eight characters of the structure's id, capitalised. */
  structureTail: string;
  /** When the sheet's PDF was made, as an ISO time. */
  madeAt: string;
};

/**
 * "Changed" ticked on a page's row: what the person typed for its structure.
 * Nothing is changed on the structure or its quote until Approve.
 */
export type DrawingPageChange = {
  /** The description as typed; null = not touched. */
  description: string | null;
  /** The price as dollars and cents ("2150.00"); null = not touched. */
  price: string | null;
};

/** One page of the dropped drill sheets. */
export type DrawingScanPage = {
  /** Running number within the batch. Never reused. */
  seq: number;
  sourceId: string;
  /** 1-based page in the dropped PDF. */
  sourcePage: number;
  /** False until the server has looked at the page. */
  read: boolean;
  /** Nothing printed on it (a blank back side): left out unless put back. */
  blank: boolean;
  code: DrawingPageCode | null;
  codeBox: ScanBox | null;
  /** Turn that puts the page upright: from the code, or set by hand. */
  rotation: ScanRotation;
  /** Why no code was read, in plain words. */
  readNote: string | null;
  /** The structure picked by hand for this page (it wins over the code). */
  pickedStructureId: string | null;
  /** "Same as page above": the page goes with the structure of the page before it. */
  sameAsAbove: boolean;
  /** "Leave Out": a cover letter, or a sheet that came back revise and resubmit. */
  leftOut: boolean;
  /** "Changed" is ticked on this page's row; null = not ticked. */
  change: DrawingPageChange | null;
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function parseBox(value: unknown): ScanBox | null {
  if (!isObject(value)) {
    return null;
  }
  const { left, top, width, height } = value;
  if (
    typeof left !== "number" ||
    typeof top !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number"
  ) {
    return null;
  }
  return { left, top, width, height };
}

function parseCode(value: unknown): DrawingPageCode | null {
  if (!isObject(value)) {
    return null;
  }
  const structureTail = asString(value.structureTail);
  const madeAt = asString(value.madeAt);
  if (!structureTail || !madeAt || Number.isNaN(Date.parse(madeAt))) {
    return null;
  }
  return { structureTail, madeAt };
}

function parseChange(value: unknown): DrawingPageChange | null {
  if (!isObject(value)) {
    return null;
  }
  const price = asString(value.price);
  return {
    description: asString(value.description),
    price: price && /^\d+\.\d{2}$/.test(price) ? price : null,
  };
}

/** Anything that does not look right is dropped rather than trusted. */
export function parseDrawingSources(json: unknown): DrawingScanSource[] {
  if (!Array.isArray(json)) {
    return [];
  }
  const sources: DrawingScanSource[] = [];
  for (const entry of json) {
    if (!isObject(entry)) {
      continue;
    }
    const id = asString(entry.id);
    const fileName = asString(entry.fileName);
    if (!id || !fileName) {
      continue;
    }
    sources.push({
      id,
      letter: asString(entry.letter) || scanSourceLetter(sources.length),
      fileName,
      pageCount: asInt(entry.pageCount) ?? 0,
      fileSize: asInt(entry.fileSize) ?? 0,
      uploadedAt: asString(entry.uploadedAt) ?? "",
      uploadedBy: asString(entry.uploadedBy),
    });
  }
  return sources;
}

export function parseDrawingPages(json: unknown): DrawingScanPage[] {
  if (!Array.isArray(json)) {
    return [];
  }
  const pages: DrawingScanPage[] = [];
  for (const entry of json) {
    if (!isObject(entry)) {
      continue;
    }
    const seq = asInt(entry.seq);
    const sourceId = asString(entry.sourceId);
    const sourcePage = asInt(entry.sourcePage);
    if (seq == null || !sourceId || sourcePage == null) {
      continue;
    }
    const pickedStructureId = asString(entry.pickedStructureId) || null;
    pages.push({
      seq,
      sourceId,
      sourcePage,
      read: entry.read === true,
      blank: entry.blank === true,
      code: parseCode(entry.code),
      codeBox: parseBox(entry.codeBox),
      rotation: normalizeScanRotation(asInt(entry.rotation) ?? 0),
      readNote: asString(entry.readNote),
      pickedStructureId,
      sameAsAbove: !pickedStructureId && entry.sameAsAbove === true,
      leftOut: entry.leftOut === true,
      change: parseChange(entry.change),
    });
  }
  return pages.sort((a, b) => a.seq - b.seq);
}

/** The letter for the next file dropped: the first one not used. */
export function nextDrawingSourceLetter(sources: DrawingScanSource[]): string {
  const used = new Set(sources.map((source) => source.letter));
  for (let index = 0; ; index += 1) {
    const letter = scanSourceLetter(index);
    if (!used.has(letter)) {
      return letter;
    }
  }
}

/**
 * The Pg column for every page: the page's number in its own file, with the
 * file's letter in front when more than one file was dropped (a lone file
 * "B" keeps its letter, so the page that was B3 stays B3).
 */
export function buildDrawingPgLabels(
  sources: DrawingScanSource[],
  pages: Pick<DrawingScanPage, "seq" | "sourceId" | "sourcePage">[],
): Map<number, string> {
  const labels = new Map<number, string>();
  const showLetters =
    sources.length > 1 || sources.some((source) => source.letter !== "A");
  const letterById = new Map(sources.map((source) => [source.id, source.letter]));
  for (const page of pages) {
    const letter = showLetters ? (letterById.get(page.sourceId) ?? "") : "";
    labels.set(page.seq, `${letter}${page.sourcePage}`);
  }
  return labels;
}
