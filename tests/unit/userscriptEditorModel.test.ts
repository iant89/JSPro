import { describe, expect, it } from "vitest";
import { directivesFromForm, formFromDirectives, formProblem, formSnapshot, isUserscriptEditable, newRow } from "../../src/components/UserscriptEditor/model";
import { parseUserscript, updateMetadata } from "../../src/services/export/userscriptMetadata";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { undo } from "@codemirror/commands";
import { asFileId } from "../../src/types/ids";

const SRC = [
  "// ==UserScript==",
  "// @name        A",
  "// @match       https://a/*",
  "// @resource    css https://x/y.css",
  "// @custom      z",
  "// ==/UserScript==",
  "code();",
].join("\n");

describe("userscript form model", () => {
  it("an untouched form reproduces the source byte for byte", () => {
    const meta = parseUserscript(SRC)!;
    const form = formFromDirectives(meta.directives);
    expect(updateMetadata(SRC, directivesFromForm(meta.directives, form))).toBe(SRC);
  });

  it("splits resources into name and URL and detects incomplete rows", () => {
    const form = formFromDirectives(parseUserscript(SRC)!.directives);
    expect(form.lists.resource[0]).toMatchObject({ value: "css", url: "https://x/y.css" });
    form.lists.resource.push(newRow(null, "only-name", ""));
    expect(formProblem(form)).toBe("Each resource needs both a name and a URL.");
    form.lists.resource[1]!.url = "u";
    form.lists.resource[1]!.value = "two words";
    expect(formProblem(form)).toBe("A resource name cannot contain spaces.");
  });

  it("clearing a field removes its line; new fields land next to related ones", () => {
    const meta = parseUserscript(SRC)!;
    const form = formFromDirectives(meta.directives);
    form.single.name.value = "";
    form.single.version.value = "1.0";
    form.lists.match.push(newRow(null, "https://b/*"));
    const out = updateMetadata(SRC, directivesFromForm(meta.directives, form));
    expect(parseUserscript(out)!.directives.map((d) => `${d.key}=${d.value}`)).toEqual([
      "version=1.0",
      "match=https://a/*",
      "match=https://b/*",
      "resource=css https://x/y.css",
      "custom=z",
    ]);
  });

  it("a second @name stays untouched in 'other'", () => {
    const src = "// ==UserScript==\n// @name A\n// @name B\n// ==/UserScript==\n";
    const meta = parseUserscript(src)!;
    const form = formFromDirectives(meta.directives);
    expect(form.single.name.value).toBe("A");
    expect(form.other).toEqual([1]);
  });

  it("snapshots ignore row ids", () => {
    const d = parseUserscript(SRC)!.directives;
    expect(formSnapshot(formFromDirectives(d))).toBe(formSnapshot(formFromDirectives(d)));
  });

  it("recognises the six supported extensions", () => {
    for (const n of ["a.js", "a.mjs", "a.user.js", "a.ts", "a.tsx", "a.jsx", "A.USER.JS"]) expect(isUserscriptEditable(n)).toBe(true);
    for (const n of ["a.json", "a.css", "a.html", "a.cjs"]) expect(isUserscriptEditable(n)).toBe(false);
  });
});

describe("EditorSession.replaceLines", () => {
  const A = asFileId("a");
  function session(content: string) {
    const documents = createInMemoryDocuments([{ id: A, name: "a.js", content }]);
    const s = new EditorSession(document.createElement("div"), documents, { tabSize: 2, lineWrapping: false, fontFamily: "monospace" });
    s.activate(A);
    return { s, documents };
  }

  it("replaces whole lines as one undoable change", () => {
    const { s, documents } = session("a\r\nb\r\nc\r\nd");
    expect(s.replaceLines(A, 1, 2, "X\r\nY\r\nZ", "b\r\nc")).toBe(true);
    expect(documents.get(A)!.content).toBe("a\r\nX\r\nY\r\nZ\r\nd");
    s.undo();
    expect(documents.get(A)!.content).toBe("a\r\nb\r\nc\r\nd");
  });

  it("refuses an inactive file, a bad range and unexpected old text", () => {
    const { s, documents } = session("a\nb");
    expect(s.replaceLines(asFileId("zzz"), 0, 0, "x")).toBe(false);
    expect(s.replaceLines(A, 0, 5, "x")).toBe(false);
    expect(s.replaceLines(A, 1, 0, "x")).toBe(false);
    expect(s.replaceLines(A, 0, 0, "x", "not a")).toBe(false);
    expect(documents.get(A)!.content).toBe("a\nb");
  });

  it("is not merged into the typing before it", () => {
    const { s, documents } = session("a\nb");
    s.view.dispatch({ changes: { from: 0, insert: "t" }, userEvent: "input.type" });
    s.replaceLines(A, 1, 1, "B");
    undo(s.view);
    expect(documents.get(A)!.content).toBe("ta\nb");
  });
});
