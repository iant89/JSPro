import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BATCH_SIZE,
  MAX_NODES_PER_STEP,
  QUIET_MS,
  STEP_LIMIT_ERROR_NAME,
  TRACE_VALUE_LIMITS,
  createTraceRuntime,
  measureValue,
} from "../../src/services/execution/traceRuntime";
import { asRunId } from "../../src/types/ids";
import { runTraced } from "./helpers/traceHarness";

describe("trace runtime: recording", () => {
  it("records statements, calls, call stack, locals and return values with original positions", async () => {
    const src = `function add(a: number, b: number) {\n  const sum = a + b;\n  return sum;\n}\nconst r = add(1, 2);\nconsole.log(r);`;
    const { frames, logs, error } = await runTraced(src);
    expect(error).toBeUndefined();
    expect(logs).toEqual(["3"]);
    const kinds = frames.map((f) => f.kind);
    expect(kinds).toContain("function-enter");
    expect(kinds).toContain("function-exit");
    const inner = frames.find((f) => f.kind === "statement" && f.location.line === 3);
    expect(inner?.depth).toBe(1);
    expect(inner?.callStack.map((c) => c.functionName)).toEqual(["add"]);
    expect(inner?.locals["a"]).toEqual({ type: "number", value: 1 });
    expect(inner?.locals["sum"]).toEqual({ type: "number", value: 3 });
    const exit = frames.find((f) => f.kind === "function-exit");
    expect(exit?.returnValue).toEqual({ type: "number", value: 3 });
    expect(frames.map((f) => f.index)).toEqual(frames.map((_, i) => i));
    expect(frames.every((f) => f.location.fileId === null && f.location.path === "main.ts")).toBe(true);
  });

  it("reports TDZ reads as unavailable and never invents them as locals", async () => {
    const { frames } = await runTraced(`function f() {\n  console.log(1);\n  const later = 2;\n  return later;\n}\nf();`);
    const early = frames.find((f) => f.kind === "statement" && f.location.line === 2);
    expect(early?.unavailableLocals).toContain("later");
    expect(early?.locals).not.toHaveProperty("later");
  });

  it("serializes locals with depth 1, 8 items, 80 chars", async () => {
    const src = `const big = { a: { b: { c: 1 } }, list: Array.from({ length: 20 }, (_, i) => i), s: "x".repeat(200) };\nconsole.log(1);`;
    const { frames } = await runTraced(src);
    const v = frames.find((f) => f.location.line === 2)?.locals["big"];
    type Entry = { key: string; value: { type: string; value?: string; truncated?: boolean; items?: unknown[]; length?: number; entries?: unknown[] } };
    const entries = (v as { entries: Entry[] }).entries;
    const str = entries.find((e) => e.key === "s")?.value;
    expect(str?.value).toHaveLength(TRACE_VALUE_LIMITS.maxStringLength);
    expect(str?.truncated).toBe(true);
    // depth 1: the nested object under `a` is cut, not expanded to `b.c`
    expect(JSON.stringify(entries.find((e) => e.key === "a")?.value)).not.toContain('"c"');
    const list = entries.find((e) => e.key === "list");
    expect(list?.value.items?.length).toBeLessThanOrEqual(TRACE_VALUE_LIMITS.maxItems);
    expect(list?.value.length).toBe(20);
  });

  it("keeps async activations balanced in execution order", async () => {
    const src = `async function slow() {\n  await Promise.resolve();\n  return 1;\n}\nasync function main() {\n  const v = await slow();\n  console.log(v);\n}\nawait main();`;
    const { frames, error } = await runTraced(src);
    expect(error).toBeUndefined();
    const enters = frames.filter((f) => f.kind === "function-enter").length;
    const exits = frames.filter((f) => f.kind === "function-exit").length;
    expect(enters).toBe(2);
    expect(exits).toBe(2);
  });
});

