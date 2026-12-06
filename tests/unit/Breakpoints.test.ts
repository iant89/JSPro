import { afterEach, describe, expect, it, vi } from "vitest";
import { breakpointLines, GUTTER_EXPANDED_CLASS, TAP_SLOP_PX } from "../../src/components/Editor/breakpointGutter";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { asFileId, type FileId } from "../../src/types/ids";

const A = asFileId("a");
const B = asFileId("b");
const options = { tabSize: 2, lineWrapping: false, fontFamily: "monospace" };
const SOURCE = "one\ntwo\nthree\nfour\nfive";

function make(initial: Record<string, number[]> = {}) {
  const saved = new Map<FileId, number[]>(Object.entries(initial).map(([k, v]) => [asFileId(k), v]));
  const replaced: Array<[string, number[]]> = [];
  const sink = {
    linesOf: (id: FileId) => saved.get(id) ?? [],
    replace: (id: FileId, lines: readonly number[]) => {
      saved.set(id, [...lines]);
      replaced.push([id, [...lines]]);
    },
  };
  const documents = createInMemoryDocuments([
    { id: A, name: "a.js", content: SOURCE },
    { id: B, name: "b.js", content: "x\ny" },
  ]);
  const host = document.body.appendChild(document.createElement("div"));
  const session = new EditorSession(host, documents, options, undefined, sink);
  session.activate(A);
  return { session, replaced, saved, host };
}

const lines = (s: EditorSession) => breakpointLines(s.view.state);
const lineStart = (s: EditorSession, n: number) => s.view.state.doc.line(n).from;

describe("breakpoints in the editor", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("starts from the saved lines and ignores lines past the end", () => {
    const { session } = make({ a: [2, 99] });
    expect(lines(session)).toEqual([2]);
    session.destroy();
  });

  it("toggles on the cursor line and reports the list", () => {
    const { session, replaced } = make();
    session.view.dispatch({ selection: { anchor: lineStart(session, 3) + 2 } });
    expect(session.toggleBreakpointAtCursor()).toBe(3);
    expect(lines(session)).toEqual([3]);
    expect(replaced.at(-1)).toEqual(["a", [3]]);
    session.toggleBreakpointAtCursor();
    expect(lines(session)).toEqual([]);
    expect(replaced.at(-1)).toEqual(["a", []]);
    session.destroy();
  });

  it("renders a dot and marks the line number", () => {
    const { session, host } = make({ a: [2] });
    // One more dot sits in the hidden spacer that reserves the column's width.
    const visible = [...host.querySelectorAll<HTMLElement>(".cm-breakpoint-dot")].filter((d) => d.closest<HTMLElement>(".cm-gutterElement")?.style.visibility !== "hidden");
    expect(visible).toHaveLength(1);
    expect(host.querySelector(".cm-lineNumbers .cm-breakpoint-line")?.textContent).toBe("2");
    session.destroy();
  });

  it("moves with its line when text is inserted above", () => {
    const { session, replaced } = make({ a: [3] });
    session.view.dispatch({ changes: { from: 0, insert: "new\n" } });
    expect(lines(session)).toEqual([4]);
    expect(replaced.at(-1)).toEqual(["a", [4]]);
    session.destroy();
  });

  it("stays on the line when typing in front of it, and follows its text when Enter is pressed at column 0", () => {
    const { session } = make({ a: [2] });
    session.view.dispatch({ changes: { from: lineStart(session, 2), insert: "// " } });
    expect(lines(session)).toEqual([2]);
    session.view.dispatch({ changes: { from: lineStart(session, 2), insert: "\n" } });
    expect(lines(session)).toEqual([3]);
    session.destroy();
  });

  it("stays when a line below it changes and when the line is edited in place", () => {
    const { session, replaced } = make({ a: [2] });
    session.view.dispatch({ changes: { from: lineStart(session, 4), insert: "x" } });
    session.view.dispatch({ changes: { from: lineStart(session, 2), to: lineStart(session, 2) + 3, insert: "replaced" } });
    expect(lines(session)).toEqual([2]);
    expect(replaced).toHaveLength(0);
    session.destroy();
  });

  it("is dropped when its line is deleted, and neighbours move up", () => {
    const { session, replaced } = make({ a: [2, 4] });
    const from = lineStart(session, 2);
    session.view.dispatch({ changes: { from, to: lineStart(session, 3) } });
    expect(lines(session)).toEqual([3]);
    expect(replaced.at(-1)).toEqual(["a", [3]]);
    session.destroy();
  });

  it("is dropped when the last line is deleted with its preceding line break", () => {
    const { session } = make({ a: [5] });
    session.view.dispatch({ changes: { from: lineStart(session, 5) - 1, to: session.view.state.doc.length } });
    expect(lines(session)).toEqual([]);
    session.destroy();
  });

  it("drops every breakpoint inside a multi-line deletion", () => {
    const { session } = make({ a: [2, 3, 5] });
    session.view.dispatch({ changes: { from: lineStart(session, 2), to: lineStart(session, 4) } });
    expect(lines(session)).toEqual([3]);
    session.destroy();
  });

  it("keeps each file's breakpoints across tab switches", () => {
    const { session, saved } = make({ a: [1] });
    session.toggleBreakpointAtCursor(); // line 1 of a: cursor starts at 0, so this removes it
    expect(lines(session)).toEqual([]);
    session.toggleBreakpointAtCursor();
    session.activate(B);
    expect(lines(session)).toEqual([]);
    session.activate(A);
    expect(lines(session)).toEqual([1]);
    expect(saved.get(A)).toEqual([1]);
    session.destroy();
  });

  it("takes the store's list when a file is shown again", () => {
    const { session, saved } = make({ a: [1] });
    session.activate(B);
    saved.set(A, [4]); // e.g. removed from the Debugger tab while hidden
    session.activate(A);
    expect(lines(session)).toEqual([4]);
    session.destroy();
  });
});

