import { describe, expect, it } from "vitest";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { asFileId } from "../../src/types/ids";

const A = asFileId("a");

/** CodeMirror injects its theme CSS through CSSOM; collect every rule's text. */
function allCss(): string {
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .map((rule) => rule.cssText)
    .join("\n");
}

describe("editor caret", () => {
  it("draws a visible accent caret with its own layer (not the base theme's black 1.2px line)", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "const x = 1;\n" }]);
    const session = new EditorSession(
      host,
      documents,
      { tabSize: 2, lineWrapping: false, fontFamily: "monospace" },
      { get: () => undefined, record: () => {} },
    );
    session.activate(A);

    // drawSelection() must be active, otherwise there is no caret element at all.
    expect(host.querySelector(".cm-cursorLayer")).not.toBeNull();

    const css = allCss();
    const rules = css.split("\n").filter((r) => r.includes(".cm-cursor") && r.includes("border-left"));
    const ours = rules.find((r) => r.includes("var(--color-accent)"));
    expect(ours, "caret rule using the accent colour").toBeDefined();
    expect(ours).toMatch(/border-left-width:\s*2px/);
    expect(ours).toMatch(/border-left-color:\s*var\(--color-accent\)/);

    session.destroy();
  });
});
