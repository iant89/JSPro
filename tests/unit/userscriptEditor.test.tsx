import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { describe, expect, it } from "vitest";
import { workspaceActions } from "../../src/app/appStore";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { UserscriptEditorHost } from "../../src/components/UserscriptEditor/UserscriptEditorHost";
import { blockText, parseUserscript } from "../../src/services/export/userscriptMetadata";
import { renderWithServices } from "./testUtils";

const BLOCK = [
  "// ==UserScript==",
  "// @name         Demo",
  "// @namespace    https://example.com",
  "// @match        https://a.example/*",
  "// @match        https://b.example/*",
  "// @grant        none",
  "// @unknown-key  keep me",
  "//",
  "// @name:fr      Démo",
  "// ==/UserScript==",
];

async function setup(name: string, content: string) {
  const ctx = renderWithServices(
    <>
      <EditorWorkspace />
      <UserscriptEditorHost />
    </>,
  );
  await act(async () => {
    await ctx.workspace.start();
  });
  const projectId = ctx.workspace.files.activeProjectId!;
  const file = await ctx.workspace.files.createFile(projectId, null, name, content);
  act(() => workspaceActions.openFiles(ctx.store, [file.id]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  const open = async () => {
    await act(async () => {
      await ctx.commands.execute("userscript.openEditor");
    });
    return screen.findByRole("dialog", { name: "USERSCRIPT EDITOR" });
  };
  return { ...ctx, file, view, open };
}

describe("Userscript Editor", () => {
  it("opens only for supported extensions and shows the fields from the block", async () => {
    const s = await setup("a.user.js", BLOCK.join("\n") + "\nconsole.log(1);\n");
    expect(s.commands.isEnabled("userscript.openEditor")).toBe(true);
    const dialog = await s.open();
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Demo");
    expect(within(dialog).getByLabelText("Namespace")).toHaveValue("https://example.com");
    expect(within(dialog).getByLabelText("Value of match 1")).toHaveValue("https://a.example/*");
    expect(within(dialog).getByLabelText("Value of match 2")).toHaveValue("https://b.example/*");
    expect(within(dialog).getByLabelText("Value of grant 1")).toHaveValue("none");
    // Unknown and localized directives are read-only and listed.
    expect(within(dialog).getByText("Other directives (kept as is)")).toBeInTheDocument();
    expect(within(dialog).getByText("@unknown-key keep me")).toBeInTheDocument();
    expect(within(dialog).getByText("@name:fr Démo")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it.each(["x.json", "x.html", "x.css", "x.cjs"])("is disabled for %s", async (name) => {
    const s = await setup(name, "");
    expect(s.commands.isEnabled("userscript.openEditor")).toBe(false);
  });

  it("Apply rewrites only the changed header line as one undoable edit", async () => {
    const user = userEvent.setup();
    const original = BLOCK.join("\r\n") + "\r\nconsole.log(1)\r\n";
    const s = await setup("a.user.js", original);
    const dialog = await s.open();
    const name = within(dialog).getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Renamed");
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    const expected = original.replace("// @name         Demo", "// @name         Renamed");
    expect(s.workspace.files.get(s.file.id)!.content).toBe(expected);
    expect(s.view().state.sliceDoc()).toBe(expected);
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Renamed");
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
    // One undo restores the original bytes.
    act(() => {
      undo(s.view());
    });
    expect(s.workspace.files.get(s.file.id)!.content).toBe(original);
  });

  it("adds, edits and removes list rows and keeps unknown directives in place", async () => {
    const user = userEvent.setup();
    const original = BLOCK.join("\n") + "\nx();\n";
    const s = await setup("a.js", original);
    const dialog = await s.open();
    await user.click(within(dialog).getByRole("button", { name: "Remove match 1" }));
    await user.click(within(dialog).getByRole("button", { name: "Add match" }));
    await user.keyboard("https://c.example/*");
    await user.click(within(dialog).getByRole("button", { name: "Add require" }));
    await user.keyboard("https://cdn.example/lib.js");
    await user.selectOptions(within(dialog).getByLabelText("Run at"), "document-start");
    const preview = within(dialog).getByLabelText("Metadata block preview").textContent!;
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    const next = s.workspace.files.get(s.file.id)!.content;
    const meta = parseUserscript(next)!;
    expect(next.slice(meta.blockStart, meta.blockEnd)).toBe(preview);
    expect(meta.directives.map((d) => `${d.key}=${d.value}`)).toEqual([
      "name=Demo",
      "namespace=https://example.com",
      "match=https://b.example/*",
      "match=https://c.example/*",
      "grant=none",
      "run-at=document-start",
      "require=https://cdn.example/lib.js",
      "unknown-key=keep me",
      "name:fr=Démo",
    ]);
    expect(next).toContain("//\n// @name:fr");
    expect(next.endsWith("\nx();\n")).toBe(true);
  });

  it("refuses a resource without a URL and says why", async () => {
    const user = userEvent.setup();
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    const dialog = await s.open();
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    await user.keyboard("icon");
    expect(within(dialog).getByText("Each resource needs both a name and a URL.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Resource URL 1"), "https://x.example/i.png");
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeEnabled();
  });

  it("adds a block at the top of a file without one, keeping BOM and CRLF", async () => {
    const user = userEvent.setup();
    const original = "﻿console.log(1)\r\nnext\r\n";
    const s = await setup("tool.ts", original);
    const dialog = await s.open();
    await user.click(within(dialog).getByRole("button", { name: "Add metadata block" }));
    const next = s.workspace.files.get(s.file.id)!.content;
    expect(next.startsWith("﻿// ==UserScript==\r\n// @name")).toBe(true);
    expect(next.endsWith("// ==/UserScript==\r\nconsole.log(1)\r\nnext\r\n")).toBe(true);
    expect(within(dialog).getByLabelText("Name")).toHaveValue("tool");
    act(() => {
      undo(s.view());
    });
    expect(s.workspace.files.get(s.file.id)!.content).toBe(original);
  });

  it("shows the problem instead of the form for an unterminated block", async () => {
    const s = await setup("a.js", "// ==UserScript==\n// @name X\nrun();\n");
    const dialog = await s.open();
    expect(within(dialog).getByRole("alert")).toHaveTextContent("never closed");
    expect(within(dialog).queryByLabelText("Name")).toBeNull();
  });

  it("Cancel with unapplied edits asks before discarding; Close without edits just closes", async () => {
    const user = userEvent.setup();
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    let dialog = await s.open();
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    dialog = await s.open();
    await user.type(within(dialog).getByLabelText("Version"), "2");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    const confirm = screen.getByRole("alertdialog", { name: "Discard changes?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(s.store.getState().userscript.editorOpen).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(s.store.getState().userscript.editorOpen).toBe(false);
    expect(s.workspace.files.get(s.file.id)!.content).toBe(BLOCK.join("\n") + "\n");
  });

  it("disables Apply and says so when the file is closed or deleted while open", async () => {
    const user = userEvent.setup();
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    const dialog = await s.open();
    await user.type(within(dialog).getByLabelText("Version"), "2");
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeEnabled();
    act(() => workspaceActions.closeFiles(s.store, [s.file.id]));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("tab was closed"));
    expect(within(dialog).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("refuses to apply over a block that changed under the form", async () => {
    const user = userEvent.setup();
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    const dialog = await s.open();
    await user.type(within(dialog).getByLabelText("Version"), "2");
    act(() => {
      const text = s.view().state.sliceDoc();
      const at = text.indexOf("Demo");
      s.view().dispatch({ changes: { from: at, to: at + 4, insert: "Other" } });
    });
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("changed since this form was loaded");
    expect(s.workspace.files.get(s.file.id)!.content).toContain("@name         Other");
    await user.click(within(dialog).getByRole("button", { name: "Reload from file" }));
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Other");
  });

  it("preview equals blockText for the form", async () => {
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    const dialog = await s.open();
    const source = s.workspace.files.get(s.file.id)!.content;
    expect(within(dialog).getByLabelText("Metadata block preview").textContent).toBe(blockText(source, parseUserscript(source)!.directives));
  });

  it("only offers action buttons for registered commands", async () => {
    const s = await setup("a.js", BLOCK.join("\n") + "\n");
    const dialog = await s.open();
    // Export Project (ZIP) is registered; the P6-03 commands only appear once they exist.
    expect(within(dialog).getByRole("button", { name: "Export Project (ZIP)" })).toBeEnabled();
  });
});
