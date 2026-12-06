import type { TraceCaptureNotes, TraceFrame, TraceFrameKind, TraceStackFrame } from "../../types/debugger";
import type { RuntimeError, SerializedValue, SourceLocation } from "../../types/execution";
import type { ExecutionEvent, InstrumentSite, TraceFinishedEvent } from "../../types/protocol";
import { asRequestId, type RunId } from "../../types/ids";
import { serializeValue, type SerializeLimits } from "../console/serializer";

/**
 * Trace runtime (P5-02): the `__jspro` object that instrumented code calls (see the emit contract at the
 * top of `diagnostics/instrument.ts` and `docs/spikes/P5-01.md`). Runs only inside a fresh Execution worker
 * for a trace run. Record-and-replay: it records what ran and never pauses anything.
 *
 * Rules the spike proved and this file keeps:
 * - Once the cap is hit the runtime stays halted forever: every later `step`/`enter` throws the sentinel again,
 *   which defeats `finally { return }` and `.catch()` handlers. The trace ends at the halt.
 * - Frames are batched, never sent one by one.
 * - Nothing is invented: a name that was not captured is absent from `locals` and counted in `localsOmitted`.
 */

/** Serializer limits per local value (depth 1, 8 items, 80 chars, 24 nodes), from the spike's cost table. */
export const TRACE_VALUE_LIMITS: SerializeLimits = { maxDepth: 1, maxItems: 8, maxStringLength: 80, maxNodes: 24 };
/** Values serialized per step: at most this many names are captured, even if more are in scope. */
export const MAX_LOCALS_PER_STEP = 32;
/** All captured locals of one step together stay under about this many serialized nodes. */
export const MAX_NODES_PER_STEP = 200;
/** Estimated serialized bytes of the whole trace. Past it locals stop being captured; past twice it the trace ends. */
export const TRACE_BYTE_BUDGET = 8 * 1024 * 1024;
/** Innermost calls kept per frame's callStack. `depth` is always exact. */
export const MAX_STACK_ENTRIES = 100;
/** Frames per postMessage, and the longest a buffered frame waits (both bound what a Stop can lose). */
export const BATCH_SIZE = 500;
export const FLUSH_MS = 100;
/** The trace ends when the entry settled, no timeout is pending, and no step ran for this long. */
export const QUIET_MS = 500;

export const STEP_LIMIT_ERROR_NAME = "JSProStepLimit";

/** Thrown by `step`/`enter` when the trace must stop. Instrumented user catch blocks rethrow it. */
export class TraceHaltSentinel extends Error {
  constructor(readonly reason: "step-limit" | "size-limit") {
    super(reason === "step-limit" ? "JSPro trace step limit reached" : "JSPro trace size limit reached");
    this.name = STEP_LIMIT_ERROR_NAME;
  }
}

interface Activation {
  site: number;
  active: boolean;
  returned?: { value: unknown };
}

const UNAVAILABLE = Symbol("jspro.unavailable");

/** Nodes and an approximate byte size of a serialized value (used only to enforce the budgets). */
export function measureValue(v: SerializedValue): { nodes: number; bytes: number } {
  let nodes = 0;
  let bytes = 0;
  const walk = (x: SerializedValue): void => {
    nodes++;
    bytes += 24;
    switch (x.type) {
      case "string":
        bytes += x.value.length * 2;
        break;
      case "bigint":
        bytes += x.value.length * 2;
        break;
      case "symbol":
        bytes += x.description.length * 2;
        break;
      case "function":
        bytes += x.name.length * 2;
        break;
      case "array":
        x.items.forEach(walk);
        break;
      case "object":
        bytes += x.className.length * 2;
        for (const e of x.entries) {
          bytes += e.key.length * 2 + 16;
          walk(e.value);
        }
        break;
      case "map":
        for (const [k, val] of x.entries) {
          walk(k);
          walk(val);
        }
        break;
      case "set":
        x.values.forEach(walk);
        break;
      case "date":
        bytes += x.iso.length * 2;
        break;
      case "regexp":
        bytes += (x.source.length + x.flags.length) * 2;
        break;
      case "error":
        bytes += (x.name.length + x.message.length + (x.stack?.length ?? 0)) * 2;
        break;
      case "unserializable":
        bytes += x.summary.length * 2;
        break;
      default:
        break;
    }
  };
  walk(v);
  return { nodes, bytes };
}

