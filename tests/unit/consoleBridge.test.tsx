import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consoleActions, createAppStore, settingsActions } from "../../src/app/appStore";
import { CONSOLE_MAX_ENTRIES } from "../../src/app/slices/console";
import { BottomDock } from "../../src/components/BottomDock/BottomDock";
import { entryJson, inlinePreview, tableModel } from "../../src/components/BottomDock/tabs/consoleModel";
import { startConsoleBridge } from "../../src/services/execution/consoleBridge";
import type { ExecutionListener } from "../../src/services/execution/ExecutionService";
import { serializeValue } from "../../src/services/console/serializer";
import { asRequestId, asRunId } from "../../src/types/ids";
import type { ConsoleEntry } from "../../src/types/execution";
import { renderWithServices } from "./testUtils";

const run1 = asRunId("run1");
const entry = (n: number, over: Partial<ConsoleEntry> = {}): ConsoleEntry => ({
  id: `run1:${n}`,
  runId: run1,
  origin: "execution",
  level: "log",
  args: [{ type: "string", value: `line ${n}` }],
  depth: 0,
  timestamp: n,
  ...over,
});

describe("console slice", () => {
  it("keeps only the newest entries and counts what it drops and its errors", () => {
    const store = createAppStore();
    consoleActions.append(store, Array.from({ length: CONSOLE_MAX_ENTRIES + 5 }, (_, i) => entry(i, i === 2 ? { level: "error" } : {})));
    const { console: c } = store.getState();
    expect(c.entries).toHaveLength(CONSOLE_MAX_ENTRIES);
    expect(c.dropped).toBe(5);
    expect(c.errorCount).toBe(0); // the only error was dropped
    consoleActions.clear(store);
    expect(store.getState().console).toEqual({ entries: [], dropped: 0, errorCount: 0 });
  });
});

describe("console bridge", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const store = createAppStore();
    let listener: ExecutionListener = () => {};
    const bridge = startConsoleBridge(store, { subscribe: (l) => ((listener = l), () => {}) });
    const send = (e: Parameters<ExecutionListener>[0]) => listener(e, run1);
    return { store, bridge, send };
  }
  const consoleEvent = (e: ConsoleEntry) => ({ type: "console" as const, id: asRequestId("x"), entry: e });
  const errorEvent = (message: string) => ({
    type: "runtimeError" as const,
    id: asRequestId("e"),
    runId: run1,
    error: { kind: "exception" as const, name: "RangeError", message },
  });

  it("batches appends and flushes on demand", () => {
    const { store, send, bridge } = setup();
    send(consoleEvent(entry(1)));
    send(consoleEvent(entry(2)));
    expect(store.getState().console.entries).toHaveLength(0);
    vi.advanceTimersByTime(60);
    expect(store.getState().console.entries).toHaveLength(2);
    send(consoleEvent(entry(3)));
    bridge.flush();
    expect(store.getState().console.entries).toHaveLength(3);
  });

  it("turns runtime errors into one error entry, even when reported twice", () => {
    const { store, send, bridge } = setup();
    send(errorEvent("kaboom"));
    send({ type: "runFinished", id: asRequestId("f"), result: { runId: run1, status: "Failed", startedAt: 0, durationMs: 1, stopped: false, error: { kind: "exception", name: "RangeError", message: "kaboom" } } });
    bridge.flush();
    const { entries, errorCount } = store.getState().console;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ level: "error", args: [{ type: "error", name: "RangeError", message: "kaboom" }] });
    expect(errorCount).toBe(1);
  });

  it("shows every repeat of the same runtime error (a throwing interval is not hidden)", () => {
    const { store, send, bridge } = setup();
    send(errorEvent("tick failed"));
    send(errorEvent("tick failed"));
    send(errorEvent("tick failed"));
    bridge.flush();
    expect(store.getState().console.entries).toHaveLength(3);
    expect(store.getState().console.errorCount).toBe(3);
  });

  it("clears on a new run unless preserve is on, and on console.clear from user code", () => {
    const { store, send, bridge } = setup();
    send(consoleEvent(entry(1)));
    bridge.flush();
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, status: "Starting" } })));
    expect(store.getState().console.entries).toHaveLength(0);

    settingsActions.patch(store, { preserveConsoleBetweenRuns: true });
    send(consoleEvent(entry(2)));
    bridge.flush();
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, status: "Idle" } })));
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, status: "Starting" } })));
    expect(store.getState().console.entries).toHaveLength(1);

    send(consoleEvent(entry(3, { level: "clear", args: [] })));
    expect(store.getState().console.entries).toHaveLength(0);
  });
});

describe("console model", () => {
  it("previews values compactly", () => {
    expect(inlinePreview(serializeValue([1, "a", { x: 1 }]))).toBe('(3) [1, "a", {…}]');
    expect(inlinePreview(serializeValue({ a: 1, b: [1] }))).toBe("{a: 1, b: Array(1)}");
  });
  it("builds a table from rows, with a union of columns and a values column", () => {
    const model = tableModel(serializeValue([{ a: 1 }, { b: 2 }, 3]));
    expect(model?.columns).toEqual(["a", "b"]);
    expect(model?.hasValues).toBe(true);
    expect(model?.rows).toHaveLength(3);
    expect(tableModel(serializeValue(5))).toBeNull();
  });
});

