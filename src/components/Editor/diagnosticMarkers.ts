import { EditorSelection, RangeSet, StateEffect, type Text, StateField, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutter, showTooltip, type DecorationSet, type Tooltip } from "@codemirror/view";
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

/** Where a 1-based line/column lies in `doc`, clamped. CodeMirror counts every line break as one character. */
export function positionOf(doc: Text, line: number, column: number): number {
  const l = doc.line(Math.max(1, Math.min(line, doc.lines)));
  return Math.min(l.to, l.from + Math.max(0, column - 1));
}

/** A diagnostic's range in `doc`. Line/column win: stored offsets count CRLF as two characters. Offsets are a fallback. */
export function rangeInDoc(
  doc: Text,
  r: { startOffset?: number | null; endOffset?: number | null; startLine?: number | null; startColumn?: number | null; endLine?: number | null; endColumn?: number | null },
): { from: number; to: number } | null {
  if (r.startLine != null && r.startColumn != null && r.endLine != null && r.endColumn != null) {
    const from = positionOf(doc, r.startLine, r.startColumn);
    return { from, to: Math.max(from, positionOf(doc, r.endLine, r.endColumn)) };
  }
  if (r.startOffset != null && r.endOffset != null) return { from: r.startOffset, to: r.endOffset };
  return null;
}

/** False when the target points past the end of `doc`: the file changed since it was recorded, so jumping would land somewhere wrong. */
export function locationExistsInDoc(doc: Text, r: Parameters<typeof rangeInDoc>[1]): boolean {
  if (r.startLine != null) return r.startLine >= 1 && r.startLine <= doc.lines;
  if (r.startOffset != null) return r.startOffset >= 0 && r.startOffset <= doc.length;
  return false;
}

/** Marks for one file. Diagnostics without an exact range cannot be drawn and are skipped. */
export function marksForFile(items: readonly Diagnostic[], fileId: string, doc: Text): DiagnosticMark[] {
  const marks: DiagnosticMark[] = [];
  for (const d of items) {
    if (d.fileId !== fileId) continue;
    const range = rangeInDoc(doc, d);
    if (range === null) continue;
    const mark: DiagnosticMark = { id: d.id, from: range.from, to: range.to, category: d.category, message: d.message };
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

/** Higher wins when several problems share a line. */
const SEVERITY_RANK: Record<DiagnosticCategory, number> = { error: 2, warning: 1, information: 0 };

class ProblemGutterMarker extends GutterMarker {
  constructor(readonly category: DiagnosticCategory, readonly count: number) {
    super();
  }
  override eq(other: GutterMarker): boolean {
    return other instanceof ProblemGutterMarker && other.category === this.category && other.count === this.count;
  }
  override toDOM(): Node {
    const el = document.createElement("span");
    el.className = `cm-problem-marker cm-problem-marker-${this.category}`;
    el.textContent = this.category === "error" ? "\u25CF" : this.category === "warning" ? "\u25B2" : "\u25C6";
    el.setAttribute("role", "img");
    el.setAttribute(
      "aria-label",
      `${this.count} ${SEVERITY_LABEL[this.category].toLowerCase()}${this.count === 1 ? "" : "s"} on this line`,
    );
    return el;
  }
}

/** Reserves the column's width so it does not jump when the first problem appears. */
class ProblemGutterSpacer extends GutterMarker {
  override toDOM(): Node {
    const el = document.createElement("span");
    el.className = "cm-problem-marker";
    el.textContent = "\u25CF";
    return el;
  }
}

/** One gutter marker per line that holds a problem: the most severe category on that line. Shapes differ so colour is not the only cue. */
export function gutterMarkersFor(marks: readonly DiagnosticMark[], doc: Text): RangeSet<GutterMarker> {
  const byLine = new Map<number, { category: DiagnosticCategory; count: number }>();
  for (const m of marks) {
    const line = doc.lineAt(Math.max(0, Math.min(m.from, doc.length))).from;
    const cur = byLine.get(line);
    if (cur === undefined) byLine.set(line, { category: m.category, count: 1 });
    else {
      cur.count += 1;
      if (SEVERITY_RANK[m.category] > SEVERITY_RANK[cur.category]) cur.category = m.category;
    }
  }
  const ranges = [...byLine.entries()].map(([from, v]) => new ProblemGutterMarker(v.category, v.count).range(from));
  return RangeSet.of(ranges, true);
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
    } else if (tr.selection !== undefined && focus !== null && !tr.effects.some((e) => e.is(setFocus))) {
      // Moving the cursor or selection away from the revealed range ends the short-lived highlight. A tap inside it
      // keeps it: rebuilding the decorations between mousedown and mouseup would swallow the click that opens the tooltip.
      const head = tr.selection.main.head;
      if (head < focus.from || head > focus.to) {
        focus = null;
        changed = true;
      }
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
    gutter({
      class: "cm-problem-gutter",
      markers: (view) => gutterMarkersFor(view.state.field(f).marks, view.state.doc),
      initialSpacer: () => new ProblemGutterSpacer(),
      domEventHandlers: {
        // A tap on the marker opens the same tooltip as a tap on the underlined text.
        click(view, line) {
          const { marks, tip } = view.state.field(f);
          const onLine = marks.filter((m) => view.state.doc.lineAt(Math.min(m.from, view.state.doc.length)).from === line.from);
          if (onLine.length === 0) return false;
          const first = onLine.reduce((a, b) => (b.from < a.from ? b : a));
          const pos = visibleRange(first, view.state.doc.length)?.from ?? first.from;
          view.dispatch({ effects: setTip.of(tip === pos ? null : pos) });
          return true;
        },
      },
    }),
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
export function revealDiagnosticRange(view: EditorView, target: Parameters<typeof rangeInDoc>[1]): boolean {
  const length = view.state.doc.length;
  const range = locationExistsInDoc(view.state.doc, target) ? rangeInDoc(view.state.doc, target) : null;
  if (range === null) return false;
  const start = Math.max(0, Math.min(range.from, length));
  const end = Math.max(start, Math.min(range.to, length));
  view.dispatch({
    selection: EditorSelection.range(start, end),
    effects: [EditorView.scrollIntoView(start, { y: "center" }), setFocus.of({ from: start, to: end }), setTip.of(start)],
  });
  return true;
}
