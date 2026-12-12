import { describe, expect, it } from "vitest";
import {
  NEW_WALK_IN_TICKET_SCAN_CODE,
  findProductByScanCode,
  scanCommandFor,
} from "@/lib/scanner/scan-codes";
import {
  SCAN_MAX_KEY_GAP_MS,
  createScanDetector,
  type ScanKeyResult,
} from "@/lib/scanner/scan-detector";

/** Feed keys `gapMs` apart, starting at `startMs`; answers every result. */
function feedKeys(
  detector: ReturnType<typeof createScanDetector>,
  keys: string[],
  gapMs: number,
  startMs = 1000,
): ScanKeyResult[] {
  return keys.map((key, index) =>
    detector.feed({ key, timeMs: startMs + index * gapMs }),
  );
}

describe("scan detector", () => {
  it("takes a fast run ended by Enter as a scan", () => {
    const detector = createScanDetector();
    const results = feedKeys(detector, [..."R10-D-1", "Enter"], 4);
    expect(results[0]).toEqual({ kind: "start" });
    expect(results[1]).toEqual({ kind: "continue", length: 2 });
    expect(results.at(-1)).toEqual({ kind: "scan", code: "R10-D-1" });
  });

  it("leaves typing by hand alone", () => {
    const detector = createScanDetector();
    const results = feedKeys(detector, [..."R10-D-1", "Enter"], 140);
    expect(results.slice(0, -1).every((result) => result.kind === "start")).toBe(
      true,
    );
    expect(results.at(-1)).toEqual({ kind: "none" });
  });

  it("does not take a short quick number and Enter as a scan", () => {
    const detector = createScanDetector();
    const results = feedKeys(detector, ["1", "2", "Enter"], 20);
    expect(results.at(-1)).toEqual({ kind: "none" });
  });

  it("needs the Enter to come as fast as the characters", () => {
    const detector = createScanDetector();
    feedKeys(detector, [..."MH-48"], 5);
    expect(
      detector.feed({ key: "Enter", timeMs: 1000 + 4 * 5 + 400 }),
    ).toEqual({ kind: "none" });
  });

  it("keeps a run going through the scanner's Shift presses", () => {
    const detector = createScanDetector();
    const results = feedKeys(
      detector,
      ["Shift", "M", "Shift", "H", "-", "4", "8", "Enter"],
      3,
    );
    expect(results[0]).toEqual({ kind: "ignored" });
    expect(results[2]).toEqual({ kind: "ignored" });
    expect(results.at(-1)).toEqual({ kind: "scan", code: "MH-48" });
  });

  it("keeps spaces inside a code", () => {
    const detector = createScanDetector();
    const results = feedKeys(detector, [..."CB 24 X 36", "Enter"], 6);
    expect(results.at(-1)).toEqual({ kind: "scan", code: "CB 24 X 36" });
  });

  it("starts over after a slow key, so only the fast tail counts", () => {
    const detector = createScanDetector();
    // Someone types "ab", then the scanner fires.
    detector.feed({ key: "a", timeMs: 0 });
    detector.feed({ key: "b", timeMs: 300 });
    const results = feedKeys(detector, [..."VALVE-12", "Enter"], 5, 900);
    expect(results[0]).toEqual({ kind: "start" });
    expect(results.at(-1)).toEqual({ kind: "scan", code: "VALVE-12" });
  });

  it("drops the run on Backspace, Tab and shortcuts", () => {
    for (const breaker of ["Backspace", "Tab", "ArrowLeft"]) {
      const detector = createScanDetector();
      const results = feedKeys(detector, ["A", "B", breaker, "C", "D", "Enter"], 5);
      expect(results[2]).toEqual({ kind: "none" });
      expect(results.at(-1)).toEqual({ kind: "none" });
    }
    const detector = createScanDetector();
    detector.feed({ key: "A", timeMs: 0 });
    detector.feed({ key: "B", timeMs: 5 });
    expect(
      detector.feed({ key: "v", timeMs: 10, withCommandKey: true }),
    ).toEqual({ kind: "none" });
    expect(detector.feed({ key: "Enter", timeMs: 15 })).toEqual({
      kind: "none",
    });
  });

  it("takes a slower scanner when the gap is widened for that PC", () => {
    const slowGap = SCAN_MAX_KEY_GAP_MS + 40;
    const strict = createScanDetector();
    expect(feedKeys(strict, [..."MH-1", "Enter"], slowGap).at(-1)).toEqual({
      kind: "none",
    });
    const widened = createScanDetector({ maxKeyGapMs: 150 });
    expect(feedKeys(widened, [..."MH-1", "Enter"], slowGap).at(-1)).toEqual({
      kind: "scan",
      code: "MH-1",
    });
  });

  it("is ready for the next scan right after one", () => {
    const detector = createScanDetector();
    feedKeys(detector, [..."MH-1", "Enter"], 4);
    const second = feedKeys(detector, [..."R8-D-1", "Enter"], 4, 1030);
    expect(second.at(-1)).toEqual({ kind: "scan", code: "R8-D-1" });
  });
});

describe("scan codes", () => {
  const products = [
    { id: "a", productCode: "R10-D-1" },
    { id: "b", productCode: "mh-1" },
    { id: "c", productCode: "MH-1" },
    { id: "d", productCode: " VALVE-12 " },
  ];

  it("finds a product by its code", () => {
    expect(findProductByScanCode(products, "R10-D-1")?.id).toBe("a");
  });

  it("finds it with Caps Lock on, which flips the scanner's letters", () => {
    expect(findProductByScanCode(products, "r10-d-1")?.id).toBe("a");
  });

  it("prefers the code that matches letter for letter", () => {
    expect(findProductByScanCode(products, "MH-1")?.id).toBe("c");
    expect(findProductByScanCode(products, "mh-1")?.id).toBe("b");
  });

  it("ignores spaces around a code", () => {
    expect(findProductByScanCode(products, "VALVE-12")?.id).toBe("d");
    expect(findProductByScanCode(products, " R10-D-1 ")?.id).toBe("a");
  });

  it("answers null for a code that is not in the list", () => {
    expect(findProductByScanCode(products, "XK-99")).toBeNull();
    expect(findProductByScanCode(products, "   ")).toBeNull();
  });

  it("knows the New Walk-In Ticket barcode in either case", () => {
    expect(scanCommandFor(NEW_WALK_IN_TICKET_SCAN_CODE)).toBe(
      "new-walk-in-ticket",
    );
    expect(scanCommandFor("new-walk-in-ticket")).toBe("new-walk-in-ticket");
    expect(scanCommandFor("R10-D-1")).toBeNull();
  });
});
