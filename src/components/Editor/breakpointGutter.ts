import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Transaction } from "@codemirror/state";
import { EditorView, gutter, GutterMarker, lineNumberMarkers, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { FileId } from "../../types/ids";

/** What the editor needs to keep breakpoints per file. `BreakpointManager` implements it. */
export interface BreakpointSink {
  /** 1-based lines that currently carry a breakpoint. */
  linesOf(fileId: FileId): readonly number[];
  /** Called with the file's complete list whenever editing or tapping changes it. */
  replace(fileId: FileId, lines: readonly number[]): void;
}

/** Class on the scroller while the gutter is expanded for touch (wide enough to tap a line number). */
export const GUTTER_EXPANDED_CLASS = "cm-bp-expanded";

/** A finger that moves farther than this between touching and lifting is scrolling, not tapping. */
export const TAP_SLOP_PX = 10;

class DotMarker extends GutterMarker {
  override toDOM(): Node {
    const dot = document.createElement("span");
    dot.className = "cm-breakpoint-dot";
    dot.setAttribute("aria-hidden", "true");
    dot.textContent = "●";
    return dot;
  }
}
const dotMarker = new DotMarker();

/** Adds a class to the line-number element of a line with a breakpoint (no `toDOM`, so the number stays). */
class NumberMarker extends GutterMarker {
  override elementClass = "cm-breakpoint-line";
}
const numberMarker = new NumberMarker();

interface BreakpointValue {
  /** Line-start offsets, ascending and unique. */
  positions: readonly number[];
  dots: RangeSet<GutterMarker>;
  numbers: RangeSet<GutterMarker>;
}

function build(positions: readonly number[]): BreakpointValue {
  return {
    positions,
    dots: RangeSet.of(positions.map((p) => dotMarker.range(p)), true),
    numbers: RangeSet.of(positions.map((p) => numberMarker.range(p)), true),
  };
}

/** Toggles the breakpoint on the line that contains this offset. */
const toggleAtEffect = StateEffect.define<number>({ map: (pos, changes) => changes.mapPos(pos) });
/** Replaces all breakpoints with these 1-based lines (lines past the end are dropped). */
const setLinesEffect = StateEffect.define<readonly number[]>();

export function setBreakpointLines(lines: readonly number[]): StateEffect<readonly number[]> {
  return setLinesEffect.of(lines);
}

function sorted(positions: Iterable<number>): number[] {
  return [...new Set(positions)].sort((a, b) => a - b);
}

function sameList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Moves breakpoints with their line through an edit. A breakpoint stays on its text (Enter in front
 * of it pushes it down) and is dropped when its line's text is deleted along with the line break.
 */
function mapPositions(positions: readonly number[], tr: Transaction): number[] {
  const before = tr.startState.doc;
  const after = tr.newDoc;
  const changed: Array<[number, number]> = [];
  tr.changes.iterChangedRanges((fromA, toA) => changed.push([fromA, toA]));
  const out: number[] = [];
  for (const pos of positions) {
    const line = before.lineAt(pos);
    const removed = changed.some(([a, b]) => a <= line.from && b >= line.to && (a < line.from || b > line.to));
    if (removed) continue;
    out.push(after.lineAt(tr.changes.mapPos(pos, 1)).from);
  }
  return sorted(out);
}

const breakpointField = StateField.define<BreakpointValue>({
  create: () => build([]),
  update(value, tr) {
    let positions = tr.docChanged ? mapPositions(value.positions, tr) : value.positions;
    for (const effect of tr.effects) {
      if (effect.is(setLinesEffect)) {
        const doc = tr.newDoc;
        positions = sorted(effect.value.filter((n) => Number.isInteger(n) && n >= 1 && n <= doc.lines).map((n) => doc.line(n).from));
      } else if (effect.is(toggleAtEffect)) {
        const from = tr.newDoc.lineAt(Math.max(0, Math.min(effect.value, tr.newDoc.length))).from;
        positions = positions.includes(from) ? positions.filter((p) => p !== from) : sorted([...positions, from]);
      }
    }
    return sameList(positions, value.positions) ? value : build(positions);
  },
  provide: (f) => [
    gutter({
      class: "cm-breakpoint-gutter",
      markers: (view) => view.state.field(f).dots,
      initialSpacer: () => dotMarker,
    }),
    lineNumberMarkers.from(f, (v) => v.numbers),
  ],
});

/** 1-based lines with a breakpoint, ascending. */
export function breakpointLines(state: EditorState): number[] {
  return state.field(breakpointField).positions.map((p) => state.doc.lineAt(p).number);
}

/** True when this update added, removed or moved a breakpoint. */
export function breakpointsChanged(update: ViewUpdate): boolean {
  return update.state.field(breakpointField) !== update.startState.field(breakpointField);
}

/** Toggles a breakpoint on a 1-based line. Returns false for a line the document does not have. */
export function toggleBreakpointOnLine(view: EditorView, lineNumber: number): boolean {
  if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > view.state.doc.lines) return false;
  view.dispatch({ effects: toggleAtEffect.of(view.state.doc.line(lineNumber).from) });
  return true;
}