describe("trace runtime: step cap", () => {
  it("halts try { while (true) {} } catch {} and posts the trace once, ending at the halt", async () => {
    const { frames, finished, events, session, error } = await runTraced(`try { while (true) {} } catch {}\nconsole.log("after");`, {
      stepLimit: 50,
    });
    expect(frames).toHaveLength(50);
    expect(finished).toMatchObject({ endReason: "step-limit", stepLimit: 50, frameCount: 50 });
    expect(events.filter((e) => e.type === "traceFinished")).toHaveLength(1);
    expect(events.at(-1)?.type).toBe("traceFinished");
    expect((error as Error).name).toBe(STEP_LIMIT_ERROR_NAME);
    expect(session.accepting()).toBe(false);
  });

  it("halts while (true) { try { f() } catch {} } and a finally that returns", async () => {
    const a = await runTraced(`function f() { return 1; }\nwhile (true) { try { f(); } catch {} }`, { stepLimit: 40 });
    expect(a.finished?.endReason).toBe("step-limit");
    const b = await runTraced(`function g() { try { while (true) {} } finally { return 1; } }\ng();\nconsole.log("never");`, { stepLimit: 40 });
    expect(b.finished?.endReason).toBe("step-limit");
    expect(b.logs).toEqual([]);
  });

  it("stays halted forever: later steps keep throwing, no frame is added, no second end event", async () => {
    const { session, frames, events } = await runTraced(`while (true) {}`, { stepLimit: 5 });
    const hooks = (session.runtime.hooks as { step(id: number, a: null): void });
    expect(() => hooks.step(0, null)).toThrow();
    expect(() => hooks.step(0, null)).toThrow();
    expect(frames).toHaveLength(5);
    expect(events.filter((e) => e.type === "traceFinished")).toHaveLength(1);
  });

  it("user catch blocks never see the sentinel", async () => {
    const { logs } = await runTraced(`try { while (true) {} } catch (e) { console.log("swallowed"); }`, { stepLimit: 10 });
    expect(logs).toEqual([]);
  });
});

describe("trace runtime: batching and budgets", () => {
  it("sends frames in batches, not one by one", async () => {
    const { events, frames } = await runTraced(`for (let i = 0; i < 2000; i++) { void i; }`, { stepLimit: 100_000 });
    const batches = events.filter((e) => e.type === "traceBatch");
    expect(frames.length).toBeGreaterThan(2000);
    expect(batches.length).toBeLessThan(frames.length / 100);
    expect(batches.every((b) => b.type === "traceBatch" && b.frames.length <= BATCH_SIZE)).toBe(true);
  });

  it("carries the transformer's omitted-name count and the per-step node limit as localsOmitted", async () => {
    const decls = Array.from({ length: 12 }, (_, i) => `const v${i} = ${i};`).join(" ");
    const { frames, session } = await runTraced(`${decls}\nconsole.log(1);`, { maxLocals: 5 });
    const last = frames.find((f) => f.location.line === 2);
    expect(Object.keys(last?.locals ?? {})).toHaveLength(5);
    expect(last?.localsOmitted).toBe(7);
    expect(session.runtime.capture().stepsWithOmittedLocals).toBeGreaterThan(0);

    const big = Array.from({ length: 30 }, (_, i) => `const o${i} = [1, 2, 3, 4, 5, 6, 7, 8];`).join("\n");
    const r = await runTraced(`${big}\nconsole.log(1);`, { maxLocals: 32 });
    const f = r.frames.find((x) => x.location.line === 31);
    expect(f?.localsOmitted).toBeGreaterThan(0);
    const nodes = Object.values(f?.locals ?? {}).reduce((n, v) => n + measureValue(v).nodes, 0);
    expect(nodes).toBeLessThanOrEqual(MAX_NODES_PER_STEP + 10);
  });

  it("stops capturing locals past the byte budget, says where, and ends the trace at twice the budget", async () => {
    const src = `const data = Array.from({ length: 8 }, (_, i) => "item" + i);\nfor (let i = 0; i < 100000; i++) { void data; }`;
    const { frames, finished, session } = await runTraced(src, { stepLimit: 1_000_000, session: { byteBudget: 20_000 } });
    expect(finished?.endReason).toBe("size-limit");
    const stoppedAt = session.runtime.capture().localsStoppedAtStep;
    expect(stoppedAt).not.toBeNull();
    const after = frames.filter((f) => f.index > (stoppedAt as number) && f.kind === "statement");
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((f) => Object.keys(f.locals).length === 0 && (f.localsOmitted ?? 0) > 0)).toBe(true);
    expect(finished?.capture.localsStoppedAtStep).toBe(stoppedAt);
  });
});