describe("breakpoint gutter pointer handling", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function pointer(type: string, target: Element, init: { pointerType: string; x?: number; y?: number; id?: number; button?: number }) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 0, clientY: init.y ?? 0, button: init.button ?? 0 });
    Object.defineProperties(event, { pointerType: { value: init.pointerType }, pointerId: { value: init.id ?? 1 } });
    target.dispatchEvent(event);
    return event;
  }

  function tap(target: Element, pointerType: string, y = 0, moveBy = 0) {
    const down = pointer("pointerdown", target, { pointerType, y });
    const up = pointer("pointerup", target, { pointerType, y: y + moveBy, x: moveBy });
    return [down, up] as const;
  }

  /** jsdom has no layout: say that y = 10 is line 3 and everything is inside the document. */
  function layout(session: EditorSession, atLineNumber = 3) {
    vi.spyOn(session.view, "documentTop", "get").mockReturnValue(0);
    vi.spyOn(session.view, "contentHeight", "get").mockReturnValue(1000);
    vi.spyOn(session.view, "lineBlockAtHeight").mockReturnValue({ from: session.view.state.doc.line(atLineNumber).from } as never);
  }

  const number = (host: HTMLElement) => host.querySelector(".cm-lineNumbers .cm-gutterElement")!;
  const expanded = (s: EditorSession) => s.view.scrollDOM.classList.contains(GUTTER_EXPANDED_CLASS);

  it("a mouse click on a line number toggles that line", () => {
    const { session, host } = make();
    layout(session);
    tap(number(host), "mouse", 10);
    expect(lines(session)).toEqual([3]);
    expect(expanded(session)).toBe(false);
    tap(number(host), "mouse", 10);
    expect(lines(session)).toEqual([]);
    session.destroy();
  });

  it("a mouse click on the editor text does nothing to breakpoints", () => {
    const { session } = make();
    layout(session);
    tap(session.view.contentDOM, "mouse", 10);
    expect(lines(session)).toEqual([]);
    session.destroy();
  });

  it("the first touch tap on the gutter expands it without toggling", () => {
    const { session, host } = make();
    layout(session);
    tap(number(host), "touch", 10);
    expect(expanded(session)).toBe(true);
    expect(lines(session)).toEqual([]);
    session.destroy();
  });

  it("while expanded, a touch tap on a line number toggles it and the gutter stays open", () => {
    const { session, host } = make();
    layout(session);
    tap(number(host), "touch", 10);
    tap(number(host), "touch", 10);
    expect(lines(session)).toEqual([3]);
    expect(expanded(session)).toBe(true);
    session.destroy();
  });

  it("a touch tap anywhere else collapses it", () => {
    const { session, host } = make();
    layout(session);
    tap(number(host), "touch", 10);
    tap(session.view.contentDOM, "touch", 10);
    expect(expanded(session)).toBe(false);
    const outside = document.body.appendChild(document.createElement("button"));
    tap(number(host), "touch", 10);
    expect(expanded(session)).toBe(true);
    tap(outside, "touch");
    expect(expanded(session)).toBe(false);
    session.destroy();
  });

  it("a touch that drags to scroll neither collapses nor toggles", () => {
    const { session, host } = make();
    layout(session);
    tap(number(host), "touch", 10);
    tap(session.view.contentDOM, "touch", 10, TAP_SLOP_PX + 5);
    expect(expanded(session)).toBe(true);
    tap(number(host), "touch", 10, TAP_SLOP_PX + 5);
    expect(lines(session)).toEqual([]);
    // The browser took the gesture for scrolling: pointercancel, no pointerup.
    pointer("pointerdown", session.view.contentDOM, { pointerType: "touch" });
    pointer("pointercancel", session.view.contentDOM, { pointerType: "touch" });
    expect(expanded(session)).toBe(true);
    session.destroy();
  });

  it("never prevents the default of a pointer event, so iOS keeps clicks and scrolling", () => {
    const { session, host } = make();
    layout(session);
    for (const target of [number(host), session.view.contentDOM]) {
      for (const event of tap(target, "touch", 10)) expect(event.defaultPrevented).toBe(false);
    }
    session.destroy();
  });

  it("a tap below the last line toggles nothing", () => {
    const { session, host } = make();
    layout(session);
    vi.spyOn(session.view, "contentHeight", "get").mockReturnValue(5);
    tap(number(host), "mouse", 10);
    expect(lines(session)).toEqual([]);
    session.destroy();
  });

  it("a second finger cancels the tap", () => {
    const { session, host } = make();
    layout(session);
    pointer("pointerdown", number(host), { pointerType: "touch", id: 1, y: 10 });
    pointer("pointerdown", number(host), { pointerType: "touch", id: 2, y: 10 });
    pointer("pointerup", number(host), { pointerType: "touch", id: 1, y: 10 });
    expect(expanded(session)).toBe(false);
    session.destroy();
  });

  it("removes its listeners and the expanded class when destroyed", () => {
    const { session, host } = make();
    layout(session);
    const scroller = session.view.scrollDOM;
    tap(number(host), "touch", 10);
    session.destroy();
    expect(scroller.classList.contains(GUTTER_EXPANDED_CLASS)).toBe(false);
  });
});
