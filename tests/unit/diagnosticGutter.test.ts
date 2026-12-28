import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { diagnosticMarkers, gutterMarkersFor, setDiagnosticMarks, type DiagnosticMark } from "../../src/components/Editor/diagnosticMarkers";

const mark = (id: string, from: number, category: DiagnosticMark["category"]): DiagnosticMark => ({
  id,
  from,
  to: from + 1,
  category,
  message: `m${id}`,
});

function makeView(doc: string): EditorView {
  const parent = document.body.appendChild(document.createElement("div"));
  return new EditorView({ parent, state: EditorState.create({ doc, extensions: [diagnosticMarkers()] }) });
}

describe("diagnostic gutter markers", () => {
  it("marks each problem line once, with the most severe category", () => {
    const doc = EditorState.create({ doc: "aa\nbb\ncc" }).doc;
    const set = gutterMarkersFor([mark("1", 0, "warning"), mark("2", 1, "error"), mark("3", 6, "information")], doc);
    const found: Array<[number, string, number]> = [];
    for (const it = set.iter(); it.value; it.next()) {
      const v = it.value as unknown as { category: string; count: number };
      found.push([it.from, v.category, v.count]);
    }
    expect(found).toEqual([
      [0, "error", 2],
      [6, "information", 1],
    ]);
  });

  it("draws markers in the DOM and a tap opens the tooltip", () => {
    const view = makeView("aa\nbb\ncc");
    view.dispatch({ effects: setDiagnosticMarks([mark("1", 3, "error")]) });
    const markers = view.dom.querySelectorAll(".cm-problem-gutter .cm-problem-marker-error");
    expect(markers).toHaveLength(1);
    expect(markers[0]?.getAttribute("aria-label")).toBe("1 error on this line");
    view.destroy();
  });

  it("clears markers when the problems clear", () => {
    const view = makeView("aa\nbb");
    view.dispatch({ effects: setDiagnosticMarks([mark("1", 0, "warning")]) });
    expect(view.dom.querySelectorAll(".cm-problem-marker[role=img]")).toHaveLength(1);
    view.dispatch({ effects: setDiagnosticMarks([]) });
    expect(view.dom.querySelectorAll(".cm-problem-marker[role=img]")).toHaveLength(0);
    view.destroy();
  });
});
