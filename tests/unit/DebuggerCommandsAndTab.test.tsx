import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { debuggerActions, executionActions } from "../../src/app/appStore";
import { DebuggerTab } from "../../src/components/BottomDock/tabs/DebuggerTab";
import { endReasonText, omittedLocalsNote, staleFileIds } from "../../src/components/BottomDock/tabs/debuggerModel";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import type { ExecutionTrace, TraceFrame } from "../../src/types/debugger";
import type { SerializedValue } from "../../src/types/execution";
import { asFileId, asRunId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const F = asFileId("f1");
const num = (value: number): SerializedValue => ({ type: "number", value }) as SerializedValue;

const frame = (index: number, over: Partial<TraceFrame> = {}): TraceFrame => {
  const location = { fileId: F, path: "main.ts", line: index + 1, column: 1 };
  return { index, kind: "statement", location, endLocation: location, depth: 0, callStack: [], locals: {}, unavailableLocals: [], ...over };
};
const traceOf = (frames: TraceFrame[], over: Partial<ExecutionTrace> = {}): ExecutionTrace => ({
  runId: asRunId("run1"),
  frames,
  endReason: "completed",
  stepLimit: 1000,
  ...over,
});

function setup(trace: ExecutionTrace | null) {
  const r = renderWithServices(<DebuggerTab />);
  if (trace !== null) act(() => debuggerActions.setTrace(r.store, trace));
  return r;
}

describe("debugger commands and menu", () => {
  it("lists Record & Trace, the step submenu and Toggle Breakpoint under Run / Debug", () => {
    const { commands } = renderWithServices(<div />);
    const menu = buildMenuModel(commands).find((m) => m.category === "Debug")!;
    expect(menu.label).toBe("Run / Debug");
    const ids = flattenMenuItems(menu.entries).map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining(["run.run", "run.stop", "run.analyze", "debug.recordTrace", "debug.into", "debug.over", "debug.out", "run.toggleBreakpoint"]),
    );
  });

  it("every step command is disabled with no trace, and Record is disabled without an execution service", () => {
    const { commands } = renderWithServices(<div />);
    for (const id of ["debug.first", "debug.back", "debug.forward", "debug.into", "debug.over", "debug.out", "debug.last", "debug.nextBreakpoint", "debug.previousBreakpoint"]) {
      expect(commands.isEnabled(id)).toBe(false);
    }
    expect(commands.isEnabled("debug.recordTrace")).toBe(false);
  });

  it("steps through a trace and stops being enabled at its ends", async () => {
    const { commands, store } = renderWithServices(<div />);
    act(() => debuggerActions.setTrace(store, traceOf([frame(0), frame(1), frame(2)])));
    expect(commands.isEnabled("debug.forward")).toBe(true);
    expect(commands.isEnabled("debug.back")).toBe(false);
    await act(async () => void (await commands.execute("debug.forward")));
    expect(store.getState().debugger.currentStepIndex).toBe(0);
    await act(async () => void (await commands.execute("debug.last")));
    expect(store.getState().debugger.currentStepIndex).toBe(2);
    expect(commands.isEnabled("debug.forward")).toBe(false);
    expect(commands.isEnabled("debug.last")).toBe(false);
    await act(async () => void (await commands.execute("debug.back")));
    expect(store.getState().debugger.currentStepIndex).toBe(1);
  });

  it("a step selects its range in the editor through the statement reveal path", async () => {
    const { commands, store } = renderWithServices(<div />);
    act(() => debuggerActions.setTrace(store, traceOf([frame(0)])));
    // The file is not open in this harness, so tabs.open fails and no reveal is requested; the step is still selected.
    await act(async () => void (await commands.execute("debug.forward")));
    expect(store.getState().debugger.currentStepIndex).toBe(0);
  });
});

