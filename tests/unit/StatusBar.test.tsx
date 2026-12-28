import { act, screen } from "@testing-library/react";
import { afterEach } from "vitest";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { setEditorSession } from "../../src/components/Editor/editorSessionRegistry";
import { languageLabel } from "../../src/components/StatusBar/EditorInfo";
import { asFileId } from "../../src/types/ids";
import { describe, expect, it } from "vitest";
import { StatusBar, statusLabel } from "../../src/components/StatusBar/StatusBar";
import { renderWithServices } from "./testUtils";

describe("StatusBar", () => {
  it("shows Ready for Idle and does not invent cursor or language info when no file is open", () => {
    renderWithServices(<StatusBar />);
    const bar = screen.getByRole("contentinfo");
    expect(bar).toHaveTextContent("Ready");
    expect(bar.textContent).not.toMatch(/Ln|Col|TypeScript|UTF/);
  });

  it("follows execution.status", () => {
    const { store } = renderWithServices(<StatusBar />);
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, status: "Running" } })));
    expect(screen.getByRole("status")).toHaveTextContent("Running");
    expect(statusLabel("Idle")).toBe("Ready");
  });
});

describe("StatusBar run details", () => {
  it("shows entry, stopped, duration, an error and a live worker, never more than was recorded", () => {
    const { store } = renderWithServices(<StatusBar />);
    act(() =>
      store.setState((s) => ({
        ...s,
        execution: {
          status: "Completed",
          entryPath: "main.ts",
          stopped: true,
          lastDurationMs: 1500,
          workerActive: false,
          error: { kind: "exception", name: "RangeError", message: "kaboom" },
        },
      })),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Completed · main.ts · stopped · 1.50 s");
    expect(screen.getByText("RangeError: kaboom")).toBeInTheDocument();
    act(() => store.setState((s) => ({ ...s, execution: { ...s.execution, stopped: false, workerActive: true, error: null } })));
    expect(screen.getByRole("status")).toHaveTextContent("worker still running");
  });
});

describe("StatusBar cursor position", () => {
  afterEach(() => {
    setEditorSession(null);
    document.body.innerHTML = "";
  });

  it("shows 1-based Ln/Col, follows the cursor and the active file, and clears when closed", () => {
    const A = asFileId("a");
    const B = asFileId("b");
    const documents = createInMemoryDocuments([
      { id: A, name: "a.js", content: "one\ntwo\nthree" },
      { id: B, name: "b.css", content: "x" },
    ]);
    const host = document.body.appendChild(document.createElement("div"));
    const session = new EditorSession(host, documents, { tabSize: 2, lineWrapping: false, fontFamily: "monospace" });
    renderWithServices(<StatusBar />);
    expect(screen.queryByTestId("cursor-position")).toBeNull();
    act(() => {
      setEditorSession(session);
      session.activate(A);
    });
    expect(screen.getByTestId("cursor-position")).toHaveTextContent("Ln 1, Col 1");
    act(() => session.view.dispatch({ selection: { anchor: 4 + 3 + 1 + 2 } }));
    expect(screen.getByTestId("cursor-position")).toHaveTextContent("Ln 3, Col 3");
    act(() => session.activate(B));
    expect(screen.getByTestId("cursor-position")).toHaveTextContent("Ln 1, Col 1");
    act(() => session.discard(B));
    expect(screen.queryByTestId("cursor-position")).toBeNull();
    session.destroy();
  });

  it("labels languages", () => {
    expect(languageLabel("html")).toBe("HTML");
    expect(languageLabel("css")).toBe("CSS");
    expect(languageLabel("json")).toBe("JSON");
  });
});