/** Toggles a breakpoint on the line holding the cursor and returns that line. */
export function toggleBreakpointAtCursor(view: EditorView): number {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  view.dispatch({ effects: toggleAtEffect.of(line.from) });
  return line.number;
}

/** The 1-based line under a screen y, or null for the empty area below the last line. */
function lineAtClientY(view: EditorView, clientY: number): number | null {
  const height = clientY - view.documentTop;
  if (height < 0 || height > view.contentHeight) return null;
  return view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number;
}

interface Press {
  pointerId: number;
  x: number;
  y: number;
  touch: boolean;
  /** The press started on the line numbers or the breakpoint column. */
  inGutter: boolean;
  /** A second finger came down (pinch or two-finger scroll): never a tap. */
  cancelled: boolean;
}

/**
 * Pointer handling for the breakpoint gutter.
 * Mouse and pen: a click on a line number or the breakpoint column toggles that line.
 * Touch: a tap on the gutter expands it; while expanded a tap on a line number toggles; a tap anywhere
 * else collapses it. A touch that moves (scrolling) changes nothing. No handler calls `preventDefault`,
 * so iOS still delivers clicks and lets the page scroll.
 */
const breakpointGestures = ViewPlugin.fromClass(
  class {
    private press: Press | null = null;
    private expanded = false;
    private readonly doc: Document;

    constructor(private readonly view: EditorView) {
      this.doc = view.dom.ownerDocument;
      this.doc.addEventListener("pointerdown", this.onDown, true);
      this.doc.addEventListener("pointerup", this.onUp, true);
      this.doc.addEventListener("pointercancel", this.onCancel, true);
    }

    destroy(): void {
      this.doc.removeEventListener("pointerdown", this.onDown, true);
      this.doc.removeEventListener("pointerup", this.onUp, true);
      this.doc.removeEventListener("pointercancel", this.onCancel, true);
      this.setExpanded(false);
    }

    private readonly onDown = (event: PointerEvent): void => {
      if (this.press !== null && this.press.pointerId !== event.pointerId) {
        this.press.cancelled = true;
        return;
      }
      const touch = event.pointerType === "touch";
      if (!touch && event.button !== 0) return;
      this.press = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        touch,
        inGutter: this.inClickableGutter(event.target),
        cancelled: false,
      };
    };

    private readonly onCancel = (event: PointerEvent): void => {
      if (this.press?.pointerId === event.pointerId) this.press = null;
    };

    private readonly onUp = (event: PointerEvent): void => {
      const press = this.press;
      if (press === null || press.pointerId !== event.pointerId) return;
      this.press = null;
      if (press.cancelled || Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX) return;
      if (press.inGutter) {
        if (press.touch && !this.expanded) this.setExpanded(true);
        else this.toggleAt(press.y);
      } else if (press.touch && this.expanded) {
        this.setExpanded(false);
      }
    };

    private inClickableGutter(target: EventTarget | null): boolean {
      if (!(target instanceof Element) || !this.view.dom.contains(target)) return false;
      return target.closest(".cm-breakpoint-gutter, .cm-lineNumbers") !== null;
    }

    private toggleAt(clientY: number): void {
      const line = lineAtClientY(this.view, clientY);
      if (line !== null) toggleBreakpointOnLine(this.view, line);
    }

    private setExpanded(on: boolean): void {
      if (this.expanded === on) return;
      this.expanded = on;
      this.view.scrollDOM.classList.toggle(GUTTER_EXPANDED_CLASS, on);
      this.view.requestMeasure();
    }
  },
);

/** Breakpoint state, gutter column, line-number styling and gestures. Register before `lineNumbers()`. */
export function breakpointExtensions(): Extension {
  return [breakpointField, breakpointGestures];
}