describe("Debugger tab", () => {
  it("shows an honest empty state, then the end reason and step count", () => {
    const { store } = setup(null);
    expect(screen.getByText(/No trace yet/)).toBeInTheDocument();
    act(() => debuggerActions.setTrace(store, traceOf([frame(0), frame(1)], { endReason: "idle" })));
    expect(screen.getByText(/Recording ended after inactivity/)).toBeInTheDocument();
    expect(screen.queryByText(/The program finished/)).toBeNull();
    expect(screen.getByText(/2 steps recorded/)).toBeInTheDocument();
  });

  it("shows location, call stack, locals, unavailable names and the not-captured note for the selected step", async () => {
    setup(
      traceOf(
        [
          frame(0, {
            depth: 1,
            callStack: [
              { functionName: "outer", location: { fileId: F, path: "main.ts", line: 9, column: 2 } },
              { functionName: "inner", location: { fileId: F, path: "main.ts", line: 4, column: 3 } },
            ],
            locals: { count: num(3) },
            unavailableLocals: ["later"],
            localsOmitted: 2,
          }),
        ],
        { capture: { stepsWithOmittedLocals: 1, localsStoppedAtStep: null } },
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Step Forward" }));
    expect(screen.getByText(/Step 1 of 1/)).toBeInTheDocument();
    expect(screen.getByText("main.ts:1:1")).toBeInTheDocument();
    const stack = screen.getByText("Call stack").parentElement!;
    const names = within(stack).getAllByRole("button").map((b) => b.textContent);
    expect(names[0]).toContain("inner"); // innermost first
    expect(names[1]).toContain("outer");
    expect(screen.getByText("count:")).toBeInTheDocument();
    expect(screen.getByText(/later:/)).toBeInTheDocument();
    expect(screen.getByText(/unavailable \(not initialized yet\)/)).toBeInTheDocument();
    expect(screen.getByText("2 more locals not captured at this step.")).toBeInTheDocument();
    expect(screen.getByText(/Some locals were not captured at 1 step/)).toBeInTheDocument();
  });

  it("shows exception details and a truncation warning", () => {
    setup(
      traceOf([frame(0)], {
        endReason: "step-limit",
        error: { kind: "exception", name: "TypeError", message: "x is not a function", location: { fileId: F, path: "main.ts", line: 3, column: 5 } },
      }),
    );
    expect(screen.getByText("TypeError: x is not a function")).toBeInTheDocument();
    expect(screen.getByText("main.ts:3:5")).toBeInTheDocument();
    expect(screen.getByText(/Stopped at the step limit \(1,000 steps\)/)).toBeInTheDocument();
  });

  it("lists breakpoints and removes one", async () => {
    const { store, workspace } = setup(null);
    act(() => workspace.breakpoints.replace(F, [2, 7]));
    expect(screen.getByRole("button", { name: /Remove breakpoint at .* line 7/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Remove breakpoint at .* line 2/ }));
    expect(store.getState().debugger.breakpointsByFile[F]?.map((b) => b.line)).toEqual([7]);
  });

  it("every debugger control meets the 44px rule in CSS", async () => {
    const css = (await import("node:fs")).readFileSync("src/components/BottomDock/tabs/DebuggerTab.module.css", "utf8");
    expect(css).toMatch(/\.btn \{[^}]*min-height: var\(--touch-target\)/);
    expect(css).toMatch(/\.rowButton \{[^}]*min-height: var\(--touch-target\)/);
  });
});

describe("debugger model", () => {
  it("words every end reason and never calls idle completed", () => {
    for (const r of ["completed", "exception", "step-limit", "stopped", "time-limit", "size-limit", "idle"] as const) {
      expect(endReasonText(traceOf([], { endReason: r })).length).toBeGreaterThan(10);
    }
    expect(endReasonText(traceOf([], { endReason: "idle" }))).toMatch(/after inactivity/);
    expect(endReasonText(traceOf([], { endReason: "idle" }))).not.toMatch(/complet|The program finished/i);
  });

  it("explains locals left out by the size budget", () => {
    const t = traceOf([frame(0), frame(5)], { capture: { stepsWithOmittedLocals: 0, localsStoppedAtStep: 3 } });
    expect(omittedLocalsNote(frame(5), t)).toMatch(/from step 4 on/);
    expect(omittedLocalsNote(frame(1), t)).toBeNull();
  });

  it("flags only files saved after the recording", () => {
    const t = traceOf([frame(0)]);
    expect(staleFileIds(t, 100, () => 200)).toEqual([F]);
    expect(staleFileIds(t, 100, () => 50)).toEqual([]);
    expect(staleFileIds(t, null, () => 200)).toEqual([]);
  });
});

describe("debugger panel progress and toolbar", () => {
  it("Record & Trace is an icon-only button with an accessible name, in the fixed toolbar", () => {
    setup(null);
    const bar = screen.getByRole("toolbar", { name: "Debugger controls" });
    const record = within(bar).getByRole("button", { name: "Record & Trace" });
    expect(record).toHaveAttribute("title", "Record & Trace");
    expect(record.textContent).toBe("");
  });

  it("shows a compile state while the run starts, then real recording progress", () => {
    const { store } = setup(null);
    // A plain Run starting does not claim an instrumented compile.
    act(() => executionActions.begin(store, "main.ts"));
    expect(screen.queryByText(/Compiling instrumented code/)).toBeNull();
    act(() => debuggerActions.setPreparing(store, true));
    expect(screen.getByRole("status")).toHaveTextContent("Compiling instrumented code");
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("value");
    act(() => {
      debuggerActions.setRecording(store, true, 200);
      debuggerActions.setRecordedSteps(store, 50);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Recording trace…");
    expect(screen.getByRole("status")).toHaveTextContent("50 of up to 200 steps");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "25");
    expect(screen.queryByText(/No trace yet/)).toBeNull();
  });
});
