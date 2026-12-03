"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { loadQuoteTextMeasure } from "@/lib/quote-text-measure";
import {
  carrySoftBreaks,
  displayIndexToTyped,
  layoutWrappedText,
  typedIndexToDisplay,
  typedTextFromDisplay,
  type TextMeasure,
} from "@/lib/quote-text-wrap";

/**
 * The quote PDF's font measure, once its tables have loaded (null until
 * then, and for good if they cannot be loaded).
 */
export function useQuoteTextMeasure(): TextMeasure | null {
  const [measure, setMeasure] = useState<TextMeasure | null>(null);
  useEffect(() => {
    let live = true;
    loadQuoteTextMeasure()
      .then((loaded) => {
        if (live) {
          setMeasure(() => loaded);
        }
      })
      .catch(() => {
        // Without the measure the box wraps as any text box does.
      });
    return () => {
      live = false;
    };
  }, []);
  return measure;
}

type Snapshot = { value: string; caret: number };

/** Typing within this long of the last keystroke is one step of Ctrl+Z. */
const UNDO_GROUP_MS = 700;
const UNDO_LIMIT = 200;

/** Where the caret sits after `from` became `to`: behind what changed. */
function caretAfterChange(from: string, to: string): number {
  let suffix = 0;
  while (
    suffix < Math.min(from.length, to.length) &&
    from[from.length - 1 - suffix] === to[to.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return to.length - suffix;
}

type PdfWrappedTextareaProps = {
  /** The text as typed: only the line breaks the user put in. */
  value: string;
  onChange: (value: string) => void;
  measure: TextMeasure | null;
  /** Room for a line in the PDF cell, in points. */
  maxWidth: number;
  /** One paragraph only (an item number): Enter does nothing. */
  singleParagraph?: boolean;
  minRows?: number;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  style?: CSSProperties;
};

/**
 * A text box that ends each line exactly where the quote PDF ends it.
 *
 * The box does no wrapping of its own. It shows the typed text with a line
 * break wherever the PDF's wrap routine starts a new line (the same routine
 * and font measurements the PDF fill uses), and takes those breaks out again
 * before handing the text back, so what is stored is only what was typed.
 */
export function PdfWrappedTextarea({
  value,
  onChange,
  measure,
  maxWidth,
  singleParagraph = false,
  minRows = 1,
  placeholder,
  ariaLabel,
  className,
  style,
}: PdfWrappedTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const layout = useMemo(
    () => layoutWrappedText(value, measure, maxWidth),
    [value, measure, maxWidth],
  );
  // The caret to put back (as typed-text positions) after the next render.
  const pendingCaret = useRef<{ start: number; end: number } | null>(null);
  const [caretTick, restoreCaretSoon] = useReducer(
    (tick: number) => tick + 1,
    0,
  );
  // The box rewrites its own text when the wrap moves, which empties the
  // browser's undo memory, so it keeps its own.
  const history = useRef<{
    undo: Snapshot[];
    redo: Snapshot[];
    lastTypedAt: number;
  }>({ undo: [], redo: [], lastTypedAt: 0 });

  useLayoutEffect(() => {
    const element = ref.current;
    const caret = pendingCaret.current;
    pendingCaret.current = null;
    if (!element || !caret || document.activeElement !== element) {
      return;
    }
    const start = typedIndexToDisplay(layout.display, layout.soft, caret.start);
    const end =
      caret.end === caret.start
        ? start
        : typedIndexToDisplay(layout.display, layout.soft, caret.end);
    if (element.selectionStart !== start || element.selectionEnd !== end) {
      element.setSelectionRange(start, end);
    }
  }, [layout, caretTick]);

  function commit(
    next: string,
    caret: { start: number; end: number },
    typing = false,
  ) {
    const now = Date.now();
    const log = history.current;
    const grouped = typing && now - log.lastTypedAt < UNDO_GROUP_MS;
    if (!grouped && next !== value) {
      log.undo.push({ value, caret: caretAfterChange(next, value) });
      if (log.undo.length > UNDO_LIMIT) {
        log.undo.shift();
      }
    }
    if (next !== value) {
      log.redo = [];
    }
    log.lastTypedAt = typing ? now : 0;
    pendingCaret.current = caret;
    restoreCaretSoon();
    if (next !== value) {
      onChange(next);
    }
  }

  function stepHistory(direction: "undo" | "redo") {
    const log = history.current;
    const from = direction === "undo" ? log.undo : log.redo;
    const to = direction === "undo" ? log.redo : log.undo;
    const snapshot = from.pop();
    if (!snapshot) {
      return;
    }
    to.push({ value, caret: caretAfterChange(snapshot.value, value) });
    log.lastTypedAt = 0;
    pendingCaret.current = { start: snapshot.caret, end: snapshot.caret };
    restoreCaretSoon();
    onChange(snapshot.value);
  }

  function handleChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    const element = event.currentTarget;
    const nextDisplay = element.value.replace(/\r\n?/g, "\n");
    const soft = carrySoftBreaks(layout.display, layout.soft, nextDisplay);
    let typed = typedTextFromDisplay(nextDisplay, soft);
    let start = displayIndexToTyped(soft, element.selectionStart);
    let end = displayIndexToTyped(soft, element.selectionEnd);
    const inputType = (event.nativeEvent as InputEvent).inputType ?? "";

    // Backspace or Delete landed on a break the wrap added between two
    // characters: nothing typed went away, so take the neighbor instead, as
    // a box that wraps by itself would.
    if (typed === value && nextDisplay.length === layout.display.length - 1) {
      let removedAt = 0;
      while (
        removedAt < nextDisplay.length &&
        nextDisplay[removedAt] === layout.display[removedAt]
      ) {
        removedAt += 1;
      }
      if (layout.soft[removedAt] === "") {
        const at = displayIndexToTyped(layout.soft, removedAt);
        if (inputType === "deleteContentForward") {
          typed = value.slice(0, at) + value.slice(at + 1);
          start = end = at;
        } else if (at > 0) {
          typed = value.slice(0, at - 1) + value.slice(at);
          start = end = at - 1;
        }
      }
    }

    if (singleParagraph) {
      typed = typed.replace(/\n/g, " ");
    }
    commit(typed, { start, end }, inputType === "insertText");
  }

  function selectedTypedRange(element: HTMLTextAreaElement) {
    return {
      start: displayIndexToTyped(layout.soft, element.selectionStart),
      end: displayIndexToTyped(layout.soft, element.selectionEnd),
    };
  }

  // Copy and cut hand over the text as typed, without the wrap's line breaks.
  function handleCopy(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const { start, end } = selectedTypedRange(event.currentTarget);
    if (start === end) {
      return;
    }
    event.clipboardData.setData("text/plain", value.slice(start, end));
    event.preventDefault();
  }

  function handleCut(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const { start, end } = selectedTypedRange(event.currentTarget);
    if (start === end) {
      return;
    }
    event.clipboardData.setData("text/plain", value.slice(start, end));
    event.preventDefault();
    commit(value.slice(0, start) + value.slice(end), { start, end: start });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (singleParagraph && event.key === "Enter") {
      event.preventDefault();
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "z") {
      event.preventDefault();
      stepHistory(event.shiftKey ? "redo" : "undo");
    } else if (key === "y") {
      event.preventDefault();
      stepHistory("redo");
    }
  }

  return (
    <textarea
      ref={ref}
      value={layout.display}
      onChange={handleChange}
      onCopy={handleCopy}
      onCut={handleCut}
      onKeyDown={handleKeyDown}
      rows={Math.max(minRows, layout.lineCount)}
      wrap={measure ? "off" : "soft"}
      spellCheck={false}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-pdf-lines={layout.lineCount}
      className={className}
      style={{
        // Until the measure loads the box wraps as any text box does.
        whiteSpace: measure ? "pre" : "pre-wrap",
        overflow: "hidden",
        resize: "none",
        ...style,
      }}
    />
  );
}
