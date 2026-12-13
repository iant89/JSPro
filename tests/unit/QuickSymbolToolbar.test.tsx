import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { settingsActions, workspaceActions } from "../../src/app/appStore";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { QuickSymbolToolbar } from "../../src/components/QuickSymbolToolbar/QuickSymbolToolbar";
import { QUICK_SYMBOLS } from "../../src/components/QuickSymbolToolbar/symbols";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const A = asFileId("a");

async function setup(touch = false, autoMode = false) {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: query.includes("pointer: coarse") ? touch : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "ab" }]);
  const utils = renderWithServices(
    <>
      <EditorWorkspace documents={documents} />
      <QuickSymbolToolbar />
    </>,
    { projects: { ready: true, list: [], nodes: [], startupError: null } },
  );
  act(() => workspaceActions.openFiles(utils.store, [A]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  if (!autoMode) act(() => settingsActions.patch(utils.store, { quickSymbolToolbar: "always" }));
  return { view, ...utils };
}

describe("QuickSymbolToolbar", () => {
  it("offers every required symbol and Tab", async () => {
    await setup(true);
    const labels = QUICK_SYMBOLS.map((s) => s.label);
    for (const l of ["{", "}", "(", ")", "[", "]", ";", ":", "=>", '"', "'", "`", ".", ",", "=", "!", "?", "&", "|", "<", ">", "/", "\\", "Tab"]) {
      expect(labels).toContain(l);
    }
  });

  it("inserts at the cursor and replaces a selection", async () => {
    const user = userEvent.setup();
    const { view } = await setup(true);
    act(() => view().dispatch({ selection: EditorSelection.cursor(1) }));
    await user.click(screen.getByRole("button", { name: "Left brace" }));
    expect(view().state.doc.toString()).toBe("a{b");
    expect(view().state.selection.main.head).toBe(2);
    await user.click(screen.getByRole("button", { name: "Arrow" }));
    expect(view().state.doc.toString()).toBe("a{=>b");
    act(() => view().dispatch({ selection: EditorSelection.range(0, 5) }));
    await user.click(screen.getByRole("button", { name: "Semicolon" }));
    expect(view().state.doc.toString()).toBe(";");
  });

  it("inserts an indent unit for Tab", async () => {
    const user = userEvent.setup();
    const { view } = await setup(true);
    await user.click(screen.getByRole("button", { name: "Tab" }));
    expect(view().state.doc.toString()).toBe("  ab");
  });

  it("cancels mousedown so the editor keeps focus, but not pointerdown (WebKit would drop the click)", async () => {
    await setup(true);
    const button = screen.getByRole("button", { name: "Comma" });
    expect(fireEvent.mouseDown(button)).toBe(false);
    expect(fireEvent.pointerDown(button)).toBe(true);
  });

  it("follows the visibility setting", async () => {
    const { store } = await setup(false, true);
    expect(screen.queryByRole("toolbar", { name: "Quick symbols" })).toBeNull();
    act(() => settingsActions.patch(store, { quickSymbolToolbar: "always" }));
    expect(screen.getByRole("toolbar", { name: "Quick symbols" })).toBeInTheDocument();
    act(() => settingsActions.patch(store, { quickSymbolToolbar: "never" }));
    expect(screen.queryByRole("toolbar", { name: "Quick symbols" })).toBeNull();
  });

  it("auto mode shows only on touch AND while the editor is focused", async () => {
    const { view } = await setup(true, true);
    const query = () => screen.queryByRole("toolbar", { name: "Quick symbols" });
    expect(query()).toBeNull();
    act(() => view().focus());
    expect(query()).not.toBeNull();
    act(() => view().contentDOM.blur());
    expect(query()).toBeNull();
  });

  it("auto mode stays hidden on non-touch devices even when focused", async () => {
    const { view } = await setup(false, true);
    act(() => view().focus());
    expect(screen.queryByRole("toolbar", { name: "Quick symbols" })).toBeNull();
  });

  it("view.toggleQuickSymbolToolbar flips between always and never from the effective state", async () => {
    const { store, commands } = await setup(false, true);
    await act(() => commands.execute("view.toggleQuickSymbolToolbar"));
    expect(store.getState().settings.quickSymbolToolbar).toBe("always");
    await act(() => commands.execute("view.toggleQuickSymbolToolbar"));
    expect(store.getState().settings.quickSymbolToolbar).toBe("never");
    await act(() => commands.execute("view.toggleQuickSymbolToolbar"));
    expect(store.getState().settings.quickSymbolToolbar).toBe("always");
  });
});

describe("QuickSymbolToolbar navigation keys", () => {
  it("swaps symbols for navigation keys and back, remembering the mode", async () => {
    const user = userEvent.setup();
    const { store } = await setup(true);
    await user.click(screen.getByRole("button", { name: "Show navigation keys" }));
    expect(store.getState().settings.quickToolbarMode).toBe("navigation");
    expect(screen.queryByRole("button", { name: "Left brace" })).toBeNull();
    for (const n of ["Left", "Right", "Up", "Down", "Delete", "Home", "End", "Page Up", "Page Down"]) {
      expect(screen.getByRole("button", { name: n })).toBeTruthy();
    }
    await user.click(screen.getByRole("button", { name: "Show symbols" }));
    expect(store.getState().settings.quickToolbarMode).toBe("symbols");
    expect(screen.getByRole("button", { name: "Left brace" })).toBeTruthy();
  });

  it("hides the soft keyboard but keeps the toolbar, and a keyboard button brings it back", async () => {
    const user = userEvent.setup();
    const { view } = await setup(true);
    act(() => view().focus());
    await user.click(screen.getByRole("button", { name: "Show navigation keys" }));
    expect(view().contentDOM.getAttribute("inputmode")).toBe("none");
    expect(screen.getByRole("toolbar", { name: "Quick symbols" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show keyboard" }));
    expect(view().contentDOM.hasAttribute("inputmode")).toBe(false);
    expect(screen.queryByRole("button", { name: "Show keyboard" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show symbols" }));
    expect(view().contentDOM.hasAttribute("inputmode")).toBe(false);
  });

  it("moves the cursor and deletes forward", async () => {
    const user = userEvent.setup();
    const { view } = await setup(true);
    await user.click(screen.getByRole("button", { name: "Show navigation keys" }));
    act(() => view().dispatch({ selection: EditorSelection.cursor(0) }));
    await user.click(screen.getByRole("button", { name: "Right" }));
    expect(view().state.selection.main.head).toBe(1);
    await user.click(screen.getByRole("button", { name: "Left" }));
    expect(view().state.selection.main.head).toBe(0);
    await user.click(screen.getByRole("button", { name: "End" }));
    expect(view().state.selection.main.head).toBe(2);
    await user.click(screen.getByRole("button", { name: "Home" }));
    expect(view().state.selection.main.head).toBe(0);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(view().state.doc.toString()).toBe("b");
  });

  it("repeats while held and does not double-act on the trailing click", async () => {
    const { view, store } = await setup(true);
    act(() => settingsActions.patch(store, { quickToolbarMode: "navigation" }));
    act(() => view().dispatch({ selection: EditorSelection.cursor(0) }));
    vi.useFakeTimers();
    try {
      const btn = screen.getByRole("button", { name: "Right" });
      fireEvent.pointerDown(btn);
      act(() => void vi.advanceTimersByTime(400));
      expect(view().state.selection.main.head).toBe(1);
      act(() => void vi.advanceTimersByTime(60));
      expect(view().state.selection.main.head).toBe(2);
      fireEvent.pointerUp(btn);
      fireEvent.click(btn);
      act(() => void vi.advanceTimersByTime(500));
      expect(view().state.selection.main.head).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