export interface TraceRuntimeOptions {
  runId: RunId;
  sites: readonly InstrumentSite[];
  /** Frames recorded before the step cap halts the run. */
  stepLimit: number;
  /** Receives each batch of frames (frames are never sent one by one). */
  emitBatch(frames: TraceFrame[]): void;
  /** Called once when the runtime halts itself (step cap or size budget), just before the sentinel is thrown. */
  onHalt?(reason: "step-limit" | "size-limit"): void;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  limits?: SerializeLimits;
  byteBudget?: number;
  batchSize?: number;
}

export interface TraceRuntime {
  /** The object installed as `globalThis.__jspro`. */
  hooks: Record<string, unknown>;
  /** True once the trace is over (halted or finished). Later worker output belongs to no trace. */
  readonly ended: boolean;
  frameCount(): number;
  capture(): TraceCaptureNotes;
  /** Sends buffered frames now. */
  flush(): void;
  /** Ends the trace: flushes buffered frames and stops recording. */
  finish(): void;
  /** Records the first uncaught user error (later ones are not kept). */
  recordError(error: RuntimeError): void;
  firstError(): RuntimeError | undefined;
  /** Time of the last recorded step, for the quiet window. */
  lastActivity(): number;
}

export function createTraceRuntime(opts: TraceRuntimeOptions): TraceRuntime {
  const now = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const limits = opts.limits ?? TRACE_VALUE_LIMITS;
  const budget = opts.byteBudget ?? TRACE_BYTE_BUDGET;
  const batchSize = opts.batchSize ?? BATCH_SIZE;
  const sites = opts.sites;

  let buffer: TraceFrame[] = [];
  let timer: unknown = null;
  let count = 0;
  let bytes = 0;
  let halted: TraceHaltSentinel | null = null;
  let ended = false;
  let capturing = true;
  let localsStoppedAt: number | null = null;
  let omittedSteps = 0;
  let error: RuntimeError | undefined;
  let last = now();
  const stack: Activation[] = [];

  const locationCache = new Map<string, SourceLocation>();
  /** One shared object per position: structured clone keeps shared references inside a batch. */
  const location = (path: string, line: number, column: number): SourceLocation => {
    const key = `${path}:${line}:${column}`;
    let loc = locationCache.get(key);
    if (!loc) {
      loc = { fileId: null, path, line, column };
      locationCache.set(key, loc);
    }
    return loc;
  };
  const site = (id: number): InstrumentSite => sites[id] as InstrumentSite;

  const flush = (): void => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    if (buffer.length === 0) return;
    const frames = buffer;
    buffer = [];
    opts.emitBatch(frames);
  };

  const halt = (reason: "step-limit" | "size-limit"): never => {
    if (!halted) {
      halted = new TraceHaltSentinel(reason);
      ended = true;
      flush();
      opts.onHalt?.(reason);
    }
    throw halted;
  };

  const activate = (a: Activation): void => {
    if (!a.active) {
      a.active = true;
      stack.push(a);
    }
  };
  const deactivate = (a: Activation): void => {
    if (!a.active) return;
    a.active = false;
    const i = stack.lastIndexOf(a);
    if (i >= 0) stack.splice(i, 1);
  };

  const callStack = (): TraceStackFrame[] => {
    const from = Math.max(0, stack.length - MAX_STACK_ENTRIES);
    const out: TraceStackFrame[] = [];
    for (let i = from; i < stack.length; i++) {
      const s = site((stack[i] as Activation).site);
      out.push({ functionName: s.functionName ?? "(anonymous)", location: location(s.path, s.line, s.column) });
    }
    return out;
  };

  const capture = (value: unknown): SerializedValue => {
    try {
      return serializeValue(value, limits);
    } catch {
      return { type: "unserializable", summary: "[value could not be serialized]" };
    }
  };

  const record = (
    kind: TraceFrameKind,
    s: InstrumentSite,
    thunk: (() => unknown[]) | undefined,
    returned?: { value: unknown },
  ): void => {
    if (count >= opts.stepLimit) halt("step-limit");
    if (bytes > budget * 2) halt("size-limit");

    const stackFrames = callStack();
    const locals: Record<string, SerializedValue> = {};
    const unavailable: string[] = [];
    let omitted = s.omittedNames ?? 0;
    let frameBytes = 160 + stackFrames.length * 90;

    if (thunk && s.names.length > 0) {
      if (capturing && bytes > budget) {
        capturing = false;
        localsStoppedAt = count;
      }
      if (!capturing) {
        omitted += s.names.length;
      } else {
        let values: unknown[] | null = null;
        try {
          values = thunk();
        } catch {
          values = null; // reading a name threw: nothing is invented, the names count as not captured
        }
        if (values === null) {
          omitted += s.names.length;
        } else {
          let nodes = 0;
          for (let i = 0; i < s.names.length && i < MAX_LOCALS_PER_STEP; i++) {
            const name = s.names[i] as string;
            const v = values[i];
            if (v === UNAVAILABLE) {
              unavailable.push(name);
              frameBytes += name.length * 2 + 16;
              continue;
            }
            if (nodes >= MAX_NODES_PER_STEP) {
              omitted++;
              continue;
            }
            const ser = capture(v);
            const m = measureValue(ser);
            nodes += m.nodes;
            frameBytes += m.bytes + name.length * 2 + 16;
            locals[name] = ser;
          }
          if (s.names.length > MAX_LOCALS_PER_STEP) omitted += s.names.length - MAX_LOCALS_PER_STEP;
        }
      }
    }

    const frame: TraceFrame = {
      index: count,
      kind,
      location: location(s.path, s.line, s.column),
      endLocation: location(s.path, s.endLine, s.endColumn),
      depth: stack.length,
      callStack: stackFrames,
      locals,
      unavailableLocals: unavailable,
      ...(omitted > 0 ? { localsOmitted: omitted } : {}),
    };
    if (returned) {
      const rv = capture(returned.value);
      frame.returnValue = rv;
      frameBytes += measureValue(rv).bytes;
    }
    if (omitted > 0) omittedSteps++;
    count++;
    bytes += frameBytes;
    last = now();
    buffer.push(frame);
    if (buffer.length >= batchSize) flush();
    else if (timer === null) timer = setTimer(flush, FLUSH_MS);
  };

  const hooks = {
    U: UNAVAILABLE,
    T(read: () => unknown): unknown {
      try {
        return read();
      } catch {
        return UNAVAILABLE;
      }
    },
    step(id: number, a: Activation | null, thunk?: () => unknown[]): void {
      if (halted) throw halted;
      if (ended) return;
      if (a) activate(a);
      record("statement", site(id), thunk);
    },
    enter(id: number, thunk?: () => unknown[]): Activation {
      if (halted) throw halted;
      const a: Activation = { site: id, active: true };
      if (ended) return a;
      stack.push(a);
      try {
        record("function-enter", site(id), thunk);
      } catch (e) {
        deactivate(a);
        throw e;
      }
      return a;
    },
    exit(a: Activation): void {
      if (!a.active) return;
      if (!halted && !ended && count < opts.stepLimit && bytes <= budget * 2) {
        record("function-exit", site(a.site), undefined, a.returned);
      }
      deactivate(a);
    },
    ret<T>(a: Activation, value: T): T {
      a.returned = { value };
      return value;
    },
    suspend<T>(a: Activation, value: T): T {
      deactivate(a);
      return value;
    },
    resume<T>(a: Activation, value: T): T {
      activate(a);
      return value;
    },
    rethrow(e: unknown, a: Activation | null): void {
      if (a) activate(a);
      if (halted && e === halted) throw e;
    },
  };

  return {
    hooks,
    get ended() {
      return ended;
    },
    frameCount: () => count,
    capture: () => ({ stepsWithOmittedLocals: omittedSteps, localsStoppedAtStep: localsStoppedAt }),
    flush,
    finish() {
      ended = true;
      flush();
    },
    recordError(e) {
      error ??= e;
    },
    firstError: () => error,
    lastActivity: () => last,
  };
}

