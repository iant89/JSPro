import { describe, expect, it } from "vitest";
import { createAppStore } from "../../src/app/appStore";
import { DebuggerService } from "../../src/services/debugger/DebuggerService";
import type { TraceFrame } from "../../src/types/debugger";
import { asFileId, asRunId } from "../../src/types/ids";

const loc = (path: string) => ({ fileId: null, path, line: 1, column: 1 });
const frame = (index: number, path = "main.ts"): TraceFrame => {
  const location = loc(path);
  return { index, kind: "statement", location, endLocation: location, depth: 1, callStack: [{ functionName: "f", location }], locals: {}, unavailableLocals: [] };
};

describe("DebuggerService", () => {
  it("collects batches, resolves file ids, and stores the finished trace", () => {
    const store = createAppStore();
    const svc = new DebuggerService({ store, resolveFileId: (p) => (p === "main.ts" ? asFileId("f1") : null) });
    svc.begin(asRunId("run1"), 100);
    expect(store.getState().debugger.recording).toBe(true);
    expect(store.getState().debugger.trace).toBeNull();
    svc.append([frame(0), frame(1, "gone.ts")]);
    expect(store.getState().debugger).toMatchObject({ recordedSteps: 2, recordingStepLimit: 100 });
    svc.append([frame(2)]);
    expect(store.getState().debugger.recordedSteps).toBe(3);
    expect(store.getState().debugger.trace).toBeNull(); // never a half-built trace
    svc.finish({ endReason: "step-limit", capture: { stepsWithOmittedLocals: 1, localsStoppedAtStep: null } });
    const { trace, recording } = store.getState().debugger;
    expect(recording).toBe(false);
    expect(store.getState().debugger.recordedSteps).toBe(0);
    expect(trace).toMatchObject({ runId: "run1", endReason: "step-limit", stepLimit: 100, capture: { stepsWithOmittedLocals: 1 } });
    expect(trace?.frames.map((f) => f.location.fileId)).toEqual(["f1", null, "f1"]);
    expect(trace?.frames[0]?.callStack[0]?.location.fileId).toBe("f1");
  });

  it("a new recording clears the previous trace, and a stray finish does nothing", () => {
    const store = createAppStore();
    const svc = new DebuggerService({ store, resolveFileId: () => null });
    svc.finish({ endReason: "stopped" });
    expect(store.getState().debugger.trace).toBeNull();
    svc.begin(asRunId("a"), 10);
    svc.finish({ endReason: "completed" });
    expect(store.getState().debugger.trace?.runId).toBe("a");
    svc.begin(asRunId("b"), 10);
    expect(store.getState().debugger.trace).toBeNull();
  });
});