describe("entryJson", () => {
  it("formats objects, arrays and JSON strings, and ignores plain output", () => {
    expect(entryJson(entry(1, { args: [serializeValue({ a: [1, { b: null }] })] }))).toBe(JSON.stringify({ a: [1, { b: null }] }, null, 2));
    expect(entryJson(entry(2, { args: [{ type: "string", value: '{"x":1}' }] }))).toBe('{\n  "x": 1\n}');
    expect(entryJson(entry(3, { args: [{ type: "string", value: "{not json}" }] }))).toBeNull();
    expect(entryJson(entry(4, { args: [serializeValue(5)] }))).toBeNull();
    expect(entryJson(entry(5, { args: [serializeValue({ a: 1 }), serializeValue([2])] }))).toBe(JSON.stringify([{ a: 1 }, [2]], null, 2));
  });
});

describe("Console tab", () => {
  it("shows a Copy as JSON button only on JSON entries, and copies formatted JSON", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    act(() => consoleActions.append(store, [entry(1), entry(2, { args: [serializeValue({ a: 1 })] })]));
    const buttons = screen.getAllByRole("button", { name: "Copy as JSON" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]!);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('{\n  "a": 1\n}'));
  });

  it("offers Copy on a line's context menu, and not from the ⋯ button", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    act(() => consoleActions.append(store, [entry(1, { args: [{ type: "string", value: "hello" }, serializeValue(42)] })]));
    fireEvent.contextMenu(screen.getByText("hello"));
    await user.click(await screen.findByRole("menuitem", { name: "Copy" }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("hello 42"));
    await user.click(screen.getByRole("button", { name: "Console actions" }));
    expect(screen.queryByRole("menuitem", { name: "Copy" })).toBeNull();
  });

  it("shows entries, expands values, clears, toggles preserve and badges errors", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    expect(screen.getByText(/No console output yet/)).toBeInTheDocument();
    act(() =>
      consoleActions.append(store, [
        entry(1, { args: [{ type: "string", value: "hello" }, serializeValue({ a: [1, 2] })] }),
        entry(2, { level: "group", label: "G", args: [{ type: "string", value: "G" }] }),
        entry(3, { depth: 1, level: "warn", args: [{ type: "string", value: "careful" }] }),
        entry(4, { level: "error", args: [{ type: "error", name: "TypeError", message: "bad", stack: "TypeError: bad\n at x" }] }),
        entry(5, { level: "table", args: [serializeValue([{ n: 1 }, { n: 2 }])] }),
      ]),
    );
    const log = screen.getByRole("log", { name: "Console output" });
    expect(log).toHaveTextContent("hello");
    expect(log).toHaveTextContent("Warning: careful");
    expect(screen.getByRole("img", { name: "Console: 1 error" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "n" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "{a: Array(2)}" }));
    await user.click(screen.getByRole("button", { name: /^a:\s*\(2\) \[1, 2\]$/ }));
    expect(log).toHaveTextContent("0: 1");
    await user.click(screen.getByRole("button", { name: "TypeError: bad" }));
    expect(log).toHaveTextContent("at x");

    await user.click(screen.getByRole("button", { name: "Console actions", expanded: false }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Keep Console Between Runs" }));
    expect(store.getState().settings.preserveConsoleBetweenRuns).toBe(true);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Console actions" }));
    expect(screen.getByRole("menuitemcheckbox", { name: "Keep Console Between Runs" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("menuitem", { name: "Clear Console" }));
    expect(store.getState().console.entries).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Console actions" }));
    expect(screen.getByRole("menuitem", { name: "Clear Console" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("closes the Console menu when its button is tapped a second time", async () => {
    const user = userEvent.setup();
    renderWithServices(<BottomDock availableHeight={800} />);
    const button = screen.getByRole("button", { name: "Console actions" });
    await user.click(button);
    expect(screen.getByRole("menu", { name: "Console" })).toBeInTheDocument();
    await user.click(button);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "false");
    await user.click(button);
    expect(screen.getByRole("menu", { name: "Console" })).toBeInTheDocument();
  });

  it("opens the same menu with a right-click on the output", async () => {
    const user = userEvent.setup();
    renderWithServices(<BottomDock availableHeight={800} />);
    await user.pointer({ keys: "[MouseRight]", target: screen.getByRole("log", { name: "Console output" }) });
    const menu = screen.getByRole("menu", { name: "Console" });
    expect(menu.contains(document.activeElement)).toBe(true);
    fireEvent(window, new Event("resize"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens the menu on a touch long-press and not on a quick tap", async () => {
    vi.useFakeTimers();
    try {
      renderWithServices(<BottomDock availableHeight={800} />);
      const log = screen.getByRole("log", { name: "Console output" });
      const down = { pointerType: "touch", isPrimary: true, clientX: 10, clientY: 10 };
      fireEvent.pointerDown(log, down);
      act(() => void vi.advanceTimersByTime(200));
      fireEvent.pointerUp(log, down);
      act(() => void vi.advanceTimersByTime(600));
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      fireEvent.pointerDown(log, down);
      fireEvent.pointerMove(log, { ...down, clientX: 60 });
      act(() => void vi.advanceTimersByTime(600));
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      fireEvent.pointerDown(log, down);
      act(() => void vi.advanceTimersByTime(600));
      expect(screen.getByRole("menu", { name: "Console" })).toBeInTheDocument();
      // Touch keeps focus where it was (the soft keyboard stays up) and survives a viewport resize.
      expect(screen.getByRole("menu", { name: "Console" }).contains(document.activeElement)).toBe(false);
      fireEvent(window, new Event("resize"));
      expect(screen.getByRole("menu", { name: "Console" })).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