/** Message for the final `traceFinished` event of a halted or settled trace. */
export function buildFinishedEvent(
  runId: RunId,
  runtime: TraceRuntime,
  endReason: TraceFinishedEvent["endReason"],
  stepLimit: number,
  id: number,
): TraceFinishedEvent {
  const error = runtime.firstError();
  return {
    type: "traceFinished",
    id: asRequestId(`trace-end-${id}`),
    runId,
    endReason,
    stepLimit,
    frameCount: runtime.frameCount(),
    ...(error ? { error } : {}),
    capture: runtime.capture(),
  };
}

export interface TraceSessionOptions {
  runId: RunId;
  stepLimit: number;
  sites: readonly InstrumentSite[];
  post(message: ExecutionEvent): void;
  /** Where `__jspro` is installed (the worker's global object). */
  target: Record<string, unknown>;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  quietMs?: number;
  byteBudget?: number;
  batchSize?: number;
}

/** What the Execution worker drives: installs the runtime, filters sentinel noise, ends the trace. */
export interface TraceSession {
  runtime: TraceRuntime;
  /** False once the trace is over: the worker then drops further error and result messages (the sentinel is not a user error). */
  accepting(): boolean;
  /** An uncaught user error happened (it is also recorded as the trace's error). */
  userError(error: RuntimeError): void;
  /** The entry module settled; the trace ends after the quiet window. */
  entrySettled(): void;
}

