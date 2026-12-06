import { describe, expect, it } from "vitest";
import { createAppStore, diagnosticsActions, settingsActions, workspaceActions } from "../../src/app/appStore";
import { diagnosticFingerprint, looseDiagnosticFingerprint } from "../../src/services/diagnostics/DiagnosticFingerprint";
import { MemoryStore } from "../../src/services/files/MemoryStore";
import { DiagnosticTimelineService } from "../../src/services/timeline/DiagnosticTimelineService";
import { diffDiagnostics } from "../../src/services/timeline/diffDiagnostics";
import { asFileId, asProjectId } from "../../src/types/ids";
import type { Diagnostic } from "../../src/types/diagnostics";

const F = asFileId("f1");
const P = asProjectId("p1");

function diag(over: Partial<Diagnostic> & { message?: string; line?: number; enclosing?: string } = {}): Diagnostic {
  const { line = 1, enclosing = "let x = y;", ...rest } = over;
  const input = { category: "error" as const, code: "TS2304", fileId: F, message: over.message ?? "Cannot find name 'y'.", enclosingText: enclosing, startLine: line };
  const fingerprint = diagnosticFingerprint({ ...input, category: rest.category ?? input.category });
  return {
    id: `${fingerprint}:1`,
    fileId: F,
    code: "TS2304",
    category: "error",
    message: input.message,
    source: "semantic",
    startLine: line,
    startColumn: 5,
    fingerprint,
    looseFingerprint: looseDiagnosticFingerprint({ ...input, category: rest.category ?? input.category }),
    ...rest,
  };
}

const types = (cs: ReturnType<typeof diffDiagnostics>) => cs.map((c) => c.eventType);

describe("fingerprint variants", () => {
  it("loose fingerprint ignores the line bucket; strict one does not", () => {
    const base = { category: "error" as const, code: "TS1", fileId: F, message: "m", enclosingText: "x" };
    expect(looseDiagnosticFingerprint({ ...base, startLine: 1 })).toBe(looseDiagnosticFingerprint({ ...base, startLine: 45 }));
    expect(diagnosticFingerprint({ ...base, startLine: 1 })).not.toBe(diagnosticFingerprint({ ...base, startLine: 45 }));
    expect(diagnosticFingerprint({ ...base, startLine: 3 })).toBe(diagnosticFingerprint({ ...base, startLine: 4 }));
  });
});

describe("diffDiagnostics", () => {
  it("created, resolved, reintroduced", () => {
    const seen = new Set<string>();
    const a = diag();
    expect(types(diffDiagnostics([], [a], seen))).toEqual(["created"]);
    expect(types(diffDiagnostics([a], [], seen))).toEqual(["resolved"]);
    expect(types(diffDiagnostics([], [a], seen))).toEqual(["reintroduced"]);
  });
  it("unchanged gives nothing", () => {
    const a = diag();
    expect(diffDiagnostics([a], [{ ...a }], new Set())).toEqual([]);
  });
  it("location-changed when only the bucket differs", () => {
    const a = diag({ line: 3 });
    const b = diag({ line: 45 });
    expect(a.fingerprint).not.toBe(b.fingerprint);
    const [c, ...rest] = diffDiagnostics([a], [b], new Set());
    expect(rest).toEqual([]);
    expect(c!.eventType).toBe("location-changed");
  });
  it("severity-changed", () => {
    const a = diag();
    const b = diag({ category: "warning" });
    expect(types(diffDiagnostics([a], [b], new Set()))).toEqual(["severity-changed"]);
  });
  it("changed when the message differs at the same code and line", () => {
    const a = diag();
    const b = diag({ message: "Cannot find name 'z'.", enclosing: "let x = z;" });
    expect(types(diffDiagnostics([a], [b], new Set()))).toEqual(["changed"]);
  });
  it("unrelated pair stays resolved + created", () => {
    const a = diag();
    const b = diag({ code: "TS2322", message: "Type", line: 9, enclosing: "other" });
    expect(types(diffDiagnostics([a], [b], new Set())).sort()).toEqual(["created", "resolved"]);
  });
});

function setup(opts: { max?: number } = {}) {
  const store = createAppStore();
  const db = new MemoryStore();
  let t = 1000;
  let n = 0;
  const timers: Array<() => void> = [];
  const svc = new DiagnosticTimelineService({
    store,
    db,
    now: () => (t += 10),
    newId: () => `e${++n}`,
    ...(opts.max !== undefined ? { maxEvents: opts.max } : {}),
    setTimer: (fn) => {
      timers.push(fn);
      return timers.length - 1;
    },
    clearTimer: (h) => {
      timers[h as number] = () => undefined;
    },
  });
  workspaceActions.setActiveProject(store, P);
  svc.start();
  let version = 0;
  const analyze = async (items: Diagnostic[]) => {
    diagnosticsActions.setResult(store, { version: ++version, diagnostics: items, durationMs: 1 });
    const fire = timers.splice(0).pop();
    fire?.();
    await svc.idle();
  };
  return { store, db, svc, analyze, events: () => db.listTimeline(P) };
}

