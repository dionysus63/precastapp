/**
 * Keeps a scan out of whatever box the cursor is in.
 *
 * The scanner types like a keyboard, so its first characters land in the
 * focused field before anyone can know they are a scan. The listener takes a
 * picture of that field when a possible scan starts and puts the picture back
 * once the scan is confirmed. Typing by hand is never held back or undone.
 */

type TextField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type FieldSnapshot = {
  element: TextField;
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
};

/** Input types that take no typed text: a key press there changes nothing. */
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** The focused element when typing would change its value, else null. */
export function focusedTextField(): TextField | null {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) {
    return active;
  }
  if (active instanceof HTMLInputElement) {
    return NON_TEXT_INPUT_TYPES.has(active.type) ? null : active;
  }
  return null;
}

function readSelection(element: TextField): [number | null, number | null] {
  if (element instanceof HTMLSelectElement) {
    return [null, null];
  }
  try {
    // Number inputs answer null here.
    return [element.selectionStart, element.selectionEnd];
  } catch {
    return [null, null];
  }
}

export function snapshotFocusedField(): FieldSnapshot | null {
  const element = focusedTextField();
  if (!element) {
    return null;
  }
  const [selectionStart, selectionEnd] = readSelection(element);
  return { element, value: element.value, selectionStart, selectionEnd };
}

function nativeValueSetter(element: TextField) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  return Object.getOwnPropertyDescriptor(prototype, "value")?.set;
}

/**
 * Put a field back the way the snapshot found it and tell React about it.
 * React only hears of a value set from outside when it goes through the
 * element's own setter and an input event follows.
 */
export function restoreFieldSnapshot(snapshot: FieldSnapshot): void {
  const { element } = snapshot;
  if (!element.isConnected) {
    return;
  }
  // A number box holding leftovers the browser calls invalid ("-1-") reports
  // an empty value, so comparing values is not enough there: always write.
  const mustWrite =
    element.value !== snapshot.value ||
    (element instanceof HTMLInputElement && element.type === "number");
  if (mustWrite) {
    const setValue = nativeValueSetter(element);
    if (setValue) {
      setValue.call(element, snapshot.value);
    } else {
      element.value = snapshot.value;
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
    if (element instanceof HTMLSelectElement) {
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  if (
    !(element instanceof HTMLSelectElement) &&
    snapshot.selectionStart != null &&
    snapshot.selectionEnd != null
  ) {
    try {
      element.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
    } catch {
      // Some input types have no caret to place.
    }
  }
}
