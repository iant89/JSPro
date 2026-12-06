import { describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions, type AppStore } from "../../src/app/appStore";
import { CommandRegistry, registerCoreCommands } from "../../src/app/commands";
import { ExecutionService, type TranspileSource } from "../../src/services/execution/ExecutionService";
import type { ExecutionWorkerLike } from "../../src/services/execution/ExecutionWorkerClient";
import { resolveEntry } from "../../src/services/execution/entryFile";
import type { TraceSink } from "../../src/services/debugger/DebuggerService";
import type { TraceFrame } from "../../src/types/debugger";
import { asRequestId, asRunId } from "../../src/types/ids";
import type { ExecutionEvent, TranspileResult, VirtualFile } from "../../src/types/protocol";

class FakeWorker implements ExecutionWorkerLike {
  onmessage: ((e: MessageEvent<ExecutionEvent>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  posted: unknown[] = [];
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  emit(event: ExecutionEvent) {
    this.onmessage?.({ data: event } as MessageEvent<ExecutionEvent>);
  }
  crash(message: string) {
    this.onerror?.({ message } as ErrorEvent);
  }
}

const FILES: VirtualFile[] = [
  { fileId: "1", path: "main.ts", content: "console.log(1)" },
  { fileId: "2", path: "util.ts", content: "export {}" },
  { fileId: "3", path: "index.html", content: "<p>" },
];

const ok: TranspileResult = {
  type: "transpileResult",
  id: asRequestId("c1"),
  modules: [{ path: "main.ts", code: "console.log(1)", relativeImports: [], importRanges: [] }],
  diagnostics: [],
};

function setup(opts: { transpile?: TranspileSource["transpile"]; files?: VirtualFile[]; active?: string | null } = {}) {
  const store: AppStore = createAppStore();
  const workers: FakeWorker[] = [];
  let t = 1000;
  const compiler: TranspileSource = { transpile: opts.transpile ?? vi.fn(async () => ok) };
  const service = new ExecutionService({
    store,
    compiler,
    getFiles: () => opts.files ?? FILES,
    getActivePath: () => opts.active ?? null,
    now: () => (t += 10),
    workerFactory: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
  });
  const ready = (w: FakeWorker) => w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
  const finished = (w: FakeWorker, status: "Completed" | "Failed" = "Completed", error?: { name: string; message: string }) =>
    w.emit({
      type: "runFinished",
      id: asRequestId("r"),
      result: {
        runId: asRunId("run1"),
        status,
        startedAt: 0,
        durationMs: 42,
        stopped: false,
        ...(error ? { error: { kind: "exception" as const, ...error } } : {}),
      },
    });
  return { store, service, workers, ready, finished };
}

const exec = (s: AppStore) => s.getState().execution;

describe("resolveEntry", () => {
  const paths = ["a/z.ts", "index.html", "main.ts", "b.js"];
  it("prefers the configured entry, reporting a missing or non-runnable one", () => {
    expect(resolveEntry(paths, "b.js", "main.ts")).toEqual({ ok: true, path: "b.js" });
    expect(resolveEntry(paths, "gone.ts", null)).toMatchObject({ ok: false });
    expect(resolveEntry(paths, "index.html", null)).toMatchObject({ ok: false });
  });
  it("falls back: active runnable file, main.ts, first runnable, none", () => {
    expect(resolveEntry(paths, "", "b.js")).toEqual({ ok: true, path: "b.js" });
    expect(resolveEntry(paths, "", "index.html")).toEqual({ ok: true, path: "main.ts" });
    expect(resolveEntry(["z.ts", "a.js", "x.css"], "", null)).toEqual({ ok: true, path: "a.js" });
    expect(resolveEntry(["x.css"], "", null)).toMatchObject({ ok: false });
  });
});

describe("ExecutionService", () => {
  it("runs Idle → Starting → Running → Completed and keeps the worker for pending timers", async () => {
    const { store, service, workers, ready, finished } = setup();
    const seen: string[] = [];
    store.subscribe(() => seen.push(exec(store).status));
    await service.run();
    expect(exec(store)).toMatchObject({ status: "Starting", entryPath: "main.ts", workerActive: true });
    expect((workers[0]!.posted[0] as { type: string; entryPath: string }).entryPath).toBe("main.ts");
    ready(workers[0]!);
    expect(exec(store).status).toBe("Running");
    finished(workers[0]!);
    expect(exec(store)).toMatchObject({ status: "Completed", lastDurationMs: 42, stopped: false, workerActive: true });
    expect(workers[0]!.terminated).toBe(false);
    expect(seen).toContain("Starting");
    expect(service.canRun()).toBe(true);
    expect(service.canStop()).toBe(true); // can still end timers
  });

  it("refuses to run while a run is active", async () => {
    const { service, workers } = setup();
    await service.run();
    expect(service.canRun()).toBe(false);
    await service.run();
    expect(workers).toHaveLength(1);
  });

  it("Stop terminates the worker and ends as Completed with stopped=true via Stopping", async () => {
    const { store, service, workers, ready } = setup();
    await service.run();
    ready(workers[0]!);
    const seen: string[] = [];
    store.subscribe(() => seen.push(exec(store).status));
    service.stop();
    expect(workers[0]!.terminated).toBe(true);
    expect(seen).toContain("Stopping");
    expect(exec(store)).toMatchObject({ status: "Completed", stopped: true, workerActive: false });
    expect(exec(store).lastDurationMs).toBeGreaterThan(0);
    expect(service.canStop()).toBe(false);
  });

  it("Stop after Completed ends the idle worker without changing the result", async () => {
    const { store, service, workers, ready, finished } = setup();
    await service.run();
    ready(workers[0]!);
    finished(workers[0]!);
    service.stop();
    expect(workers[0]!.terminated).toBe(true);
    expect(exec(store)).toMatchObject({ status: "Completed", stopped: false, workerActive: false, lastDurationMs: 42 });
  });

  it("re-runs cleanly: the old worker is terminated and the previous result cleared", async () => {
    const { store, service, workers, ready, finished } = setup();
    await service.run();
    ready(workers[0]!);
    finished(workers[0]!, "Failed", { name: "RangeError", message: "boom" });
    expect(exec(store).error?.message).toBe("boom");
    await service.run();
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(exec(store)).toMatchObject({ status: "Starting", error: null, lastDurationMs: null });
  });

  it("a failed entry module ends as Failed and terminates its worker", async () => {
    const { store, service, workers, ready, finished } = setup();
    await service.run();
    ready(workers[0]!);
    finished(workers[0]!, "Failed", { name: "TypeError", message: "x" });
    expect(exec(store)).toMatchObject({ status: "Failed", workerActive: false });
    expect(workers[0]!.terminated).toBe(true);
  });

  it("Stop while transpiling cancels the run without starting a worker", async () => {
    let release!: (r: TranspileResult) => void;
    const { store, service, workers } = setup({ transpile: () => new Promise((r) => (release = r)) });
    const running = service.run();
    expect(exec(store).status).toBe("Starting");
    expect(service.canStop()).toBe(true);
    service.stop();
    release(ok);
    await running;
    expect(workers).toHaveLength(0);
    expect(exec(store)).toMatchObject({ status: "Completed", stopped: true });
  });

  it("reports transpile errors and compiler failures as Failed without a worker", async () => {
    const bad = setup({
      transpile: async () => ({
        ...ok,
        diagnostics: [
          { id: "d", fileId: "1" as never, category: "error", message: "Unexpected token", source: "parser", fingerprint: "f" },
        ],
      }),
    });
    await bad.service.run();
    expect(exec(bad.store)).toMatchObject({ status: "Failed" });
    expect(exec(bad.store).error).toMatchObject({ kind: "transpile", message: "Unexpected token" });
    expect(bad.workers).toHaveLength(0);

    const down = setup({ transpile: () => Promise.reject(new Error("Compiler worker crashed")) });
    await down.service.run();
    expect(exec(down.store).error?.message).toBe("Compiler worker crashed");
    expect(exec(down.store).status).toBe("Failed");
  });

  it("a worker crash fails the run", async () => {
    const { store, service, workers, ready } = setup();
    await service.run();
    ready(workers[0]!);
    workers[0]!.crash("out of memory");
    expect(exec(store)).toMatchObject({ status: "Failed", workerActive: false });
    expect(exec(store).error?.message).toBe("out of memory");
  });

  it("records runtime errors from timers after the entry finished, and forwards events", async () => {
    const { store, service, workers, ready, finished } = setup();
    const events: string[] = [];
    service.subscribe((e) => events.push(e.type));
    await service.run();
    ready(workers[0]!);
    finished(workers[0]!);
    workers[0]!.emit({
      type: "runtimeError",
      id: asRequestId("e"),
      runId: asRunId("run1"),
      error: { kind: "exception", name: "Error", message: "late" },
    });
    expect(exec(store).status).toBe("Completed");
    expect(exec(store).error?.message).toBe("late");
    expect(events).toEqual(["ready", "runFinished", "runtimeError"]);
  });

  it("uses the configured entry file and reports why Run is unavailable", async () => {
    const { store, service, workers } = setup();
    settingsActions.patch(store, { entryFile: "util.ts" });
    await service.run();
    expect(exec(store).entryPath).toBe("util.ts");
    expect(workers).toHaveLength(1);
    const none = setup({ files: [{ fileId: "1", path: "a.css", content: "" }] });
    expect(none.service.resolveEntry()).toMatchObject({ ok: false });
    // Run stays enabled and fails visibly with the reason instead of greying out silently.
    expect(none.service.canRun()).toBe(true);
    await none.service.run();
    expect(none.workers).toHaveLength(0);
    expect(exec(none.store)).toMatchObject({ status: "Failed", workerActive: false });
    expect(exec(none.store).error?.message).toMatch(/No runnable file/);
    expect(none.store.getState().notifications.items[0]?.message).toMatch(/No runnable file/);
  });

  it("dispose terminates the worker", async () => {
    const { service, workers } = setup();
    await service.run();
    service.dispose();
    expect(workers[0]!.terminated).toBe(true);
  });
});

describe("run commands", () => {
  it("are registered, bound to F5 / Shift+F5, and disabled without a service or when idle", async () => {
    const store = createAppStore();
    const bare = new CommandRegistry({ store });
    registerCoreCommands(bare);
    expect(bare.get("run.run")?.shortcut).toBe("F5");
    expect(bare.get("run.stop")?.shortcut).toBe("Shift+F5");
    expect(bare.isEnabled("run.run")).toBe(false);
    expect(bare.isEnabled("run.stop")).toBe(false);
    expect(bare.get("run.run")?.claimShortcut).toBe(true);
    expect(bare.get("run.stop")?.claimShortcut).toBe(true);

    const { service, workers } = setup();
    const withService = new CommandRegistry({ store: createAppStore(), execution: service });
    registerCoreCommands(withService);
    expect(withService.isEnabled("run.run")).toBe(true);
    expect(withService.isEnabled("run.stop")).toBe(false);
    await withService.execute("run.run");
    expect(workers).toHaveLength(1);
  });
});

describe("ExecutionService trace runs (P5-02)", () => {
  const sites = [{ id: 0, kind: "statement" as const, path: "main.ts", line: 1, column: 1, endLine: 1, endColumn: 5, names: [] }];
  const instrumented: TranspileResult = { ...ok, sites };
  const frame = (index: number): TraceFrame => ({
    index,
    kind: "statement",
    location: { fileId: null, path: "main.ts", line: 1, column: 1 },
    endLocation: { fileId: null, path: "main.ts", line: 1, column: 5 },
    depth: 0,
    callStack: [],
    locals: {},
    unavailableLocals: [],
  });

  function traced(extra: { timers?: Map<number, () => void> } = {}) {
    const calls: string[] = [];
    const sink: TraceSink = {
      begin: vi.fn((runId, limit) => calls.push(`begin:${runId}:${limit}`)),
      append: vi.fn((frames) => calls.push(`append:${frames.length}`)),
      finish: vi.fn((info) => calls.push(`finish:${info.endReason}`)),
    };
    const store: AppStore = createAppStore();
    settingsActions.patch(store, { debuggerStepLimit: 250 });
    const workers: FakeWorker[] = [];
    const transpile = vi.fn(async () => instrumented);
    let timerId = 0;
    const service = new ExecutionService({
      store,
      compiler: { transpile },
      getFiles: () => FILES,
      getActivePath: () => null,
      traceSink: sink,
      workerFactory: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      setTimer: (fn) => {
        extra.timers?.set(++timerId, fn);
        return timerId;
      },
      clearTimer: (h) => void extra.timers?.delete(h as number),
    });
    return { store, service, sink, calls, workers, transpile };
  }
  const batch = (n: number): ExecutionEvent => ({ type: "traceBatch", id: asRequestId("b"), runId: asRunId("run1"), frames: Array.from({ length: n }, (_, i) => frame(i)) });
  const traceFinished = (endReason: "completed" | "exception" | "step-limit" | "size-limit" | "idle", error?: { name: string; message: string }): ExecutionEvent => ({
    type: "traceFinished",
    id: asRequestId("t"),
    runId: asRunId("run1"),
    endReason,
    stepLimit: 250,
    frameCount: 3,
    ...(error ? { error: { kind: "exception" as const, ...error } } : {}),
    capture: { stepsWithOmittedLocals: 0, localsStoppedAtStep: null },
  });

  it("transpiles instrumented, sends sites and the settings step limit to the worker", async () => {
    const { service, workers, transpile, calls } = traced();
    await service.record();
    expect(transpile).toHaveBeenCalledWith(FILES, "main.ts", { instrument: true });
    expect((workers[0]?.posted[0] as { trace?: unknown }).trace).toEqual({ stepLimit: 250, sites });
    expect(calls).toEqual(["begin:run1:250"]);
  });

  it("a plain Run is not instrumented and sends no trace", async () => {
    const { service, workers, transpile } = traced();
    await service.run();
    expect(transpile).toHaveBeenCalledWith(FILES, "main.ts", undefined);
    expect((workers[0]?.posted[0] as { trace?: unknown }).trace).toBeUndefined();
  });

  it("stays Running after the entry settles, then completes when the worker ends the trace", async () => {
    const { service, workers, store, calls } = traced();
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    w.emit(batch(3));
    w.emit({ type: "runFinished", id: asRequestId("r"), result: { runId: asRunId("run1"), status: "Completed", startedAt: 0, durationMs: 5, stopped: false } });
    expect(exec(store).status).toBe("Running");
    expect(w.terminated).toBe(false);
    w.emit(traceFinished("completed"));
    expect(exec(store).status).toBe("Completed");
    expect(w.terminated).toBe(true);
    expect(calls).toEqual(["begin:run1:250", "append:3", "finish:completed"]);
  });

  it("a step-limit halt finishes the run, terminates the worker and tells the user", async () => {
    const { service, workers, store } = traced();
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    w.emit(traceFinished("step-limit"));
    expect(exec(store).status).toBe("Completed");
    expect(w.terminated).toBe(true);
    expect(store.getState().notifications.items.some((n) => n.message.includes("step limit"))).toBe(true);
  });

  it("an idle end completes the run and warns that the program may not be finished", async () => {
    const { service, workers, store, calls } = traced();
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    w.emit(traceFinished("idle"));
    expect(exec(store).status).toBe("Completed");
    expect(calls.at(-1)).toBe("finish:idle");
    expect(store.getState().notifications.items.some((n) => n.message.includes("inactivity"))).toBe(true);
  });

  it("an exception trace ends the run as Failed with the error", async () => {
    const { service, workers, store } = traced();
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    w.emit(traceFinished("exception", { name: "RangeError", message: "boom" }));
    expect(exec(store).status).toBe("Failed");
    expect(exec(store).error?.message).toBe("boom");
  });

  it("Stop keeps the frames received so far as a stopped trace", async () => {
    const { service, workers, calls, store } = traced();
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    w.emit(batch(2));
    service.stop();
    expect(calls).toEqual(["begin:run1:250", "append:2", "finish:stopped"]);
    expect(w.terminated).toBe(true);
    expect(exec(store).stopped).toBe(true);
  });

  it("the wall-clock cap ends a run that never goes quiet", async () => {
    const timers = new Map<number, () => void>();
    const { service, workers, calls, store } = traced({ timers });
    await service.record();
    const w = workers[0] as FakeWorker;
    w.emit({ type: "ready", id: asRequestId("x0"), runId: asRunId("run1") });
    expect(timers.size).toBe(1);
    [...timers.values()][0]?.();
    expect(calls.at(-1)).toBe("finish:time-limit");
    expect(w.terminated).toBe(true);
    expect(exec(store).status).toBe("Completed");
  });

  it("cancels the wall-clock timer when the trace ends normally", async () => {
    const timers = new Map<number, () => void>();
    const { service, workers } = traced({ timers });
    await service.record();
    expect(timers.size).toBe(1);
    (workers[0] as FakeWorker).emit(traceFinished("completed"));
    expect(timers.size).toBe(0);
  });

  it("recording without a connected trace sink fails visibly", async () => {
    const { store, service, workers } = (() => {
      const s = setup();
      return { store: s.store, service: s.service, workers: s.workers };
    })();
    await service.record();
    expect(workers).toHaveLength(0);
    expect(store.getState().notifications.items.some((n) => n.level === "error")).toBe(true);
  });
});
