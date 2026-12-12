/**
 * Hands scans from the app-wide listener (components/scanner) to the screen
 * that wants them. A screen registers while it is open (the walk-in ticket
 * editor does); with nothing registered a product scan has nowhere to go and
 * the listener says so.
 *
 * Client-only module state, like lib/unsaved-changes.ts: one browser tab =
 * one page = one registry.
 */

export type ScanConsumer = {
  /** A barcode that is not a command was scanned: a product code, or one the
   * screen does not know. */
  onCode: (code: string) => void;
  /**
   * A command barcode wants to open another page. Return true when this
   * screen takes care of it itself (it has unsaved changes and asks first);
   * false lets the listener go there.
   */
  onLeaveRequest?: (href: string) => boolean;
};

const consumers: ScanConsumer[] = [];

export function registerScanConsumer(consumer: ScanConsumer): () => void {
  consumers.push(consumer);
  return () => {
    const index = consumers.indexOf(consumer);
    if (index >= 0) {
      consumers.splice(index, 1);
    }
  };
}

/** The screen opened last that takes scans, if any. */
export function currentScanConsumer(): ScanConsumer | null {
  return consumers[consumers.length - 1] ?? null;
}
