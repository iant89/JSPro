import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { workspaceActions } from "../../src/app/appStore";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const loader = vi.hoisted(() => ({ fail: true }));
vi.mock("../../src/components/Editor/loadEditor", () => ({
  loadCodeMirrorEditor: () =>
    loader.fail ? Promise.reject(new Error("chunk 404")) : import("../../src/components/Editor/CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })),
}));

describe("editor chunk load failure", () => {
  it("shows an honest error with Retry, keeps the app alive, and Retry loads the editor", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const A = asFileId("a");
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "x" }]);
    const { store } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    act(() => workspaceActions.openFiles(store, [A]));
    expect(await screen.findByText(/Couldn't load the editor/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "a.ts" })).toBeInTheDocument();
    loader.fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("code-editor")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load the editor/)).toBeNull();
  });
});
