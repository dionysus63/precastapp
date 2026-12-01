import { randomUUID } from "crypto";
import { readFile, rename, rm, unlink } from "fs/promises";
import path from "path";
import {
  getStorageRoot,
  retryWhileFileBusy,
  storagePathExists,
  writeFileWhole,
} from "@/lib/ticket-scan/storage";

/**
 * Where Approve Drawing keeps its files, under the app's git-ignored storage
 * folder:
 *
 *   storage/drawing-scans/<batch id>/<file id>.pdf    dropped PDFs, deleted
 *                                                     once their pages are
 *                                                     approved or left out
 *   storage/approved-drawings/<job>/<structure>.pdf   one signed PDF per
 *                                                     structure, kept for good
 *
 * Paths stored in the database are relative to storage/approved-drawings and
 * use "/" on every platform.
 */

export function getDrawingScansRoot(): string {
  return path.join(getStorageRoot(), "drawing-scans");
}

export function getApprovedDrawingsRoot(): string {
  return path.join(getStorageRoot(), "approved-drawings");
}

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function assertSafeId(id: string, what: string): void {
  if (!SAFE_ID_PATTERN.test(id)) {
    throw new Error(`Invalid ${what}.`);
  }
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}

const BUSY_FOLDER_RETRY = { maxRetries: 5, retryDelay: 100 } as const;

// ---------------------------------------------------------------------------
// Dropped PDFs (storage/drawing-scans/<batch id>/<file id>.pdf)
// ---------------------------------------------------------------------------

export function newDrawingSourceId(): string {
  return randomUUID();
}

function batchFolder(batchId: string): string {
  assertSafeId(batchId, "batch id");
  return path.join(getDrawingScansRoot(), batchId);
}

function sourcePath(batchId: string, sourceId: string): string {
  assertSafeId(sourceId, "file id");
  return path.join(batchFolder(batchId), `${sourceId}.pdf`);
}

export async function writeDrawingSource(
  batchId: string,
  sourceId: string,
  bytes: Uint8Array,
): Promise<void> {
  await writeFileWhole(sourcePath(batchId, sourceId), bytes);
}

export async function readDrawingSource(
  batchId: string,
  sourceId: string,
): Promise<Buffer> {
  try {
    return await readFile(sourcePath(batchId, sourceId));
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new Error(
        "The dropped PDF is no longer on the server. Remove it and drop the file again.",
      );
    }
    throw error;
  }
}

export async function deleteDrawingSource(
  batchId: string,
  sourceId: string,
): Promise<void> {
  const filePath = sourcePath(batchId, sourceId);
  await retryWhileFileBusy(() => unlink(filePath)).catch((error) => {
    if (!isMissingFileError(error)) {
      throw error;
    }
  });
}

/** Removes a batch's whole upload folder (after its last page is dealt with). */
export async function deleteDrawingBatchFolder(batchId: string): Promise<void> {
  await rm(batchFolder(batchId), {
    recursive: true,
    force: true,
    ...BUSY_FOLDER_RETRY,
  });
}

// ---------------------------------------------------------------------------
// Approved drawings (storage/approved-drawings/<job>/<structure>.pdf)
// ---------------------------------------------------------------------------

/** A job or structure number as part of a file name. */
function fileNamePart(value: string | null | undefined, fallback: string): string {
  const part = (value ?? "")
    .trim()
    .replace(/[^A-Za-z0-9.#-]+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 60)
    .trim();
  return part || fallback;
}

/**
 * "26-014/MH-1 K7M3Q9X2.pdf": where a structure's approved drawing lives. The
 * end of the structure's id keeps two structures with the same number apart.
 */
export function approvedDrawingRelativePath(structure: {
  id: string;
  structureNumber: string | null;
  jobNumber: string | null;
}): string {
  const tail = structure.id.slice(-8).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!tail) {
    throw new Error("This structure cannot be filed.");
  }
  const folder = fileNamePart(structure.jobNumber, "No Job");
  const name = fileNamePart(structure.structureNumber, "Structure");
  return `${folder}/${name} ${tail}.pdf`;
}

export function resolveApprovedDrawingPath(relativePath: string): string {
  const root = path.resolve(getApprovedDrawingsRoot());
  // Stored paths use "/" on every platform.
  const resolved = path.resolve(root, ...relativePath.split("/"));
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("File path is outside the approved drawings folder.");
  }
  return resolved;
}

export async function readApprovedDrawing(relativePath: string): Promise<Buffer> {
  try {
    return await readFile(resolveApprovedDrawingPath(relativePath));
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new Error("The approved drawing's file is missing from the server.");
    }
    throw error;
  }
}

export async function writeApprovedDrawing(
  relativePath: string,
  bytes: Uint8Array,
): Promise<void> {
  await writeFileWhole(resolveApprovedDrawingPath(relativePath), bytes);
}

/**
 * Moves an approved copy that is about to be replaced out of the way, keeping
 * it: "26-014/MH-1 K7M3Q9X2.pdf" becomes "26-014/MH-1 K7M3Q9X2 (earlier
 * version 1).pdf" (the first number not taken). Returns the new relative
 * path, or null when the file was not there to move.
 */
export async function setAsideApprovedDrawing(
  relativePath: string,
): Promise<string | null> {
  const currentPath = resolveApprovedDrawingPath(relativePath);
  if (!(await storagePathExists(currentPath))) {
    return null;
  }
  const slash = relativePath.lastIndexOf("/");
  const folder = slash >= 0 ? relativePath.slice(0, slash + 1) : "";
  const stem = relativePath.slice(slash + 1).replace(/\.pdf$/i, "");
  for (let version = 1; version <= 999; version += 1) {
    const candidate = `${folder}${stem} (earlier version ${version}).pdf`;
    const candidatePath = resolveApprovedDrawingPath(candidate);
    if (await storagePathExists(candidatePath)) {
      continue;
    }
    await retryWhileFileBusy(() => rename(currentPath, candidatePath));
    return candidate;
  }
  throw new Error("Too many earlier versions of this approved drawing.");
}

/** Puts a set-aside file back under its old name (undoing a failed approval). */
export async function moveApprovedDrawing(
  fromRelativePath: string,
  toRelativePath: string,
): Promise<void> {
  const fromPath = resolveApprovedDrawingPath(fromRelativePath);
  const toPath = resolveApprovedDrawingPath(toRelativePath);
  await retryWhileFileBusy(() => rename(fromPath, toPath));
}

export async function removeApprovedDrawing(relativePath: string): Promise<void> {
  const filePath = resolveApprovedDrawingPath(relativePath);
  await retryWhileFileBusy(() => unlink(filePath)).catch((error) => {
    if (!isMissingFileError(error)) {
      throw error;
    }
  });
}

/** "MH-1 - Approved.pdf": the name of the copy saved into the job folder. */
export function approvedDrawingJobCopyName(structure: {
  id: string;
  structureNumber: string | null;
}): string {
  const name = fileNamePart(
    structure.structureNumber,
    `Structure ${structure.id.slice(-8).toUpperCase()}`,
  );
  return `${name} - Approved.pdf`;
}
