import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorViewStateService } from "../../src/services/workspace/EditorViewStateService";
import { asFileId } from "../../src/types/ids";
import type { EditorViewSnapshot } from "../../src/types/project";

const A = asFileId("a");
const snap = (scrollTop: number): EditorViewSnapshot => ({ fileId: A, selectionAnchor: 1, selectionHead: 1, scrollTop });

describe("EditorViewStateService", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces writes, skips unchanged snapshots and forgets deleted files", async () => {
    const put = vi.fn(async () => undefined);
    const svc = new EditorViewStateService({ getEditorState: async () => undefined, putEditorState: put }, 100);
    svc.record(snap(1));
    svc.record(snap(2));
    svc.record(snap(2));
    expect(put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(snap(2));

    svc.record(snap(3));
    svc.forget([A]);
    await vi.advanceTimersByTimeAsync(200);
    expect(put).toHaveBeenCalledTimes(1);
    expect(svc.get(A)).toBeUndefined();
  });

  it("loads saved state and survives storage failures", async () => {
    const svc = new EditorViewStateService({
      getEditorState: async (id) => {
        if (id === A) return snap(9);
        throw new Error("down");
      },
      putEditorState: async () => undefined,
    });
    await svc.load([A, asFileId("b")]);
    expect(svc.get(A)).toEqual(snap(9));
    expect(svc.get(asFileId("b"))).toBeUndefined();
  });
});
