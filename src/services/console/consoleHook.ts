import type { ConsoleEntry, ConsoleLevel } from "../../types/execution";
import { serializeValue } from "./serializer";

/**
 * Replaces the console methods of a global (the Execution worker's, or the preview iframe's) so
 * every call is serialized and emitted as a ConsoleEntry body. The original methods are still
 * called, so DevTools keeps working. Dependency-free (types + serializer) so P4-06 can reuse it
 * inside the preview iframe.
 */

export type ConsoleEntryBody = Omit<ConsoleEntry, "runId" | "origin">;

export interface ConsoleLike {
  [method: string]: unknown;
}

export interface ConsoleHookOptions {
  emit(entry: ConsoleEntryBody): void;
  /** Prefix for entry ids; unique per run. */
  idPrefix: string;
  now?: () => number;
  /** Entries emitted before the output limit notice. */
  maxEntries?: number;
}

export const DEFAULT_MAX_ENTRIES = 2_000;

/** Installs the hook and returns a function that restores the original methods. */
export function installConsole(target: ConsoleLike, options: ConsoleHookOptions): () => void {
  const now = options.now ?? (() => Date.now());
  const max = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  let seq = 0;
  let depth = 0;
  let limited = false;
  const timers = new Map<string, number>();
  const counts = new Map<string, number>();
  const originals = new Map<string, unknown>();

  const emit = (level: ConsoleLevel, args: unknown[], extra: Partial<ConsoleEntryBody> = {}) => {
    if (level === "clear") {
      options.emit({ id: `${options.idPrefix}:${seq++}`, level, args: [], depth: 0, timestamp: now() });
      return;
    }
    if (seq >= max) {
      if (limited) return;
      limited = true;
      options.emit({
        id: `${options.idPrefix}:${seq++}`,
        level: "warn",
        args: [{ type: "string", value: `Console output limit reached (${max} entries). Further output from this run is not shown.` }],
        depth: 0,
        timestamp: now(),
      });
      return;
    }
    options.emit({
      id: `${options.idPrefix}:${seq++}`,
      level,
      args: args.map((a) => serializeValue(a)),
      depth,
      timestamp: now(),
      ...extra,
    });
  };

  const labelOf = (v: unknown): string => (v === undefined ? "default" : String(v));

  const wrap = (name: string, impl: (...args: unknown[]) => void) => {
    const original = target[name];
    originals.set(name, original);
    target[name] = (...args: unknown[]) => {
      try {
        impl(...args);
      } catch {
        // A console call must never throw into user code because of the bridge.
      }
      if (typeof original === "function") (original as (...a: unknown[]) => void).apply(target, args);
    };
  };

  for (const level of ["log", "info", "warn", "error", "debug", "table"] as const) {
    wrap(level, (...args) => emit(level, args));
  }
  wrap("dir", (...args) => emit("log", args.slice(0, 1)));
  wrap("trace", (...args) => emit("debug", ["Trace:", ...args], { label: "trace" }));
  wrap("assert", (condition, ...args) => {
    if (!condition) emit("error", ["Assertion failed", ...args]);
  });
  const openGroup = (...args: unknown[]) => {
    emit("group", args, { label: args.length === 0 ? "console.group" : args.map((a) => (typeof a === "string" ? a : "…")).join(" ") });
    depth++;
  };
  wrap("group", openGroup);
  wrap("groupCollapsed", openGroup);
  wrap("groupEnd", () => {
    if (depth === 0) return;
    depth--;
    emit("groupEnd", []);
  });
  wrap("time", (label) => {
    const key = labelOf(label);
    timers.set(key, now());
    emit("time", [`${key}: timer started`], { label: key });
  });
  const elapsed = (key: string): string | null => {
    const start = timers.get(key);
    return start === undefined ? null : `${key}: ${Math.max(0, now() - start)} ms`;
  };
  wrap("timeLog", (label, ...rest) => {
    const key = labelOf(label);
    const shown = elapsed(key);
    emit("time", shown === null ? [`Timer '${key}' does not exist`] : [shown, ...rest], { label: key });
  });
  wrap("timeEnd", (label) => {
    const key = labelOf(label);
    const shown = elapsed(key);
    timers.delete(key);
    emit("timeEnd", [shown ?? `Timer '${key}' does not exist`], { label: key });
  });
  wrap("count", (label) => {
    const key = labelOf(label);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    emit("log", [`${key}: ${n}`]);
  });
  wrap("countReset", (label) => {
    counts.delete(labelOf(label));
  });
  wrap("clear", () => emit("clear", []));

  return () => {
    for (const [name, original] of originals) target[name] = original;
  };
}