export function startTraceSession(o: TraceSessionOptions): TraceSession {
  const now = o.now ?? (() => Date.now());
  const quiet = o.quietMs ?? QUIET_MS;
  let finished = false;
  let seq = 0;

  // Timers the user program sets must not end the trace early: count pending one-shot timeouts and live
  // intervals by wrapping the worker globals. The runtime's own timers use the originals, captured first.
  type TimerFn = (...args: unknown[]) => unknown;
  const g = o.target as { setTimeout?: TimerFn; clearTimeout?: TimerFn; setInterval?: TimerFn; clearInterval?: TimerFn };
  const origSet = g.setTimeout;
  const origClear = g.clearTimeout;
  const origSetInterval = g.setInterval;
  const origClearInterval = g.clearInterval;
  const pendingTimeouts = new Set<unknown>();
  const liveIntervals = new Set<unknown>();
  if (typeof origSet === "function" && typeof origClear === "function") {
    g.setTimeout = (fn: unknown, ms?: unknown, ...args: unknown[]) => {
      if (typeof fn !== "function") return origSet.call(g, fn, ms, ...args);
      const handle: unknown = origSet.call(
        g,
        (...cbArgs: unknown[]) => {
          pendingTimeouts.delete(handle);
          return (fn as TimerFn)(...cbArgs);
        },
        ms,
        ...args,
      );
      pendingTimeouts.add(handle);
      return handle;
    };
    g.clearTimeout = (handle?: unknown) => {
      pendingTimeouts.delete(handle);
      return origClear.call(g, handle);
    };
  }
  if (typeof origSetInterval === "function" && typeof origClearInterval === "function") {
    g.setInterval = (fn: unknown, ms?: unknown, ...args: unknown[]) => {
      const handle: unknown = origSetInterval.call(g, fn, ms, ...args);
      liveIntervals.add(handle);
      return handle;
    };
    g.clearInterval = (handle?: unknown) => {
      liveIntervals.delete(handle);
      return origClearInterval.call(g, handle);
    };
  }
  const setTimer =
    o.setTimer ?? ((fn: () => void, ms: number) => (typeof origSet === "function" ? origSet.call(g, fn, ms) : setTimeout(fn, ms)));
  const clearTimer =
    o.clearTimer ?? ((h: unknown) => (typeof origClear === "function" ? origClear.call(g, h) : clearTimeout(h as ReturnType<typeof setTimeout>)));

  const post = (frames: TraceFrame[]) =>
    o.post({ type: "traceBatch", id: asRequestId(`trace-batch-${seq++}`), runId: o.runId, frames });

  const endWith = (reason: TraceFinishedEvent["endReason"]): void => {
    if (finished) return;
    finished = true;
    runtime.finish();
    o.post(buildFinishedEvent(o.runId, runtime, reason, o.stepLimit, seq++));
  };

  const runtime = createTraceRuntime({
    runId: o.runId,
    sites: o.sites,
    stepLimit: o.stepLimit,
    emitBatch: post,
    onHalt: (reason) => endWith(reason),
    now,
    setTimer,
    clearTimer,
    byteBudget: o.byteBudget,
    batchSize: o.batchSize,
  });
  o.target["__jspro"] = runtime.hooks;

  const watch = (): void => {
    if (finished) return;
    const idle = now() - runtime.lastActivity();
    if (idle < quiet) {
      setTimer(watch, quiet - idle);
    } else if (pendingTimeouts.size > 0) {
      // A setTimeout is still waiting to run: the program is not finished. The wall-clock cap and Stop still bound this.
      setTimer(watch, quiet);
    } else if (liveIntervals.size > 0) {
      endWith("idle"); // a setInterval never settles; this is inactivity, not completion
    } else {
      endWith(runtime.firstError() ? "exception" : "completed");
    }
  };

  return {
    runtime,
    accepting: () => !finished,
    userError: (error) => runtime.recordError(error),
    entrySettled: () => {
      setTimer(watch, quiet);
    },
  };
}
