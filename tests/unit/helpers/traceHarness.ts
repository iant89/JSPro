import { transpileProject } from "../../../src/services/diagnostics/transpile";
import { startTraceSession, type TraceSession, type TraceSessionOptions } from "../../../src/services/execution/traceRuntime";
import type { TraceFrame } from "../../../src/types/debugger";
import { asRunId } from "../../../src/types/ids";
import type { ExecutionEvent } from "../../../src/types/protocol";

const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<unknown>;

export interface HarnessResult {
  events: ExecutionEvent[];
  frames: TraceFrame[];
  session: TraceSession;
  logs: string[];
  /** Earlier-registered timers can write here. */
  /** Error that escaped the program, if any. */
  error: unknown;
  finished: Extract<ExecutionEvent, { type: "traceFinished" }> | undefined;
}

/** Transpiles `source` with instrumentation and runs it against the REAL trace runtime (no mock). */
export async function runTraced(
  source: string,
  opts: { stepLimit?: number; maxLocals?: number; session?: Partial<TraceSessionOptions>; fileName?: string } = {},
): Promise<HarnessResult> {
  const path = opts.fileName ?? "main.ts";
  const { modules, sites } = transpileProject([{ fileId: path, path, content: source }] as never, path, {
    instrument: true,
    ...(opts.maxLocals ? { maxLocals: opts.maxLocals } : {}),
  });
  const code = (modules[0] as { code: string }).code.replace(/^export \{\};?\s*$/m, "");
  const events: ExecutionEvent[] = [];
  // The worker global stands in as a plain object that owns the timer functions, so the session can wrap them.
  const target: Record<string, unknown> = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  const session = startTraceSession({
    runId: asRunId("run1"),
    stepLimit: opts.stepLimit ?? 10_000,
    sites: sites ?? [],
    post: (m) => events.push(m),
    target,
    ...opts.session,
  });
  const logs: string[] = [];
  const fmt = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));
  const globals = {
    console: { log: (...a: unknown[]) => logs.push(a.map(fmt).join(" ")) },
    __jspro: target["__jspro"],
    setTimeout: target["setTimeout"],
    clearTimeout: target["clearTimeout"],
    setInterval: target["setInterval"],
    clearInterval: target["clearInterval"],
  };
  const names = Object.keys(globals);
  let error: unknown;
  try {
    await new AsyncFunction(...names, code)(...names.map((n) => (globals as Record<string, unknown>)[n]));
  } catch (e) {
    error = e;
  }
  session.runtime.flush();
  const frames = events.flatMap((e) => (e.type === "traceBatch" ? e.frames : []));
  const finished = events.find((e) => e.type === "traceFinished") as HarnessResult["finished"];
  return { events, frames, session, logs, error, finished };
}
