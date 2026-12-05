import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { workspaceActions } from "../../src/app/appStore";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { detectLineSeparator } from "../../src/components/Editor/lineSeparator";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

describe("detectLineSeparator", () => {
  it("chooses CRLF, CR or an explicit LF", () => {
    expect(detectLineSeparator("a\r\nb\r\n")).toBe("\r\n");
    expect(detectLineSeparator("a\rb\r")).toBe("\r");
    expect(detectLineSeparator("a\nb\n")).toBe("\n");
    expect(detectLineSeparator("a\r\nb\nc")).toBe("\n");
    expect(detectLineSeparator("no breaks")).toBe("\n");
  });
});

describe("editing keeps the file's line endings", () => {
  const A = asFileId("a");
  const cases: [string, string, string][] = [
    ["CRLF", "a\r\nb  \r\n\r\nc", "\r\n"],
    ["CR", "a\rb\r", "\r"],
    ["mixed", "a\r\nb\nc\rd\n", "\n"],
    ["LF with BOM", "﻿a\nb\n", "\n"],
  ];
  it.each(cases)("%s: one inserted character changes only that character", async (_label, original, separator) => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.js", content: original }]);
    const { store } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    act(() => workspaceActions.openFiles(store, [A]));
    await screen.findByTestId("code-editor");
    const view = EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
    view.dispatch({ changes: { from: 0, insert: "X" } });
    expect(documents.get(A)!.content).toBe("X" + original);
    // A new line uses the file's own separator.
    view.dispatch({ changes: { from: view.state.doc.length, insert: view.state.lineBreak } });
    expect(documents.get(A)!.content).toBe("X" + original + separator);
  });
});
