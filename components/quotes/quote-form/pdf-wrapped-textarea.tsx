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
import { loadQuoteTextMeasures } from "@/lib/quote-text-measure";
import {
  carrySoftBreaks,
  displayIndexToTyped,
  layoutWrappedText,
  typedIndexToDisplay,
  typedTextFromDisplay,
  type MarkedTextMeasure,
  type TextMeasure,
} from "@/lib/quote-text-wrap";
import {
  MARK_BOLD,
  MARK_UNDERLINE,
  marksAfterEdit,
  marksFor,
  marksOfRange,
  sameMarks,
  toggleMarkInRange,
  typingMarksAt,
  type TextMarks,
} from "@/lib/text-marks";

/**
 * The quote PDF's font measures, regular and bold, once their tables have
 * loaded (null until then, and for good if they cannot be loaded).
 */
export function useQuoteTextMeasures(): MarkedTextMeasure | null {
  const [measures, setMeasures] = useState<MarkedTextMeasure | null>(null);
  useEffect(() => {
    let live = true;
    loadQuoteTextMeasures()
      .then((loaded) => {
        if (live) {
          setMeasures(loaded);
        }
      })
      .catch(() => {
        // Without the measures the box wraps as any text box does.
      });
    return () => {
      live = false;
    };
  }, []);
  return measures;
}

/** What a B or U button calls on the box that has the caret. */
export type TextMarkHandle = { toggle: (mark: number) => void };

/**
 * Bold and underline for a box. A text box cannot show them itself, so the
 * box draws its text a second time, with the marks, on top of its own
 * (which goes see-through). Bold is drawn as a thickened letter, not in the
 * bold font: the letters must stay as wide as the ones the caret moves
 * through. The line ends still allow for the PDF's wider bold letters.
 */
export type TextMarkFormatting = {
  /** One mark per character of `value`; none when left out. */
  marks: TextMarks | undefined;
  boldMeasure: TextMeasure | null;
  /**
   * Called while the box has the caret, with the marks in effect there (of
   * the picked text, or of what would be typed next), and with null when it
   * loses the caret.
   */
  onActive: (handle: TextMarkHandle | null, marks: number) => void;
};

type Snapshot = { value: string; marks: number[]; caret: number };

/** The on-screen look of a marked stretch. */
function markStyle(marks: number): CSSProperties | undefined {
  if (!marks) {
    return undefined;
  }
  return {
    ...(marks & MARK_BOLD
      ? { WebkitTextStroke: "0.04em currentColor" }
      : null),
    ...(marks & MARK_UNDERLINE
      ? {
          textDecorationLine: "underline",
          textDecorationThickness: "0.08em",
          textUnderlineOffset: "0.14em",
        }
      : null),
  };
}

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
  /** `marks` are the text's marks after the change (see `formatting`). */
  onChange: (value: string, marks: number[]) => void;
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
  /** Given when parts of the text can be made bold or underlined. */
  formatting?: TextMarkFormatting;
};