describe("DiagnosticTimelineService", () => {
  it("records the first analysis as created, plus one analysis-completed", async () => {
    const s = setup();
    await s.analyze([diag()]);
    const ev = await s.events();
    expect(ev.map((e) => e.eventType)).toEqual(["created", "analysis-completed"]);
    expect(ev[1]!.message).toContain("1 created");
    expect(s.store.getState().timeline.events).toHaveLength(2);
  });

  it("idle re-analysis adds nothing", async () => {
    const s = setup();
    await s.analyze([diag()]);
    await s.analyze([diag()]);
    await s.analyze([]);
    await s.analyze([]);
    expect((await s.events()).map((e) => e.eventType)).toEqual(["created", "analysis-completed", "resolved", "analysis-completed"]);
  });

  it("a 30-keystroke session settles into one meaningful transition", async () => {
    const s = setup();
    await s.analyze([diag()]);
    // 30 results arrive without the settle window firing in between.
    for (let i = 0; i < 30; i++) {
      diagnosticsActions.setResult(s.store, { version: 100 + i, diagnostics: i % 2 ? [] : [diag({ message: `m${i}` })], durationMs: 1 });
    }
    diagnosticsActions.setResult(s.store, { version: 200, diagnostics: [diag()], durationMs: 1 });
    expect((await s.events()).length).toBe(2);
  });

  it("honors timelineAutoRecord and does not flood on re-enable", async () => {
    const s = setup();
    settingsActions.patch(s.store, { timelineAutoRecord: false });
    await s.analyze([diag()]);
    expect(await s.events()).toEqual([]);
    settingsActions.patch(s.store, { timelineAutoRecord: true });
    await s.analyze([diag()]);
    expect(await s.events()).toEqual([]);
    await s.analyze([]);
    expect((await s.events()).map((e) => e.eventType)).toEqual(["resolved", "analysis-completed"]);
  });

  it("prunes the oldest events beyond the cap and marks the slice truncated", async () => {
    const s = setup({ max: 4 });
    await s.analyze([diag()]); // created + completed
    await s.analyze([]); // resolved + completed -> 4
    expect(s.store.getState().timeline.truncated).toBe(true); // at cap
    await s.analyze([diag()]); // reintroduced + completed -> 6, prune 2
    const ev = await s.events();
    expect(ev).toHaveLength(4);
    expect(ev.map((e) => e.eventType)).toEqual(["resolved", "analysis-completed", "reintroduced", "analysis-completed"]);
    expect(s.store.getState().timeline.truncated).toBe(true);
  });

  it("adopts the first analysis silently when events were already saved, and remembers resolved ones", async () => {
    const db = new MemoryStore();
    const a = diag();
    await db.addTimelineEvents([
      { id: "old", projectId: P, fileId: F, diagnosticFingerprint: a.fingerprint, eventType: "resolved", timestamp: 1, message: "x" },
    ]);
    const store = createAppStore();
    workspaceActions.setActiveProject(store, P);
    const timers: Array<() => void> = [];
    const svc = new DiagnosticTimelineService({ store, db, setTimer: (fn) => timers.push(fn), clearTimer: () => undefined });
    svc.start();
    const run = async (items: Diagnostic[], v: number) => {
      diagnosticsActions.setResult(store, { version: v, diagnostics: items, durationMs: 1 });
      timers.splice(0).pop()?.();
      await svc.idle();
    };
    await run([], 1);
    expect(await db.listTimeline(P)).toHaveLength(1);
    await run([a], 2);
    expect((await db.listTimeline(P)).map((e) => e.eventType)).toEqual(["resolved", "reintroduced", "analysis-completed"]);
  });
});

describe("DiagnosticTimelineService.clear", () => {
  it("deletes stored events, empties the store and forgets the baseline", async () => {
    const s = setup();
    await s.analyze([diag()]);
    expect(await s.events()).toHaveLength(2);
    expect(await s.svc.clear(P)).toBe(true);
    expect(await s.events()).toEqual([]);
    expect(s.store.getState().timeline).toMatchObject({ events: [], truncated: false, error: null });
    // The baseline is gone, so the same problem is recorded as created again.
    await s.analyze([diag()]);
    expect((await s.events()).map((e) => e.eventType)).toEqual(["created", "analysis-completed"]);
  });

  it("reports a storage failure and keeps the events", async () => {
    const s = setup();
    await s.analyze([diag()]);
    s.db.clearTimeline = () => Promise.reject(new Error("disk full"));
    expect(await s.svc.clear(P)).toBe(false);
    expect(s.store.getState().timeline.error).toContain("disk full");
    expect(s.store.getState().timeline.events).toHaveLength(2);
  });
});
