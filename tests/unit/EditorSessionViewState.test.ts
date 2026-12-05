import { describe, expect, it } from "vitest";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { asFileId } from "../../src/types/ids";
import type { EditorViewSnapshot } from "../../src/types/project";

const A = asFileId("a");
const B = asFileId("b");
const options = { tabSize: 2, lineWrapping: false, fontFamily: "monospace" };

function make(saved: EditorViewSnapshot[] = []) {
  const snapshots = new Map(saved.map((s) => [s.fileId, s]));
  const recorded: EditorViewSnapshot[] = [];
  const sink = {
    get: (id: typeof A) => snapshots.get(id),
    record: (s: EditorViewSnapshot) => {
      recorded.push(s);
      snapshots.set(s.fileId, s);
    },
  };
  const documents = createInMemoryDocuments([
    { id: A, name: "a.ts", content: "0123456789\n" },
    { id: B, name: "b.ts", content: "abc" },
  ]);
  const session = new EditorSession(document.body.appendChild(document.createElement("div")), documents, options, sink);
  return { session, recorded };
}

describe("EditorSession view state", () => {
  it("restores a saved selection when a file is first shown", () => {
    const { session } = make([{ fileId: A, selectionAnchor: 2, selectionHead: 5, scrollTop: 0 }]);
    session.activate(A);
    const sel = session.view.state.selection.main;
    expect([sel.anchor, sel.head]).toEqual([2, 5]);
    session.destroy();
  });

  it("clamps a stale selection to the document", () => {
    const { session } = make([{ fileId: B, selectionAnchor: 99, selectionHead: 500, scrollTop: 0 }]);
    session.activate(B);
    expect(session.view.state.selection.main.head).toBe(3);
    session.destroy();
  });

  it("records the cursor on selection change and when leaving a tab", () => {
    const { session, recorded } = make();
    session.activate(A);
    session.view.dispatch({ selection: { anchor: 4 } });
    expect(recorded.at(-1)).toMatchObject({ fileId: A, selectionAnchor: 4, selectionHead: 4 });
    session.view.dispatch({ selection: { anchor: 7 } });
    session.activate(B);
    expect(recorded.at(-1)).toMatchObject({ fileId: A, selectionHead: 7 });
    session.destroy();
  });
});
