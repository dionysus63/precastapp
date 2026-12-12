"use client";

import { useEffect } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import {
  restoreFieldSnapshot,
  snapshotFocusedField,
  type FieldSnapshot,
} from "@/lib/scanner/field-snapshot";
import { currentScanConsumer } from "@/lib/scanner/scan-bus";
import {
  NEW_WALK_IN_TICKET_HREF,
  scanCommandFor,
} from "@/lib/scanner/scan-codes";
import {
  SCAN_MAX_KEY_GAP_MS,
  createScanDetector,
} from "@/lib/scanner/scan-detector";
import { playScanSound } from "@/lib/scanner/scan-sounds";
import { hasUnsavedChanges } from "@/lib/unsaved-changes";

/**
 * Set this on one PC (DevTools > Application > Local Storage) when its
 * scanner types slower than the app expects and scans end up in text boxes.
 */
const KEY_GAP_STORAGE_KEY = "precastapp:scanner-key-gap-ms";

function keyGapForThisPc(): number {
  try {
    const stored = Number(window.localStorage.getItem(KEY_GAP_STORAGE_KEY));
    return Number.isFinite(stored) && stored >= 10 && stored <= 500
      ? stored
      : SCAN_MAX_KEY_GAP_MS;
  } catch {
    return SCAN_MAX_KEY_GAP_MS;
  }
}

function openNewWalkInTicket() {
  // The walk-in ticket asks about its own unsaved lines.
  if (currentScanConsumer()?.onLeaveRequest?.(NEW_WALK_IN_TICKET_HREF)) {
    return;
  }
  if (hasUnsavedChanges()) {
    playScanSound("nothing-added");
    toast.warning(
      "This screen has changes that are not saved. Save or cancel them, then scan New Walk-In Ticket again.",
    );
    return;
  }
  // A full page load, like every other jump after an action in this app
  // (lib/reload-after-action.ts), and it also gives a blank ticket when one
  // is already open.
  window.location.assign(NEW_WALK_IN_TICKET_HREF);
}

function handleScan(code: string) {
  if (scanCommandFor(code) === "new-walk-in-ticket") {
    openNewWalkInTicket();
    return;
  }
  const consumer = currentScanConsumer();
  if (consumer) {
    consumer.onCode(code);
    return;
  }
  playScanSound("nothing-added");
  toast.warning(
    `Scanned ${code.trim()}. Open a walk-in ticket first, then scan it again.`,
  );
}

/**
 * Listens on every screen for the barcode scanner (lib/scanner): catches a
 * scan by its typing speed, takes its characters back out of the box they
 * landed in, swallows its Enter, and hands the code on. Mounted once, in
 * AppProviders. Typing by hand is left alone.
 */
export function BarcodeScannerListener() {
  useEffect(() => {
    const detector = createScanDetector({ maxKeyGapMs: keyGapForThisPc() });
    let snapshot: FieldSnapshot | null = null;

    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) {
        return;
      }
      const result = detector.feed({
        key: event.key,
        timeMs: event.timeStamp,
        withCommandKey: event.ctrlKey || event.altKey || event.metaKey,
      });
      if (result.kind === "ignored") {
        return;
      }
      if (result.kind === "start") {
        // Taken before the key lands in the field.
        snapshot = snapshotFocusedField();
        return;
      }
      if (result.kind === "continue") {
        // Outside a text box a fast run of keys can only be the scanner:
        // keep its spaces from pressing the focused button or scrolling.
        if (!snapshot) {
          event.preventDefault();
        }
        return;
      }
      if (result.kind === "scan") {
        // The scanner's Enter must not submit a form or press a button.
        event.preventDefault();
        event.stopImmediatePropagation();
        if (snapshot) {
          const taken = snapshot;
          // Let the screen finish taking the scan's characters back out of
          // its box before it is handed the code: a scan that lands in a
          // quantity box must not be counted as a typed quantity.
          flushSync(() => restoreFieldSnapshot(taken));
        }
        snapshot = null;
        handleScan(result.code);
        return;
      }
      snapshot = null;
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return null;
}
