import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, createInitialState } from "../../src/app/appStore";
import { BreakpointManager } from "../../src/services/debugger/BreakpointManager";
import type { Breakpoint } from "../../src/types/debugger";
import { asFileId } from "../../src/types/ids";

const A = asFileId("a");
const B = asFileId("b");

function setup(saved: Breakpoint[] = []) {
  const store = createAppStore(createInitialState());
  const writes: Array<[string, Breakpoint[]]> = [];
  const db = {
    setBreakpoints: vi.fn(async (id: string, list: readonly Breakpoint[]) => void writes.push([id, [...list]])),
    listAllBreakpoints: vi.fn(async () => saved),
  };
  const manager = new BreakpointManager(store, db, 100);
  return { store, db, writes, manager };
}

describe("BreakpointManager", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("mirrors replaced lines into the store, sorted and unique", () => {
    const { manager, store } = setup();
    manager.replace(A, [5, 2, 5]);
    expect(store.getState().debugger.breakpointsByFile[A]).toEqual([
      { fileId: A, line: 2, enabled: true },
      { fileId: A, line: 5, enabled: true },
    ]);
    expect(manager.linesOf(A)).toEqual([2, 5]);
  });

  it("writes once, after the debounce, with the latest list", async () => {
    const { manager, writes } = setup();
    manager.replace(A, [1]);
    manager.replace(A, [1, 3]);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual([[A, [{ fileId: A, line: 1, enabled: true }, { fileId: A, line: 3, enabled: true }]]]);
  });

  it("does not write when nothing changed", async () => {
    const { manager, db } = setup();
    manager.replace(A, [4]);
    await manager.flush();
    manager.replace(A, [4]);
    await vi.advanceTimersByTimeAsync(500);
    expect(db.setBreakpoints).toHaveBeenCalledTimes(1);
  });

  it("removing the last breakpoint writes an empty list so the record is deleted", async () => {
    const { manager, writes } = setup();
    manager.replace(A, [2]);
    await manager.flush();
    manager.replace(A, []);
    await manager.flush();
    expect(writes.at(-1)).toEqual([A, []]);
  });

  it("keeps the enabled flag of a line that stays", () => {
    const { manager, store } = setup([{ fileId: A, line: 2, enabled: false }]);
    return manager.load(() => true).then(() => {
      manager.replace(A, [2, 7]);
      expect(store.getState().debugger.breakpointsByFile[A]).toEqual([
        { fileId: A, line: 2, enabled: false },
        { fileId: A, line: 7, enabled: true },
      ]);
    });
  });

  it("loads saved breakpoints for files that exist and ignores the rest", async () => {
    const { manager, store } = setup([
      { fileId: A, line: 3, enabled: true },
      { fileId: A, line: 1, enabled: true },
      { fileId: B, line: 9, enabled: true },
    ]);
    await manager.load((id) => id === A);
    expect(manager.linesOf(A)).toEqual([1, 3]);
    expect(store.getState().debugger.breakpointsByFile[B]).toBeUndefined();
  });

  it("survives a failing read", async () => {
    const { manager, db } = setup();
    db.listAllBreakpoints.mockRejectedValueOnce(new Error("boom"));
    await expect(manager.load(() => true)).resolves.toBeUndefined();
  });

  it("forget drops a deleted file's breakpoints and cancels its pending write", async () => {
    const { manager, writes } = setup();
    manager.replace(A, [1]);
    manager.forget([A]);
    await vi.advanceTimersByTimeAsync(500);
    expect(writes).toHaveLength(0);
    expect(manager.linesOf(A)).toEqual([]);
  });

  it("a failed write is swallowed (the storage layer reports it)", async () => {
    const { manager, db } = setup();
    db.setBreakpoints.mockRejectedValueOnce(new Error("quota"));
    manager.replace(A, [1]);
    await expect(manager.flush()).resolves.toBeUndefined();
  });
});