/**
 * A text box that ends each line exactly where the quote PDF ends it.
 *
 * The box does no wrapping of its own. It shows the typed text with a line
 * break wherever the PDF's wrap routine starts a new line (the same routine
 * and font measurements the PDF fill uses), and takes those breaks out again
 * before handing the text back, so what is stored is only what was typed.
 *
 * With `formatting`, Ctrl+B and Ctrl+U (or a button, through the handle)
 * make the picked text bold or underlined; with nothing picked they switch
 * the mark on or off for what is typed next.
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
  formatting,
}: PdfWrappedTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const typedMarks = formatting?.marks;
  const boldMeasure = formatting?.boldMeasure ?? null;
  const marks = useMemo(() => marksFor(value, typedMarks), [value, typedMarks]);
  const layout = useMemo(
    () =>
      layoutWrappedText(
        value,
        measure,
        maxWidth,
        boldMeasure ? { marks, boldMeasure } : null,
      ),
    [value, measure, maxWidth, marks, boldMeasure],
  );
  // Bold or underline switched on or off with nothing picked: the marks of
  // what is typed next, for as long as the caret stays where it is.
  const typingMarks = useRef<{ at: number; marks: number } | null>(null);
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

  // The buttons keep one handle; it always reaches the latest render.
  const latest = useRef<{
    toggleMark: (mark: number) => void;
    reportActive: () => void;
  } | null>(null);
  const handle = useMemo<TextMarkHandle>(
    () => ({ toggle: (mark) => latest.current?.toggleMark(mark) }),
    [],
  );

  function selectedTypedRange(element: HTMLTextAreaElement) {
    return {
      start: displayIndexToTyped(layout.soft, element.selectionStart),
      end: displayIndexToTyped(layout.soft, element.selectionEnd),
    };
  }

  /** Tells the buttons which marks are in effect where the caret is. */
  function reportActive() {
    const element = ref.current;
    if (!formatting || !element || document.activeElement !== element) {
      return;
    }
    const { start, end } = selectedTypedRange(element);
    const waiting = typingMarks.current;
    formatting.onActive(
      handle,
      start !== end
        ? marksOfRange(value, marks, start, end)
        : waiting && waiting.at === start
          ? waiting.marks
          : typingMarksAt(marks, start),
    );
  }

  function toggleMark(mark: number) {
    const element = ref.current;
    if (!formatting || !element) {
      return;
    }
    const { start, end } = selectedTypedRange(element);
    if (start === end) {
      const waiting = typingMarks.current;
      const current =
        waiting && waiting.at === start
          ? waiting.marks
          : typingMarksAt(marks, start);
      typingMarks.current = { at: start, marks: current ^ mark };
      reportActive();
      return;
    }
    commit(value, toggleMarkInRange(value, marks, start, end, mark), {
      start,
      end,
    });
  }

  useLayoutEffect(() => {
    latest.current = { toggleMark, reportActive };
  });
  // After a change: the marks at the caret may be other ones now.
  useLayoutEffect(() => {
    latest.current?.reportActive();
  }, [layout, marks, caretTick]);

  function commit(
    next: string,
    nextMarks: number[],
    caret: { start: number; end: number },
    typing = false,
  ) {
    const now = Date.now();
    const log = history.current;
    const textChanged = next !== value;
    const changed = textChanged || !sameMarks(nextMarks, marks);
    const grouped = typing && now - log.lastTypedAt < UNDO_GROUP_MS;
    if (!grouped && changed) {
      log.undo.push({
        value,
        marks,
        // A change of marks alone leaves the caret where it is.
        caret: textChanged ? caretAfterChange(next, value) : caret.end,
      });
      if (log.undo.length > UNDO_LIMIT) {
        log.undo.shift();
      }
    }
    if (changed) {
      log.redo = [];
    }
    log.lastTypedAt = typing ? now : 0;
    if (textChanged) {
      typingMarks.current = null;
    }
    pendingCaret.current = caret;
    restoreCaretSoon();
    if (changed) {
      onChange(next, nextMarks);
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
    to.push({
      value,
      marks,
      caret:
        snapshot.value === value
          ? snapshot.caret
          : caretAfterChange(snapshot.value, value),
    });
    log.lastTypedAt = 0;
    typingMarks.current = null;
    pendingCaret.current = { start: snapshot.caret, end: snapshot.caret };
    restoreCaretSoon();
    onChange(snapshot.value, snapshot.marks);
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
    // What was typed takes the marks switched on for it, if the caret is
    // still where they were switched.
    const waiting = typingMarks.current;
    const typedLength = typed.length - value.length;
    const nextMarks = marksAfterEdit(
      value,
      marks,
      typed,
      end,
      waiting && typedLength > 0 && waiting.at === end - typedLength
        ? waiting.marks
        : undefined,
    );
    commit(typed, nextMarks, { start, end }, inputType === "insertText");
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
    const next = value.slice(0, start) + value.slice(end);
    commit(next, marksAfterEdit(value, marks, next, start), {
      start,
      end: start,
    });
  }

  function handleSelect(event: React.SyntheticEvent<HTMLTextAreaElement>) {
    const waiting = typingMarks.current;
    if (waiting) {
      const { start, end } = selectedTypedRange(event.currentTarget);
      if (start !== end || start !== waiting.at) {
        typingMarks.current = null;
      }
    }
    reportActive();
  }

  function handleBlur() {
    typingMarks.current = null;
    formatting?.onActive(null, 0);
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
    } else if (formatting && !event.shiftKey && (key === "b" || key === "u")) {
      event.preventDefault();
      toggleMark(key === "b" ? MARK_BOLD : MARK_UNDERLINE);
    }
  }

  // Until the measure loads the box wraps as any text box does.
  const whiteSpace = measure ? "pre" : "pre-wrap";
  const textarea = (
    <textarea
      ref={ref}
      value={layout.display}
      onChange={handleChange}
      onCopy={handleCopy}
      onCut={handleCut}
      onKeyDown={handleKeyDown}
      onSelect={formatting ? handleSelect : undefined}
      onFocus={formatting ? reportActive : undefined}
      onBlur={formatting ? handleBlur : undefined}
      rows={Math.max(minRows, layout.lineCount)}
      wrap={measure ? "off" : "soft"}
      spellCheck={false}
      placeholder={placeholder}
      aria-label={ariaLabel}
      data-pdf-lines={layout.lineCount}
      className={formatting ? `${className ?? ""} marked-text-box block w-full` : className}
      style={{
        whiteSpace,
        overflow: "hidden",
        resize: "none",
        ...style,
        ...(formatting ? { color: "transparent", caretColor: "black" } : null),
      }}
    />
  );
  if (!formatting) {
    return textarea;
  }

  // The same text once more, with its marks, exactly over the box's own.
  const shown: Array<{ text: string; marks: number }> = [];
  let typedIndex = 0;
  for (let index = 0; index < layout.display.length; index += 1) {
    const char = layout.display[index]!;
    // A break the wrap added between two characters stands for none.
    const added = layout.soft[index] === "";
    const entry = added || char === "\n" ? 0 : (marks[typedIndex] ?? 0);
    if (!added) {
      typedIndex += 1;
    }
    const last = shown[shown.length - 1];
    if (last && last.marks === entry) {
      last.text += char;
    } else {
      shown.push({ text: char, marks: entry });
    }
  }

  return (
    <span className="relative block min-w-0 flex-1 self-start">
      {textarea}
      <span
        aria-hidden="true"
        data-marked-text
        className="pointer-events-none absolute inset-0 block text-black"
        style={{
          whiteSpace,
          overflowWrap: measure ? undefined : "break-word",
          overflow: "hidden",
          ...style,
        }}
      >
        {shown.map((piece, index) => (
          <span
            key={index}
            data-marks={piece.marks || undefined}
            style={markStyle(piece.marks)}
          >
            {piece.text}
          </span>
        ))}
      </span>
    </span>
  );
}
