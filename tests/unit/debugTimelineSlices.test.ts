import { describe, expect, it } from "vitest";
import { createAppStore, debuggerActions, timelineActions } from "../../src/app/appStore";
import { breakpointsOfFile } from "../../src/app/slices/debugger";
import type { ExecutionTrace } from "../../src/types/debugger";
import type { FileId } from "../../src/types/ids";

const fileId = "file-1" as FileId;

function traceWithFrames(n: number): ExecutionTrace {
  const frames = Array.from({ length: n }, (_, index) => ({
    index,
    kind: "statement" as const,
    location: { fileId, path: "main.ts", line: index + 1, column: 1 },
    endLocation: { fileId, path: "main.ts", line: index + 1, column: 2 },
    depth: 0,
    callStack: [],
    locals: {},
    unavailableLocals: [],
  }));
  return { runId: "run-1" as ExecutionTrace["runId"], frames, endReason: "completed", stepLimit: 10_000 };
}

describe("debugger slice scaffold", () => {
  it("starts empty", () => {
    const store = createAppStore();
    expect(store.getState().debugger).toEqual({
      breakpointsByFile: {},
      trace: null,
      currentStepIndex: null,
      recording: false,
      recordedSteps: 0,
      recordingStepLimit: 0,
      preparing: false,
      traceRecordedAt: null,
    });
  });

  it("sets and clears breakpoints per file", () => {
    const store = createAppStore();
    debuggerActions.setBreakpoints(store, fileId, [{ fileId, line: 3, enabled: true }]);
    expect(breakpointsOfFile(store.getState().debugger, fileId)).toHaveLength(1);
    debuggerActions.setBreakpoints(store, fileId, []);
    expect(store.getState().debugger.breakpointsByFile).toEqual({});
  });

  it("accepts only in-range step indexes", () => {
    const store = createAppStore();
    debuggerActions.setTrace(store, traceWithFrames(2));
    debuggerActions.setStepIndex(store, 1);
    expect(store.getState().debugger.currentStepIndex).toBe(1);
    debuggerActions.setStepIndex(store, 2);
    expect(store.getState().debugger.currentStepIndex).toBeNull();
    debuggerActions.setStepIndex(store, -1);
    expect(store.getState().debugger.currentStepIndex).toBeNull();
  });

  it("setTrace clears the step selection", () => {
    const store = createAppStore();
    debuggerActions.setTrace(store, traceWithFrames(2));
    debuggerActions.setStepIndex(store, 0);
    debuggerActions.setTrace(store, null);
    expect(store.getState().debugger).toMatchObject({ trace: null, currentStepIndex: null });
  });
});

describe("timeline slice scaffold", () => {
  it("starts empty with no filter", () => {
    const store = createAppStore();
    expect(store.getState().timeline).toEqual({
      events: [],
      loading: false,
      error: null,
      filter: { eventType: null, fileId: null, severity: null, range: "all" },
      truncated: false,
    });
  });

  it("records loading, error and filter changes", () => {
    const store = createAppStore();
    timelineActions.setLoading(store, true);
    expect(store.getState().timeline.loading).toBe(true);
    timelineActions.setError(store, "Storage unavailable");
    expect(store.getState().timeline).toMatchObject({ loading: false, error: "Storage unavailable" });
    timelineActions.setFilter(store, { eventType: "created" });
    expect(store.getState().timeline.filter).toEqual({ eventType: "created", fileId: null, severity: null, range: "all" });
    timelineActions.setEvents(store, []);
    expect(store.getState().timeline.error).toBeNull();
  });
});
