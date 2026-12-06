import { transpileProject } from "../../../src/services/diagnostics/transpile";
import type { InstrumentSite } from "../../../src/types/protocol";

/**
 * Minimal stand-in for the P5-02 trace runtime, used only to prove what the transformer emits.
 * Semantics the real runtime must match: every frame counts toward the cap; once halted, every
 * later step/enter throws the sentinel again; `rethrow` re-throws the sentinel from user catch blocks.
 */
export class StepLimitSentinel extends Error {
  constructor() {
    super("step limit");
  }
}

interface Activation {
  site: number;
  active: boolean;
  returned?: { value: unknown };
}

export interface MockFrame {
  kind: "statement" | "function-enter" | "function-exit";
  line: number;
  depth: number;
  stack: string[];
  locals: Record<string, unknown>;
  unavailable: string[];
  returnValue?: unknown;
}

export const UNAVAILABLE = Symbol("unavailable");

export function createMockRuntime(sites: InstrumentSite[], limit: number) {
  const frames: MockFrame[] = [];
  const stack: Activation[] = [];
  let halted = false;
  const sentinel = new StepLimitSentinel();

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
  const names = (): string[] => stack.map((s) => (sites[s.site] as InstrumentSite).functionName ?? "?");
  const record = (kind: MockFrame["kind"], site: InstrumentSite, thunk: (() => unknown[]) | undefined, extra: Partial<MockFrame> = {}): void => {
    if (frames.length >= limit) {
      halted = true;
      throw sentinel;
    }
    const locals: Record<string, unknown> = {};
    const unavailable: string[] = [];
    if (thunk) {
      const values = thunk();
      site.names.forEach((n, i) => {
        if (values[i] === UNAVAILABLE) unavailable.push(n);
        else locals[n] = values[i];
      });
    }
    frames.push({ kind, line: site.line, depth: stack.length, stack: names(), locals, unavailable, ...extra });
  };

  const runtime = {
    U: UNAVAILABLE,
    T(read: () => unknown): unknown {
      try {
        return read();
      } catch {
        return UNAVAILABLE;
      }
    },
    step(id: number, a: Activation | null, thunk?: () => unknown[]): void {
      if (halted) throw sentinel;
      if (a) activate(a);
      record("statement", sites[id] as InstrumentSite, thunk);
    },
    enter(id: number, thunk?: () => unknown[]): Activation {
      if (halted) throw sentinel;
      const a: Activation = { site: id, active: true };
      stack.push(a);
      try {
        record("function-enter", sites[id] as InstrumentSite, thunk);
      } catch (e) {
        deactivate(a);
        throw e;
      }
      return a;
    },
    exit(a: Activation): void {
      if (!a.active) return;
      const site = sites[a.site] as InstrumentSite;
      if (!halted && frames.length < limit) {
        record("function-exit", site, undefined, a.returned ? { returnValue: a.returned.value } : {});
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
      if (e === sentinel) throw e;
    },
  };
  return { runtime, frames, sentinel, isHalted: () => halted, stackDepth: () => stack.length };
}

export interface RunOutput {
  logs: string[];
  frames: MockFrame[];
  halted: boolean;
  /** Error that escaped the program, if any. */
  error: unknown;
  stackDepthAfter: number;
  sentinel: StepLimitSentinel;
}

const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<unknown>;

/** Transpile `source` (instrumented or not) and run it as an async function body; ESM syntax is not supported here. */
export async function runProgram(
  source: string,
  opts: { instrument: boolean; limit?: number; fileName?: string; globals?: Record<string, unknown> },
): Promise<RunOutput> {
  const path = opts.fileName ?? "main.ts";
  const { modules, sites } = transpileProject([{ fileId: path, path, content: source }] as never, path, { instrument: opts.instrument });
  // .mjs/.js emit `export {}` for module files; the harness runs the body as a plain function.
  const code = (modules[0] as { code: string }).code.replace(/^export \{\};?\s*$/m, "");
  const mock = createMockRuntime(sites ?? [], opts.limit ?? 10_000);
  const logs: string[] = [];
  const fmt = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));
  const globals = { console: { log: (...a: unknown[]) => logs.push(a.map(fmt).join(" ")) }, __jspro: mock.runtime, ...opts.globals };
  const names = Object.keys(globals);
  let error: unknown;
  try {
    await new AsyncFunction(...names, code)(...names.map((n) => (globals as Record<string, unknown>)[n]));
    // let un-awaited async work finish
    await new Promise((r) => setTimeout(r, 0));
  } catch (e) {
    error = e;
  }
  return { logs, frames: mock.frames, halted: mock.isHalted(), error, stackDepthAfter: mock.stackDepth(), sentinel: mock.sentinel };
}
