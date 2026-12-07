import { describe, expect, it } from "vitest";
import { createAppStore, createInitialState, userscriptActions } from "../../src/app/appStore";
import type { FileId } from "../../src/types/ids";

describe("userscript slice", () => {
  it("starts closed with no target", () => {
    expect(createInitialState().userscript).toEqual({ editorOpen: false, targetFileId: null });
  });

  it("opens for a file and closes again", () => {
    const store = createAppStore();
    userscriptActions.open(store, "f1" as FileId);
    expect(store.getState().userscript).toEqual({ editorOpen: true, targetFileId: "f1" });
    userscriptActions.close(store);
    expect(store.getState().userscript).toEqual({ editorOpen: false, targetFileId: null });
  });
});
