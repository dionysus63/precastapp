/**
 * Tells a barcode scan from a person typing.
 *
 * The office scanner (NETUM NT-1900 on its cradle) is a keyboard as far as
 * the PC knows: it types the barcode's text and then presses Enter (checked
 * on the real scanner 2026-12-12). What gives it away is speed: its keys
 * arrive a few milliseconds apart, far faster than anyone types.
 *
 * A scan is a run of at least SCAN_MIN_LENGTH characters, each within
 * SCAN_MAX_KEY_GAP_MS of the one before, ended by an Enter that comes just
 * as fast. Two quick keys and Enter ("12", Enter) are never a scan.
 *
 * Pure logic, no DOM: the listener feeds it key names and times.
 */

/** Longest pause between two keys of one scan. */
export const SCAN_MAX_KEY_GAP_MS = 60;
/** Shortest text taken as a scan. */
export const SCAN_MIN_LENGTH = 3;

export type ScanKeyResult =
  /** Not part of a scan: a key on its own, a shortcut, or a run that broke. */
  | { kind: "none" }
  /** Shift and the like, which a scanner presses between characters: the
   * run, if there is one, goes on. */
  | { kind: "ignored" }
  /** A character that may be the first of a scan. */
  | { kind: "start" }
  /** A further character of a run that is still fast enough to be a scan. */
  | { kind: "continue"; length: number }
  /** The Enter that ended a scan, with the text scanned. */
  | { kind: "scan"; code: string };

export type ScanKeyInput = {
  /** `KeyboardEvent.key`. */
  key: string;
  /** When the key went down, in milliseconds on any steady clock. */
  timeMs: number;
  /** Ctrl, Alt or the Windows key was held: a shortcut, never a scan. */
  withCommandKey?: boolean;
};

/** Keys a scanner presses around its characters (Shift for capitals). */
const PASS_THROUGH_KEYS = new Set([
  "Shift",
  "CapsLock",
  "NumLock",
  "AltGraph",
]);

export type ScanDetector = {
  feed: (input: ScanKeyInput) => ScanKeyResult;
  reset: () => void;
};

export function createScanDetector(
  options: { maxKeyGapMs?: number; minLength?: number } = {},
): ScanDetector {
  const maxKeyGapMs = options.maxKeyGapMs ?? SCAN_MAX_KEY_GAP_MS;
  const minLength = options.minLength ?? SCAN_MIN_LENGTH;
  let buffer = "";
  let lastTimeMs = 0;

  function reset() {
    buffer = "";
    lastTimeMs = 0;
  }

  function feed(input: ScanKeyInput): ScanKeyResult {
    const { key, timeMs } = input;
    if (input.withCommandKey) {
      reset();
      return { kind: "none" };
    }
    if (PASS_THROUGH_KEYS.has(key)) {
      return { kind: "ignored" };
    }
    const inTime = buffer.length > 0 && timeMs - lastTimeMs <= maxKeyGapMs;

    if (key === "Enter") {
      const code = inTime && buffer.length >= minLength ? buffer : null;
      reset();
      return code ? { kind: "scan", code } : { kind: "none" };
    }
    if (key.length !== 1) {
      // Backspace, Tab, arrows and the like: a person at the keyboard.
      reset();
      return { kind: "none" };
    }
    if (inTime) {
      buffer += key;
      lastTimeMs = timeMs;
      return { kind: "continue", length: buffer.length };
    }
    buffer = key;
    lastTimeMs = timeMs;
    return { kind: "start" };
  }

  return { feed, reset };
}
