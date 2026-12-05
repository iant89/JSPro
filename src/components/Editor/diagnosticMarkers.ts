import { EditorSelection, StateEffect, StateField, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, showTooltip, type DecorationSet, type Tooltip } from "@codemirror/view";
import type { Diagnostic, DiagnosticCategory } from "../../types/diagnostics";

/** One diagnostic as the editor draws it. Offsets are document positions. */
export interface DiagnosticMark {
  id: string;
  from: number;
  to: number;
  category: DiagnosticCategory;
  message: string;
  code?: string;
}

/** Marks for one file. Diagnostics without an exact range cannot be drawn and are skipped. */
export function marksForFile(items: readonly Diagnostic[], fileId: string): DiagnosticMark[] {
  const marks: DiagnosticMark[] = [];
  for (const d of items) {
    if (d.fileId !== fileId || d.startOffset === undefined || d.endOffset === undefined) continue;
    const mark: DiagnosticMark = { id: d.id, from: d.startOffset, to: d.endOffset, category: d.category, message: d.message };
    if (d.code !== undefined) mark.code = d.code;
    marks.push(mark);
  }
  return marks;
}

const setMarks = StateEffect.define<readonly DiagnosticMark[]>();
const setFocus = StateEffect.define<{ from: number; to: number } | null>();
/** Opens (position) or closes (null) the problem tooltip. */
const setTip = StateEffect.define<number | null>();

interface MarkerState {
  marks: readonly DiagnosticMark[];
  decorations: DecorationSet;
  focus: { from: number; to: number } | null;
  tip: number | null;
}

/** A zero-width or end-of-file range is widened to one character so that it can be seen and tapped. */
function visibleRange(mark: DiagnosticMark, length: number): { from: number; to: number } | null {
  if (length === 0) return null;
  let from = Math.max(0, Math.min(mark.from, length));
  let to = Math.max(from, Math.min(mark.to, length));
  if (to === from) {
    if (to < length) to += 1;
    else from -= 1;
  }
  return { from, to };
}

function buildDecorations(marks: readonly DiagnosticMark[], focus: MarkerState["focus"], length: number): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const mark of marks) {
    const r = visibleRange(mark, length);
    if (r === null) continue;
    ranges.push(Decoration.mark({ class: `cm-problem cm-problem-${mark.category}` }).range(r.from, r.to));
  }
  if (focus !== null && focus.to > focus.from && focus.to <= length) {
    ranges.push(Decoration.mark({ class: "cm-problem-focus" }).range(focus.from, focus.to));
  }
  return Decoration.set(ranges, true);
}

function marksAt(marks: readonly DiagnosticMark[], pos: number, length: number): DiagnosticMark[] {
  return marks.filter((m) => {
    const r = visibleRange(m, length);
    return r !== null && pos >= r.from && pos <= r.to;
  });
}

const SEVERITY_LABEL: Record<DiagnosticCategory, string> = { error: "Error", warning: "Warning", information: "Info" };

function tooltipFor(state: { marks: readonly DiagnosticMark[]; tip: number | null }, length: number): Tooltip | null {
  if (state.tip === null) return null;
  const at = marksAt(state.marks, state.tip, length);
  if (at.length === 0) return null;
  return {
    pos: state.tip,
    above: false,
    strictSide: false,
    create(view) {
      const dom = document.createElement("div");
      dom.className = "cm-problem-tooltip";
      dom.setAttribute("role", "dialog");
      dom.setAttribute("aria-label", "Problem details");
      for (const m of at) {
        const row = document.createElement("div");
        row.className = `cm-problem-tooltip-row cm-problem-tooltip-${m.category}`;
        const label = document.createElement("strong");
        label.textContent = `${SEVERITY_LABEL[m.category]}${m.code !== undefined ? ` ${m.code}` : ""}: `;
        row.append(label, document.createTextNode(m.message));
        dom.append(row);
      }
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cm-problem-tooltip-close";
      close.textContent = "Close";
      close.addEventListener("click", () => view.dispatch({ effects: setTip.of(null) }));
      dom.append(close);
      return { dom };
    },
  };
}

const markerField = StateField.define<MarkerState>({
  create: () => ({ marks: [], decorations: Decoration.none, focus: null, tip: null }),
  update(value, tr) {
    let { marks, focus, tip } = value;
    let changed = false;
    if (tr.docChanged) {
      marks = marks.map((m) => ({ ...m, from: tr.changes.mapPos(m.from, 1), to: tr.changes.mapPos(m.to, -1) }));
      // Typing dismisses the highlight and the tooltip: both describe text that just changed.
      focus = null;
      tip = null;
      changed = true;
    }
    for (const e of tr.effects) {
      if (e.is(setMarks)) {
        marks = e.value;
        changed = true;
      } else if (e.is(setFocus)) {
        focus = e.value;
        changed = true;
      } else if (e.is(setTip)) {
        tip = e.value;
        changed = true;
      }
    }
    if (!changed) return value;
    const length = tr.newDoc.length;
    return { marks, focus, tip, decorations: buildDecorations(marks, focus, length) };
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.decorations),
    showTooltip.compute([f], (state) => tooltipFor(state.field(f), state.doc.length)),
  ],
});

/**
 * Underlines each diagnostic and shows its message in a tooltip when the underlined text is tapped
 * (or clicked). Tapping elsewhere closes the tooltip. No hover is needed anywhere.
 */
export function diagnosticMarkers(): Extension {
  return [
    markerField,
    EditorView.domEventHandlers({
      click(event, view) {
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const { marks, tip } = view.state.field(markerField);
        const hit = marksAt(marks, pos, view.state.doc.length);
        const next = hit.length > 0 ? pos : null;
        if (next !== tip) view.dispatch({ effects: setTip.of(next) });
        return false;
      },
    }),
  ];
}

export function setDiagnosticMarks(marks: readonly DiagnosticMark[]): StateEffect<readonly DiagnosticMark[]> {
  return setMarks.of(marks);
}

/** Selects the range, scrolls it into view, highlights it, and opens its tooltip. Does not take focus (no keyboard pop-up on phones). */
export function revealDiagnosticRange(view: EditorView, from: number | null, to: number | null): void {
  const length = view.state.doc.length;
  if (from === null || to === null) return;
  const start = Math.max(0, Math.min(from, length));
  const end = Math.max(start, Math.min(to, length));
  view.dispatch({
    selection: EditorSelection.range(start, end),
    effects: [EditorView.scrollIntoView(start, { y: "center" }), setFocus.of({ from: start, to: end }), setTip.of(start)],
  });
}