describe("trace runtime: end of trace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ends 'completed' once the entry settled and nothing ran for the quiet window", async () => {
    const r = await runTraced(`let n = 0;\nsetTimeout(() => { n++; }, 100);`);
    r.session.entrySettled();
    expect(r.finished).toBeUndefined();
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    expect(r.events.some((e) => e.type === "traceFinished")).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    const end = r.events.find((e) => e.type === "traceFinished");
    expect(end).toMatchObject({ endReason: "completed" });
    // The timer callback ran inside the window, so its steps are in the trace.
    expect(r.events.flatMap((e) => (e.type === "traceBatch" ? e.frames : [])).some((f) => f.location.line === 2 && f.depth === 1)).toBe(true);
  });

  it("does not end the trace while a setTimeout is pending, and records the callback that runs later", async () => {
    const r = await runTraced(`console.log("start");\nsetTimeout(() => {\n  console.log("later");\n}, 1000);`);
    r.session.entrySettled();
    await vi.advanceTimersByTimeAsync(QUIET_MS * 2);
    expect(r.events.some((e) => e.type === "traceFinished")).toBe(false); // 1000 ms timer still pending
    await vi.advanceTimersByTimeAsync(600);
    expect(r.logs).toEqual(["start", "later"]);
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10);
    expect(r.events.find((e) => e.type === "traceFinished")).toMatchObject({ endReason: "completed" });
    const frames = r.events.flatMap((e) => (e.type === "traceBatch" ? e.frames : []));
    expect(frames.some((f) => f.location.line === 3 && f.depth === 1)).toBe(true);
  });

  it("a cleared timeout no longer holds the trace open", async () => {
    const r = await runTraced(`const t = setTimeout(() => {}, 100000);\nclearTimeout(t);`);
    r.session.entrySettled();
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10);
    expect(r.events.find((e) => e.type === "traceFinished")).toMatchObject({ endReason: "completed" });
  });

  it("a quiet window with a live setInterval ends as 'idle', not 'completed'; clearing it ends 'completed'", async () => {
    const live = await runTraced(`setInterval(() => {}, 100000);`);
    live.session.entrySettled();
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10);
    expect(live.events.find((e) => e.type === "traceFinished")).toMatchObject({ endReason: "idle" });

    const cleared = await runTraced(`const i = setInterval(() => {}, 100000);\nclearInterval(i);`);
    cleared.session.entrySettled();
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10);
    expect(cleared.events.find((e) => e.type === "traceFinished")).toMatchObject({ endReason: "completed" });
  });

  it("reports 'exception' with the first recorded error", async () => {
    const r = await runTraced(`console.log(1);`);
    r.session.userError({ kind: "exception", name: "RangeError", message: "first" });
    r.session.userError({ kind: "exception", name: "Error", message: "second" });
    r.session.entrySettled();
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10);
    expect(r.events.find((e) => e.type === "traceFinished")).toMatchObject({ endReason: "exception", error: { message: "first" } });
  });

  it("flushes buffered frames on a timer so a Stop loses little", async () => {
    const batches: unknown[][] = [];
    const rt = createTraceRuntime({
      runId: asRunId("r"),
      sites: [{ id: 0, kind: "statement", path: "a.ts", line: 1, column: 1, endLine: 1, endColumn: 2, names: [] }],
      stepLimit: 100,
      emitBatch: (f) => batches.push(f),
    });
    (rt.hooks as { step(id: number, a: null): void }).step(0, null);
    expect(batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(batches).toHaveLength(1);
  });
});
